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
// Addresses are compared as the index compares them: with its collation
// (locale en, strength 2), in a MongoDB aggregation. Accounts created
// before the cutoff of the account email index (accounts_email_ci_unique_new,
// services/account-indexes.js) may already share an address with another
// account: that address is moved to their sharedAddresses and left out of
// their list, so they keep working and the index can be built. They are
// counted. An address held by two or more accounts created on or after the
// cutoff (or by any two accounts, when that index does not exist) is a
// clash: clashes are reported as a count, with the ids of the accounts
// involved, and the index is not built until they are resolved. No address
// is printed.
//
// With --apply and no index yet (the first run, at release), the lists are
// set while the app runs, then the index is built. Once the index exists,
// correcting lists means dropping it first, so a list left stale by a
// rollback cannot refuse the write that corrects another account. The app
// must not write meanwhile, so the script then refuses unless the web app
// is stopped and --app-stopped is given. If the build still fails, the
// script prints the ids of the accounts involved and, when it had dropped
// the index, puts the lists back and builds the index again as it was.
//
// Usage, inside the container (it uses the app's .env and database):
//   node scripts/backfill-addresses.js           dry run: counts only
//   node scripts/backfill-addresses.js --apply   set the lists, build the index
//   node scripts/backfill-addresses.js --apply --app-stopped
//                                                the same with the index in
//                                                place, the web app stopped
// Refused in preview mode (PREVIEW_MODE=1).
// Exit status: 0 done; 1 failed, refused or clashes left (the index is not
// built); 2 usage error.
'use strict';
const path = require('path');
const { parseArgs, errorLine, UsageError } = require('./lib/args');
const {
  addressesOf,
  findIndexAsync,
  buildIndexAsync,
  NAME,
} = require('../src/services/address-index');
const {
  CASE_INSENSITIVE,
  isDuplicateKeyError,
  describeAccountIndexes,
} = require('../src/services/account-indexes');

const USAGE =
  'Usage: node scripts/backfill-addresses.js [--apply [--app-stopped]]';
const BATCH = 500;
const EMAIL_INDEX = 'accounts_email_ci_unique_new';

class Refused extends Error {
  constructor(message) {
    super(message);
    this.operatorMessage = true;
  }
}

/** The checked options, or a UsageError. Reads nothing else. */
function parse(argv) {
  const o = parseArgs(argv, { flags: ['--apply', '--app-stopped'] });
  if (o['app-stopped'] && !o.apply)
    throw new UsageError('--app-stopped goes with --apply');
  return { apply: o.apply, appStopped: o['app-stopped'] };
}

const sameList = (a, b) =>
  Array.isArray(a) && a.length === b.length && a.every((v, i) => v === b[i]);
const listOrNone = (a) => (Array.isArray(a) && a.length ? a : undefined);
const sameShared = (a, b) =>
  listOrNone(a) === undefined
    ? b.length === 0
    : sameList([...a].sort(), b);

/** The cutoff of the account email index, or null when it does not exist. */
async function cutoffAsync(db) {
  const indexes = await describeAccountIndexes(db);
  const email = indexes.find((i) => i.name === EMAIL_INDEX);
  return email && email.matches ? email.cutoff : null;
}

// A trimmed address field, or '' when it holds no string
const trimmed = (field) => ({
  $cond: [
    { $eq: [{ $type: field }, 'string'] },
    { $trim: { input: field } },
    '',
  ],
});

/**
 * The addresses held by more than one account, compared with the index's
 * collation, from email and emailChange.previous. Resolves a list of
 * groups, each a list of { id, legacy, value }: legacy is true for an
 * account created before cutoff (or with no created date), value is the
 * address as the account holds it.
 */
