///////////////////////////////////////////////////////////////////////////
// Narrow what accounts may do on the broker, or widen it again
///////////////////////////////////////////////////////////////////////////
// The broker (mosquitto-go-auth with its MongoDB backend) grants topics
// through the pattern documents in "acls", with %u replaced by the
// username. Before 0.60 every kind but notification had one document with
// acc 3 (read and write), so an account could publish on its own command/
// and message/ topics (retained too, which add-in 0.4 acts on at every
// reconnect) and read its own state/, response/ and presence/. From 0.60
// the app writes the narrow documents at start-up, beside the old ones
// (src/services/mqtt-topics.js PATTERN_ACLS): command/ and message/ read
// and subscribe (acc 1 and 4); state/, response/ and availability/
// publish only (acc 2). This script removes the acc 3 ones. presence/ had
// an acc 3 document too; it is retired, and scripts/remove-presence-
// topic.js deletes its documents whatever their access value, so this
// script no longer touches it.
// availability/ is new in 0.60 and never had an acc 3 document: its narrow
// document is written like the others, and the way back leaves it.
//
// --apply, in this order, so accounts never lose access on the way:
//   1. the narrow documents are written where missing
//   2. the acc 3 documents of the four patterns are deleted
//   3. it waits for the broker's ACL cache (BROKER_ACL_CACHE_SECONDS, 30
//      by default, plus 5 s), so accounts can no longer publish there
//   4. retained messages are handled, as the service account, at most 50
//      a second: on command/ and message/ they are overwritten with a
//      retained {}, never an empty message, because add-in 0.4 stops when
//      it receives one there. {} matches no device and carries no alert,
//      and add-in 0.5 ignores retained commands. Messages already {} are
//      left. Retained state/ and response/ messages are left as they are:
//      Node-RED may publish a newer one between the scan and a clear, and
//      a clear would erase it. --clear-state clears them too, with an empty
//      retained message, for a coordinated maintenance window only.
// --apply and --rollback --apply take one lock (a document in
// "scriptlocks"), so they never run at the same time: each could otherwise
// delete the documents the other has just written. A run refuses, and
// changes nothing, while another holds it; the lock is given back at the
// end, also on a failure, and a lock older than LOCK_STALE_MS (left by a
// run that died) is taken over, which is logged. Before each change (the
// narrow or wide writes, the delete, each batch of retained clears) a run
// checks, and in the same update renews, that it still holds the lock
// with a lease that has not run out. If not (a run that stalled for longer
// than LOCK_STALE_MS, whose lock another run may have taken), it stops
// there without changing anything more. Dry runs do not take it.
// Before anything is changed it connects to the broker, and refuses when
// it cannot, or when the service account (MQTT_USER) is not a superuser
// (its clears would be dropped).
//
// The way back (--rollback --apply): the acc 3 documents are written
// first, then the narrow ones of the four kinds deleted (not
// notification/ or availability/, which are left as they are: neither had
// an acc 3 document to go back to). Retained messages that were cleared
// stay cleared.
//
// The dry run also counts what narrowing does not change: other documents
// that give accounts wider access, accounts with their own ACL list (go-
// auth reads it before the patterns), usernames that are not one safe
// topic level, and superusers with an MQTT password other than the
// service account (the broker gives them unrestricted access). Retained
// messages are counted by kind from a subscription as the service account
// that only listens for a few seconds; it uses its own client id, so the
// web app stays connected.
//
// Usage, inside the running container (it uses the app's .env, database
// and MQTT settings):
//   node scripts/narrow-broker-acls.js                       dry run
//   node scripts/narrow-broker-acls.js --apply               narrow
//   node scripts/narrow-broker-acls.js --apply --clear-state also clear
//                                                            retained state/
//                                                            and response/
//   node scripts/narrow-broker-acls.js --rollback            dry run of the
//                                                            way back
//   node scripts/narrow-broker-acls.js --rollback --apply    widen again
// Refused in preview mode (PREVIEW_MODE=1). See docs/operations/
// broker-acls-0.60.md.
// Exit status: 0 done; 1 failed or refused; 2 usage error. Output is counts
// only: no usernames, ids or topics. Running it again changes nothing.
'use strict';
const config = require('../src/config/settings');
const path = require('path');
const crypto = require('crypto');
const { parseArgs, errorLine, UsageError } = require('./lib/args');

const USAGE =
  'Usage: node scripts/narrow-broker-acls.js [--rollback] [--apply]';
