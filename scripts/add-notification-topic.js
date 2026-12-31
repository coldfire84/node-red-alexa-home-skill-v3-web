///////////////////////////////////////////////////////////////////////////
// Give accounts the notification topic (add-in 0.5 and later), or take it
// away again
///////////////////////////////////////////////////////////////////////////
// The broker (mosquitto-go-auth with its MongoDB backend) grants topics
// through the pattern ACLs in "acls", with %u replaced by the username. The
// notification pattern notification/%u/# is read only: two documents,
// { topic, acc: 1 } (read) and { topic, acc: 4 } (subscribe), never acc 3,
// because go-auth compares access values by equality and 3 would let
// accounts publish there (src/services/mqtt-topics.js). The web app never
// writes these at start-up; this script does, after two checks:
//   - every username is one safe topic level (no "/", "+", "#", "%", NUL
//     or other control characters, not empty): %u is replaced as it is, so
//     an account named "victim/user" would read another account's
//     notifications. --apply is refused while any account fails this.
//   - no ACL lets accounts publish on notification/: no document in "acls",
//     and no entry in an account's own list (accounts.acls), with acc 2 or
//     3 on notification/ or a wildcard first level ("#", "+/..."). --apply
//     is refused while one does; remove it first.
// The two documents are written with a unique index on { topic, acc } for
// the pattern, so runs that overlap cannot write either one twice. Copies
// of a pattern document left by earlier runs (same acc) are counted, and
// removed by --apply, one kept per acc, before the index is built.
// It also adds notification/<username>/# to each account's topics document
// (collection "topics", the list saved at verification), at the end of its
// list where a new document has it, as the earlier presence migration did:
// nothing else in a document changes, and a document shared
// by several accounts, or referred to by none, is left alone. go-auth does
// not read these lists; they keep the web app's own lists consistent.
//
// The way back (--rollback): first every account's retained
// notification/<username>/system/devices message is cleared (an empty
// retained message, as the service account, over MQTT), while accounts can
// still read the tree; only if every clear worked are the pattern
// documents (notification/%u/#, any access value) deleted and the entry
// taken out of the topics documents. Other documents on notification/ are
// counted and left alone. Switch the web
// app's notifications off first (NODE_RED_NOTIFICATIONS=0 and a restart),
// so it does not publish them again. See docs/operations/
// notification-topic.md.
//
// Usage, inside the running container (it uses the app's .env, database
// and MQTT settings):
//   node scripts/add-notification-topic.js                       dry run
//   node scripts/add-notification-topic.js --apply               write
//   node scripts/add-notification-topic.js --rollback            dry run of
//                                                                the way back
//   node scripts/add-notification-topic.js --rollback --apply    take it
// Refused in preview mode (PREVIEW_MODE=1).
// Exit status: 0 done; 1 failed or refused; 2 usage error. Output is counts
// only: no user names or ids. Running it again changes nothing.
'use strict';
const config = require('../src/config/settings');
const path = require('path');
const { parseArgs, errorLine, UsageError } = require('./lib/args');

const USAGE =
  'Usage: node scripts/add-notification-topic.js [--rollback] [--apply]';
// Clears on the way back, at most this many a second
const CLEARS_PER_SECOND = 50;
// The wait for the broker to take one clear
const CLEAR_TIMEOUT_MS = 10000;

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

