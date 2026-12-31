///////////////////////////////////////////////////////////////////////////
// Give existing accounts the availability topic (add-in 0.5 and later)
///////////////////////////////////////////////////////////////////////////
// From 0.60 add-in 0.5 announces each install on
// availability/<username>/<installId> (it was presence/ before). The web
// app creates the availability/%u/+ pattern at start-up (write only, acc
// 2), and new or reset topics documents end with availability/<username>/+
// (src/services/mqtt-topics.js). Documents saved before then lack it; this
// script adds it to each, at the end of its list (where a new document has
// it, after notification/, so run scripts/add-notification-topic.js
// first), and changes nothing else: no other entry is removed, reordered
// or rewritten (the presence/ entry stays until scripts/remove-presence-
// topic.js takes it out), and a document already holding it is left
// alone, so running it again changes nothing.
//
// A document belongs to the account whose topics field refers to it
// (accounts.topics, the document's _id); the entry uses that account's
// username. A document referred to by more than one account is ambiguous
// and left alone, as is one no account refers to; an account whose
// document is missing is counted. Each is reported as a count only.
//
// It never writes to "acls": the broker (go-auth's MongoDB backend) grants
// availability through the pattern the web app writes at start-up, and the
// topics documents only keep the web app's own lists consistent, so
// verification and topic reset still find them. The report says whether
// the pattern is there yet.
//
// Usage, inside the running container (it uses the app's .env and
// database):
//   node scripts/add-availability-topic.js           dry run: counts only
//   node scripts/add-availability-topic.js --apply   add the entry
// Refused in preview mode (PREVIEW_MODE=1).
// Exit status: 0 done; 1 failed or refused; 2 usage error. Output is counts
// only: no user names or ids.
'use strict';
const path = require('path');
const { parseArgs, errorLine, UsageError } = require('./lib/args');

const USAGE = 'Usage: node scripts/add-availability-topic.js [--apply]';

class Refused extends Error {
  constructor(message) {
    super(message);
    this.operatorMessage = true;
  }
}

/** The checked options, or a UsageError. Reads nothing else. */
function parse(argv) {
  return parseArgs(argv, { flags: ['--apply'] });
}

/**
 * Adds the availability entry to the topics documents that lack it
 * (apply), or counts what would change. db: a MongoDB database (the
 * driver's Db). Reads "acls" only to report the pattern. Resolves the
 * counts.
 */
async function migrateAsync(db, { apply }) {
  const {
    TOPICS,
    AVAILABILITY_PATTERN,
  } = require('../src/services/mqtt-topics');
  const availability = TOPICS.find((t) => t.kind === 'availability');
  const entryFor = (username) =>
    'availability/' + username + '/' + (availability.levels || '#');
  const pattern = await db
    .collection('acls')
    .findOne({ topic: AVAILABILITY_PATTERN, acc: 2 });
  const counts = {
    accounts: 0,
    alreadyHad: 0,
    added: 0,
    shared: 0,
    missing: 0,
    pattern: pattern ? 'present' : 'missing',
  };

  // topics _id -> the usernames of the accounts that refer to it
  const owners = new Map();
  const accounts = db
    .collection('accounts')
    .find(
      { topics: { $exists: true, $ne: null } },
      { projection: { username: 1, topics: 1 } }
    );
  for await (const account of accounts) {
    if (typeof account.username !== 'string' || account.username === '') {
      continue;
    }
    counts.accounts += 1;
    const key = String(account.topics);
    if (!owners.has(key)) owners.set(key, { id: account.topics, users: [] });
    owners.get(key).users.push(account.username);
  }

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
    if (Array.isArray(doc.topics) && doc.topics.includes(entry)) {
      counts.alreadyHad += 1;
      continue;
    }
    if (!apply) {
      counts.added += 1;
      continue;
    }
    // Guarded: a document that gained it meanwhile is not changed twice
    const result = await topics.updateOne(
      { _id: id, topics: { $ne: entry } },
      { $push: { topics: entry } }
    );
    counts[result.modifiedCount ? 'added' : 'alreadyHad'] += 1;
  }
  return counts;
}

/** The report, one line per count. */
function report(c, apply) {
  return [
    apply
      ? 'Run (--apply)'
      : 'Dry run: nothing changed (add --apply to add the entry)',
    'Availability pattern ACL (written by the web app at start-up): ' +
      c.pattern,
    'Accounts with a topics document: ' + c.accounts,
    (apply ? 'Availability entry added: ' : 'Availability entry to add: ') +
      c.added,
    'Already had it: ' + c.alreadyHad,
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
    console.log(report(counts, o.apply));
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
