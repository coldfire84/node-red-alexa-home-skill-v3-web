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
// What publishes:
//   - notify.js, after a device change, with the same per-account debounce
//     as Alexa and Google, and at once after a first verification, so a
//     message left for a name that is used again is replaced before any
//     install can connect;
//   - start() at start-up and every reconnect of the web app's MQTT
//     client: every verified account with a revision, those whose stored
//     devicesRevisionPublished is behind first, whether or not they look
//     behind (a broker restored from an old file, or a database restored
//     from a backup, can hold another value);
//   - clearAsync() when an account is deleted: an empty retained message,
//     tried again in the background until it works, the name is in use
//     again, or clearAttempts is reached.
// Every one of these goes through one rate limiter (ratePerSecond).
//
// Nothing is published on notification/ while NODE_RED_NOTIFICATIONS=0,
// or while start-up found an unsafe or unreadable notification ACL
// (services/broker-acls.js), or for a username that is not one safe topic
// level. A name whose account is being deleted is blocked from then on,
// so a publish already on its way cannot land after the clear; a first
// verification of the name lifts it.
///////////////////////////////////////////////////////////////////////////
const logger = require('../loaders/logger');
const Account = require('../models/account');
const brokerAcls = require('./broker-acls');
const { notificationSystemTopic } = require('./mqtt-topics');
const { revisionOf } = require('./devices-revision');

const options = {
  // NODE_RED_NOTIFICATIONS=0 switches publishing on notification/ off
  enabled: process.env.NODE_RED_NOTIFICATIONS !== '0',
  // Every system publish (change, republish, clear), at most this many a
  // second
  ratePerSecond: 100,
  // The wait for the broker to acknowledge one publish
  ackTimeoutMs: 10000,
  // Clears that fail: tries in all, and the wait before the second
  // (doubled for each try after it)
  clearAttempts: 6,
  clearRetryMs: 1000,
};

const stats = {
  published: 0,
  failed: 0,
  skipped: 0,
  cleared: 0,
  clearFailed: 0,
  republishRuns: 0,
};

let client = null;
let started = false;
// Usernames whose account is being or was deleted
const blocked = new Set();
// Background work (republish runs, clear retries), for whenIdle()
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

/**
 * Publishes account's revision ({ _id, username, devicesRevision }) on its
 * system/devices topic and records it as published. Resolves 'sent',
 * 'failed' (not taken by the broker) or 'skipped' (not allowed, blocked or
 * not a safe name).
 */
async function publishDevicesAsync(account) {
  const username = account && account.username;
  const topic = notificationSystemTopic(username, 'devices');
  const mayPublish = () => topic && allowed() && !blocked.has(username);
  if (!mayPublish()) {
    stats.skipped += 1;
    return 'skipped';
  }
  const revision = revisionOf(account);
  await takeTurn();
  // Checked again just before the publish: a deletion may have started
  if (!mayPublish()) {
    stats.skipped += 1;
    return 'skipped';
  }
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
  try {
    await Account.updateOne(
      { _id: account._id },
      { $max: { devicesRevisionPublished: revision } }
    );
  } catch (e) {
    // Published again at the next reconnect or start-up
    logger.log('warn', '[Bridge] Published revision not recorded', {
      error: e.name,
    });
  }
  return 'sent';
}

async function clearOnce(topic) {
  await takeTurn();
  const ok = await send(topic, '');
  stats[ok ? 'cleared' : 'clearFailed'] += 1;
  return ok;
}

async function retryClear(username, topic) {
  for (let attempt = 2; attempt <= options.clearAttempts; attempt++) {
    await sleep(options.clearRetryMs * Math.pow(2, attempt - 2));
    let inUse;
    try {
      inUse = await Account.exists({ username });
    } catch (e) {
      inUse = null;
    }
    // The name is used again: its own messages replace the old one
    if (inUse) return;
    if (!allowed()) return;
    if (await clearOnce(topic)) return;
  }
  logger.log('error', '[Bridge] Gave up clearing a retained notification', {
    attempts: options.clearAttempts,
  });
}

/**
 * The account with this username is being deleted: blocks the name and
 * clears its retained system/devices message. Resolves 'cleared',
 * 'retrying' (the first try failed; tried again in the background) or
 * 'skipped'. Never rejects.
 */
async function clearAsync(username) {
  blocked.add(username);
  const topic = notificationSystemTopic(username, 'devices');
  if (!topic || !allowed()) return 'skipped';
  if (await clearOnce(topic)) return 'cleared';
  track(retryClear(username, topic));
  return 'retrying';
}

/** Blocks the name from now on (its account is being deleted). */
const block = (username) => blocked.add(username);
/** A first verification of the name: it may be published again. */
const unblock = (username) => blocked.delete(username);

// Every verified account with a revision, those behind first, one run at a
// time; a reconnect during a run starts another when it ends
let republishing = null;
let again = false;
async function republishRun() {
  stats.republishRuns += 1;
  const base = {
    isVerified: true,
    'deleting.at': null,
    devicesRevision: { $exists: true },
  };
  const published = { $ifNull: ['$devicesRevisionPublished', -1] };
  const counts = { sent: 0, failed: 0, skipped: 0 };
  for (const expr of [
    { $lt: [published, '$devicesRevision'] },
    { $gte: [published, '$devicesRevision'] },
  ]) {
    const cursor = Account.find(Object.assign({ $expr: expr }, base), {
      username: 1,
      devicesRevision: 1,
    })
      .lean()
      .cursor();
    for await (const account of cursor) {
      // Disconnected: the next connect starts again
      if (!connected() || !allowed()) {
        await cursor.close();
        return counts;
      }
      counts[await publishDevicesAsync(account)] += 1;
    }
  }
  return counts;
}

function republish() {
  if (!started || !allowed()) return Promise.resolve();
  if (republishing) {
    again = true;
    return republishing;
  }
  republishing = track(
    (async () => {
      try {
        do {
          again = false;
          const counts = await republishRun();
          logger.log(
            'info',
            '[Bridge] Device-list revisions published',
            counts
          );
        } while (again && connected());
      } catch (e) {
        logger.log('error', '[Bridge] Republishing revisions failed', {
          error: e.name,
        });
      } finally {
        republishing = null;
      }
    })()
  );
  return republishing;
}

/** The web app's MQTT client: every reconnect publishes again. */
function attach(mqttClient) {
  client = mqttClient;
  client.on('connect', () => {
    if (started) republish();
  });
}

/** Start-up has checked the ACLs (app.js): publish what is there. */
function start() {
  started = true;
  if (connected()) republish();
}

/** Resolves once no republish run or clear retry is left (tests). */
async function whenIdle() {
  while (work.size > 0) await Promise.all([...work]);
}

module.exports = {
  options,
  stats,
  allowed,
  attach,
  start,
  publishDevicesAsync,
  clearAsync,
  block,
  unblock,
  republish,
  whenIdle,
};
