'use strict';
const config = require('../config/settings');
///////////////////////////////////////////////////////////////////////////
// Bridges: one record per Node-RED bridge of an account, written when its
// status changes
///////////////////////////////////////////////////////////////////////////
// A bridge is a user's Node-RED running add-in 0.5 or later. It keeps one
// retained message on availability/<username>/<installId> while connected
// and clears it (an empty retained message) on a clean close and through
// its Last Will (services/presence-format.js). The add-in calls the topic
// level its install ID; here it is the bridge ID, read only through
// presence-format.js installIdOf().
//
// Fields of a bridges document:
//   username, bridgeId   the key (devices and topics are keyed by username
//                        too, and the MQTT path knows only the username)
//   accountId            from a cached lookup, so a new account that reuses
//                        a username never inherits records
//   version              the add-in version as sent when it matches the
//                        version pattern (presence-format.js), else
//                        "unknown"
//   devices              how many devices its list holds (never the ids);
//                        null when the bridge sent no list
//   run                  a short hash of the add-in's run id, to tell a
//                        Node-RED restart from a reconnect (never the id)
//   status               online, offline or unknown
//   since                the web's time of the change it saw
//   sinceApprox          true when the change happened while the web was
//                        not listening (unknown after a reconnect)
//   firstSeen, lastOnlineAt
//   history              online periods of the last 30 days, at most 60:
//                        [{ on, off }], off null while online
//   expireAt             always set: 90 days after the last change for an
//                        offline or unknown bridge; online bridges are
//                        moved on daily
// One more record per account, bridgeId "legacy": an older add-in (0.4 and
// earlier, which sends no availability) answers for the account;
// lastTrafficAt is when it last did, written at most once an hour
// (services/fast-answers.js), and expireAt is 90 days after that.
//
// Writes:
//   - an online message: one update, since kept while the bridge was
//     already online with the same run;
//   - an empty message: one update to offline, closing the open period.
//     Ignored while a duplicate-bridge incident is open for it, because one
//     copy's close clears the other copy's message;
//   - at most one write per bridge per 30 s: a change inside the window is
//     held and the latest one written when the window ends;
//   - all writes go through one queue, paced at 50 a second, one at a time,
//     at most MAX_PENDING bridges held (oldest dropped and counted);
//   - a new bridge is refused when its account already has MAX_BRIDGES;
//   - after each broker connect, the bridges seen in the retained replay
//     are noted in memory. Two minutes after the availability subscription
//     is granted, bridges stored as online that were not seen become
//     unknown, since the web lost the broker. Only an empty message sets
//     offline.
// Accounts being deleted are fenced: forgetAccount() drops what is held
// and refuses new writes for an hour, and every write checks that the
// account exists, is not being deleted and is not in deletedaccounts.
// A daily job moves expireAt on for online bridges and removes records of
// deleted accounts (by account id only).
//
// Off unless RECORD_BRIDGES=1 (the privacy notice describes it). Nothing
// is written in preview mode.
///////////////////////////////////////////////////////////////////////////
const crypto = require('crypto');
const mongoose = require('mongoose');
const logger = require('../loaders/logger');
const parseInbound = require('./mqtt-inbound').parse;
const format = require('./presence-format');
const mqttTopics = require('./mqtt-topics');
const preview = require('./preview');

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const KEEP_MS = 90 * DAY_MS;
const HISTORY_MS = 30 * DAY_MS;
const START_TIDY_MS = 5 * 60 * 1000;
const MAX_HISTORY = 60;
const WINDOW_MS = 30 * SECOND_MS;
const PER_SECOND = 50;
const RECONCILE_MS = 2 * MINUTE_MS;
const MAX_BRIDGES = 20;
// Early answers read at most this many records at start, within LOAD_MS
const LOAD_MAX = 200000;
const LOAD_MS = 30 * SECOND_MS;
const MAX_PENDING = 100000;
const MAX_LOOKUPS = 100000;
const LOOKUP_MS = 10 * MINUTE_MS;
const FENCE_MS = HOUR_MS;
const LEGACY = 'legacy';
const VERSION = /^[0-9A-Za-z.-]{1,32}$/;

