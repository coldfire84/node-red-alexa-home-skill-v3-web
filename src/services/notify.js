'use strict';
///////////////////////////////////////////////////////////////////////////
// Tells Alexa and Google when an account's devices change.
//
// Routes call changed() or deleted() after the database write. Changes are
// collected per account for a short time (debounce, 3 s by default; at
// most 15 s after the first) and then sent:
// - Alexa: DeleteReport for deleted endpoints, then AddOrUpdateReport for
//   added or changed ones (alexa-discovery.js), when Amazon is active.
// - Google: one Request Sync (homegraph.js), when Google is active.
// Each platform has at most one send in flight per account; changes that
// arrive meanwhile wait for the next send. Payloads are built from the
// database when they are sent, so a send always carries the current
// devices and sending again is harmless.
//
// When the database cannot be read (the account or its devices), the
// changes are kept and the send is tried again after 1, 2, 4 and 8 s; after
// the fifth failure they are dropped with an error in the log. Changes
// Alexa or Google refuse are not retried here (the gateway and Home Graph
// clients retry what can be retried).
//
// Pending changes are kept in memory only. On a graceful shutdown
// (SIGTERM, SIGINT) app.js sends what is pending, for at most a few
// seconds; a crash, or a send still failing when that time is up, loses
// them. What is lost is reconciled only by the next full device list:
// Google asks for one (SYNC) itself from time to time, and Alexa when the
// person asks it to discover devices. Until then Alexa keeps a device
// deleted meanwhile, and Google may keep it until its next SYNC.
//
// A Request Sync that Google accepts after the account owner changed
// devices counts as the account being seen by Google (last-seen.js); one
// that only follows an administrator's change does not.
///////////////////////////////////////////////////////////////////////////
const logger = require('../loaders/logger');
const Account = require('../models/account');
const Devices = require('../models/devices');
const { userRef } = require('./platform-http');
const alexaDiscovery = require('./alexa-discovery');
const alexaInventory = require('./alexa-inventory');
const homegraph = require('./homegraph');
const lastSeen = require('./last-seen');
const usage = require('./usage');

// A whole number of milliseconds from the environment, 0 included
function debounceFromEnv(value, fallback) {
  if (value === undefined || String(value).trim() === '') return fallback;
  const ms = Number(value);
  return Number.isInteger(ms) && ms >= 0 ? ms : fallback;
}

const options = {
  // 0 sends at once (after the current request); unset or invalid: 3 s
  debounceMs: debounceFromEnv(process.env.NOTIFY_DEBOUNCE_MS, 3000),
  maxWaitMs: 15000,
  // Database errors: tries in all, and the wait before the first retry
  // (doubled for each retry after it)
  retryAttempts: 5,
  retryBaseMs: 1000,
};

const newCounts = () => ({ sent: 0, failed: 0, skipped: 0 });
const stats = {
  changes: 0,
  coalesced: 0,
  retried: 0,
  abandoned: 0,
  alexa: newCounts(),
  google: newCounts(),
};

// account id -> { id, timer, firstAt, alexa: {...}, google: {...} }
const accounts = new Map();
// Owner lookups for deletes by the superuser, not yet settled
const lookups = new Set();
// True while app.js sends what is pending before the process ends
let draining = false;

/** Raised when the database could not be read: the send is tried again. */
class DatabaseError extends Error {}
// The result of a database read, or a DatabaseError
const read = (query) =>
  Promise.resolve(query).catch((e) => {
    throw new DatabaseError(e.message);
  });
/** The wait before retry number attempt (1, 2, ...). */
const retryDelay = (attempt) =>
  draining ? 0 : options.retryBaseMs * Math.pow(2, attempt - 1);

function entryFor(id) {
  const key = String(id);
  let entry = accounts.get(key);
  if (!entry) {
    entry = {
      id,
      timer: null,
      firstAt: 0,
      alexa: {
        changed: new Set(),
        deleted: new Set(),
        inflight: null,
        failures: 0,
      },
      google: { pending: false, byOwner: false, inflight: null, failures: 0 },
    };
    accounts.set(key, entry);
  }
  return entry;
}

const alexaPending = (p) => p.changed.size > 0 || p.deleted.size > 0;

function schedule(entry, delayMs) {
  const now = Date.now();
  if (entry.timer) {
    // Keep waiting while changes arrive, but not beyond maxWaitMs
    if (now - entry.firstAt >= options.maxWaitMs) return;
    clearTimeout(entry.timer);
  } else {
    entry.firstAt = now;
  }
  const wait = draining
    ? 0
    : delayMs !== undefined
    ? delayMs
    : Math.max(
        0,
        Math.min(options.debounceMs, entry.firstAt + options.maxWaitMs - now)
      );
  entry.timer = setTimeout(() => flush(entry), wait);
  if (entry.timer.unref) entry.timer.unref();
}

