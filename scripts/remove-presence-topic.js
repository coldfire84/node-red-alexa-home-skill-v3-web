///////////////////////////////////////////////////////////////////////////
// Remove the retired presence topic from the broker's records
///////////////////////////////////////////////////////////////////////////
// presence/<username>/+ was the add-in's availability topic before 0.60.
// Nothing publishes or reads it now (add-in 0.5 and the web app use
// availability/), and from 0.62 the web app neither writes its pattern at
// start-up nor lists it in new topics documents
// (src/services/mqtt-topics.js). This script removes what older releases
// left:
//   - the presence/<username>/+ entry of each topics document (collection
//     "topics", the list saved at verification). Nothing else in a
//     document changes: no other entry is removed, reordered or rewritten,
//     and a document without the entry is left alone, so running it again
//     changes nothing. Without the entry a document matches the list the
//     web app saves now, so verification and topic reset find it again.
//   - every presence/%u/+ pattern document in "acls", whatever its access
//     value (acc 2 since 0.60, acc 3 before narrowing).
//
// A document belongs to the account whose topics field refers to it
// (accounts.topics, the document's _id); the entry uses that account's
// username. A document referred to by more than one account is ambiguous
// and left alone, as is one no account refers to; an account whose
// document is missing is counted. Each is reported as a count only.
//
// The way back (--rollback --apply), for a rollback to 0.61: the entry is
// put back in each document that lacks it, where 0.61 lists it (after the
// message/ entry, or at the end of a list without one), and the pattern
// is written again with acc 2, as 0.61 start-up writes it.
//
// Usage, inside the running container (it uses the app's .env and
// database):
//   node scripts/remove-presence-topic.js                     dry run
//   node scripts/remove-presence-topic.js --apply             remove
//   node scripts/remove-presence-topic.js --rollback          dry run of
//                                                             the way back
//   node scripts/remove-presence-topic.js --rollback --apply  put back
// Refused in preview mode (PREVIEW_MODE=1). See docs/operations/
// housekeeping-0.62.md.
// Exit status: 0 done; 1 failed or refused; 2 usage error. Output is counts
// only: no user names or ids.
'use strict';
const path = require('path');
const { parseArgs, errorLine, UsageError } = require('./lib/args');

const USAGE =
  'Usage: node scripts/remove-presence-topic.js [--rollback] [--apply]';
// Written out here, not read from the topic table, which no longer has it
const PATTERN = 'presence/%u/+';
// The access value 0.60 and 0.61 start-up write it with (publish only)
const ROLLBACK_ACC = 2;
const entryFor = (username) => 'presence/' + username + '/+';

class Refused extends Error {
  constructor(message) {
    super(message);
    this.operatorMessage = true;
  }
}

/** The checked options, or a UsageError. Reads nothing else. */
function parse(argv) {
  return parseArgs(argv, { flags: ['--apply', '--rollback'] });
}

// topics _id -> the usernames of the accounts that refer to it, and the
// number of accounts with a topics document
async function ownersAsync(db) {
  const owners = new Map();
  let accounts = 0;
  const cursor = db
    .collection('accounts')
    .find(
      { topics: { $exists: true, $ne: null } },
      { projection: { username: 1, topics: 1 } }
    );
  for await (const account of cursor) {
    if (typeof account.username !== 'string' || account.username === '') {
      continue;
    }
    accounts += 1;
    const key = String(account.topics);
    if (!owners.has(key)) owners.set(key, { id: account.topics, users: [] });
    owners.get(key).users.push(account.username);
  }
  return { owners, accounts };
}

// The list with the entry back where 0.61 has it: after the account's
// message/ entry, or at the end
function withEntry(list, username) {
  const at = list.indexOf('message/' + username + '/#');
  const out = list.slice();
  out.splice(at === -1 ? out.length : at + 1, 0, entryFor(username));
  return out;
}

/**
 * Removes the presence entry from the topics documents and the presence
 * pattern from "acls" (apply), puts both back (rollback and apply), or
 * counts what either would change. db: a MongoDB database (the driver's
 * Db). Resolves the counts.
 */