// The flag notice-recording (config/features.js); never in preview mode.
// enabled(): whether any account may be recorded now (timers and shared
// work only); enabled(account or username): whether this account's data
// is recorded, asked at capture and again before each write (an
// early-access account's at once; config/features.js)
const enabledFromEnv = (...who) =>
  require('../config/features').accountOrAnyone(require('../config/features').recording, who);
/** The run id as stored: 12 hex characters of its SHA-256, or null. */
const runHash = (runId) =>
  typeof runId === 'string' && runId
    ? crypto.createHash('sha256').update(runId).digest('hex').slice(0, 12)
    : null;
const keyOf = (username, bridgeId) => JSON.stringify([username, bridgeId]);
/** "Bridge 3f2a": the first 4 characters of its id (My Devices). */
const shortName = (bridgeId) => String(bridgeId || '').slice(0, 4);

function defaultAccounts() {
  const Account = () => require('../models/account');
  const DeletedAccount = () => require('../models/deleted-account');
  return {
    // The account for a username, or null: gone, being deleted, a
    // superuser or the service account, or in deletedaccounts
    async findAsync(username) {
      const account = await Account()
        .findOne({ username })
        .select('_id deleting superuser type')
        .lean();
      if (!account) return null;
      if (account.deleting && account.deleting.at) return null;
      if (account.superuser === true || account.type === 'service') return null;
      if (await DeletedAccount().exists({ _id: account._id })) return null;
      return account;
    },
    // The ids of deleted accounts, size at a time
    deletedIdBatches: async function* (size) {
      const cursor = DeletedAccount()
        .find({})
        .select('_id')
        .lean()
        .batchSize(size)
        .maxTimeMS(60000)
        .cursor();
      let batch = [];
      for await (const d of cursor) {
        batch.push(d._id);
        if (batch.length >= size) {
          yield batch;
          batch = [];
        }
      }
      if (batch.length) yield batch;
    },
  };
}

// Resolves once the app's MongoDB connection is open: at start-up the
// first load can come before connect() has finished, when a collection's
// find() is only buffered and answers nothing to read
function whenConnected(connection = mongoose.connection) {
  if (connection.readyState === 1) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      connection.off('connected', done);
      connection.off('open', done);
      resolve();
    };
    connection.on('connected', done);
    connection.on('open', done);
    // Connected between the check and the listeners
    if (connection.readyState === 1) done();
  });
}

