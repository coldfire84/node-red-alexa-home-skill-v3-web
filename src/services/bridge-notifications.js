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
// another waits in the lane shares it; one asked for while another is in
// flight runs after it, so a revision raised meanwhile is sent too.
//
// What publishes (publishAccountAsync):
//   - notify.js, after a device change, with the same per-account debounce
//     as Alexa and Google, and at once after a first verification, so a
//     message left for a name that is used again is replaced before any
//     install can connect;
//   - republishAll(): at start-up and every time the web app's MQTT client
//     (re)connects, the current revision of every verified account that
//     has one, read with one streamed cursor and at most republishInFlight
//     at a time. The broker keeps retained messages in memory only, so a
//     broker restart loses them; this puts them back. A reconnect during a
//     republish starts another when it ends.
// A publish the broker did not take, or whose account could not be read,
// is kept in memory and tried again while connected, after retryBaseMs,
// doubled for each failure in a row up to retryMaxMs, until it succeeds.
// One due while disconnected is dropped: the reconnect republishes every
// account. There is no periodic sweep and nothing is stored about what was
// published.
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
  // Every system publish (change, republish, clear), at most this many a second
  ratePerSecond: 100,
  // The wait for the broker to acknowledge one publish
  ackTimeoutMs: 10000,
  // Clearing when an account is deleted: tries in all, and the wait before
  // the second (doubled for each try after it)
  clearAttempts: 3,
  clearRetryMs: 500,
  // A republish of every account hands at most this many to the lanes at once
  republishInFlight: 100,
  // A failed publish is tried again after retryBaseMs, doubled for each
  // failure in a row, at most retryMaxMs, while connected
  retryBaseMs: 5 * 1000,
  retryMaxMs: 5 * 60 * 1000,
};

const stats = {
  published: 0,
  failed: 0,
  skipped: 0,
  cleared: 0,
  clearFailed: 0,
  republishes: 0,
};

let client = null;
let started = false;
// Work in progress (publishes, clears, republishes), for whenIdle()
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
    return 'failed';
  }
  stats.published += 1;
  return 'sent';
}

// account id (text) -> { id, tries, timer }: accounts whose last publish
// failed, tried again while connected until one succeeds. timer is set
// while a back-off is waiting and cleared when it ends
const retries = new Map();

// A retry whose back-off ended: queued in the account's lane, and checked
// again when its turn comes. A publish before it in the lane may have
// succeeded (the entry is gone) or failed and set a later back-off (the
// entry has a timer again); either way this retry has nothing to do
function retryAsync(key, entry) {
  return inLane(
    entry.id,
    async () => {
      if (retries.get(key) !== entry || entry.timer) return 'skipped';
      // Disconnected: the reconnect republishes every account
      if (!connected() || !allowed()) {
        retries.delete(key);
        return 'skipped';
      }
      let result = 'failed';
      try {
        result = await publishCurrentAsync(entry.id);
        return result;
      } finally {
        noteResult(entry.id, result);
      }
    },
    false
  );
}

function noteResult(id, result) {
  const key = String(id);
  const entry = retries.get(key);
  if (result !== 'failed') {
    if (entry) {
      clearTimeout(entry.timer);
      retries.delete(key);
    }
    return;
  }
  const next = entry || { id, tries: 0, timer: null };
  next.tries += 1;
  clearTimeout(next.timer);
  const wait = Math.min(
    options.retryBaseMs * Math.pow(2, next.tries - 1),
    options.retryMaxMs
  );
  next.timer = setTimeout(() => {
    next.timer = null;
    if (retries.get(key) !== next) return;
    // Disconnected: the reconnect republishes every account
    if (!connected() || !allowed()) {
      retries.delete(key);
      return;
    }
    // A publish already waiting in the lane covers this one
    const lane = lanes.get(key);
    if (lane && lane.waiting) return;
    retryAsync(key, next).catch(ignore);
  }, wait);
  if (next.timer.unref) next.timer.unref();
  retries.set(key, next);
}

/**
 * Publishes the current revision of the account with this id on its
 * system/devices topic, in the account's lane; a failure is tried again
 * later while connected. Resolves 'sent', 'failed' (not taken by the broker) or
 * 'skipped' (not allowed, not one safe name, or the account is unverified,
 * being deleted or gone); rejects when the account cannot be read.
 */