async function sharedGroupsAsync(accounts, cutoff) {
  const legacy = cutoff
    ? { $not: [{ $gte: ['$created', cutoff] }] }
    : { $literal: false };
  const groups = await accounts
    .aggregate(
      [
        {
          $project: {
            legacy,
            held: [
              { a: trimmed('$email'), v: '$email' },
              { a: trimmed('$emailChange.previous'), v: '$emailChange.previous' },
            ],
          },
        },
        { $unwind: '$held' },
        { $match: { 'held.a': { $ne: '' } } },
        {
          $group: {
            _id: '$held.a',
            holders: { $push: { id: '$_id', legacy: '$legacy', v: '$held.v' } },
            ids: { $addToSet: '$_id' },
          },
        },
        { $match: { 'ids.1': { $exists: true } } },
        { $project: { _id: 0, holders: 1 } },
      ],
      { collation: CASE_INSENSITIVE, allowDiskUse: true }
    )
    .toArray();
  return groups.map((g) =>
    g.holders.map((h) => ({ id: String(h.id), legacy: h.legacy, value: h.v }))
  );
}

/**
 * The ids of the accounts whose stored lists hold one address between
 * them, compared with the index's collation: what refuses the index.
 */
async function storedClashIdsAsync(accounts) {
  const groups = await accounts
    .aggregate(
      [
        { $match: { addresses: { $type: 'string' } } },
        { $unwind: '$addresses' },
        { $group: { _id: '$addresses', ids: { $addToSet: '$_id' } } },
        { $match: { 'ids.1': { $exists: true } } },
        { $project: { _id: 0, ids: 1 } },
      ],
      { collation: CASE_INSENSITIVE, allowDiskUse: true }
    )
    .toArray();
  return [...new Set(groups.flatMap((g) => g.ids.map(String)))].sort();
}

async function bulkAsync(accounts, ops) {
  let matched = 0;
  for (let i = 0; i < ops.length; i += BATCH) {
    const result = await accounts.bulkWrite(ops.slice(i, i + BATCH), {
      ordered: false,
    });
    matched += result.matchedCount;
  }
  return matched;
}

// An update that sets field to value, or removes it when value is undefined
function setOrUnset(fields) {
  const $set = {};
  const $unset = {};
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined) $unset[k] = '';
    else $set[k] = v;
  }
  const update = {};
  if (Object.keys($set).length) update.$set = $set;
  if (Object.keys($unset).length) update.$unset = $unset;
  return update;
}

/**
 * Works out every account's list and, with apply, sets those that differ
 * and builds the index when nothing clashes. db: a MongoDB database (the
 * driver's Db). Resolves the counts; clashIds and failedIds hold account
 * ids only. beforeBuild: for tests, called just before the index is built.
 */
