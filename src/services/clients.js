'use strict';
///////////////////////////////////////////////////////////////////////////
// The clients inventory: which Node-RED installs each account has, their
// add-in version and the devices they have command nodes for
///////////////////////////////////////////////////////////////////////////
// Read from presence messages (services/presence-format.js) on
// presence/<username>/<installId>. The broker only lets an account publish
// under its own username (the presence/%u/# ACL pattern), so the account is
// the topic's. One record per account and install (models/client.js):
//
//   online message, readable   status online, its type, version and list
//                              (or "omitted" when it sent none)
//   online message, unreadable status online, list "invalid" and cleared;
//                              never creates a record
//   empty message              status offline, the last list kept; never
//                              creates a record
//   last level not an install  ignored (development builds of 0.5 used
//   ID                         other client IDs there); nrash-<installId>,
//                              the install's MQTT client ID, is read as
//                              its install ID
//
// A record is created only for an existing account with fewer than
// MAX_PER_ACCOUNT records, or when one of its offline records can make
// room (the oldest goes). An empty retained message is not replayed by the
// broker, so an install that went while the web app was disconnected would
// stay online: STALE_AFTER_CONNECT_MS after each connect, records still
// online that no message has refreshed since that connect are marked
// offline. Records offline for RETENTION_MS are removed by MongoDB.
//
// Presence is only sent when an install connects, when its deployed
// command nodes change and when it goes, so every message is written. The
// MQTT handler does no more than check the message and queue it: writes
// start on a later turn of the event loop, never on the command path, at
// most CONCURRENCY at once, one at a time per install, the newest change
// replacing one still waiting. A database error is retried a few times,
// then counted as failed. Counts only leave this module: no usernames,
// install IDs or versions are logged.
//
// Statistics read from these records are counts only (admin statistics).
// This assumes one web app process: a second one would sweep records the
// first one keeps fresh.
///////////////////////////////////////////////////////////////////////////
const parseInbound = require('./mqtt-inbound').parse;
const format = require('./presence-format');

const MAX_PER_ACCOUNT = 20;
const RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const STALE_AFTER_CONNECT_MS = 10 * 60 * 1000;
const MAX_WAITING = 10000;
const CONCURRENCY = 4;
const ATTEMPTS = 3;
const RETRY_MS = 2000;

const sameList = (a, b) =>
  Array.isArray(a) &&
  Array.isArray(b) &&
  a.length === b.length &&
  a.every((value, i) => value === b[i]);

/**
 * models(): { Client, Account }; now(): the clock, a Date; schedule(fn):
 * runs fn on a later turn; setTimer(fn, ms) and clearTimer(handle): the
 * retry and stale-record timers (unref'd).
 */