async function migrateAsync(db, { apply, rollback = false }) {
  const acls = db.collection('acls');
  const counts = {
    accounts: 0,
    changed: 0,
    unchanged: 0,
    shared: 0,
    missing: 0,
    patterns: await acls.countDocuments({ topic: PATTERN }),
    patternsChanged: 0,
  };

  if (rollback) {
    const present = await acls.countDocuments({
      topic: PATTERN,
      acc: ROLLBACK_ACC,
    });
    if (!present) {
      counts.patternsChanged = 1;
      if (apply)
        await acls.updateOne(
          { topic: PATTERN, acc: ROLLBACK_ACC },
          { $setOnInsert: { topic: PATTERN, acc: ROLLBACK_ACC } },
          { upsert: true }
        );
    }
  } else if (apply) {
    counts.patternsChanged = (
      await acls.deleteMany({ topic: PATTERN })
    ).deletedCount;
  } else {
    counts.patternsChanged = counts.patterns;
  }

  const { owners, accounts } = await ownersAsync(db);
  counts.accounts = accounts;
  const topics = db.collection('topics');
  for (const { id, users } of owners.values()) {
    if (users.length > 1) {
      counts.shared += users.length;
      continue;
    }
    const doc = await topics.findOne(
      { _id: id },
      { projection: { topics: 1 } }
    );
    if (!doc) {
      counts.missing += 1;
      continue;
    }
    const entry = entryFor(users[0]);
    const list = Array.isArray(doc.topics) ? doc.topics : [];
    if (list.includes(entry) === rollback) {
      counts.unchanged += 1;
      continue;
    }
    if (!apply) {
      counts.changed += 1;
      continue;
    }
    // Guarded: a document changed meanwhile is left for the next run
    const result = rollback
      ? await topics.updateOne(
          { _id: id, topics: list },
          { $set: { topics: withEntry(list, users[0]) } }
        )
      : await topics.updateOne(
          { _id: id, topics: entry },
          { $pull: { topics: entry } }
        );
    counts[result.modifiedCount ? 'changed' : 'unchanged'] += 1;
  }
  return counts;
}

// The words of the report, by mode
const WORDS = {
  remove: {
    title: 'Dry run: nothing changed (add --apply to remove it)',
    patterns: 'Presence pattern documents to delete: ',
    entries: 'Presence entry to remove: ',
    unchanged: 'Already without it: ',
  },
  removeApply: {
    title: 'Run (--apply)',
    patterns: 'Presence pattern documents deleted: ',
    entries: 'Presence entry removed: ',
    unchanged: 'Already without it: ',
  },
  rollback: {
    title: 'Rollback dry run: nothing changed (add --apply to put it back)',
    patterns: 'Presence pattern documents to write: ',
    entries: 'Presence entry to put back: ',
    unchanged: 'Already had it: ',
  },
  rollbackApply: {
    title: 'Rollback (--rollback --apply)',
    patterns: 'Presence pattern documents written: ',
    entries: 'Presence entry put back: ',
    unchanged: 'Already had it: ',
  },
};

/** The report, one line per count. */
function report(c, { apply, rollback = false }) {
  const w = WORDS[(rollback ? 'rollback' : 'remove') + (apply ? 'Apply' : '')];
  return [
    w.title,
    'Presence pattern documents in acls before the run: ' + c.patterns,
    w.patterns + c.patternsChanged,
    'Accounts with a topics document: ' + c.accounts,
    w.entries + c.changed,
    w.unchanged + c.unchanged,
    'Accounts sharing a topics document (left alone): ' + c.shared,
    'Accounts whose topics document is missing: ' + c.missing,
  ].join('\n');
}

async function main(o) {
  require('dotenv').config({
    path: path.join(__dirname, '..', '.env'),
    quiet: true,
  });
  if (require('../src/services/preview').enabled())
    throw new Refused(
      'refused in preview mode (PREVIEW_MODE=1): run it in the live app'
    );
  const mongoose = require('mongoose');
  const db = require('../src/loaders/db');
  db.connect();
  try {
    await mongoose.connection.asPromise();
    const counts = await migrateAsync(mongoose.connection.db, o);
    console.log(report(counts, o));
    return 0;
  } finally {
    await mongoose.disconnect();
  }
}

module.exports = { parse, migrateAsync, report };

if (require.main === module) {
  let options;
  try {
    options = parse(process.argv.slice(2));
  } catch (e) {
    console.error(errorLine(e));
    console.error(USAGE);
    process.exit(e instanceof UsageError ? 2 : 1);
  }
  main(options).then(
    (status) => process.exit(status),
    (e) => {
      console.error(errorLine(e));
      process.exit(1);
    }
  );
}