// Clears, at most this many a second
const CLEARS_PER_SECOND = 50;
// The wait for the broker to take one clear, or to connect
const BROKER_TIMEOUT_MS = 10000;
// How long the scan listens for retained messages after subscribing
const SCAN_MS = 3000;
const SCAN_FILTERS = [
  'command/+/#',
  'message/+/#',
  'state/+/#',
  'response/+/#',
];
// Kinds whose retained messages are overwritten with {}, never cleared
const READ_KINDS = ['command', 'message'];
const NEUTRAL = '{}';
// The lock apply and rollback share; a lock this old is taken over. A run
// renews it as it goes, so a long run keeps it
const LOCK_ID = 'narrow-broker-acls';
const LOCK_STALE_MS = 30 * 60 * 1000;
const LOCK_RENEW_EVERY = 100;
// The age of a lock, in whole minutes, for the takeover line
const minutesSince = (at) =>
  Math.round((Date.now() - new Date(at).getTime()) / 60000);

class Refused extends Error {
  constructor(message) {
    super(message);
    this.operatorMessage = true;
  }
}

/** The checked options, or a UsageError. Reads nothing else. */
function parse(argv) {
  const o = parseArgs(argv, {
    flags: ['--apply', '--rollback', '--clear-state'],
  });
  if (o.rollback && o['clear-state'])
    throw new UsageError('--clear-state does not go with --rollback');
  return o;
}

const topicsModule = () => require('../src/services/mqtt-topics');
// The narrow documents --apply writes: every kind but notification
const narrowAcls = () => {
  const { PATTERN_ACLS, NOTIFICATION_PATTERN } = topicsModule();
  return PATTERN_ACLS.filter((a) => a.topic !== NOTIFICATION_PATTERN);
};
const wideAcls = () => topicsModule().WIDE_PATTERN_ACLS;
// The narrow documents the way back deletes: those of the four kinds that
// had an acc 3 document (not availability)
const rollbackAcls = () => {
  const wide = wideAcls().map((a) => a.topic);
  return narrowAcls().filter((a) => wide.includes(a.topic));
};

/**
 * Takes the lock, or rejects with Refused while another run holds it. A
 * stale lock is taken over and log(line) says so (its age, not its
 * holder). Resolves { assertAsync(), releaseAsync() }: assertAsync renews
 * the lease only while this run still holds the lock and its lease has
 * not run out, and rejects with Refused otherwise; call it before every
 * change.
 */
async function takeLockAsync(db, log = console.log) {
  const locks = db.collection('scriptlocks');
  const holder = crypto.randomBytes(8).toString('hex');
  const now = new Date();
  let taken = false;
  try {
    await locks.insertOne({ _id: LOCK_ID, at: now, holder });
    taken = true;
  } catch (e) {
    if (!e || e.code !== 11000) throw e;
    const stale = await locks.findOneAndUpdate(
      { _id: LOCK_ID, at: { $lt: new Date(now.getTime() - LOCK_STALE_MS) } },
      { $set: { at: now, holder } }
    );
    taken = Boolean(stale);
    if (taken)
      log(
        'Took over a stale lock: the run holding it last renewed it ' +
          minutesSince(stale.at) +
          ' minutes ago. If that run is still going, stop it: it stops by ' +
          'itself before its next change.'
      );
  }
  if (!taken)
    throw new Refused(
      'refused: another --apply or --rollback --apply is running. ' +
        'Nothing was changed.'
    );
  return {
    async assertAsync() {
      const at = new Date();
      const result = await locks.updateOne(
        {
          _id: LOCK_ID,
          holder,
          at: { $gte: new Date(at.getTime() - LOCK_STALE_MS) },
        },
        { $set: { at } }
      );
      if (result.matchedCount !== 1)
        throw new Refused(
          'stopped: this run no longer holds the lock (its lease ran out, ' +
            'and another run may have taken it). Nothing more was changed. ' +
            'Check the counts with a dry run before running again.'
        );
    },
    releaseAsync: () => locks.deleteOne({ _id: LOCK_ID, holder }),
  };
}

/** Runs fn(lock) holding the lock, given back at the end in any case. */
async function withLockAsync(db, fn, log) {
  const lock = await takeLockAsync(db, log);
  try {
    return await fn(lock);
  } finally {
    await lock.releaseAsync();
  }
}

