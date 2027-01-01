'use strict';
///////////////////////////////////////////////////////////////////////////
// Tells Alexa, Google and the account's Node-RED when an account's devices
// change.
//
// Routes call changed() or deleted() after the database write (and after
// the revision is raised). The Node-RED bridge is told at once; changes for
// Alexa and Google are collected per account for a short time (debounce,
// 3 s by default; at most 15 s after the first) and then sent:
// - Alexa: DeleteReport for deleted endpoints, then AddOrUpdateReport for
//   added or changed ones (alexa-discovery.js), when Amazon is active.
// - Google: one Request Sync (homegraph.js), when Google is active.
// - Node-RED (the bridge): the account's device-list revision, one
//   retained message (bridge-notifications.js), whether or not Alexa or
//   Google are linked, sent at once after every change, so a saved device
//   reaches the bridge without waiting. bridge-notifications.js reads the
//   revision when each publish goes, one at a time per account, so a lower
//   revision never follows a higher one. When the account is deleted, what
//   is pending is dropped and the retained message cleared
//   (accountDeletedAsync()).
// After the Alexa skill is linked (AcceptGrant, linked()), the account's
// whole Alexa inventory is sent as well, through the same path as the
// superuser's resend (resend-device-lists.js planAccountAsync): discovery
// from the Alexa app no longer reaches this skill (no Discover directive
// arrives), so this is how a new link gets the device list. It waits
// linkDelayMs after the link, on a timer of its own, so it follows the
// AcceptGrant answer and leaves the other sends' timing alone; links in
// that wait are one send, with the newest link's token. Deletes recorded
// meanwhile are sent first, and the inventory is sent even if Alexa
// refuses them.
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
// them. Google reconciles what is lost at its next full device list (SYNC),
// which it asks for itself from time to time. Alexa gets the current devices
// again when the skill is linked again or the superuser resends device
// lists, but that adds and updates devices only: a delete that is lost
// stays in Alexa until the person removes the device in the Alexa app.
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
const bridgeNotifications = require('./bridge-notifications');
const usage = require('./usage');
// Per-account history (only with RECORD_TRAFFIC=1)
const activity = require('./activity');
// PREVIEW_MODE=1: nothing is sent to Alexa or Google (services/preview.js)
const preview = require('./preview');

// A whole number of milliseconds from the environment, 0 included
function debounceFromEnv(value, fallback) {
  if (value === undefined || String(value).trim() === '') return fallback;
  const ms = Number(value);
  return Number.isInteger(ms) && ms >= 0 ? ms : fallback;
}

const options = {
  // 0 sends at once (after the current request); unset or invalid: 3 s
  debounceMs: 3000,
  maxWaitMs: 15000,
  // After the Alexa skill is linked: the wait before the full device list
  // is sent, so it follows the AcceptGrant answer
  linkDelayMs: 3000,
  // Database errors: tries in all, and the wait before the first retry
  // (doubled for each retry after it)
  retryAttempts: 5,
  retryBaseMs: 1000,
};

const newCounts = () => ({ sent: 0, failed: 0, skipped: 0 });
const stats = {
  changes: 0,
  links: 0,
  coalesced: 0,
  retried: 0,
  abandoned: 0,
  alexa: newCounts(),
  google: newCounts(),
  bridge: newCounts(),
};

// account id -> { id, timer, linkTimer, firstAt, alexa: {...}, google: {...} }
const accounts = new Map();
// Accounts being deleted (platform-unlink.js), by id, to the time in ms
// until which nothing more is queued or sent to Alexa or Google for them
const fences = new Map();
const FENCE_MS = 60 * 60 * 1000;
function fenced(id) {
  const key = String(id);
  const until = fences.get(key);
  if (until === undefined) return false;
  if (until > Date.now()) return true;
  fences.delete(key);
  return false;
}
// Owner lookups for deletes by the superuser, not yet settled
const lookups = new Set();
// True while app.js sends what is pending before the process ends
let draining = false;

// An error's name or code, never its message (alexa-gateway.js)
const errorCategory = (e) => require('./alexa-gateway').errorCategory(e);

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