async function backfillAsync(db, { apply, appStopped, beforeBuild } = {}) {
  const accounts = db.collection('accounts');
  const cutoff = await cutoffAsync(db);
  const counts = {
    accounts: 0,
    toSet: 0,
    listsToChange: 0,
    set: 0,
    changedMeanwhile: 0,
    leftOut: 0,
    clashes: 0,
    clashIds: [],
    failedIds: [],
    failed: false,
    cutoff,
    index: (await findIndexAsync(db)) ? 'present' : 'missing',
  };

  // account id -> the addresses it shares from before the cutoff
  const shared = new Map();
  const clashing = new Set();
  for (const holders of await sharedGroupsAsync(accounts, cutoff)) {
    const covered = new Set();
    for (const h of holders) {
      if (!h.legacy) {
        covered.add(h.id);
        continue;
      }
      if (!shared.has(h.id)) shared.set(h.id, new Set());
      for (const a of addressesOf(h.value)) shared.get(h.id).add(a);
    }
    if (covered.size < 2) continue;
    counts.clashes += 1;
    covered.forEach((id) => clashing.add(id));
  }
  counts.clashIds = [...clashing].sort();

  const updates = [];
  const cursor = accounts.find(
    {},
    {
      projection: {
        email: 1,
        emailChange: 1,
        addresses: 1,
        sharedAddresses: 1,
      },
    }
  );
  for await (const account of cursor) {
    counts.accounts += 1;
    const id = String(account._id);
    const wantShared = shared.has(id) ? [...shared.get(id)].sort() : [];
    if (wantShared.length) counts.leftOut += 1;
    const previous = account.emailChange && account.emailChange.previous;
    const want = addressesOf(
      account.email,
      typeof previous === 'string' ? previous : undefined,
      wantShared
    );
    const listSame = sameList(account.addresses, want);
    if (listSame && sameShared(account.sharedAddresses, wantShared)) continue;
    counts.toSet += 1;
    if (!listSame) counts.listsToChange += 1;
    updates.push({
      // Only while the account is as it was read: the app sets the list
      // itself with any change after that
      filter: {
        _id: account._id,
        email: account.email === undefined ? null : account.email,
        'emailChange.previous': previous === undefined ? null : previous,
      },
      want: { addresses: want, sharedAddresses: listOrNone(wantShared) },
      was: {
        addresses: account.addresses,
        sharedAddresses: account.sharedAddresses,
      },
    });
  }
  if (!apply) return counts;

  const present = counts.index === 'present';
  if (present && counts.listsToChange) {
    if (!appStopped)
      throw new Refused(
        'the index exists and ' +
          counts.listsToChange +
          ' list(s) need changing: stop the web container first, then run' +
          ' again with --apply --app-stopped'
      );
    if (counts.clashes) {
      counts.index = 'present, left in place (clashes)';
      return counts;
    }
    await accounts.dropIndex(NAME);
    counts.index = 'dropped';
  }
  counts.set = await bulkAsync(
    accounts,
    updates.map((u) => ({
      updateOne: { filter: u.filter, update: setOrUnset(u.want) },
    }))
  );
  counts.changedMeanwhile = updates.length - counts.set;
  if (counts.index === 'present') return counts;
  if (counts.clashes) {
    counts.index = 'not built (clashes)';
    return counts;
  }
  try {
    if (beforeBuild) await beforeBuild();
    await buildIndexAsync(db);
    counts.index = 'built';
    return counts;
  } catch (e) {
    if (!isDuplicateKeyError(e)) throw e;
  }
  counts.failed = true;
  counts.failedIds = await storedClashIdsAsync(accounts);
  if (counts.index !== 'dropped') {
    counts.index = 'not built (refused by the database)';
    return counts;
  }
  // Put back the lists this run set, then the index as it was
  await bulkAsync(
    accounts,
    updates.map((u) => ({
      updateOne: {
        filter: { _id: u.filter._id, addresses: u.want.addresses },
        update: setOrUnset(u.was),
      },
    }))
  );
  try {
    await buildIndexAsync(db);
  } catch (e) {
    if (!isDuplicateKeyError(e)) throw e;
    throw new Refused(
      'the index was dropped and could not be built again: accounts ' +
        (await storedClashIdsAsync(accounts)).join(' ') +
        ' hold one address; resolve them and run again'
    );
  }
  counts.index = 'present (build refused, lists put back)';
  return counts;
}

/** The report, one line per count. */
function report(c, apply) {
  const lines = [
    apply
      ? 'Run (--apply)'
      : 'Dry run: nothing changed (add --apply to set the lists and build the index)',
    'Cutoff for older accounts (' +
      EMAIL_INDEX +
      '): ' +
      (c.cutoff ? c.cutoff.toISOString() : 'none (index missing)'),
    'Accounts: ' + c.accounts,
    apply ? 'Lists set: ' + c.set : 'Lists to set: ' + c.toSet,
    ...(apply
      ? ['Changed by the app meanwhile (left as the app set them): ' + c.changedMeanwhile]
      : []),
    'Older accounts sharing an address, left out of the index: ' + c.leftOut,
    'Addresses held by more than one account: ' + c.clashes,
    'Accounts holding them (ids): ' + (c.clashIds.length ? c.clashIds.join(' ') : 'none'),
  ];
  if (c.failed)
    lines.push(
      'Index build refused by the database; accounts holding one address (ids): ' +
        (c.failedIds.length ? c.failedIds.join(' ') : 'not found')
    );
  if (!apply && c.index === 'present' && c.listsToChange)
    lines.push(
      'The index exists: stop the web container first and use --apply --app-stopped'
    );
  lines.push('Index ' + NAME + ': ' + c.index);
  return lines.join('\n');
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
    return o.apply && (counts.clashes || counts.failed) ? 1 : 0;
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