/** Writes each { topic, acc } that is missing; resolves how many it wrote. */
async function upsertAllAsync(acls, docs) {
  let added = 0;
  for (const { topic, acc } of docs) {
    const result = await acls.updateOne(
      { topic, acc },
      { $setOnInsert: { topic, acc } },
      { upsert: true }
    );
    added += result.upsertedCount || 0;
  }
  return added;
}

/** Counts from the accounts, read once. */
async function readAccountsAsync(db, serviceUser) {
  const { isSafeLevel, accountHasWideAcl } = topicsModule();
  const found = {
    unsafe: 0,
    superusers: 0,
    ownAcls: 0,
    ownWide: 0,
    service: false,
  };
  const cursor = db
    .collection('accounts')
    .find(
      {},
      { projection: { username: 1, superuser: 1, password: 1, acls: 1 } }
    );
  for await (const account of cursor) {
    if (!isSafeLevel(account.username)) found.unsafe += 1;
    if (Array.isArray(account.acls) && account.acls.length > 0)
      found.ownAcls += 1;
    if (accountHasWideAcl(account)) found.ownWide += 1;
    if (account.superuser !== true) continue;
    if (account.username === serviceUser) found.service = true;
    else if (typeof account.password === 'string' && account.password !== '')
      found.superusers += 1;
  }
  return found;
}

/**
 * Sorts the retained messages a scan found ([{ topic, payload }]) by kind:
 * { counts: { command, message, state, response, neutral, kept }, todo: [{
 * topic, payload }] }, payload being what replaces each. state/ and
 * response/ are kept (counted, not in todo) unless clearState.
 */
function sortRetained(found, { clearState = false } = {}) {
  const counts = {
    command: 0,
    message: 0,
    state: 0,
    response: 0,
    neutral: 0,
    kept: 0,
  };
  const todo = [];
  for (const { topic, payload } of found) {
    const kind = String(topic).split('/')[0];
    if (!(kind in counts) || kind === 'neutral' || kind === 'kept') continue;
    if (READ_KINDS.includes(kind)) {
      if (String(payload) === NEUTRAL) {
        counts.neutral += 1;
        continue;
      }
      todo.push({ topic, payload: NEUTRAL });
    } else if (clearState) {
      todo.push({ topic, payload: '' });
    } else {
      counts.kept += 1;
    }
    counts[kind] += 1;
  }
  return { counts, todo };
}

/**
 * Narrows (apply) or counts. db: a MongoDB database (the driver's Db);
 * broker: { scanAsync() resolving [{ topic, payload }] retained, and
 * clearAsync(topic, payload) }, or null when it could not be reached
 * (refused with apply); waitAsync(): the wait for the ACL cache;
 * clearState: also clear retained state/ and response/; log: where the
 * takeover of a stale lock is reported; lockCheckEvery: clears per batch
 * (for tests). Resolves the counts; rejects with Refused, before changing
 * anything, while a check fails, and before the next change once this run
 * no longer holds the lock.
 */
async function narrowAsync(
  db,
  {
    apply,
    clearState = false,
    serviceUser,
    broker,
    waitAsync,
    log,
    lockCheckEvery = LOCK_RENEW_EVERY,
  }
) {
  const { isWideAcl, WRITE_ACL } = topicsModule();
  const acls = db.collection('acls');
  const wide = wideAcls();
  const narrow = narrowAcls();
  const found = await readAccountsAsync(db, serviceUser);
  const counts = {
    wideDocs: await acls.countDocuments({ $or: wide }),
    narrowMissing: 0,
    // Judged by topic filter matching (mqtt-topics.js isWideAcl())
    otherWide: (
      await acls.find({ $and: [WRITE_ACL(), { $nor: wide }] }).toArray()
    ).filter((acl) => isWideAcl(acl)).length,
    ownAcls: found.ownAcls,
    ownWide: found.ownWide,
    unsafeUsernames: found.unsafe,
    superusers: found.superusers,
    retained: null,
    narrowAdded: 0,
    wideDeleted: 0,
    cleared: 0,
    overwritten: 0,
  };
  for (const doc of narrow)
    if (!(await acls.findOne(doc))) counts.narrowMissing += 1;
  if (!apply) {
    if (broker) counts.retained = sortRetained(await broker.scanAsync()).counts;
    return counts;
  }
  return withLockAsync(
    db,
    (lock) =>
      applyNarrowAsync(db, counts, found, {
        clearState,
        broker,
        waitAsync,
        lock,
        lockCheckEvery,
      }),
    log
  );
}

