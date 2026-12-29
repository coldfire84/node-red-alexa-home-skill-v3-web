'use strict';
///////////////////////////////////////////////////////////////////////////
// System notifications to an account's Node-RED (the add-in, a bridge)
///////////////////////////////////////////////////////////////////////////
// notification/<username>/system/devices holds one retained QoS 1 message
// per account, {"schema":1,"type":"devices.changed","revision":n,
// "time":...}: the account's device-list revision (services/
// devices-revision.js), no device data. Add-in 0.5 and later subscribe to
// notification/<username>/#, and fetch the list again when the revision
// is newer than the one they hold (docs/decisions/
// 0003-notification-topic.md). Only the service account publishes here;
// accounts may only read (services/mqtt-topics.js).
//
// One publisher per account topic: every publish and clear for an account
// waits for the one before it (its lane), and a publish reads the
// account's revision from the database when its turn comes, so an older
// revision can never land after a newer one. A publish asked for while
// another waits in the lane shares it.
//
// What publishes (publishAccountAsync):
//   - notify.js, after a device change, with the same per-account debounce
//     as Alexa and Google, and at once after a first verification, so a
//     message left for a name that is used again is replaced before any
//     install can connect;
//   - the sweep (sweep()): at start-up and every reconnect of the web
//     app's MQTT client, every verified account with a revision, those
//     whose stored devicesRevisionPublished is behind first (a broker
//     restored from an old file, or a database restored from a backup, can
//     hold another value); and while connected, about every sweepEveryMs,
//     the accounts that are behind (a publish that failed, or a device
//     write whose process stopped before it was published); a sweep
//     first raises once more the accounts a device write left pending,
//     so they are behind. The ids are
//     read before anything is published, so one sweep publishes an account
//     once. A reconnect during a sweep starts another when it ends. An
//     account a sweep could not publish (its read, its publish, or the
//     record of a failed publish failed) is kept in memory and published
//     again by later sweeps, whatever its stored markers, waiting
//     retryBaseMs, doubled for each failure up to retryMaxMs, until it
//     succeeds.
// clearAsync(), when an account is deleted: an empty retained message, in
// the account's lane, tried clearAttempts times while the deletion waits.
// If it still fails, the deletion carries on and the count is logged; a
// first verification of the name later replaces the message.
// Every publish and clear goes through one rate limiter (ratePerSecond).
//
// Nothing is published on notification/ while NODE_RED_NOTIFICATIONS=0,
// or while start-up found an unsafe or unreadable notification ACL
// (services/broker-acls.js), or for a username that is not one safe topic
// level, or for an account that is unverified, being deleted or gone.
///////////////////////////////////////////////////////////////////////////
const logger = require('../loaders/logger');
const Account = require('../models/account');
const brokerAcls = require('./broker-acls');
const { notificationSystemTopic } = require('./mqtt-topics');
const { revisionOf } = require('./devices-revision');

const options = {
  // NODE_RED_NOTIFICATIONS=0 switches publishing on notification/ off
  enabled: process.env.NODE_RED_NOTIFICATIONS !== '0',
  // Every system publish (change, sweep, clear), at most this many a second
  ratePerSecond: 100,
  // The wait for the broker to acknowledge one publish
  ackTimeoutMs: 10000,
  // Clearing when an account is deleted: tries in all, and the wait before
  // the second (doubled for each try after it)
  clearAttempts: 3,
  clearRetryMs: 500,
  // While connected, the accounts behind are published again every
  // sweepEveryMs plus up to sweepJitterMs
  sweepEveryMs: 10 * 60 * 1000,
  sweepJitterMs: 60 * 1000,
  // Accounts a sweep hands to the rate limiter at once
  sweepBatch: 100,
  // An account a sweep could not publish is tried again by the first sweep
  // after retryBaseMs, doubled for each failure in a row, at most retryMaxMs
  retryBaseMs: 10 * 60 * 1000,
  retryMaxMs: 60 * 60 * 1000,
};

const stats = {
  published: 0,
  failed: 0,
  skipped: 0,
  cleared: 0,
  clearFailed: 0,
  sweeps: 0,
};

let client = null;
let started = false;
// Work in progress (publishes, clears, sweeps), for whenIdle()
const work = new Set();

const sleep = (ms) =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    if (timer.unref) timer.unref();
  });

function track(promise) {
  work.add(promise);
  const done = () => work.delete(promise);
  promise.then(done, done);
  return promise;
}

/** True while the service may publish on notification/ at all. */
function allowed() {
  const state = brokerAcls.notificationState();
  return options.enabled && (state === 'present' || state === 'missing');
}

const connected = () => Boolean(client) && client.connected !== false;

// The rate limiter: each publish takes the next turn, 1/ratePerSecond
// after the one before
let nextAt = 0;
function takeTurn() {
  const now = Date.now();
  const at = Math.max(now, nextAt);
  nextAt = at + 1000 / options.ratePerSecond;
  return at > now ? sleep(at - now) : Promise.resolve();
}

