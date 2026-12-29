'use strict';
///////////////////////////////////////////////////////////////////////////
// State messages from Node-RED: counts, and devices the account lacks
///////////////////////////////////////////////////////////////////////////
// A flow can keep sending state for a device that was deleted from the
// account (or never added). Each such message used to log a warning. Now:
//   - they are counted per account and UTC day (in memory, bounded,
//     cleared when the day changes);
//   - the account's Node-RED gets at most one alert a day, on the alert
//     topic of the device the state was sent for (services/node-red-alerts);
//   - a short negative cache (account and endpoint, negativeTtlMs) lets
//     repeats skip the device lookup. The time is set by a database miss
//     only, never renewed by a cache hit, and an account's entries are
//     cleared when one of its devices is saved (models/devices.js), so a
//     device added or restored is seen at once;
//   - one info line an hour gives the counts of every outcome
//     (services/state.js), with no usernames or payloads.
// The hourly line is written by the first message after the hour, so the
// module needs no timer.
///////////////////////////////////////////////////////////////////////////
const logger = require('../loaders/logger');

const OUTCOMES = [
  'updated',
  'unchanged',
  'invalid',
  'unknownDevice',
  'error',
  // Not read: too many updates waiting (services/state.js)
  'busy',
];
const DEFAULTS = {
  negativeTtlMs: 5 * 60 * 1000,
  // Bounds. Cache: when full, the entry that expires first makes room.
  // Accounts: past the bound new ones are not tracked (counts still add up)
  maxNegative: 10000,
  maxAccounts: 10000,
  summaryIntervalMs: 60 * 60 * 1000,
};

function unknownDeviceAlert(endpointId) {
  return (
    'State received for a device that is not in your account (endpoint ' +
    endpointId +
    '). Add the device to your account, or remove it from the flow. ' +
    'This alert is sent at most once a day.'
  );
}

function dayOf(time) {
  const d = new Date(time);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function emptyCounts() {
  const counts = { skipped: 0 };
  for (const o of OUTCOMES) counts[o] = 0;
  return counts;
}

/**
 * alert(username, endpointId, message): the shared alert publisher.
 * now and log can be replaced for tests.
 */
const instances = new Set();

/** A device of the account was saved (models/devices.js). */
function forgetAccount(username) {
  if (typeof username !== 'string') return;
  for (const instance of instances) instance.forgetAccount(username);
}

function createStateMessages(options) {
  const o = Object.assign({}, DEFAULTS, options);
  const now = o.now || Date.now;
  const log = o.log || ((...args) => logger.log(...args));
  const missing = new Map(); // username + '/' + endpointId -> expires at
  let day = dayOf(now());
  let perAccount = new Map(); // username -> { count, alerted }
  let hour = emptyCounts();
  let hourStart = now();

  const key = (username, endpointId) => username + '/' + String(endpointId);

  function rollDay(time) {
    const today = dayOf(time);
    if (today !== day) {
      day = today;
      perAccount = new Map();
    }
  }

  function summarise(time) {
    if (time - hourStart < o.summaryIntervalMs) return;
    const total = Object.values(hour).reduce((n, c) => n + c, 0);
    if (total > 0) {
      log(
        'info',
        '[MQTT] State messages in the last hour',
        Object.assign({}, hour, {
          accountsWithUnknownDevicesToday: perAccount.size,
        })
      );
    }
    hour = emptyCounts();
    hourStart = time;
  }

  // Cache an entry in constant time. Every entry has the same lifetime
  // and a renewed one moves to the end, so the Map (in insertion order)
  // is also in order of expiry: when full, entries leave from the front,
  // expired ones first, then the oldest live one.
  function admit(k, time) {
    if (o.maxNegative < 1) return;
    missing.delete(k);
    while (missing.size >= o.maxNegative) {
      missing.delete(missing.keys().next().value);
    }
    missing.set(k, time + o.negativeTtlMs);
  }

  // State for a device the account does not have: counted, cached (after
  // a database miss only), and at most one alert a day for the account
  function unknown(username, endpointId, time, skipped) {
    const k = key(username, endpointId);
    if (!skipped) admit(k, time);
    let entry = perAccount.get(username);
    if (!entry && perAccount.size < o.maxAccounts) {
      entry = { count: 0, alerted: false };
      perAccount.set(username, entry);
    }
    if (!entry) return;
    entry.count += 1;
    if (!entry.alerted) {
      entry.alerted = true;
      o.alert(username, endpointId, unknownDeviceAlert(endpointId));
    }
  }

  const instance = {
    /** True while the device is known to be missing: skip the lookup. */
    knownMissing(username, endpointId) {
      const k = key(username, endpointId);
      const until = missing.get(k);
      if (until === undefined) return false;
      if (until > now()) return true;
      missing.delete(k);
      return false;
    },
    /** One state message's outcome; skipped: answered from the cache. */
    record(outcome, username, endpointId, skipped) {
      const time = now();
      rollDay(time);
      summarise(time);
      if (skipped) hour.skipped += 1;
      if (OUTCOMES.includes(outcome)) hour[outcome] += 1;
      if (outcome === 'unknownDevice')
        unknown(username, endpointId, time, skipped);
    },
    /** A device of the account was saved: look its devices up again. */
    forgetAccount(username) {
      const prefix = username + '/';
      for (const k of missing.keys())
        if (k.startsWith(prefix)) missing.delete(k);
    },
    /** This hour's counts so far (for tests). */
    hourCounts() {
      return Object.assign({}, hour);
    },
    /** Unknown-device messages today for the account (for tests). */
    unknownToday(username) {
      rollDay(now());
      const entry = perAccount.get(username);
      return entry ? entry.count : 0;
    },
  };
  instances.add(instance);
  return instance;
}

module.exports = {
  createStateMessages,
  forgetAccount,
  unknownDeviceAlert,
  OUTCOMES,
};