// The --apply part of narrowAsync, holding the lock
async function applyNarrowAsync(
  db,
  counts,
  found,
  { clearState, broker, waitAsync, lock, lockCheckEvery }
) {
  const acls = db.collection('acls');
  const wide = wideAcls();
  const narrow = narrowAcls();
  if (!broker)
    throw new Refused(
      'refused: the broker could not be reached. Nothing was changed.'
    );
  if (!found.service)
    throw new Refused(
      'refused: the service account (MQTT_USER) is not a superuser, so the ' +
        'broker would drop its clears. Nothing was changed.'
    );
  await lock.assertAsync();
  counts.narrowAdded = await upsertAllAsync(acls, narrow);
  await lock.assertAsync();
  counts.wideDeleted = (await acls.deleteMany({ $or: wide })).deletedCount;
  await waitAsync();
  const { counts: retained, todo } = sortRetained(await broker.scanAsync(), {
    clearState,
  });
  counts.retained = retained;
  // At most CLEARS_PER_SECOND a second
  let nextAt = 0;
  for (const [i, { topic, payload }] of todo.entries()) {
    if (i % lockCheckEvery === 0) await lock.assertAsync();
    const wait = Math.max(0, nextAt - Date.now());
    if (wait) await new Promise((r) => setTimeout(r, wait));
    nextAt = Date.now() + 1000 / CLEARS_PER_SECOND;
    await broker.clearAsync(topic, payload);
    counts[payload === '' ? 'cleared' : 'overwritten'] += 1;
  }
  return counts;
}

/**
 * The way back. Dry run: counts. apply: writes the acc 3 documents, then
 * deletes the narrow ones of the four kinds (never notification/ or
 * availability/).
 */
async function rollbackAsync(db, { apply, log }) {
  const acls = db.collection('acls');
  const wide = wideAcls();
  const narrow = rollbackAcls();
  const counts = { wideAdded: 0, narrowDeleted: 0 };
  if (!apply) {
    for (const doc of wide)
      if (!(await acls.findOne(doc))) counts.wideAdded += 1;
    counts.narrowDeleted = await acls.countDocuments({ $or: narrow });
    return counts;
  }
  return withLockAsync(
    db,
    async (lock) => {
      await lock.assertAsync();
      counts.wideAdded = await upsertAllAsync(acls, wide);
      await lock.assertAsync();
      counts.narrowDeleted = (
        await acls.deleteMany({ $or: narrow })
      ).deletedCount;
      return counts;
    },
    log
  );
}

/** The report, one line per count. */
function report(c, apply) {
  const lines = [
    apply
      ? 'Run (--apply)'
      : 'Dry run: nothing changed (add --apply to narrow)',
    'Read and write pattern documents (acc 3): ' + c.wideDocs,
    'Narrow pattern documents missing: ' + c.narrowMissing,
    'Other documents that give accounts wider access: ' + c.otherWide,
    'Accounts with their own ACL list: ' + c.ownAcls,
    'Of those, giving wider access (narrowing does not change them): ' +
      c.ownWide,
    'Usernames that are not one safe topic level: ' + c.unsafeUsernames,
    'Superuser accounts with an MQTT password, other than the service ' +
      'account: ' +
      c.superusers,
  ];
  if (!c.retained)
    lines.push(
      'Retained messages: not counted (the broker could not be reached)'
    );
  else
    lines.push(
      ...['command', 'message', 'state', 'response'].map(
        (k) => 'Retained ' + k + '/ messages: ' + c.retained[k]
      ),
      'Retained command/ and message/ messages already {}: ' +
        c.retained.neutral
    );
  if (apply) {
    lines.push(
      'Narrow pattern documents added: ' + c.narrowAdded,
      'Read and write pattern documents deleted: ' + c.wideDeleted,
      'Retained state/ and response/ messages cleared: ' + c.cleared,
      'Retained state/ and response/ messages left as they are: ' +
        c.retained.kept,
      'Retained command/ and message/ messages overwritten with {}: ' +
        c.overwritten
    );
    if (c.ownWide > 0)
      lines.push(
        'Warning: ' +
          c.ownWide +
          ' account(s) keep wider access through their own ACL list. ' +
          'Review accounts.acls by hand.'
      );
    if (c.otherWide > 0)
      lines.push(
        'Warning: ' +
          c.otherWide +
          ' other document(s) in acls still give accounts wider access. ' +
          'Review them by hand.'
      );
    if (c.superusers > 0)
      lines.push(
        'Warning: ' +
          c.superusers +
          ' superuser account(s) other than the service account have an ' +
          'MQTT password: the broker gives them unrestricted access.'
      );
  }
  return lines.join('\n');
}