function entryFor(id, username) {
  const key = String(id);
  let entry = accounts.get(key);
  if (!entry) {
    entry = {
      id,
      // For the account's history (services/activity.js)
      username: undefined,
      timer: null,
      // The wait after a link (linked()), before the inventory is due
      linkTimer: null,
      firstAt: 0,
      alexa: {
        changed: new Set(),
        deleted: new Set(),
        // The whole inventory, after a link
        full: false,
        inflight: null,
        failures: 0,
      },
      google: { pending: false, byOwner: false, inflight: null, failures: 0 },
      bridge: { pending: false, inflight: null, failures: 0 },
    };
    accounts.set(key, entry);
  }
  if (typeof username === 'string' && username !== '') entry.username = username;
  return entry;
}

const alexaPending = (p) => p.full || p.changed.size > 0 || p.deleted.size > 0;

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
  if (!user || user._id === undefined || fenced(user._id)) return;
  if (preview.enabled()) {
    preview.counts.notificationsSkipped += 1;
    return;
  }
  const entry = entryFor(user._id, user.username);
  const ids = (Array.isArray(endpointIds) ? endpointIds : [endpointIds])
    .filter((id) => id !== undefined && id !== null)
    .map(Number);
  stats.changes += 1;
  if (
    entry.timer ||
    alexaPending(entry.alexa) ||
    entry.google.pending ||
    entry.bridge.pending
  ) {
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
  announce(entry);
}

// The account's revision to its Node-RED now, or straight after the send
// in flight (which then sends the revision current at that time)
function announce(entry) {
  entry.bridge.pending = true;
  if (!entry.bridge.inflight) startBridge(entry);
}

function startBridge(entry) {
  entry.bridge.pending = false;
  entry.bridge.inflight = run(
    entry,
    'bridge',
    () => sendBridge(entry.id),
    () => {
      entry.bridge.pending = true;
    },
    { revision: 1 }
  );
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

/**
 * Alexa still has endpoints the account does not have (stale-devices.js):
 * a DeleteReport for them, and nothing for Google or Node-RED.
 */
function staleAlexa(user, endpointIds) {
  if (!user || user._id === undefined || fenced(user._id)) return;
  if (preview.enabled()) {
    preview.counts.notificationsSkipped += 1;
    return;
  }
  const entry = entryFor(user._id, user.username);
  for (const id of [].concat(endpointIds).map(Number)) {
    if (!Number.isFinite(id)) continue;
    entry.alexa.deleted.add(id);
    entry.alexa.changed.delete(id);
  }
  schedule(entry);
}

/**
 * Google still has a device the account does not have (stale-devices.js):
 * one Request Sync, not counted as the owner's use.
 */
function resyncGoogle(user) {
  if (!user || user._id === undefined || fenced(user._id)) return;
  if (preview.enabled()) {
    preview.counts.notificationsSkipped += 1;
    return;
  }
  const entry = entryFor(user._id, user.username);
  entry.google.pending = true;
  schedule(entry);
}

/**
 * The account was verified for the first time: its revision goes to
 * Node-RED at once, replacing any message left for the name before.
 */
function verified(user) {
  if (!user || user._id === undefined) return;
  if (preview.enabled()) {
    preview.counts.notificationsSkipped += 1;
    return;
  }
  announce(entryFor(user._id, user.username));
}

/**
 * The device list changed with nothing for Alexa or Google to hear (a
 * device removed again before anyone was told of it): only Node-RED gets
 * the revision, at once.
 */
function revised(user) {
  if (!user || user._id === undefined) return;
  if (preview.enabled()) {
    preview.counts.notificationsSkipped += 1;
    return;
  }
  announce(entryFor(user._id, user.username));
}

/**
 * The account is being deleted and already marked (account-deletion.js,
 * before its record is removed): a pending Node-RED send is dropped and
 * the retained message cleared, after any publish already in the
 * account's lane (bridge-notifications.js clearAsync). Never rejects.
 */
async function accountDeletedAsync(account) {
  try {
    const entry = accounts.get(String(account._id));
    if (entry) entry.bridge.pending = false;
    return await bridgeNotifications.clearAsync(account);
  } catch (e) {
    logger.log('error', '[Notify] Retained notification not cleared', {
      error: e.name,
    });
    return 'failed';
  }
}

// What is queued for Alexa and Google is dropped (the bridge lane is
// accountDeletedAsync's)
function dropQueued(entry) {
  entry.alexa.changed = new Set();
  entry.alexa.deleted = new Set();
  entry.alexa.full = false;
  entry.google.pending = false;
  entry.google.byOwner = false;
  if (entry.linkTimer) clearTimeout(entry.linkTimer);
  entry.linkTimer = null;
}

/**
 * The account is being deleted, and Alexa is about to get a DeleteReport
 * for all its devices (platform-unlink.js): what is queued for Alexa and
 * Google is dropped, and nothing more is queued for an hour. A send under
 * way stops before its next request to Amazon or Google. Resolves
 * { idle, deleted }: idle is true once no Alexa or Google send for the
 * account is in flight, false if one still is after ms; deleted lists the
 * endpoint IDs deleted here that were queued or in that send, for the
 * DeleteReport. Never rejects.
 */
async function forgetAccountAsync(account, ms = 2000) {
  const id = account && account._id !== undefined ? account._id : account;
  const key = String(id);
  const now = Date.now();
  for (const [k, until] of fences) if (until <= now) fences.delete(k);
  fences.set(key, now + FENCE_MS);
  const entry = accounts.get(key);
  if (!entry) return { idle: true, deleted: [] };
  // Devices deleted here that Alexa may not have been told about yet:
  // queued, or in the send under way (which stops before its next request)
  const deleted = [
    ...new Set([...entry.alexa.deleted, ...(entry.alexa.sendingDeleted || [])]),
  ];
  dropQueued(entry);
  const inflight = [entry.alexa.inflight, entry.google.inflight].filter(
    Boolean
  );
  if (inflight.length === 0) return { idle: true, deleted };
  let timer;
  const settled = await Promise.race([
    Promise.allSettled(inflight).then(() => true),
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(false), ms);
      if (timer.unref) timer.unref();
    }),
  ]);
  clearTimeout(timer);
  return { idle: settled, deleted };
}