// Publishes a retained QoS 1 message; resolves true once the broker
// acknowledged it, false when not connected, refused or timed out
function send(topic, payload) {
  return new Promise((resolve) => {
    if (!connected()) return resolve(false);
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), options.ackTimeoutMs);
    if (timer.unref) timer.unref();
    try {
      client.publish(topic, payload, { qos: 1, retain: true }, (err) =>
        finish(!err)
      );
    } catch (e) {
      finish(false);
    }
  });
}

// account id -> { tail, waiting, size }: the account's lane. job runs once
// every job queued before it has settled; share: a publish, which joins
// one already waiting instead of queuing another
const lanes = new Map();
const ignore = () => {};
function inLane(id, job, share) {
  const key = String(id);
  let lane = lanes.get(key);
  if (!lane) {
    lane = { tail: Promise.resolve(), waiting: null, size: 0 };
    lanes.set(key, lane);
  }
  if (share && lane.waiting) return lane.waiting;
  lane.size += 1;
  const run = lane.tail.then(() => {
    if (lane.waiting === run) lane.waiting = null;
    return job();
  });
  lane.waiting = share ? run : null;
  lane.tail = run.then(ignore, ignore).then(() => {
    lane.size -= 1;
    if (lane.size === 0 && lanes.get(key) === lane) lanes.delete(key);
  });
  return track(run);
}

function skip() {
  stats.skipped += 1;
  return 'skipped';
}

// The account's current revision, read at its turn, to its topic
async function publishCurrentAsync(id) {
  if (!allowed()) return skip();
  await takeTurn();
  const account = await Account.findOne(
    { _id: id, isVerified: true, 'deleting.at': null },
    { username: 1, devicesRevision: 1 }
  ).lean();
  const topic = account && notificationSystemTopic(account.username, 'devices');
  if (!topic || !allowed()) return skip();
  const revision = revisionOf(account);
  const payload = JSON.stringify({
    schema: 1,
    type: 'devices.changed',
    revision,
    time: new Date().toISOString(),
  });
  if (!(await send(topic, payload))) {
    stats.failed += 1;
    logger.log('verbose', '[Bridge] Device-list revision not published');
    // Behind again, so the periodic sweep tries it (the broker may have
    // lost the message it held)
    try {
      await Account.updateOne(
        { _id: id },
        { $unset: { devicesRevisionPublished: 1 } }
      );
    } catch (e) {
      logger.log('warn', '[Bridge] Failed publish not recorded', {
        error: e.name,
      });
    }
    return 'failed';
  }
  stats.published += 1;
  try {
    await Account.updateOne(
      { _id: id },
      { $max: { devicesRevisionPublished: revision } }
    );
  } catch (e) {
    // Still behind: the next sweep publishes it again
    logger.log('warn', '[Bridge] Published revision not recorded', {
      error: e.name,
    });
  }
  return 'sent';
}

/**
 * Publishes the current revision of the account with this id on its
 * system/devices topic, in the account's lane, and records it as
 * published. Resolves 'sent', 'failed' (not taken by the broker) or
 * 'skipped' (not allowed, not one safe name, or the account is unverified,
 * being deleted or gone); rejects when the account cannot be read.
 */
function publishAccountAsync(id) {
  if (!allowed()) return Promise.resolve(skip());
  return inLane(id, () => publishCurrentAsync(id), true);
}

/**
 * The account ({ _id, username }) is being deleted, and is already marked
 * (account-deletion.js): clears its retained system/devices message, after
 * any publish before it in its lane, trying clearAttempts times. Resolves
 * 'cleared', 'failed' or 'skipped'. Never rejects.
 */
function clearAsync(account) {
  const topic = notificationSystemTopic(account && account.username, 'devices');
  if (!topic || !allowed()) return Promise.resolve('skipped');
  return inLane(
    account._id,
    async () => {
      for (let attempt = 1; ; attempt++) {
        await takeTurn();
        if (await send(topic, '')) {
          stats.cleared += 1;
          return 'cleared';
        }
        if (attempt >= options.clearAttempts) break;
        await sleep(options.clearRetryMs * Math.pow(2, attempt - 1));
      }
      stats.clearFailed += 1;
      logger.log('warn', '[Bridge] Retained notification not cleared', {
        attempts: options.clearAttempts,
        notCleared: stats.clearFailed,
      });
      return 'failed';
    },
    false
  );
}

// account id (text) -> { id, tries, failedAt }: accounts a sweep could not
// publish, tried again by later sweeps until they succeed
const retries = new Map();

function retryDue(entry, now) {
  const wait = Math.min(
    options.retryBaseMs * Math.pow(2, entry.tries - 1),
    options.retryMaxMs
  );
  return now >= entry.failedAt + wait;
}

function noteResult(id, result) {
  const key = String(id);
  if (result !== 'failed') {
    retries.delete(key);
    return;
  }
  const entry = retries.get(key) || { id, tries: 0 };
  entry.tries += 1;
  entry.failedAt = Date.now();
  retries.set(key, entry);
}