function rollbackReport(c, apply) {
  return [
    apply
      ? 'Rollback (--rollback --apply)'
      : 'Rollback dry run: nothing changed (add --apply to roll back)',
    (apply
      ? 'Read and write pattern documents added: '
      : 'Read and write pattern documents to add: ') + c.wideAdded,
    (apply
      ? 'Narrow pattern documents deleted: '
      : 'Narrow pattern documents to delete: ') + c.narrowDeleted,
  ].join('\n');
}

/**
 * Connects to the broker as the service account, with a client id of its
 * own, and resolves { scanAsync, clearAsync, end }, or null when the
 * broker cannot be reached.
 */
async function connectBroker() {
  const mqtt = require('mqtt');
  const port = config.get().MQTT_PORT || '1883';
  const client = mqtt.connect(
    config.get().MQTT_URL || 'mqtt://mosquitto:' + port,
    {
      username: config.get().MQTT_USER,
      password: config.get().MQTT_PASSWORD,
      clientId: 'NRSmartHome_narrow_' + crypto.randomBytes(4).toString('hex'),
      clean: true,
      reconnectPeriod: 0,
      connectTimeout: BROKER_TIMEOUT_MS,
    }
  );
  const connected = await new Promise((resolve) => {
    client.once('connect', () => resolve(true));
    client.once('error', () => resolve(false));
    client.once('close', () => resolve(false));
  });
  if (!connected) {
    client.end(true);
    return null;
  }
  async function scanAsync() {
    const found = new Map();
    const onMessage = (topic, payload, packet) => {
      if (packet && packet.retain) found.set(topic, payload);
    };
    client.on('message', onMessage);
    try {
      await new Promise((resolve, reject) =>
        client.subscribe(SCAN_FILTERS, { qos: 0 }, (err, granted) => {
          if (err || granted.some((g) => g.qos === 128))
            reject(new Refused('the broker refused the scan.'));
          else resolve();
        })
      );
      await new Promise((r) => setTimeout(r, SCAN_MS));
      await new Promise((r) => client.unsubscribe(SCAN_FILTERS, () => r()));
    } finally {
      client.removeListener('message', onMessage);
    }
    return [...found.entries()].map(([topic, payload]) => ({ topic, payload }));
  }
  async function clearAsync(topic, payload) {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () =>
          reject(
            new Refused(
              'the broker did not take a clear. The access change is done; ' +
                'run --apply again to handle the rest.'
            )
          ),
        BROKER_TIMEOUT_MS
      );
      client.publish(topic, payload, { qos: 1, retain: true }, (err) => {
        clearTimeout(timer);
        if (err)
          reject(
            new Refused(
              'the broker refused a clear. The access change is done; run ' +
                '--apply again to handle the rest.'
            )
          );
        else resolve();
      });
    });
  }
  return {
    scanAsync,
    clearAsync,
    end: () => new Promise((r) => client.end(true, {}, r)),
  };
}

/** The wait for the broker's ACL cache, in ms. */
function cacheWaitMs() {
  const seconds = Number(config.get().BROKER_ACL_CACHE_SECONDS);
  return (
    (Number.isFinite(seconds) && seconds >= 0 ? seconds : 30) * 1000 + 5000
  );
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
  db.connect();
  let broker = null;
  try {
    await mongoose.connection.asPromise();
    if (o.rollback) {
      const counts = await rollbackAsync(mongoose.connection.db, {
        apply: o.apply,
      });
      console.log(rollbackReport(counts, o.apply));
      return 0;
    }
    broker = await connectBroker();
    const waitMs = cacheWaitMs();
    const counts = await narrowAsync(mongoose.connection.db, {
      apply: o.apply,
      clearState: o['clear-state'],
      serviceUser: config.get().MQTT_USER,
      broker,
      waitAsync: () => {
        console.log(
          'Waiting ' + waitMs / 1000 + " s for the broker's ACL cache"
        );
        return new Promise((r) => setTimeout(r, waitMs));
      },
    });
    console.log(report(counts, o.apply));
    return 0;
  } finally {
    if (broker) await broker.end();
    await mongoose.disconnect();
  }
}

module.exports = {
  parse,
  narrowAsync,
  rollbackAsync,
  sortRetained,
  report,
  rollbackReport,
};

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
