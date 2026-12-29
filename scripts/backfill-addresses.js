///////////////////////////////////////////////////////////////////////////
// Give every account its addresses list, then build the unique index on it
///////////////////////////////////////////////////////////////////////////
// From 0.58 each account lists the addresses it holds in accounts.addresses
// (src/services/address-index.js): its email address and, while a change is
// pending, emailChange.previous too, in lower case. One unique index over
// the lists keeps two accounts from holding one address. Accounts saved
// before 0.58 have no list, and a release before 0.58 (after a rollback)
// does not keep the lists up to date, so this script works each list out
// again from email and emailChange for every account, and sets it where it
// differs. Running it again changes nothing.
//
// Addresses held by more than one account (ignoring case) are clashes: they
// are reported as a count, with the ids of the accounts involved, and the
// index is not built until they are resolved. No address is printed.
//
// With --apply, an existing index is dropped first, so a list left stale
// by a rollback cannot refuse the write that corrects another account, and
// it is built again once every account has its list. The app keeps the
// lists in step meanwhile, and its address checks do not need the index.
//
// Usage, inside the running container (it uses the app's .env and
// database):
//   node scripts/backfill-addresses.js           dry run: counts only
//   node scripts/backfill-addresses.js --apply   set the lists, build the index
// Refused in preview mode (PREVIEW_MODE=1).
// Exit status: 0 done; 1 failed, refused or clashes left (the index is not
// built); 2 usage error.
'use strict';
const path = require('path');
const { parseArgs, errorLine, UsageError } = require('./lib/args');
const {
  addressesFor,
  findIndexAsync,
  buildIndexAsync,
  NAME,
} = require('../src/services/address-index');

const USAGE = 'Usage: node scripts/backfill-addresses.js [--apply]';
const BATCH = 500;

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

const sameList = (a, b) =>
  Array.isArray(a) && a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * Works out every account's list and, with apply, sets those that differ
 * and builds the index when nothing clashes. db: a MongoDB database (the
 * driver's Db). Resolves the counts; clashIds holds account ids only.
 */
async function backfillAsync(db, { apply }) {
  const accounts = db.collection('accounts');
  const counts = {
    accounts: 0,
    toSet: 0,
    set: 0,
    changedMeanwhile: 0,
    clashes: 0,
    clashIds: [],
    index: (await findIndexAsync(db)) ? 'present' : 'missing',
  };
  // lower-case address -> the ids of the accounts holding it
  const holders = new Map();
  const updates = [];
  const cursor = accounts.find(
    {},
    { projection: { email: 1, emailChange: 1, addresses: 1 } }
  );
  for await (const account of cursor) {
    counts.accounts += 1;
    const want = addressesFor(account);
    for (const address of want) {
      if (!holders.has(address)) holders.set(address, []);
      holders.get(address).push(String(account._id));
    }
    if (sameList(account.addresses, want)) continue;
    counts.toSet += 1;
    const previous = account.emailChange && account.emailChange.previous;
    // Only while the account is as it was read: the app sets the list
    // itself with any change after that
    updates.push({
      updateOne: {
        filter: {
          _id: account._id,
          email: account.email === undefined ? null : account.email,
          'emailChange.previous': previous === undefined ? null : previous,
        },
        update: { $set: { addresses: want } },
      },
    });
  }
  const clashing = new Set();
  for (const ids of holders.values()) {
    if (new Set(ids).size < 2) continue;
    counts.clashes += 1;
    ids.forEach((id) => clashing.add(id));
  }
  counts.clashIds = [...clashing].sort();
  if (!apply) return counts;

  if (counts.index === 'present' && updates.length) {
    await accounts.dropIndex(NAME);
    counts.index = 'dropped';
  }
  for (let i = 0; i < updates.length; i += BATCH) {
    const result = await accounts.bulkWrite(updates.slice(i, i + BATCH), {
      ordered: false,
    });
    counts.set += result.matchedCount;
  }
  counts.changedMeanwhile = updates.length - counts.set;
  if (counts.index === 'present') return counts;
  if (counts.clashes) {
    counts.index = 'not built (clashes)';
    return counts;
  }
  await buildIndexAsync(db);
  counts.index = 'built';
  return counts;
}

/** The report, one line per count. */
function report(c, apply) {
  return [
    apply
      ? 'Run (--apply)'
      : 'Dry run: nothing changed (add --apply to set the lists and build the index)',
    'Accounts: ' + c.accounts,
    (apply ? 'Lists set: ' + c.set : 'Lists to set: ' + c.toSet),
    ...(apply ? ['Changed by the app meanwhile (left as the app set them): ' + c.changedMeanwhile] : []),
    'Addresses held by more than one account: ' + c.clashes,
    'Accounts holding them (ids): ' + (c.clashIds.length ? c.clashIds.join(' ') : 'none'),
    'Index ' + NAME + ': ' + c.index,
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
    const counts = await backfillAsync(mongoose.connection.db, o);
    console.log(report(counts, o.apply));
    return o.apply && counts.clashes ? 1 : 0;
  } finally {
    await mongoose.disconnect();
  }
}

module.exports = { parse, backfillAsync, report };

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