// One sweep: the ids first (those behind, then with all the rest, from
// one read of the accounts), then each published once, in batches. Resolves the counts, and whether it
// got to the end (false when the connection went)
async function sweepOnce(all) {
  stats.sweeps += 1;
  const base = {
    isVerified: true,
    'deleting.at': null,
    devicesRevision: { $exists: true },
  };
  const published = { $ifNull: ['$devicesRevisionPublished', -1] };
  const idsWhere = async (expr) =>
    (
      await Account.find(Object.assign({ $expr: expr }, base), { _id: 1 })
        .lean()
    ).map((a) => a._id);
  // A device write that never got its second raise (the process stopped,
  // or the raise failed) left its account pending (services/
  // devices-revision.js): raised once more and the mark cleared, so it is
  // behind and the revision published is newer than any a reader saw
  // before the write
  await Account.updateMany(
    Object.assign({ devicesRevisionPending: true }, base),
    {
      $inc: { devicesRevision: 1 },
      $unset: { devicesRevisionPending: 1 },
    }
  );
  let ids;
  if (all) {
    // One pass over the accounts, those behind put first
    const accounts = await Account.find(base, {
      devicesRevision: 1,
      devicesRevisionPublished: 1,
    }).lean();
    const behind = [];
    const rest = [];
    for (const a of accounts) {
      const at =
        typeof a.devicesRevisionPublished === 'number'
          ? a.devicesRevisionPublished
          : -1;
      (at < a.devicesRevision ? behind : rest).push(a._id);
    }
    ids = behind.concat(rest);
  } else {
    ids = await idsWhere({ $lt: [published, '$devicesRevision'] });
  }
  // Then those a sweep could not publish, whose wait is over
  const now = Date.now();
  const listed = new Set(ids.map(String));
  for (const [key, entry] of retries)
    if (!listed.has(key) && retryDue(entry, now)) ids.push(entry.id);
  const counts = { sent: 0, failed: 0, skipped: 0 };
  for (let i = 0; i < ids.length; i += options.sweepBatch) {
    if (!connected() || !allowed()) return { counts, complete: false };
    const results = await Promise.all(
      ids
        .slice(i, i + options.sweepBatch)
        .map((id) =>
          publishAccountAsync(id)
            .catch(() => 'failed')
            .then((result) => {
              noteResult(id, result);
              return result;
            })
        )
    );
    for (const result of results) counts[result] += 1;
  }
  return { counts, complete: true };
}

// The sweep asked for and not yet run: null, 'behind' or 'all'
let requested = null;
let sweeping = null;
const wider = (a, b) => (a === 'all' || b === 'all' ? 'all' : a || b);

/**
 * Asks for a sweep: 'all' (start-up, reconnect) or 'behind' (the periodic
 * one). One runs at a time; one asked for meanwhile runs when it ends, and
 * one that could not finish is kept for the next. Resolves when no sweep
 * is left to run now.
 */
function sweep(kind = 'all') {
  if (!started || !allowed()) return Promise.resolve();
  requested = wider(requested, kind);
  if (sweeping) return sweeping;
  sweeping = track(
    (async () => {
      try {
        while (requested && connected() && allowed()) {
          const run = requested;
          requested = null;
          let result;
          try {
            result = await sweepOnce(run === 'all');
          } catch (e) {
            logger.log('error', '[Bridge] Sweep of revisions failed', {
              error: e.name,
            });
            result = { complete: false };
          }
          if (result.counts)
            logger.log(
              'info',
              '[Bridge] Device-list revisions published',
              Object.assign(
                { all: run === 'all', retrying: retries.size },
                result.counts
              )
            );
          if (!result.complete) {
            // Kept for the next reconnect or periodic sweep
            requested = wider(requested, run);
            break;
          }
        }
      } finally {
        sweeping = null;
      }
    })()
  );
  return sweeping;
}

// The periodic sweep of the accounts behind
let periodic = null;
function schedulePeriodic() {
  if (periodic) clearTimeout(periodic);
  const wait =
    options.sweepEveryMs + Math.floor(Math.random() * options.sweepJitterMs);
  periodic = setTimeout(() => {
    periodic = null;
    if (connected()) sweep('behind');
    schedulePeriodic();
  }, wait);
  if (periodic.unref) periodic.unref();
}

/** The web app's MQTT client: every reconnect sweeps every account. */
function attach(mqttClient) {
  client = mqttClient;
  client.on('connect', () => {
    if (started) sweep('all');
  });
}

/**
 * Start-up has checked the ACLs (app.js): sweep every account now, and
 * those behind from time to time.
 */
function start() {
  started = true;
  schedulePeriodic();
  if (connected()) sweep('all');
}

/** Resolves once no publish, clear or sweep is left (tests). */
async function whenIdle() {
  while (work.size > 0) await Promise.allSettled([...work]);
}

module.exports = {
  options,
  stats,
  allowed,
  attach,
  start,
  publishAccountAsync,
  clearAsync,
  sweep,
  whenIdle,
};