function createBridges(options = {}) {
  const settings = Object.assign(
    {
      enabled: (...who) => enabledFromEnv(...who) && !preview.enabled(),
      now: () => Date.now(),
      collection: () => mongoose.connection.collection('bridges'),
      // Resolves once the database can be read (whenConnected)
      connected: () => whenConnected(),
      accounts: defaultAccounts(),
      // Whether a duplicate-bridge incident is open for it
      // (duplicate-installs.js)
      incident: (username, bridgeId) =>
        require('./duplicate-installs').recentIncident(username, bridgeId),
      subscriptionState: () => null,
      serviceUser: () => config.get().MQTT_USER,
      perSecond: PER_SECOND,
      windowMs: WINDOW_MS,
      reconcileMs: RECONCILE_MS,
      maxPending: MAX_PENDING,
      maxBridges: MAX_BRIDGES,
      loadMax: LOAD_MAX,
    },
    options
  );
  // Logged once: more records than early answers load
  let overLoadLogged = false;
  const now = () => settings.now();
  const stats = {
    written: 0,
    unchanged: 0,
    refusedCap: 0,
    dropped: 0,
    fenced: 0,
    noAccount: 0,
    failed: 0,
    reconciled: 0,
    legacy: 0,
  };
  // key -> { username, bridgeId, change, notBefore }, in the order queued
  const pending = new Map();
  // username -> how many keys of the account are pending
  const pendingBy = new Map();
  function hold(key, entry) {
    if (!pending.has(key))
      pendingBy.set(entry.username, (pendingBy.get(entry.username) || 0) + 1);
    pending.set(key, entry);
  }
  function release(key) {
    const entry = pending.get(key);
    if (!entry) return;
    pending.delete(key);
    const left = (pendingBy.get(entry.username) || 1) - 1;
    if (left > 0) pendingBy.set(entry.username, left);
    else pendingBy.delete(entry.username);
  }
  // key -> when its last write started (ms), oldest first
  const lastWrite = new Map();
  // username -> { account, at }, oldest first
  const lookups = new Map();
  // Fences: account id or username -> until (ms)
  const fenceIds = new Map();
  const fenceNames = new Map();
  // The bridges seen since the last broker connect
  let seen = new Set();
  // lostAt: when the web last lost the broker (or started)
  let view = { connected: false, lostAt: now(), reconciled: false };
  let drainTimer = null;
  let reconcileTimer = null;
  let dailyTimer = null;
  let writing = null;
  // Writes outside the queue (legacy records, an export's flush), which
  // idleAsync waits for as well, so none lands after a deletion's removal
  const sideWrites = new Set();
  function track(promise) {
    sideWrites.add(promise);
    promise.then(
      () => sideWrites.delete(promise),
      () => sideWrites.delete(promise)
    );
    return promise;
  }
  // True once the TTL index is known to be missing: nothing is recorded,
  // since nothing would expire
  let ttlMissing = false;
  // True once the TTL index is known to exist. Every write waits for it
  // (ttlOkAsync), so nothing is written that would not expire
  let ttlReady = false;
  let ttlCheck = null;
  function ttlOkAsync() {
    if (ttlReady) return Promise.resolve(true);
    if (!ttlCheck)
      ttlCheck = ensureIndexesAsync()
        .then(
          () => ttlReady,
          () => false
        )
        .finally(() => {
          if (!ttlReady) ttlCheck = null;
        });
    return ttlCheck;
  }

  // ------------------------------------------------------------ fences

  function fenced(map, key) {
    const until = map.get(key);
    if (until === undefined) return false;
    if (until > now()) return true;
    map.delete(key);
    return false;
  }

  /**
   * The account is being deleted: what is held for it is dropped and
   * nothing is written for it for an hour.
   */
  function forgetAccount(account) {
    if (!account) return;
    const until = now() + FENCE_MS;
    if (account._id !== undefined && account._id !== null)
      fenceIds.set(String(account._id), until);
    if (typeof account.username === 'string' && account.username !== '') {
      fenceNames.set(account.username, until);
      lookups.delete(account.username);
      for (const [key, entry] of pending)
        if (entry.username === account.username) release(key);
      for (const key of [...lastWrite.keys()])
        if (JSON.parse(key)[0] === account.username) lastWrite.delete(key);
      for (const key of [...seen])
        if (JSON.parse(key)[0] === account.username) seen.delete(key);
    }
    // Expired fences go when a new one is set
    for (const map of [fenceIds, fenceNames])
      for (const [key, until] of map) if (until <= now()) map.delete(key);
  }

  async function accountOfAsync(username) {
    const cached = lookups.get(username);
    if (cached && now() - cached.at < LOOKUP_MS) return cached.account;
    const account = await settings.accounts.findAsync(username);
    lookups.delete(username);
    while (lookups.size >= MAX_LOOKUPS)
      lookups.delete(lookups.keys().next().value);
    lookups.set(username, { account, at: now() });
    return account;
  }

  // ------------------------------------------------------------ queue

  function queue(username, bridgeId, change) {
    if (fenced(fenceNames, username)) {
      stats.fenced += 1;
      return;
    }
    const key = keyOf(username, bridgeId);
    const held = pending.get(key);
    if (held) {
      held.change = change;
    } else {
      // One account holds at most as many keys as it may have bridges
      if ((pendingBy.get(username) || 0) >= settings.maxBridges) {
        stats.refusedCap += 1;
        return;
      }
      while (pending.size >= settings.maxPending) {
        release(pending.keys().next().value);
        stats.dropped += 1;
      }
      const last = lastWrite.get(key);
      hold(key, {
        username,
        bridgeId,
        change,
        notBefore: last === undefined ? 0 : last + settings.windowMs,
      });
    }
    schedule(0);
  }

  function schedule(delay) {
    if (drainTimer) return;
    drainTimer = setTimeout(drain, delay);
    if (drainTimer.unref) drainTimer.unref();
  }

  // Writes up to perSecond due changes, one at a time, then waits for the
  // rest of the second
  async function drain() {
    drainTimer = null;
    if (writing) return;
    // Nothing is written before the TTL index is known to exist
    if (!(await ttlOkAsync())) return;
    if (writing) return;
    const started = now();
    let done = 0;
    let next = null;
    writing = (async () => {
      for (const [key, entry] of [...pending]) {
        if (done >= settings.perSecond) {
          next = 1000;
          break;
        }
        if (entry.notBefore > now()) {
          const wait = entry.notBefore - now();
          next = next === null ? wait : Math.min(next, wait);
          continue;
        }
        if (pending.get(key) !== entry) continue;
        release(key);
        lastWrite.delete(key);
        while (lastWrite.size >= settings.maxPending)
          lastWrite.delete(lastWrite.keys().next().value);
        lastWrite.set(key, now());
        done += 1;
        await writeAsync(entry).catch((e) => {
          stats.failed += 1;
          logger.log('warn', '[Bridges] Could not record a bridge status', {
            error: (e && (e.code || e.name)) || 'error',
          });
        });
      }
    })();
    try {
      await writing;
    } finally {
      writing = null;
    }
    if (pending.size > 0)
      schedule(next === null ? 0 : Math.max(0, next - (now() - started)));
  }

  // ------------------------------------------------------------ writes

  // The open period closed at "at", periods older than 30 days dropped,
  // at most MAX_HISTORY kept (pipeline expressions)
  const closedHistory = (at) => ({
    $map: {
      input: { $ifNull: ['$history', []] },
      as: 'p',
      in: {
        on: '$$p.on',
        off: { $ifNull: ['$$p.off', at] },
      },
    },
  });
  const trimmed = (list, at) => ({
    $slice: [
      {
        $filter: {
          input: list,
          as: 'p',
          cond: {
            $or: [
              { $eq: ['$$p.off', null] },
              { $gte: ['$$p.off', new Date(at.getTime() - HISTORY_MS)] },
            ],
          },
        },
      },
      -MAX_HISTORY,
    ],
  });

  async function writeAsync({ username, bridgeId, change }) {
    // Checked again when written: the flag may have changed since
    if (!settings.enabled(username)) return;
    if (fenced(fenceNames, username)) {
      stats.fenced += 1;
      return;
    }
    const account = await accountOfAsync(username);
    if (!account) {
      stats.noAccount += 1;
      return;
    }
    if (fenced(fenceIds, String(account._id))) {
      stats.fenced += 1;
      return;
    }
    const filter = { username, bridgeId };
    const at = new Date(change.at);
    const collection = settings.collection();
    if (change.kind === 'online') {
      // Already online with the same run: since and history stay
      const same = {
        $and: [{ $eq: ['$status', 'online'] }, { $eq: ['$run', change.run] }],
      };
      const update = [
        {
          $set: {
            accountId: account._id,
            version: change.version,
            devices: change.devices,
            since: { $cond: [same, '$since', at] },
            sinceApprox: { $cond: [same, '$sinceApprox', false] },
            history: {
              $cond: [
                same,
                trimmed({ $ifNull: ['$history', []] }, at),
                trimmed(
                  {
                    $concatArrays: [closedHistory(at), [{ on: at, off: null }]],
                  },
                  at
                ),
              ],
            },
            run: change.run,
            status: 'online',
            firstSeen: { $ifNull: ['$firstSeen', at] },
            lastOnlineAt: at,
            expireAt: new Date(at.getTime() + KEEP_MS),
          },
        },
      ];
      const result = await collection.updateOne(filter, update);
      if (result.matchedCount === 0) {
        // A new bridge: refused when the account has the most it may have
        const count = await collection.countDocuments({
          username,
          bridgeId: { $ne: LEGACY },
        });
        if (count >= settings.maxBridges) {
          stats.refusedCap += 1;
          return;
        }
        await collection.updateOne(filter, update, { upsert: true });
      }
      stats.written += 1;
      return;
    }
    // Offline, or unknown after a reconnect: only a stored bridge changes
    const was = change.kind === 'offline' ? 'offline' : 'unknown';
    const same = { $eq: ['$status', was] };
    const result = await collection.updateOne(
      change.kind === 'unknown'
        ? Object.assign({ status: 'online' }, filter)
        : filter,
      [
        {
          $set: {
            accountId: account._id,
            since: { $cond: [same, '$since', at] },
            sinceApprox: change.kind === 'unknown',
            status: was,
            history: {
              $cond: [same, '$history', trimmed(closedHistory(at), at)],
            },
            expireAt: {
              $cond: [same, '$expireAt', new Date(at.getTime() + KEEP_MS)],
            },
          },
        },
      ]
    );
    stats[result.matchedCount ? 'written' : 'unchanged'] += 1;
  }

  /**
   * An older add-in answers for the account (services/fast-answers.js
   * noteLegacy, at most once an hour). Never rejects.
   */
  function noteLegacyAsync(username, at) {
    return track(legacyWriteAsync(username, at));
  }
  async function legacyWriteAsync(username, at) {
    try {
      if (
        !settings.enabled(username) ||
        ttlMissing ||
        fenced(fenceNames, username)
      )
        return;
      if (!(await ttlOkAsync())) return;
      const account = await accountOfAsync(username);
      if (!account || fenced(fenceIds, String(account._id))) return;
      const when = at instanceof Date ? at : new Date(now());
      await settings.collection().updateOne(
        { username, bridgeId: LEGACY },
        {
          $set: {
            accountId: account._id,
            status: 'unknown',
            lastTrafficAt: when,
            expireAt: new Date(when.getTime() + KEEP_MS),
          },
          $setOnInsert: { firstSeen: when },
        },
        { upsert: true }
      );
      stats.legacy += 1;
    } catch (e) {
      stats.failed += 1;
    }
  }

  // ------------------------------------------------------------ MQTT

  /** Reads one MQTT message (the 'message' event arguments); never throws. */
  function handle(topic, message, packet) {
    try {
      if (!settings.enabled() || ttlMissing) return;
      const inbound = parseInbound(topic, message, packet);
      if (!inbound || inbound.kind !== 'availability') return;
      const username = inbound.user;
      if (username === settings.serviceUser()) return;
      if (!settings.enabled(username)) return;
      // The add-in's install ID is the bridge ID
      const bridgeId = format.installIdOf(inbound.clientId, username);
      if (!bridgeId) return;
      const at = now();
      if (inbound.payload === null) {
        if (safeIncident(username, bridgeId)) return;
        queue(username, bridgeId, { kind: 'offline', at });
        return;
      }
      const read = format.readOnline(inbound.payload);
      if (!read) return;
      if (seen.size < settings.maxPending) seen.add(keyOf(username, bridgeId));
      queue(username, bridgeId, {
        kind: 'online',
        at,
        version: VERSION.test(read.version) ? read.version : 'unknown',
        devices: read.inventory === 'valid' ? read.devices.length : null,
        run: runHash(read.runId),
      });
    } catch (e) {
      // Recording never gets in the way of messages
    }
  }

  function safeIncident(username, bridgeId) {
    try {
      return Boolean(settings.incident(username, bridgeId));
    } catch (e) {
      return true;
    }
  }

  function connected() {
    seen = new Set();
    view.connected = true;
    view.reconciled = false;
    planReconcile(settings.reconcileMs);
  }

  function disconnected() {
    if (view.connected) view.lostAt = now();
    view.connected = false;
    if (reconcileTimer) clearTimeout(reconcileTimer);
    reconcileTimer = null;
  }

  function planReconcile(delay) {
    if (reconcileTimer) clearTimeout(reconcileTimer);
    reconcileTimer = setTimeout(() => {
      reconcileTimer = null;
      reconcileAsync();
    }, delay);
    if (reconcileTimer.unref) reconcileTimer.unref();
  }

  function availabilityGranted() {
    const states = settings.subscriptionState();
    if (!states) return true;
    const state = states[mqttTopics.AVAILABILITY_SUBSCRIPTION];
    return Boolean(state && state.state === 'granted');
  }

  /**
   * Bridges stored as online that were not in the replay become unknown
   * (since the web lost the broker). Resolves how many were queued.
   */
  async function reconcileAsync() {
    if (!settings.enabled()) return 0;
    if (!availabilityGranted()) {
      planReconcile(30 * SECOND_MS);
      return 0;
    }
    let queued = 0;
    try {
      const cursor = settings
        .collection()
        .find(
          { status: 'online' },
          { projection: { username: 1, bridgeId: 1 } }
        );
      for await (const doc of cursor) {
        const key = keyOf(doc.username, doc.bridgeId);
        if (seen.has(key) || pending.has(key)) continue;
        queue(doc.username, doc.bridgeId, { kind: 'unknown', at: view.lostAt });
        queued += 1;
      }
      view.reconciled = true;
      stats.reconciled += queued;
    } catch (e) {
      logger.log('warn', '[Bridges] Could not check bridges after a connect', {
        error: e.message,
      });
    }
    return queued;
  }

  // ------------------------------------------------------------ reading

  /**
   * Records for early answers (fast-answers.js): every record, so a bridge
   * stored as online or unknown keeps its account waiting until the replay
   * confirms it. At most LOAD_MAX, the newest by expiry, read in batches,
   * within LOAD_MS; past that the list is marked incomplete. Waits for
   * the database connection first.
   */
  async function loadAsync() {
    if (!settings.enabled()) return [];
    // Start-up loads before the database is connected wait for it
    await settings.connected();
    const out = [];
    const cursor = settings
      .collection()
      .find(
        {},
        {
          projection: {
            username: 1,
            bridgeId: 1,
            status: 1,
            since: 1,
            lastTrafficAt: 1,
          },
          // The newest first (the TTL index), and one more than the
          // limit to know whether any were left out
          sort: { expireAt: -1 },
          limit: settings.loadMax + 1,
          maxTimeMS: LOAD_MS,
        }
      )
      .batchSize(1000);
    for await (const doc of cursor) out.push(doc);
    // Over the limit: a record left out could be a bridge stored as online,
    // so the list is marked incomplete and early answers keep the rules
    // that need every record off (fast-answers.js), without trying again
    // every minute. Logged once.
    if (out.length > settings.loadMax) {
      out.length = settings.loadMax;
      out.incomplete = true;
      if (!overLoadLogged) {
        overLoadLogged = true;
        logger.log(
          'warn',
          '[Bridges] More records than early answers load: the rules for offline bridges and devices stay off',
          { limit: settings.loadMax }
        );
      }
    }
    return out;
  }

  /**
   * The account's bridges, first seen first ([] when off). account: with
   * _id and username. Records written for an older account with the same
   * username are left out.
   */
  async function forAccountAsync(account) {
    if (!account || typeof account.username !== 'string') return [];
    const docs = await settings
      .collection()
      .find({ username: account.username })
      .limit(settings.maxBridges + 1)
      .toArray();
    return docs
      .filter(
        (d) => !d.accountId || String(d.accountId) === String(account._id)
      )
      .map((d) => recent(d, now()))
      .sort(
        (a, b) =>
          new Date(a.firstSeen || 0) - new Date(b.firstSeen || 0) ||
          String(a.bridgeId).localeCompare(String(b.bridgeId))
      );
  }

  // Online periods of the last 30 days only, between daily trims
  function recent(doc, at) {
    if (!Array.isArray(doc.history)) return doc;
    const cutoff = at - HISTORY_MS;
    return {
      ...doc,
      history: doc.history.filter(
        (p) => !p.off || new Date(p.off).getTime() >= cutoff
      ),
    };
  }

  /** Writes what is held for the account now (before an export). */
  function flushAccountAsync(username) {
    return track(flushWritesAsync(username));
  }
  async function flushWritesAsync(username) {
    if (!(await ttlOkAsync())) return;
    if (writing) await writing.catch(() => {});
    for (const [key, entry] of [...pending]) {
      if (entry.username !== username) continue;
      release(key);
      await writeAsync(entry).catch(() => {
        stats.failed += 1;
      });
    }
  }

  /** The account's bridges as the export shows them. */
  async function exportAsync(account) {
    await flushAccountAsync(account.username);
    const iso = (d) => (d ? new Date(d).toISOString() : null);
    return (await forAccountAsync(account)).map((d) =>
      d.bridgeId === LEGACY
        ? { bridge: 'older add-in', lastAnswered: iso(d.lastTrafficAt) }
        : {
            bridge: d.bridgeId,
            addInVersion: d.version || null,
            devices: typeof d.devices === 'number' ? d.devices : null,
            status: d.status,
            since: iso(d.since),
            sinceApproximate: d.sinceApprox === true,
            firstSeen: iso(d.firstSeen),
            lastOnline: iso(d.lastOnlineAt),
            onlinePeriods: (d.history || []).map((p) => ({
              from: iso(p.on),
              to: iso(p.off),
            })),
          }
    );
  }

  const removeAsync = async (account) => {
    const collection = settings.collection();
    if (account._id !== undefined && account._id !== null)
      await collection.deleteMany({ accountId: account._id });
    if (typeof account.username === 'string' && account.username !== '')
      await collection.deleteMany({ username: account.username });
  };
  const countAsync = (account) =>
    typeof account.username === 'string'
      ? settings.collection().countDocuments({ username: account.username })
      : 0;

  /** Resolves when no write is under way (at most ms). */
  function idleAsync(ms = 10000) {
    if (!writing && sideWrites.size === 0) return Promise.resolve(true);
    let timer;
    return Promise.race([
      Promise.allSettled([writing, ...sideWrites]).then(() => true),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(false), ms);
        if (timer.unref) timer.unref();
      }),
    ]).finally(() => clearTimeout(timer));
  }

  // ------------------------------------------------------------ daily

  /** Online bridges keep their records; deleted accounts lose theirs. */
  async function dailyAsync() {
    // Nothing renewed or written before the TTL index is known to exist
    if (!(await ttlOkAsync())) return { moved: 0, trimmed: 0, removed: 0 };
    const collection = settings.collection();
    const at = now();
    // Only while the web can see the broker: a bridge marked online is
    // not renewed on a status the service cannot confirm
    const moved =
      view.connected && view.reconciled && settings.enabled()
        ? await collection.updateMany(
            { status: 'online' },
            { $set: { expireAt: new Date(at + KEEP_MS) } }
          )
        : { modifiedCount: 0 };
    // Periods older than 30 days go, also from records not written lately
    const trimmedAt = new Date(at);
    const old = await collection.updateMany(
      { 'history.off': { $lt: new Date(at - HISTORY_MS) } },
      [{ $set: { history: trimmed('$history', trimmedAt) } }]
    );
    let removed = 0;
    for await (const ids of settings.accounts.deletedIdBatches(1000)) {
      const result = await collection.deleteMany({ accountId: { $in: ids } });
      removed += result.deletedCount || 0;
    }
    return {
      moved: moved.modifiedCount || 0,
      trimmed: old.modifiedCount || 0,
      removed,
    };
  }

  /**
   * The records of the given account ids, as a Map from the id (a string)
   * to its records, oldest first; null while recording is off. Admin
   * Accounts reads one page of accounts at a time.
   */
  async function forAccountsAsync(ids, { maxTimeMS = 3000 } = {}) {
    if (!settings.enabled()) return null;
    const out = new Map();
    if (!ids.length) return out;
    const docs = await settings
      .collection()
      .find(
        { accountId: { $in: ids } },
        {
          projection: {
            accountId: 1,
            bridgeId: 1,
            status: 1,
            since: 1,
            version: 1,
            devices: 1,
            lastTrafficAt: 1,
            firstSeen: 1,
          },
          sort: { firstSeen: 1 },
          limit: ids.length * MAX_BRIDGES,
          maxTimeMS,
        }
      )
      .toArray();
    for (const d of docs) {
      const key = String(d.accountId);
      if (!out.has(key)) out.set(key, []);
      out.get(key).push(d);
    }
    return out;
  }

  /**
   * Counts over all stored records for Service analytics: online now,
   * offline for more than 24 hours, status unknown (older add-ins count
   * here, never as offline), and online bridges by add-in version. Null
   * while recording is off.
   */
  async function fleetAsync({ maxTimeMS = 3000 } = {}) {
    if (!settings.enabled()) return null;
    const dayAgo = new Date(now() - DAY_MS);
    const rows = await settings
      .collection()
      .aggregate(
        [
          {
            $group: {
              _id: {
                legacy: { $eq: ['$bridgeId', LEGACY] },
                status: '$status',
                version: {
                  $cond: [{ $eq: ['$status', 'online'] }, '$version', null],
                },
                long: {
                  $and: [
                    { $eq: ['$status', 'offline'] },
                    { $lt: ['$since', dayAgo] },
                  ],
                },
              },
              n: { $sum: 1 },
            },
          },
        ],
        { maxTimeMS }
      )
      .toArray();
    const out = {
      total: 0,
      online: 0,
      offline: 0,
      offline24h: 0,
      unknown: 0,
      legacy: 0,
      versions: [],
    };
    const byVersion = new Map();
    for (const { _id: k, n } of rows) {
      out.total += n;
      if (k.legacy) {
        out.legacy += n;
        out.unknown += n;
      } else if (k.status === 'online') {
        out.online += n;
        const v = k.version || 'unknown';
        byVersion.set(v, (byVersion.get(v) || 0) + n);
      } else if (k.status === 'offline') {
        out.offline += n;
        if (k.long) out.offline24h += n;
      } else out.unknown += n;
    }
    out.versions = [...byVersion]
      .map(([version, bridges]) => ({ version, bridges }))
      .sort((x, y) => y.bridges - x.bridges);
    return out;
  }

  async function ensureIndexesAsync() {
    const collection = settings.collection();
    // The TTL index first and on its own: without it nothing expires, so
    // nothing is recorded
    try {
      await collection.createIndex(
        { expireAt: 1 },
        { expireAfterSeconds: 0, name: 'bridges_ttl' }
      );
      ttlMissing = false;
      ttlReady = true;
    } catch (e) {
      ttlMissing = true;
      ttlReady = false;
      logger.log(
        'error',
        '[Bridges] Could not create the TTL index: bridges are not recorded'
      );
      return false;
    }
    try {
      await collection.createIndex(
        { username: 1, bridgeId: 1 },
        { unique: true, name: 'bridges_key' }
      );
      await collection.createIndex({ status: 1 }, { name: 'bridges_status' });
      await collection.createIndex(
        { bridgeId: 1 },
        {
          name: 'bridges_legacy',
          partialFilterExpression: { bridgeId: LEGACY },
        }
      );
      await collection.createIndex(
        { accountId: 1 },
        { name: 'bridges_account' }
      );
      return true;
    } catch (e) {
      logger.log('warn', '[Bridges] Could not create the indexes', {
        code: e.code === undefined ? null : e.code,
      });
      return false;
    }
  }

  /**
   * Listen to the web app's MQTT client. subscriptions: its
   * broker-subscriptions.js, whose availability grant starts the check
   * after a connect.
   */
  function attach(client, { subscriptions } = {}) {
    if (subscriptions) settings.subscriptionState = () => subscriptions.state();
    client.on('message', handle);
    client.on('connect', connected);
    client.on('close', disconnected);
    if (client.connected) connected();
    // Started whatever the flag says now (each write asks again), so
    // recording can start at its date with no restart
    ensureIndexesAsync();
    if (!dailyTimer) {
      const tidy = () =>
        dailyAsync().catch((e) =>
          logger.log('warn', '[Bridges] Daily tidy failed', {
            error: e.message,
          })
        );
      dailyTimer = setInterval(tidy, DAY_MS);
      if (dailyTimer.unref) dailyTimer.unref();
      // Also once soon after start, so a service restarted often still tidies
      const first = setTimeout(tidy, START_TIDY_MS);
      if (first.unref) first.unref();
    }
  }

  function stop() {
    for (const timer of [drainTimer, reconcileTimer])
      if (timer) clearTimeout(timer);
    if (dailyTimer) clearInterval(dailyTimer);
    drainTimer = reconcileTimer = dailyTimer = null;
  }

  /** What early answers read (services/fast-answers.js bridgeRecords). */
  const recordsForFastAnswers = () => ({
    enabled: (...who) => settings.enabled(...who),
    loadAsync,
    noteLegacy: (username, at) => noteLegacyAsync(username, at),
  });

  const summary = () =>
    Object.assign(
      { enabled: settings.enabled(), held: pending.size, seen: seen.size },
      stats
    );

  return {
    settings,
    stats,
    handle,
    connected,
    disconnected,
    reconcileAsync,
    noteLegacyAsync,
    loadAsync,
    forAccountAsync,
    flushAccountAsync,
    exportAsync,
    forgetAccount,
    removeAsync,
    countAsync,
    idleAsync,
    dailyAsync,
    fleetAsync,
    forAccountsAsync,
    ensureIndexesAsync,
    attach,
    stop,
    recordsForFastAnswers,
    summary,
    /** Resolves once nothing is held or being written (tests). */
    async settledAsync(limitMs = 5000) {
      const until = Date.now() + limitMs;
      while ((pending.size > 0 || writing || drainTimer) && Date.now() < until)
        await new Promise((resolve) => setTimeout(resolve, 5));
      if (writing) await writing.catch(() => {});
    },
  };
}

module.exports = Object.assign(createBridges(), {
  createBridges,
  whenConnected,
  enabledFromEnv,
  runHash,
  shortName,
  LEGACY,
  MAX_BRIDGES,
  KEEP_MS,
  WINDOW_MS,
  RECONCILE_MS,
  MAX_HISTORY,
});