/**
 * The Alexa skill was linked (AcceptGrant exchanged a new code): send the
 * account's whole Alexa inventory after linkDelayMs. Another link in that
 * wait starts it again (one send, with the newest link's token).
 */
function linked(user) {
  if (!user || user._id === undefined || fenced(user._id)) return;
  if (preview.enabled()) {
    preview.counts.notificationsSkipped += 1;
    return;
  }
  const entry = entryFor(user._id, user.username);
  stats.links += 1;
  if (entry.linkTimer) clearTimeout(entry.linkTimer);
  entry.linkTimer = setTimeout(
    () => linkDue(entry),
    draining ? 0 : options.linkDelayMs
  );
  if (entry.linkTimer.unref) entry.linkTimer.unref();
}

// The wait after a link is over: the inventory goes with the next send,
// now if none is scheduled (a scheduled one keeps its time)
function linkDue(entry) {
  entry.linkTimer = null;
  entry.alexa.full = true;
  if (!entry.timer) schedule(entry, 0);
}

function flush(entry) {
  entry.timer = null;
  if (fenced(entry.id)) dropQueued(entry);
  if (!entry.alexa.inflight && alexaPending(entry.alexa)) {
    const work = {
      changed: entry.alexa.changed,
      deleted: entry.alexa.deleted,
      full: entry.alexa.full,
    };
    entry.alexa.changed = new Set();
    entry.alexa.deleted = new Set();
    entry.alexa.full = false;
    entry.alexa.sendingDeleted = work.deleted;
    entry.alexa.inflight = run(
      entry,
      'alexa',
      () => sendAlexa(entry.id, work),
      () => keepAlexa(entry, work),
      {
        changed: work.changed.size,
        deleted: work.deleted.size,
        full: work.full,
      }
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
  if (!entry.bridge.inflight && entry.bridge.pending) startBridge(entry);
}

// Puts a failed Alexa send's changes back with those recorded since
function keepAlexa(entry, work) {
  if (work.full) entry.alexa.full = true;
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
      // A device change notification sent, for the account's history
      if (outcome === 'sent') activity.deviceChange({ id: entry.id, username: entry.username }, platform);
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
      // A change announced while this one was in flight goes now; one
      // kept after a database error waits for its retry (failures > 0)
      if (
        platform === 'bridge' &&
        entry.bridge.pending &&
        entry.bridge.failures === 0
      )
        startBridge(entry);
      const more =
        alexaPending(entry.alexa) ||
        entry.google.pending ||
        entry.bridge.pending;
      if (more && !entry.timer) schedule(entry);
      if (
        !more &&
        !entry.timer &&
        !entry.linkTimer &&
        !entry.alexa.inflight &&
        !entry.google.inflight &&
        !entry.bridge.inflight
      ) {
        accounts.delete(String(entry.id));
      }
    });
}