function record(user, endpointIds, isDelete, opts) {
  if (!user || user._id === undefined) return;
  const entry = entryFor(user._id);
  const ids = (Array.isArray(endpointIds) ? endpointIds : [endpointIds])
    .filter((id) => id !== undefined && id !== null)
    .map(Number);
  stats.changes += 1;
  if (entry.timer || alexaPending(entry.alexa) || entry.google.pending) {
    stats.coalesced += 1;
  }
  for (const id of ids) {
    if (isDelete) {
      entry.alexa.deleted.add(id);
      entry.alexa.changed.delete(id);
    } else if (!entry.alexa.deleted.has(id)) {
      entry.alexa.changed.add(id);
    }
  }
  entry.google.pending = true;
  if (!opts || opts.byOwner !== false) entry.google.byOwner = true;
  schedule(entry);
}

/**
 * Devices were added or changed (endpointIds: one or a list). opts.byOwner:
 * false when someone other than the account owner made the change.
 */
const changed = (user, endpointIds, opts) =>
  record(user, endpointIds, false, opts);
/** Devices were deleted; pass the endpointIds read before the delete. */
const deleted = (user, endpointIds, opts) =>
  record(user, endpointIds, true, opts);

function flush(entry) {
  entry.timer = null;
  if (!entry.alexa.inflight && alexaPending(entry.alexa)) {
    const work = { changed: entry.alexa.changed, deleted: entry.alexa.deleted };
    entry.alexa.changed = new Set();
    entry.alexa.deleted = new Set();
    entry.alexa.inflight = run(
      entry,
      'alexa',
      () => sendAlexa(entry.id, work),
      () => keepAlexa(entry, work),
      { changed: work.changed.size, deleted: work.deleted.size }
    );
  }
  if (!entry.google.inflight && entry.google.pending) {
    const byOwner = entry.google.byOwner;
    entry.google.pending = false;
    entry.google.byOwner = false;
    entry.google.inflight = run(
      entry,
      'google',
      () => sendGoogle(entry.id, byOwner),
      () => {
        entry.google.pending = true;
        if (byOwner) entry.google.byOwner = true;
      },
      { requestSync: 1 }
    );
  }
}

// Puts a failed Alexa send's changes back with those recorded since
function keepAlexa(entry, work) {
  for (const id of work.deleted) {
    entry.alexa.deleted.add(id);
    entry.alexa.changed.delete(id);
  }
  for (const id of work.changed) {
    if (!entry.alexa.deleted.has(id)) entry.alexa.changed.add(id);
  }
}

// send: does the work; keep: puts its changes back to be tried again;
// size: what the work holds, for the log when it is given up
function run(entry, platform, send, keep, size) {
  return Promise.resolve()
    .then(send)
    .then((outcome) => {
      entry[platform].failures = 0;
      stats[platform][outcome] += 1;
      usage.notification(platform, outcome);
    })
    .catch((e) => {
      if (e instanceof DatabaseError) {
        const failures = (entry[platform].failures += 1);
        if (failures < options.retryAttempts) {
          stats.retried += 1;
          keep();
          if (entry.timer) clearTimeout(entry.timer);
          entry.timer = null;
          schedule(entry, retryDelay(failures));
          logger.log('warn', '[Notify] Database error, will try again', {
            user: userRef(entry.id),
            platform,
            attempt: failures,
            error: e.message,
          });
          return;
        }
        entry[platform].failures = 0;
        stats.abandoned += 1;
        stats[platform].failed += 1;
        usage.notification(platform, 'failed');
        logger.log('error', '[Notify] Gave up after database errors', {
          user: userRef(entry.id),
          platform,
          attempts: failures,
          // Not sent: reconciled by the next full device list only
          lost: size,
          error: e.message,
        });
        return;
      }
      entry[platform].failures = 0;
      stats[platform].failed += 1;
      usage.notification(platform, 'failed');
      logger.log('error', '[Notify] Send failed', {
        user: userRef(entry.id),
        platform,
        error: e.message,
      });
    })
    .finally(() => {
      entry[platform].inflight = null;
      const more = alexaPending(entry.alexa) || entry.google.pending;
      if (more && !entry.timer) schedule(entry);
      if (
        !more &&
        !entry.timer &&
        !entry.alexa.inflight &&
        !entry.google.inflight
      ) {
        accounts.delete(String(entry.id));
      }
    });
}