const topicsModule = () => require('../src/services/mqtt-topics');
const entryFor = (username) => 'notification/' + username + '/#';
// Every document on notification/, whatever its access value
const ANY_NOTIFICATION_ACL = { topic: /^notification\// };
// The pattern documents a dry run of --rollback counts and --apply deletes
const patternAcls = () => ({ topic: topicsModule().NOTIFICATION_PATTERN });
// The other documents on notification/: counted, never deleted
const otherNotificationAcls = () => ({
  $and: [
    ANY_NOTIFICATION_ACL,
    { topic: { $ne: topicsModule().NOTIFICATION_PATTERN } },
  ],
});

/**
 * The ids of the copies of each pattern document (same acc), all but the
 * first of each acc.
 */
async function duplicatePatternIdsAsync(acls, pattern) {
  const groups = await acls
    .aggregate([
      { $match: { topic: pattern } },
      { $sort: { _id: 1 } },
      { $group: { _id: '$acc', ids: { $push: '$_id' } } },
    ])
    .toArray();
  return groups.flatMap((g) => g.ids.slice(1));
}
const UNIQUE_INDEX = 'notification_pattern_unique';

/**
 * Reads accounts once: the topics documents they own (topics _id -> the
 * usernames referring to it), unsafe usernames, superusers with an MQTT
 * password other than the service account, and the safe, verified
 * usernames (for clears).
 */
async function readAccountsAsync(db, serviceUser) {
  const { isSafeLevel } = topicsModule();
  const found = {
    owners: new Map(),
    unsafe: 0,
    superusers: 0,
    verified: [],
  };
  const cursor = db.collection('accounts').find(
    {},
    {
      projection: {
        username: 1,
        topics: 1,
        superuser: 1,
        password: 1,
        isVerified: 1,
      },
    }
  );
  for await (const account of cursor) {
    const safe = isSafeLevel(account.username);
    if (!safe) found.unsafe += 1;
    if (
      account.superuser === true &&
      typeof account.password === 'string' &&
      account.password !== '' &&
      account.username !== serviceUser
    )
      found.superusers += 1;
    if (safe && account.isVerified === true)
      found.verified.push(account.username);
    if (!safe || account.topics === undefined || account.topics === null)
      continue;
    const key = String(account.topics);
    if (!found.owners.has(key))
      found.owners.set(key, { id: account.topics, users: [] });
    found.owners.get(key).users.push(account.username);
  }
  return found;
}

/**
 * Writes the two pattern documents and adds the entry to the topics
 * documents that lack it (apply), or counts what would change. db: a
 * MongoDB database (the driver's Db). Resolves the counts; rejects with
 * Refused, before writing anything, while a check fails.
 */
async function migrateAsync(db, { apply, serviceUser }) {
  const {
    NOTIFICATION_PATTERN: pattern,
    writableNotificationAcl,
    accountsWithWritableNotification,
  } = topicsModule();
  const acls = db.collection('acls');
  const counts = {
    read: 'present',
    subscribe: 'present',
    unsafeAcls: await acls.countDocuments(writableNotificationAcl()),
    unsafeAccountAcls: await db
      .collection('accounts')
      .countDocuments(accountsWithWritableNotification()),
    unsafeUsernames: 0,
    superusers: 0,
    duplicates: 0,
    accounts: 0,
    alreadyHad: 0,
    added: 0,
    shared: 0,
    missing: 0,
  };
  const found = await readAccountsAsync(db, serviceUser);
  counts.unsafeUsernames = found.unsafe;
  counts.superusers = found.superusers;
  for (const [key, acc] of [
    ['read', 1],
    ['subscribe', 4],
  ]) {
    if (!(await acls.findOne({ topic: pattern, acc }))) counts[key] = 'missing';
  }
  const unsafeAcls = counts.unsafeAcls + counts.unsafeAccountAcls;
  if (apply && (unsafeAcls > 0 || counts.unsafeUsernames > 0)) {
    console.log(report(counts, false));
    throw new Refused(
      'refused: ' +
        (counts.unsafeUsernames > 0
          ? 'some usernames are not one safe topic level'
          : 'an ACL lets accounts publish on notification/') +
        '. Nothing was changed.'
    );
  }

  const duplicates = await duplicatePatternIdsAsync(acls, pattern);
  counts.duplicates = duplicates.length;
  if (apply) {
    // Copies left by earlier runs would stop the index being built
    if (duplicates.length > 0)
      await acls.deleteMany({ topic: pattern, _id: { $in: duplicates } });
    // Runs that overlap: the second insert of a document fails on this
    // index instead of writing it twice
    await acls.createIndex(
      { topic: 1, acc: 1 },
      {
        name: UNIQUE_INDEX,
        unique: true,
        partialFilterExpression: { topic: pattern },
      }
    );
    for (const [key, acc] of [
      ['read', 1],
      ['subscribe', 4],
    ]) {
      if (counts[key] !== 'missing') continue;
      try {
        await acls.updateOne(
          { topic: pattern, acc },
          { $setOnInsert: { topic: pattern, acc } },
          { upsert: true }
        );
        counts[key] = 'created';
      } catch (e) {
        // Another run wrote it meanwhile
        if (e.code !== 11000) throw e;
        counts[key] = 'present';
      }
    }
  }

  const topics = db.collection('topics');
  for (const { id, users } of found.owners.values()) {
    counts.accounts += users.length;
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

/**
 * The way back. Dry run: counts. apply: clear(username) for every
 * verified account with a safe username (resolves once the broker took
 * it, rejects otherwise), then, only if all worked, deletes the pattern
 * documents and takes each owner's entry out of its topics document.
 */
async function rollbackAsync(db, { apply, clear, serviceUser }) {
  const acls = db.collection('acls');
  const topics = db.collection('topics');
  const found = await readAccountsAsync(db, serviceUser);
  const counts = {
    patternDocs: await acls.countDocuments(patternAcls()),
    otherDocs: await acls.countDocuments(otherNotificationAcls()),
    clears: found.verified.length,
    removed: 0,
  };
  const owned = [...found.owners.values()].filter((o) => o.users.length === 1);
  if (!apply) {
    for (const { id, users } of owned)
      counts.removed += await topics.countDocuments({
        _id: id,
        topics: entryFor(users[0]),
      });
    return counts;
  }
  for (const username of found.verified) await clear(username);
  counts.patternDocs = (await acls.deleteMany(patternAcls())).deletedCount;
  for (const { id, users } of owned) {
    const result = await topics.updateOne(
      { _id: id, topics: entryFor(users[0]) },
      { $pull: { topics: entryFor(users[0]) } }
    );
    counts.removed += result.modifiedCount;
  }
  return counts;
}

/** The report, one line per count. */
function report(c, apply) {
  return [
    apply ? 'Run (--apply)' : 'Dry run: nothing changed (add --apply to write)',
    'Notification pattern (read, acc 1): ' + c.read,
    'Notification pattern (subscribe, acc 4): ' + c.subscribe,
    'Notification documents that let accounts publish (acc 2 or 3): ' +
      c.unsafeAcls,
    'Accounts whose own ACL lets them publish on notification/: ' +
      c.unsafeAccountAcls,
    'Usernames that are not one safe topic level: ' + c.unsafeUsernames,
    'Superuser accounts with an MQTT password, other than the service ' +
      'account: ' +
      c.superusers,
    (apply
      ? 'Duplicate notification pattern documents removed: '
      : 'Duplicate notification pattern documents: ') + c.duplicates,
    'Accounts with a topics document: ' + c.accounts,
    (apply ? 'Notification entry added: ' : 'Notification entry to add: ') +
      c.added,
    'Already had it: ' + c.alreadyHad,
    'Accounts sharing a topics document (left alone): ' + c.shared,
    'Accounts whose topics document is missing: ' + c.missing,
  ].join('\n');
}

function rollbackReport(c, apply) {
  return [
    apply
      ? 'Rollback (--rollback --apply)'
      : 'Rollback dry run: nothing changed (add --apply to roll back)',
    (apply ? 'Retained messages cleared: ' : 'Retained messages to clear: ') +
      c.clears,
    (apply
      ? 'Notification documents deleted: '
      : 'Notification documents to delete: ') + c.patternDocs,
    'Other notification/ documents (left alone): ' + c.otherDocs,
    (apply ? 'Topics entries removed: ' : 'Topics entries to remove: ') +
      c.removed,
  ].join('\n');
}

/**
 * Connects to the broker as the service account and resolves
 * { clear(username), end() }: clear publishes an empty retained message
 * on the account's system/devices topic at QoS 1, at most
 * CLEARS_PER_SECOND a second, and resolves once the broker took it.
 */
async function connectClearer() {
  const mqtt = require('mqtt');
  const { notificationSystemTopic } = topicsModule();
  const port = config.get().MQTT_PORT || '1883';
  const client = mqtt.connect(
    config.get().MQTT_URL || 'mqtt://mosquitto:' + port,
    {
      username: config.get().MQTT_USER,
      password: config.get().MQTT_PASSWORD,
      clientId:
        'NRSmartHome_migrate_' + Math.random().toString(16).slice(2, 10),
      clean: true,
      reconnectPeriod: 0,
      connectTimeout: CLEAR_TIMEOUT_MS,
    }
  );
  await new Promise((resolve, reject) => {
    client.once('connect', resolve);
    client.once('error', reject);
    client.once('close', () =>
      reject(
        new Refused('the broker could not be reached. Nothing was deleted.')
      )
    );
  });
  let nextAt = 0;
  const clear = async (username) => {
    const topic = notificationSystemTopic(username, 'devices');
    if (!topic) return;
    const wait = Math.max(0, nextAt - Date.now());
    nextAt = Math.max(Date.now(), nextAt) + 1000 / CLEARS_PER_SECOND;
    if (wait) await new Promise((r) => setTimeout(r, wait));
    await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () =>
          reject(
            new Refused('the broker did not take a clear. Nothing was deleted.')
          ),
        CLEAR_TIMEOUT_MS
      );
      client.publish(topic, '', { qos: 1, retain: true }, (err) => {
        clearTimeout(timer);
        if (err)
          reject(
            new Refused('the broker refused a clear. Nothing was deleted.')
          );
        else resolve();
      });
    });
  };
  return { clear, end: () => new Promise((r) => client.end(true, {}, r)) };
}

async function main(o) {
  require('dotenv').config({
    path: path.join(__dirname, '..', '.env'),
    quiet: true,
  });
  config.reload();
  if (require('../src/services/preview').enabled())
    throw new Refused(
      'refused in preview mode (PREVIEW_MODE=1): run it in the live app'
    );
  const mongoose = require('mongoose');
  const db = require('../src/loaders/db');
  const serviceUser = config.get().MQTT_USER;
  db.connect();
  let clearer;
  try {
    await mongoose.connection.asPromise();
    if (o.rollback) {
      if (o.apply) clearer = await connectClearer();
      const counts = await rollbackAsync(mongoose.connection.db, {
        apply: o.apply,
        clear: clearer && clearer.clear,
        serviceUser,
      });
      console.log(rollbackReport(counts, o.apply));
    } else {
      const counts = await migrateAsync(mongoose.connection.db, {
        apply: o.apply,
        serviceUser,
      });
      console.log(report(counts, o.apply));
    }
    return 0;
  } finally {
    if (clearer) await clearer.end();
    await mongoose.disconnect();
  }
}

module.exports = { parse, migrateAsync, rollbackAsync, report, rollbackReport };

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