async function sendAlexa(id, work) {
  if (work.full) return sendAlexaFull(id, work);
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
    cancelled: () => fenced(id),
  });
  // The account is being deleted: its DeleteReport covers everything
  if (!result.ok && fenced(id)) return 'skipped';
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

// After a link: the whole inventory, as the superuser's resend sends it
// (planAccountAsync: Amazon active, a grant stored, the Login with Amazon
// credentials set, and at least one device the Alexa builder sends). Any
// deletes recorded meanwhile go first, in their own send, so a refused
// delete does not hold back the inventory. Logged with counts only.
async function sendAlexaFull(id, work) {
  const lists = require('./resend-device-lists');
  const ref = userRef(id);
  const plan = await lists
    .planAccountAsync(id, { alexa: lists.alexaConfigured(), google: false })
    .catch((e) => {
      // Tried again as a database error, logged without its message
      throw new DatabaseError(errorCategory(e));
    });
  const deletedIds = [...work.deleted];
  const note = (level, fields) =>
    logger.log(level, '[Notify] Alexa device list after link', {
      user: ref,
      ...fields,
    });
  if (!plan || !plan.amazon) {
    note('info', { outcome: 'not linked' });
    return 'skipped';
  }
  // A send that throws counts as failed, logged by its category only, and
  // the next send still goes
  const send = async (kind, what) => {
    try {
      return await alexaDiscovery.sendDiscoveryReportsAsync(
        plan.account,
        Object.assign({ cancelled: () => fenced(id) }, what)
      );
    } catch (e) {
      return {
        ok: false,
        results: [{ kind, ok: false, outcome: 'error ' + errorCategory(e) }],
      };
    }
  };
  const results = [];
  if (deletedIds.length > 0) {
    results.push(await send('DeleteReport', { deleted: deletedIds }));
  }
  if (plan.alexa && !fenced(id)) {
    results.push(
      await send('AddOrUpdateReport', { devices: plan.alexaDevices })
    );
  }
  // The account is being deleted: its DeleteReport covers everything
  if (fenced(id)) return 'skipped';
  if (results.length === 0) {
    note('info', { endpoints: 0, outcome: 'nothing to send' });
    return 'skipped';
  }
  const ok = results.every((r) => r.ok);
  const events = results.flatMap((r) => r.results);
  note(ok ? 'info' : 'warn', {
    endpoints: plan.alexa ? plan.endpoints : 0,
    deleted: deletedIds.length,
    events: events.length,
    outcome: ok
      ? 'accepted'
      : events
          .filter((r) => !r.ok)
          .map((r) => r.kind + ':' + r.outcome)
          .join(','),
  });
  return ok ? 'sent' : 'failed';
}

// The account's current revision to its Node-RED, read when it is sent
// (bridge-notifications.js); nothing for an account that is gone or being
// deleted
const sendBridge = (id) => read(bridgeNotifications.publishAccountAsync(id));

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
    !homegraph.isConfigured() ||
    fenced(id)
  ) {
    return 'skipped';
  }
  const result = await homegraph.requestSyncAsync(account, {
    cancelled: () => fenced(id),
  });
  if (result.outcome === 'cancelled') return 'skipped';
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
  if (preview.enabled()) {
    preview.counts.notificationsSkipped += 1;
    return Promise.resolve('recorded');
  }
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
      (e) =>
        e.timer ||
        e.linkTimer ||
        e.alexa.inflight ||
        e.google.inflight ||
        e.bridge.inflight
    );
    if (busy.length === 0 && lookups.size === 0) return;
    await Promise.all(
      busy
        .map(
          (e) =>
            e.alexa.inflight ||
            e.google.inflight ||
            e.bridge.inflight ||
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
      if (entry.linkTimer) {
        clearTimeout(entry.linkTimer);
        linkDue(entry);
      }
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
// (not in preview mode, which sends nothing)
const summary = preview.enabled() ? null : setInterval(() => {
  logger.log('info', '[Notify] Counters', {
    notify: stats,
    bridge: bridgeNotifications.stats,
    alexaGateway: require('./alexa-gateway').stats,
    homeGraph: homegraph.stats,
  });
}, SUMMARY_INTERVAL_MS);
if (summary && summary.unref) summary.unref();

module.exports = {
  options,
  stats,
  changed,
  deleted,
  linked,
  verified,
  revised,
  staleAlexa,
  resyncGoogle,
  accountDeletedAsync,
  forgetAccountAsync,
  fenced,
  deletedForOwner,
  whenIdle,
  drainAsync,
  debounceFromEnv,
};