function createClients({
  models = () => ({
    Client: require('../models/client'),
    Account: require('../models/account'),
  }),
  now = () => new Date(),
  schedule = (fn) => setImmediate(fn),
  setTimer = (fn, ms) => {
    const timer = setTimeout(fn, ms);
    if (timer.unref) timer.unref();
    return timer;
  },
  clearTimer = (timer) => clearTimeout(timer),
  maxWaiting = MAX_WAITING,
  retryMs = RETRY_MS,
} = {}) {
  const stats = {
    messages: { online: 0, offline: 0, unreadable: 0, notInstallId: 0 },
    written: 0,
    created: 0,
    reclaimed: 0,
    refused: { noAccount: 0, limit: 0, offlineUnknown: 0 },
    retried: 0,
    failed: 0,
    dropped: 0,
    markedOffline: 0,
  };
  // key -> the change waiting to be written (insertion order); key -> the
  // write in flight
  const waiting = new Map();
  const running = new Map();
  let scheduled = false;
  // username -> the record creation in progress for that account, so the
  // per-account limit holds
  const creating = new Map();
  let staleTimer = null;
  let stopped = false;

  const keyOf = (user, installId) => user + '\n' + installId;

  /** Two changes for one install as one: the newest, with what it lacks. */
  function merge(older, newer) {
    return Object.assign({}, newer, {
      liveAt:
        older.liveAt && newer.liveAt
          ? new Date(Math.max(older.liveAt, newer.liveAt))
          : newer.liveAt || older.liveAt,
      // Still the same offline run: it began with the older message
      offlineSince:
        newer.status === 'offline' && older.status === 'offline'
          ? older.offlineSince
          : newer.offlineSince,
      attempt: 0,
    });
  }

  function enqueue(key, change) {
    const older = waiting.get(key);
    if (older) {
      waiting.set(key, merge(older, change));
    } else if (waiting.size >= maxWaiting) {
      stats.dropped += 1;
      return;
    } else {
      waiting.set(key, change);
    }
    wake();
  }

  function wake() {
    if (scheduled || stopped) return;
    scheduled = true;
    schedule(pump);
  }

  function pump() {
    scheduled = false;
    for (const [key, change] of waiting) {
      if (running.size >= CONCURRENCY) break;
      if (running.has(key)) continue;
      waiting.delete(key);
      const write = writeAsync(change)
        .catch(() => retry(key, change))
        .finally(() => {
          running.delete(key);
          if (waiting.size > 0) wake();
        });
      running.set(key, write);
    }
  }

  function retry(key, change) {
    const attempt = (change.attempt || 0) + 1;
    if (attempt >= ATTEMPTS) {
      stats.failed += 1;
      return;
    }
    stats.retried += 1;
    setTimer(() => {
      // A newer change for the install replaces this one
      if (waiting.has(key)) return;
      enqueue(key, Object.assign({}, change, { attempt }));
    }, retryMs * attempt);
  }

  /** One account at a time: counting and creating its records. */
  function forAccount(user, fn) {
    const before = creating.get(user) || Promise.resolve();
    const next = before.then(fn, fn);
    const settled = next.catch(() => {});
    creating.set(user, settled);
    settled.then(() => {
      if (creating.get(user) === settled) creating.delete(user);
    });
    return next;
  }

  async function makeRoomAsync(Client, accountId) {
    const count = await Client.countDocuments({ accountId });
    if (count < MAX_PER_ACCOUNT) return true;
    const oldest = await Client.findOne(
      { accountId, reportedStatus: 'offline' },
      { _id: 1 }
    )
      .sort({ observedAt: 1 })
      .lean();
    if (!oldest) return false;
    await Client.deleteOne({ _id: oldest._id });
    stats.reclaimed += 1;
    return true;
  }

  /** The update for a change, given the stored record (or null). */
  function updateFor(change, stored) {
    const set = {
      user: change.user,
      reportedStatus: change.status,
      observedAt: change.at,
      observedFrom: change.retained ? 'retained' : 'live',
    };
    const unset = {};
    const read = change.read;
    if (change.status === 'online') {
      if (read) {
        Object.assign(set, {
          type: read.type,
          version: read.version,
          schema: read.schema,
          inventoryStatus: read.inventory,
          devices: read.devices,
        });
      } else {
        Object.assign(set, { inventoryStatus: 'invalid', devices: [] });
      }
      const liveAt = change.liveAt;
      const lastLive = stored && stored.lastLiveAt;
      if (liveAt && (!lastLive || liveAt > lastLive)) set.lastLiveAt = liveAt;
      unset.offlineAt = '';
      unset.expireAt = '';
    } else {
      // Already offline: the run began earlier
      set.offlineAt =
        stored && stored.reportedStatus === 'offline' && stored.offlineAt
          ? stored.offlineAt
          : change.offlineSince;
      set.expireAt = new Date(set.offlineAt.getTime() + RETENTION_MS);
    }
    // An unreadable message keeps the stored type and version
    const changed =
      !stored ||
      stored.reportedStatus !== set.reportedStatus ||
      (change.status === 'online' &&
        (stored.inventoryStatus !== set.inventoryStatus ||
          !sameList(stored.devices, set.devices) ||
          (read !== null &&
            (stored.type !== set.type || stored.version !== set.version))));
    set.lastChangeAt = changed ? change.at : stored.lastChangeAt || change.at;
    const update = { $set: set };
    if (Object.keys(unset).length) update.$unset = unset;
    return update;
  }

  async function writeAsync(change) {
    const { Client, Account } = models();
    const account = await Account.findOne(
      { username: change.user },
      { _id: 1 }
    ).lean();
    if (!account) {
      stats.refused.noAccount += 1;
      return;
    }
    const filter = { accountId: account._id, installId: change.installId };
    let stored = await Client.findOne(filter).lean();
    if (!stored) {
      if (change.status !== 'online' || !change.read) {
        stats.refused.offlineUnknown += 1;
        return;
      }
      const created = await forAccount(change.user, async () => {
        // Created meanwhile by an earlier write for this install
        stored = await Client.findOne(filter).lean();
        if (stored) return true;
        if (!(await makeRoomAsync(Client, account._id))) return false;
        await Client.updateOne(filter, updateFor(change, null), {
          upsert: true,
        });
        stats.created += 1;
        return 'created';
      });
      if (created === false) stats.refused.limit += 1;
      if (created === 'created') stats.written += 1;
      if (created !== true) return;
    }
    await Client.updateOne(filter, updateFor(change, stored));
    stats.written += 1;
  }

  /** One MQTT message (the 'message' event arguments); never throws. */
  function handle(topic, payload, packet) {
    try {
      const message = parseInbound(topic, payload, packet);
      if (!message || message.kind !== 'presence') return;
      const installId = format.installIdOf(message.clientId);
      if (!installId) {
        stats.messages.notInstallId += 1;
        return;
      }
      const at = now();
      const change = {
        user: message.user,
        installId,
        at,
        retained: message.retained,
        status: message.payload === null ? 'offline' : 'online',
        read: null,
        liveAt: null,
        offlineSince: null,
      };
      if (change.status === 'offline') {
        stats.messages.offline += 1;
        change.offlineSince = at;
      } else {
        change.read = format.readOnline(message.payload);
        stats.messages[change.read ? 'online' : 'unreadable'] += 1;
        if (!message.retained) change.liveAt = at;
      }
      enqueue(keyOf(change.user, change.installId), change);
    } catch (e) {
      // The inventory never gets in the way of messages
    }
  }

  /** Marks offline the records no message refreshed since connectedAt. */
  async function markStaleAsync(connectedAt) {
    const { Client } = models();
    const at = now();
    const result = await Client.updateMany(
      { reportedStatus: 'online', observedAt: { $lt: connectedAt } },
      {
        $set: {
          reportedStatus: 'offline',
          offlineAt: at,
          lastChangeAt: at,
          expireAt: new Date(at.getTime() + RETENTION_MS),
        },
      }
    );
    stats.markedOffline += result.modifiedCount || 0;
  }

  /** The web app connected to the broker; its retained presence follows. */
  function connected() {
    const connectedAt = now();
    if (staleTimer !== null) clearTimer(staleTimer);
    staleTimer = setTimer(() => {
      staleTimer = null;
      markStaleAsync(connectedAt).catch(() => {
        stats.failed += 1;
      });
    }, STALE_AFTER_CONNECT_MS);
  }

  /** The connection closed: no sweep until the next connect has waited. */
  function disconnected() {
    if (staleTimer !== null) clearTimer(staleTimer);
    staleTimer = null;
  }

  /** Listen to the web app's MQTT client. */
  function attach(client) {
    stopped = false;
    client.on('message', handle);
    client.on('connect', connected);
    client.on('close', disconnected);
  }

  /** Drops the changes waiting for an account (account deletion). */
  function forget(username) {
    for (const [key, change] of waiting) {
      if (change.user === username) waiting.delete(key);
    }
  }

  /** Stops the timers; writes in flight finish. */
  function stop() {
    stopped = true;
    disconnected();
  }

  /** Resolves once nothing waits or runs (tests and shutdown). */
  async function idle({ timeoutMs = 5000 } = {}) {
    const started = Date.now();
    while (waiting.size > 0 || running.size > 0 || scheduled) {
      if (Date.now() - started > timeoutMs) throw new Error('clients busy');
      await Promise.all(running.values());
      await new Promise((resolve) => setImmediate(resolve));
    }
  }

  /** Counters only. */
  function summary() {
    return {
      messages: Object.assign({}, stats.messages),
      refused: Object.assign({}, stats.refused),
      written: stats.written,
      created: stats.created,
      reclaimed: stats.reclaimed,
      retried: stats.retried,
      failed: stats.failed,
      dropped: stats.dropped,
      markedOffline: stats.markedOffline,
      waiting: waiting.size,
      running: running.size,
    };
  }

  return {
    handle,
    attach,
    connected,
    disconnected,
    markStaleAsync,
    forget,
    stop,
    idle,
    summary,
  };
}

module.exports = Object.assign(createClients(), {
  createClients,
  MAX_PER_ACCOUNT,
  RETENTION_MS,
  STALE_AFTER_CONNECT_MS,
});