function publishAccountAsync(id) {
  if (!allowed()) return Promise.resolve(skip());
  return inLane(
    id,
    async () => {
      let result = 'failed';
      try {
        result = await publishCurrentAsync(id);
        return result;
      } finally {
        noteResult(id, result);
      }
    },
    true
  );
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

// One republish: every verified account with a revision, read with one
// streamed cursor, at most republishInFlight in the lanes at once. Resolves
// the counts, and whether it got to the end (false when the connection
// went or the read failed)
async function republishOnce() {
  stats.republishes += 1;
  const counts = { sent: 0, failed: 0, skipped: 0 };
  const inFlight = new Set();
  let complete = true;
  let cursor = null;
  try {
    cursor = Account.find(
      {
        isVerified: true,
        'deleting.at': null,
        devicesRevision: { $exists: true },
      },
      { _id: 1 }
    )
      .lean()
      .cursor({ batchSize: options.republishInFlight });
    for await (const account of cursor) {
      if (!connected() || !allowed()) {
        complete = false;
        break;
      }
      const publish = publishAccountAsync(account._id)
        .catch(() => 'failed')
        .then((result) => {
          counts[result] += 1;
          inFlight.delete(publish);
        });
      inFlight.add(publish);
      if (inFlight.size >= options.republishInFlight)
        await Promise.race(inFlight);
    }
  } catch (e) {
    logger.log('error', '[Bridge] Accounts not read for a republish', {
      error: e.name,
    });
    complete = false;
  } finally {
    // Closed here whether the read ended, stopped early or failed; the
    // publishes already handed to the lanes are waited for either way
    try {
      if (cursor) await cursor.close();
    } catch (e) {
      logger.log('warn', '[Bridge] Account cursor not closed', {
        error: e.name,
      });
    }
    await Promise.all(inFlight);
  }
  return { counts, complete };
}

let republishing = null;
let again = false;
// A republish whose read failed is tried again while connected
let readRetry = null;
let readFailures = 0;

// The republishes asked for, one after another, until none is asked for
// again. Runs only after republishAll() has stored its promise, so the
// finally below always clears the pass it belongs to
async function republishLoop() {
  try {
    do {
      again = false;
      if (!connected() || !allowed()) break;
      const { counts, complete } = await republishOnce();
      logger.log(
        'info',
        '[Bridge] Device-list revisions republished',
        Object.assign({ complete, retrying: retries.size }, counts)
      );
      if (complete) {
        // Every account went out: an earlier pass's retry has nothing to do
        readFailures = 0;
        clearTimeout(readRetry);
        readRetry = null;
      } else if (connected() && !again) scheduleReadRetry();
    } while (again);
  } catch (e) {
    logger.log('error', '[Bridge] Republish failed', { error: e.name });
    if (connected()) scheduleReadRetry();
  } finally {
    republishing = null;
    again = false;
  }
}

/**
 * Publishes the current revision of every verified account that has one.
 * One runs at a time; one asked for meanwhile runs when it ends. Resolves
 * when no republish is left to run now. Does nothing while disconnected:
 * the next connect asks again.
 */
function republishAll() {
  if (!started || !allowed() || !connected()) return Promise.resolve();
  if (republishing) {
    again = true;
    return republishing;
  }
  again = false;
  republishing = track(Promise.resolve().then(republishLoop));
  return republishing;
}

function scheduleReadRetry() {
  if (readRetry) return;
  readFailures += 1;
  const wait = Math.min(
    options.retryBaseMs * Math.pow(2, readFailures - 1),
    options.retryMaxMs
  );
  readRetry = setTimeout(() => {
    readRetry = null;
    if (connected()) republishAll();
  }, wait);
  if (readRetry.unref) readRetry.unref();
}

/** The web app's MQTT client: every (re)connect republishes every account. */
function attach(mqttClient) {
  client = mqttClient;
  client.on('connect', () => {
    if (started) republishAll();
  });
}

/** Start-up has checked the ACLs (app.js): republish every account now. */
function start() {
  started = true;
  if (connected()) republishAll();
}

/** The number of accounts waiting to be published again (tests, logs). */
const retrying = () => retries.size;

/** Resolves once no publish, clear or republish is left (tests). */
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
  republishAll,
  retrying,
  whenIdle,
};