async function sendAlexa(id, work) {
  const account = await read(
    Account.findById(id, {
      username: 1,
      country: 1,
      activeServices: 1,
    })
  );
  if (!account || !(account.activeServices || []).includes('Amazon')) {
    return 'skipped';
  }
  const deletedIds = [...work.deleted];
  const changedIds = [...work.changed].filter((e) => !work.deleted.has(e));
  // Only devices in the account's Alexa inventory (alexa-inventory.js),
  // and those a delete moved into it. Devices deleted meanwhile are left
  // out; their delete is queued.
  const devices = alexaInventory.notifySelection(
    await read(
      Devices.find({ username: account.username }).sort({ endpointId: 1 })
    ),
    { changed: changedIds, deleted: deletedIds }
  );
  if (devices.length === 0 && deletedIds.length === 0) return 'skipped';
  const result = await alexaDiscovery.sendDiscoveryReportsAsync(account, {
    devices,
    deleted: deletedIds,
  });
  logger.log(
    result.ok ? 'verbose' : 'warn',
    '[Notify] Alexa discovery events',
    {
      user: userRef(id),
      changed: devices.length,
      deleted: deletedIds.length,
      outcome: result.ok
        ? 'accepted'
        : result.results.map((r) => r.outcome).join(','),
    }
  );
  return result.ok ? 'sent' : 'failed';
}

async function sendGoogle(id, byOwner) {
  const account = await read(
    Account.findById(id, {
      username: 1,
      activeServices: 1,
    })
  );
  if (
    !account ||
    !(account.activeServices || []).includes('Google') ||
    !homegraph.isConfigured()
  ) {
    return 'skipped';
  }
  const result = await homegraph.requestSyncAsync(account);
  if (result.ok && byOwner) lastSeen.touch(account, 'google');
  return result.ok ? 'sent' : 'failed';
}

/**
 * Devices of the account with this username were deleted (by the
 * superuser, who is not the owner). The owner is looked up, with retries
 * as for a send, and the deletes are recorded for them. Resolves to
 * 'recorded', 'noOwner' (no such account: nothing to tell) or 'failed'
 * (the lookup kept failing; logged as an error).
 */
function deletedForOwner(username, endpointIds) {
  const lookup = (async () => {
    for (let attempt = 1; ; attempt++) {
      try {
        const owner = await Account.findOne({ username }, { _id: 1 });
        if (!owner) {
          logger.log('verbose', '[Notify] Deleted device has no owner');
          return 'noOwner';
        }
        deleted(owner, endpointIds, { byOwner: false });
        return 'recorded';
      } catch (e) {
        if (attempt >= options.retryAttempts) {
          stats.abandoned += 1;
          logger.log('error', '[Notify] Gave up looking up a device owner', {
            attempts: attempt,
            deleted: [].concat(endpointIds).length,
            error: e.message,
          });
          return 'failed';
        }
        stats.retried += 1;
        await new Promise((resolve) => {
          const timer = setTimeout(resolve, retryDelay(attempt));
          if (timer.unref) timer.unref();
        });
      }
    }
  })();
  lookups.add(lookup);
  lookup.finally(() => lookups.delete(lookup));
  return lookup;
}

/** Resolves once nothing is waiting or in flight (for tests and shutdown). */
async function whenIdle() {
  for (;;) {
    const busy = [...accounts.values()].filter(
      (e) => e.timer || e.alexa.inflight || e.google.inflight
    );
    if (busy.length === 0 && lookups.size === 0) return;
    await Promise.all(
      busy
        .map(
          (e) =>
            e.alexa.inflight ||
            e.google.inflight ||
            new Promise((r) => setTimeout(r, 5))
        )
        .concat([...lookups])
    );
  }
}

/**
 * Sends everything pending now, without waiting for the debounce, and
 * retries database errors at once (on shutdown: app.js bounds the time).
 * Resolves once nothing is waiting or in flight.
 */
async function drainAsync() {
  draining = true;
  try {
    for (const entry of accounts.values()) {
      if (entry.timer) {
        clearTimeout(entry.timer);
        flush(entry);
      }
    }
    await whenIdle();
  } finally {
    draining = false;
  }
}

// One line an hour with the counters
const SUMMARY_INTERVAL_MS = 60 * 60 * 1000;
const summary = setInterval(() => {
  logger.log('info', '[Notify] Counters', {
    notify: stats,
    alexaGateway: require('./alexa-gateway').stats,
    homeGraph: homegraph.stats,
  });
}, SUMMARY_INTERVAL_MS);
if (summary.unref) summary.unref();

module.exports = {
  options,
  stats,
  changed,
  deleted,
  deletedForOwner,
  whenIdle,
  drainAsync,
  debounceFromEnv,
};
