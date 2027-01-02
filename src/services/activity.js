'use strict';
const config = require('../config/settings');
///////////////////////////////////////////////////////////////////////////
// Account history: per-account daily counts, kept in memory and written
// once an hour
///////////////////////////////////////////////////////////////////////////
// What the service did for each account, per UTC day, for troubleshooting
// (My Account) and for running the service (the busiest accounts on the
// admin pages). Counts only: never device names, ids or message content.
// Only while RECORD_TRAFFIC=1, which waits for the privacy notice that
// describes it; without it nothing is counted or written.
//
// Fields of an accountdays document (_id "<accountId>:<YYYY-MM-DD>", a: the
// account id, d: the day, fl: the ids of the flushes applied to it):
//   c.<a|g>.<outcome>  commands by outcome: ok, nodeRedError, timeout,
//                      late, bridgeOffline, deviceOffline, notAnswering,
//                      unknownDevice,
//                      refused (invalid value or a challenge), failed
//   su                 state updates received from the account's Node-RED
//   sr.<a|g>           state reports sent to Alexa (ChangeReport) and
//                      Google (Report State)
//   q.<a|g>            state queries (Alexa ReportState through /getstate,
//                      Google QUERY)
//   disc.<a|g>         discovery (Alexa) and SYNC (Google) requests
//   dl                 device list requests from the add-in
//   dn.<a|g>           device change notifications (Alexa AddOrUpdateReport,
//                      Google Request Sync)
//   l.<a|g>.t.<bucket> command times: the web's whole handling time, in the
//                      buckets of services/metrics.js (le5 ... le2000, inf)
//   l.<a|g>.avg.<r|n>.{n,total,service,node_red,relay}
//                      count and sums of ms per part, for commands answered
//                      in time with every part measured; r: with the
//                      skill relay time (Alexa, valid header), n: without
// a = Alexa, g = Google. Superusers and disabled accounts are not counted.
//
// In memory: one map keyed by account id (API requests know it) and one
// keyed by username (MQTT messages know only that), each holding counts
// per UTC day of the event. At most MAX_ENTRIES accounts: past it, new
// accounts are dropped until the next write and the day is marked.
//
// The hourly write (and the write on SIGTERM), one at a time:
//   1. usernames are resolved to ids, 1,000 a query; a username with no
//      account, or a superuser or disabled account, is dropped;
//   2. accounts being deleted are dropped: an in-memory fence set by the
//      deletion, and the durable deletedaccounts record;
//   3. one unordered bulkWrite of upserts, 1,000 a batch. Each carries the
//      flush's id and matches only a document that has not applied it, so
//      a retried operation that already landed matches nothing and fails
//      on the duplicate _id, which counts as applied. Only operations
//      reported as failed are retried; one still failing after 3 hours is
//      dropped and its day marked;
//   4. every account written is checked again: the buckets written for one
//      that no longer exists, or is being deleted, are removed.
// A start-up after a stop without the final write marks the days since the
// last write as possibly incomplete (usagedays gaps.uncleanStop). A TTL
// index removes documents 30 days after their day.
//
// Running totals (accounts.lifetime: since, commands, stateUpdates,
// through): once a day, from 04:00 UTC (after the 3-hour retry window),
// each account's totals for the days not yet added are added to its
// account record. A day is added only while through is before it, so a
// rerun never counts a day twice.
///////////////////////////////////////////////////////////////////////////
const crypto = require('crypto');
const mongoose = require('mongoose');
const logger = require('../loaders/logger');
const { bucketField } = require('./metrics');

const MAX_ENTRIES = 200000;
const BATCH = 1000;
const RETRY_KEEP_MS = 3 * 60 * 60 * 1000;
const RETRY_AFTER_MS = 5 * 60 * 1000;
const FENCE_MS = 60 * 60 * 1000;
const RETENTION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const LIFETIME_HOUR_UTC = 4;
const TTL_INDEX = 'accountdays_d_ttl';
const STATE_ID = 'activity';
const MAX_GAP_DAYS = 31;

const PLATFORM = { alexa: 'a', google: 'g' };
const OUTCOME = {
  success: 'ok',
  nodeRedError: 'nodeRedError',
  timeout: 'timeout',
  late: 'late',
  bridgeOffline: 'bridgeOffline',
  deviceOffline: 'deviceOffline',
  notAnswering: 'notAnswering',
  unknownDevice: 'unknownDevice',
  invalidValue: 'refused',
  challenge: 'refused',
  failed: 'failed',
};
const PARTS = ['total', 'service', 'node_red', 'relay'];

// The flag notice-recording (config/features.js); never in preview mode.
// enabled(): whether any account may be recorded now (timers and shared
// work only); enabled(account or username): whether this account's data
// is recorded, asked at capture and again before each write (an
// early-access account's at once; config/features.js)
const enabledFromEnv = (...who) =>
  require('../config/features').accountOrAnyone(require('../config/features').recording, who);
const dayOf = (date) => new Date(date).toISOString().slice(0, 10);
const dayDate = (day) => new Date(day + 'T00:00:00Z');
/** The _id range of one account's documents. */
const rangeOf = (id) => ({ $gte: String(id) + ':', $lt: String(id) + ';' });
const asObjectId = (id) =>
  mongoose.Types.ObjectId.isValid(String(id)) &&
  /^[0-9a-fA-F]{24}$/.test(String(id))
    ? new mongoose.Types.ObjectId(String(id))
    : String(id);

function defaultAccounts() {
  const Account = () => require('../models/account');
  return {
    findByNamesAsync: (names) =>
      Account()
        .find({ username: { $in: names } })
        .select('_id username superuser active')
        .lean(),
    findByIdsAsync: (ids) =>
      Account()
        .find({ _id: { $in: ids.map(asObjectId) } })
        .select('_id username deleting superuser active')
        .lean(),
    bulkAsync: (ops) => Account().collection.bulkWrite(ops, { ordered: false }),
  };
}
const defaultDeleted = async (ids) => {
  const DeletedAccount = require('../models/deleted-account');
  const rows = await DeletedAccount.find({ _id: { $in: ids.map(asObjectId) } })
    .select('_id')
    .lean();
  return new Set(rows.map((r) => String(r._id)));
};

/** The operations of a bulk write that failed, by index (applied: 11000). */
function failedIndexes(error, count) {
  const list =
    error && (error.writeErrors || (error.result && error.result.writeErrors));
  const errors = !list ? [] : Array.isArray(list) ? list : [list];
  // No detail about which operations failed: none is confirmed, so all
  // are tried again (each is idempotent through its flush id)
  if (errors.length === 0) return Array.from({ length: count }, (_, i) => i);
  return errors
    .filter(
      (e) => (e.code !== undefined ? e.code : e.err && e.err.code) !== 11000
    )
    .map((e) => (e.index !== undefined ? e.index : e.err && e.err.index))
    .filter((i) => Number.isInteger(i));
}

/**
 * options: enabled(), now() (a Date), collection() (accountdays),
 * stateCollection() (activitystate), usageCollection() (usagedays),
 * accounts (findByNamesAsync, findByIdsAsync, bulkAsync), deletedAsync(ids)
 * (a Set of ids deleted), maxEntries, batch, retryKeepMs.
 */
function createActivity(options = {}) {
  const settings = Object.assign(
    {
      enabled: (...who) => enabledFromEnv(...who),
      now: () => new Date(),
      collection: () => mongoose.connection.collection('accountdays'),
      stateCollection: () => mongoose.connection.collection('activitystate'),
      usageCollection: () => mongoose.connection.collection('usagedays'),
      accounts: defaultAccounts(),
      deletedAsync: defaultDeleted,
      maxEntries: MAX_ENTRIES,
      batch: BATCH,
      retryKeepMs: RETRY_KEEP_MS,
      retryAfterMs: RETRY_AFTER_MS,
      fenceMs: FENCE_MS,
      serviceUser: () => config.get().MQTT_USER,
    },
    options
  );
  // key -> Map day -> Map field -> n
  let byId = new Map();
  let byName = new Map();
  let capped = new Set(); // days with counts dropped for the cap
  let droppedEvents = 0;
  // Failed operations: { op, id, day, since }
  let retries = [];
  const fenceIds = new Map();
  const fenceNames = new Map();
  let writing = null;
  let queued = null;
  let hourTimer = null;
  let retryTimer = null;
  let started = false;
  const stats = {
    flushes: 0,
    written: 0,
    retried: 0,
    dropped: 0,
    capped: 0,
    removedAfter: 0,
  };

  const time = () => settings.now().getTime();
  function fenced(map, key) {
    const until = map.get(key);
    if (until === undefined) return false;
    if (until > time()) return true;
    map.delete(key);
    return false;
  }

  /**
   * Adds n to field for who ({ id } or { username }, or an account with
   * _id and username) on the day of now. Never throws.
   */
  function add(who, field, n = 1) {
    try {
      // Per account: an early-access account is known by its username
      if (!who || !(n > 0) || !settings.enabled(who)) return;
      const id = who.id !== undefined ? who.id : who._id;
      const username = who.username;
      let map;
      let key;
      if (id !== undefined && id !== null && String(id) !== '') {
        key = String(id);
        if (fenced(fenceIds, key)) return;
        map = byId;
      } else if (typeof username === 'string' && username !== '') {
        if (username === settings.serviceUser()) return;
        key = username;
        if (fenced(fenceNames, key)) return;
        map = byName;
      } else return;
      const day = dayOf(settings.now());
      let days = map.get(key);
      if (!days) {
        if (byId.size + byName.size >= settings.maxEntries) {
          droppedEvents += 1;
          capped.add(day);
          return;
        }
        days = new Map();
        map.set(key, days);
      }
      let counts = days.get(day);
      if (!counts) days.set(day, (counts = new Map()));
      counts.set(field, (counts.get(field) || 0) + n);
    } catch (e) {
      // Counting never fails the request it counts
    }
  }

  const P = (platform) => PLATFORM[platform];

  /** A command's outcome for the account. */
  function command(who, platform, outcome) {
    if (!P(platform) || !OUTCOME[outcome]) return;
    add(who, 'c.' + P(platform) + '.' + OUTCOME[outcome]);
  }

  /**
   * A command's times: totalMs (the web's handling time), and for the
   * averages cohort ('r' with relay, 'n' without, or null) the parts in ms.
   */
  function timed(who, platform, { totalMs, cohort, parts = {} }) {
    if (!P(platform) || !Number.isFinite(totalMs)) return;
    const base = 'l.' + P(platform) + '.';
    add(who, base + 't.' + bucketField(totalMs));
    if (cohort !== 'r' && cohort !== 'n') return;
    add(who, base + 'avg.' + cohort + '.n');
    const values = Object.assign({}, parts, { total: totalMs });
    for (const part of PARTS)
      if (Number.isFinite(values[part]))
        add(
          who,
          base + 'avg.' + cohort + '.' + part,
          Math.max(0, Math.round(values[part]))
        );
  }

  const perPlatform = (prefix) => (who, platform) => {
    if (P(platform)) add(who, prefix + '.' + P(platform));
  };

  // ------------------------------------------------------------ writing

  async function resolveNamesAsync(names) {
    const found = new Map();
    for (let i = 0; i < names.length; i += settings.batch) {
      const rows = await settings.accounts.findByNamesAsync(
        names.slice(i, i + settings.batch)
      );
      for (const r of rows || [])
        if (r && r.superuser !== true && r.active !== false)
          found.set(r.username, String(r._id));
    }
    return found;
  }

  function merge(into, key, days) {
    let mine = into.get(key);
    if (!mine) into.set(key, (mine = new Map()));
    for (const [day, counts] of days) {
      let c = mine.get(day);
      if (!c) mine.set(day, (c = new Map()));
      for (const [field, n] of counts) c.set(field, (c.get(field) || 0) + n);
    }
  }

  async function markGapAsync(day, reason) {
    try {
      await settings.usageCollection().updateOne(
        { _id: day },
        {
          $inc: { ['gaps.' + reason]: 1 },
          $setOnInsert: { day: dayDate(day) },
        },
        { upsert: true }
      );
    } catch (e) {
      logger.log('warn', '[Activity] Could not mark a day as incomplete', {
        error: e.message,
      });
    }
  }

  async function sendAsync(list) {
    const applied = [];
    const failed = [];
    for (let i = 0; i < list.length; i += settings.batch) {
      const batch = list.slice(i, i + settings.batch);
      let bad = [];
      try {
        await settings.collection().bulkWrite(
          batch.map((r) => r.op),
          { ordered: false }
        );
      } catch (e) {
        bad = failedIndexes(e, batch.length);
        logger.log(
          'warn',
          '[Activity] Some account history could not be written',
          {
            failed: bad.length,
            error: e.code || e.name,
          }
        );
      }
      const badSet = new Set(bad);
      batch.forEach((r, index) =>
        (badSet.has(index) ? failed : applied).push(r)
      );
    }
    return { applied, failed };
  }

  async function writeAsync() {
    // Nothing held: nothing written (an export asks for a write first)
    if (
      byId.size === 0 &&
      byName.size === 0 &&
      retries.length === 0 &&
      capped.size === 0
    ) {
      await lifetimeIfDueAsync();
      return;
    }
    if (!(await ensureIndexAsync())) {
      // Held for the index, within the cap of accounts and for at most a
      // day after their own day, as after a failed lookup
      await ageHeldAsync();
      return;
    }
    const ids = byId;
    const names = byName;
    const cappedDays = capped;
    const dropped = droppedEvents;
    byId = new Map();
    byName = new Map();
    capped = new Set();
    droppedEvents = 0;
    stats.flushes += 1;
    for (const day of cappedDays) await markGapAsync(day, 'capped');
    if (dropped > 0) {
      stats.capped += dropped;
      logger.log(
        'warn',
        '[Activity] Account history dropped: too many accounts this hour',
        {
          events: dropped,
        }
      );
    }
    const all = new Map();
    for (const [id, days] of ids) merge(all, id, days);
    if (names.size > 0) {
      let found = new Map();
      try {
        found = await resolveNamesAsync([...names.keys()]);
      } catch (e) {
        // Kept for the next write, within the same cap as new counts and
        // for at most a day after their own day; past that they are
        // dropped and the day marked
        const oldest = dayOf(settings.now().getTime() - DAY_MS);
        const lost = new Set();
        for (const [name, days] of names) {
          const keep = new Map();
          for (const [day, counts] of days)
            if (day >= oldest) keep.set(day, counts);
            else lost.add(day);
          if (keep.size === 0) continue;
          if (
            !byName.has(name) &&
            byId.size + byName.size >= settings.maxEntries
          ) {
            for (const day of keep.keys()) lost.add(day);
            continue;
          }
          merge(byName, name, keep);
        }
        for (const day of lost) {
          stats.dropped += 1;
          await markGapAsync(day, 'dropped');
        }
        logger.log('warn', '[Activity] Could not look up accounts', {
          error: e.message,
        });
      }
      for (const [name, days] of names) {
        const id = found.get(name);
        if (id && !fenced(fenceNames, name)) merge(all, id, days);
      }
    }
    // Fences: in memory, then the durable deletion record
    for (const id of [...all.keys()]) if (fenced(fenceIds, id)) all.delete(id);
    const keys = [...all.keys()];
    for (let i = 0; i < keys.length; i += settings.batch) {
      try {
        const gone = await settings.deletedAsync(
          keys.slice(i, i + settings.batch)
        );
        for (const id of gone) all.delete(id);
      } catch (e) {
        // Checked again after the write (step 4)
      }
    }
    // Eligibility before the write: gone, being deleted, a superuser, a
    // disabled account or one no longer recorded (the flag or early
    // access changed since the count) is not written
    const ids2 = [...all.keys()];
    for (let i = 0; i < ids2.length; i += settings.batch) {
      const part = ids2.slice(i, i + settings.batch);
      try {
        const rows = await settings.accounts.findByIdsAsync(part);
        const ok = new Set(
          (rows || [])
            .filter(
              (r) =>
                !(r.deleting && r.deleting.at) &&
                r.superuser !== true &&
                r.active !== false &&
                settings.enabled({ _id: r._id, username: r.username })
            )
            .map((r) => String(r._id))
        );
        for (const id of part)
          if (!ok.has(id)) {
            all.delete(id);
            stats.removedAfter += 1;
          }
      } catch (e) {
        // Checked again after the write
      }
    }
    for (const map of [fenceIds, fenceNames])
      for (const key of [...map.keys()]) fenced(map, key);
    const flushId = crypto.randomBytes(8).toString('hex');
    const since = time();
    const list = [];
    for (const [id, days] of all) {
      for (const [day, counts] of days) {
        const inc = {};
        for (const [field, n] of counts) inc[field] = n;
        const _id = id + ':' + day;
        list.push({
          id,
          day,
          since,
          op: {
            updateOne: {
              filter: { _id, fl: { $ne: flushId } },
              update: {
                $inc: inc,
                $push: { fl: flushId },
                $setOnInsert: { a: asObjectId(id), d: dayDate(day) },
              },
              upsert: true,
            },
          },
        });
      }
    }
    // Earlier failures (with their own flush ids), unless fenced since
    let again = retries.filter((r) => !fenced(fenceIds, r.id));
    retries = [];
    const retryIds = [...new Set(again.map((r) => r.id))];
    for (let i = 0; i < retryIds.length; i += settings.batch) {
      try {
        const gone = await settings.deletedAsync(
          retryIds.slice(i, i + settings.batch)
        );
        if (gone && gone.size) again = again.filter((r) => !gone.has(r.id));
      } catch (e) {
        // Checked again after the write
      }
    }
    stats.retried += again.length;
    const { applied, failed } = await sendAsync(again.concat(list));
    stats.written += applied.length;
    const now = time();
    for (const r of failed) {
      if (now - r.since >= settings.retryKeepMs) {
        stats.dropped += 1;
        await markGapAsync(r.day, 'dropped');
      } else retries.push(r);
    }
    // Bounded like the counts in memory: the oldest dropped first
    if (retries.length > settings.maxEntries) {
      retries.sort((x, y) => x.since - y.since);
      const over = retries.splice(0, retries.length - settings.maxEntries);
      stats.dropped += over.length;
      for (const day of new Set(over.map((r) => r.day)))
        await markGapAsync(day, 'dropped');
    }
    await checkWrittenAsync(applied);
    if (retries.length > 0 && !retryTimer && started) {
      retryTimer = setTimeout(() => {
        retryTimer = null;
        flushAsync();
      }, settings.retryAfterMs);
      if (retryTimer.unref) retryTimer.unref();
    }
    try {
      await settings
        .stateCollection()
        .updateOne(
          { _id: STATE_ID },
          { $set: { lastFlushAt: unwrittenSince() } },
          { upsert: true }
        );
    } catch (e) {
      // The next write records it
    }
    await lifetimeIfDueAsync();
  }

  // Step 4: remove what was written for an account deleted meanwhile
  async function checkWrittenAsync(applied) {
    const byAccount = new Map();
    for (const r of applied) {
      if (!byAccount.has(r.id)) byAccount.set(r.id, []);
      byAccount.get(r.id).push(r.id + ':' + r.day);
    }
    const ids = [...byAccount.keys()];
    for (let i = 0; i < ids.length; i += settings.batch) {
      const part = ids.slice(i, i + settings.batch);
      try {
        const rows = await settings.accounts.findByIdsAsync(part);
        // Gone or being deleted meanwhile (also by the durable record)
        const live = new Set(
          (rows || [])
            .filter((r) => !(r.deleting && r.deleting.at))
            .map((r) => String(r._id))
        );
        let gone = new Set();
        try {
          gone = (await settings.deletedAsync(part)) || new Set();
        } catch (e) {
          // The account lookup above still applies
        }
        const remove = part.filter(
          (id) => !live.has(id) || gone.has(id) || fenced(fenceIds, id)
        );
        if (remove.length === 0) continue;
        const docs = [].concat(...remove.map((id) => byAccount.get(id)));
        await settings.collection().deleteMany({ _id: { $in: docs } });
        stats.removedAfter += docs.length;
      } catch (e) {
        logger.log(
          'warn',
          '[Activity] Could not check accounts after a write',
          { error: e.message }
        );
      }
    }
  }

  /**
   * Writes what is in memory. One write runs at a time; one asked for
   * while one runs waits for it, and at most one waits. Never rejects.
   */
  function flushAsync() {
    if (!writing) {
      writing = writeAsync()
        .catch((e) =>
          logger.log('warn', '[Activity] Account history write failed', {
            error: e.message,
          })
        )
        .finally(() => {
          writing = null;
        });
      return writing;
    }
    if (!queued) {
      queued = writing.then(() => {
        queued = null;
        return flushAsync();
      });
    }
    return queued;
  }

  /** Resolves when no write is running (at most ms). */
  function idleAsync(ms = 10000) {
    const busy = queued || writing;
    if (!busy) return Promise.resolve(true);
    let timer;
    return Promise.race([
      busy.then(() => true),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(false), ms);
        if (timer.unref) timer.unref();
      }),
    ]).finally(() => clearTimeout(timer));
  }

  // ------------------------------------------------------------ lifetime

  let lifetimeRunning = false;
  async function lifetimeIfDueAsync() {
    if (!settings.enabled() || lifetimeRunning) return;
    const now = settings.now();
    if (now.getUTCHours() < LIFETIME_HOUR_UTC) return;
    lifetimeRunning = true;
    try {
      await addLifetimeAsync(dayOf(now.getTime() - DAY_MS));
    } catch (e) {
      logger.log('warn', '[Activity] Could not add running totals', {
        error: e.message,
      });
    } finally {
      lifetimeRunning = false;
    }
  }

  /**
   * Adds each account's totals for every day after the last one added up
   * to through (a day, YYYY-MM-DD), at most 30 days back. Resolves the
   * days added.
   */
  async function addLifetimeAsync(through) {
    const state =
      (await settings.stateCollection().findOne({ _id: STATE_ID })) || {};
    let from = state.lifetimeThrough
      ? dayOf(dayDate(state.lifetimeThrough).getTime() + DAY_MS)
      : through;
    const earliest = dayOf(
      dayDate(through).getTime() - (RETENTION_DAYS - 1) * DAY_MS
    );
    if (from < earliest) from = earliest;
    const added = [];
    for (
      let day = from;
      day <= through;
      day = dayOf(dayDate(day).getTime() + DAY_MS)
    ) {
      // Not past a day whose counts are still to be written, nor past a
      // failed update: the next run adds them (accounts already added are
      // skipped by their own lifetime.through)
      if (retries.some((r) => r.day <= day) || heldUpTo(day)) break;
      if (!(await addLifetimeDayAsync(day))) break;
      await settings
        .stateCollection()
        .updateOne(
          { _id: STATE_ID },
          { $set: { lifetimeThrough: day } },
          { upsert: true }
        );
      added.push(day);
    }
    return added;
  }

  async function ageHeldAsync() {
    const oldest = dayOf(settings.now().getTime() - DAY_MS);
    const lost = new Set();
    for (const map of [byId, byName])
      for (const [key, days] of [...map]) {
        for (const day of [...days.keys()])
          if (day < oldest) {
            days.delete(day);
            lost.add(day);
          }
        if (days.size === 0) map.delete(key);
      }
    for (const day of lost) {
      stats.dropped += 1;
      await markGapAsync(day, 'dropped');
    }
  }

  // Counts still in memory (an account lookup that failed keeps them) for
  // the day or an earlier one: the running totals wait for them
  function heldUpTo(day) {
    for (const map of [byId, byName])
      for (const days of map.values())
        for (const d of days.keys()) if (d <= day) return true;
    return false;
  }

  async function addLifetimeDayAsync(day) {
    const date = dayDate(day);
    const cursor = settings
      .collection()
      .find({ d: date }, { projection: { a: 1, c: 1, su: 1 } });
    let ops = [];
    let ok = true;
    const send = async () => {
      if (ops.length === 0) return;
      const batch = ops;
      ops = [];
      try {
        await settings.accounts.bulkAsync(batch);
      } catch (e) {
        // A failed update stays before through and is added by a rerun
        ok = false;
        logger.log(
          'warn',
          '[Activity] Some running totals could not be added',
          { error: e.code || e.name }
        );
      }
    };
    for await (const doc of cursor) {
      let commands = 0;
      for (const byOutcome of Object.values(doc.c || {}))
        for (const n of Object.values(byOutcome || {}))
          if (n > 0) commands += n;
      const stateUpdates = doc.su > 0 ? doc.su : 0;
      if (!doc.a || (commands === 0 && stateUpdates === 0)) continue;
      ops.push({
        updateOne: {
          filter: {
            _id: doc.a,
            $or: [
              { 'lifetime.through': { $lt: date } },
              { 'lifetime.through': { $exists: false } },
            ],
          },
          update: {
            $inc: {
              'lifetime.commands': commands,
              'lifetime.stateUpdates': stateUpdates,
            },
            $set: { 'lifetime.through': date },
            $min: { 'lifetime.since': date },
          },
        },
      });
      if (ops.length >= settings.batch) await send();
    }
    await send();
    return ok;
  }

  // ------------------------------------------------------------ the rest

  /**
   * The account is being deleted: its counts in memory are dropped (by id
   * and by username), queued retries for it too, and anything new for it
   * is refused for an hour.
   */
  function forgetAccount(account) {
    if (!account || !settings.enabled()) return;
    const until = time() + settings.fenceMs;
    if (account._id !== undefined && account._id !== null) {
      const id = String(account._id);
      byId.delete(id);
      fenceIds.set(id, until);
      retries = retries.filter((r) => r.id !== id);
    }
    if (typeof account.username === 'string' && account.username !== '') {
      byName.delete(account.username);
      fenceNames.set(account.username, until);
    }
  }

  /** The account's stored days, oldest first. */
  function readAsync(accountId) {
    return settings
      .collection()
      .find({ _id: rangeOf(accountId) })
      .sort({ _id: 1 })
      .toArray();
  }
  const removeAsync = (accountId) =>
    settings.collection().deleteMany({ _id: rangeOf(accountId) });
  const countAsync = (accountId) =>
    settings.collection().countDocuments({ _id: rangeOf(accountId) });

  // Nothing is written before the retention index is known to exist, so
  // nothing is kept past 30 days; the counts wait in memory (bounded) and
  // each write tries the index again
  let ttlReady = false;
  async function ensureIndexAsync() {
    if (ttlReady) return true;
    try {
      await settings
        .collection()
        .createIndex(
          { d: 1 },
          { name: TTL_INDEX, expireAfterSeconds: RETENTION_DAYS * 24 * 60 * 60 }
        );
      ttlReady = true;
      return true;
    } catch (e) {
      logger.log('warn', '[Activity] Could not create the retention index', {
        error: e.message,
      });
      return false;
    }
  }

  let nextAt = null;
  function scheduleHour() {
    const now = time();
    const next = Math.floor(now / HOUR_MS) * HOUR_MS + HOUR_MS;
    nextAt = next + 1000;
    hourTimer = setTimeout(
      () => {
        flushAsync().finally(() => {
          if (started) scheduleHour();
        });
      },
      next - now + 1000
    );
    if (hourTimer.unref) hourTimer.unref();
  }

  /**
   * Start-up: the retention index, the hourly write, and the days since a
   * stop without the final write marked as possibly incomplete.
   */
  async function startAsync() {
    // Started whatever the flag says now: each write asks again, so a
    // date, early access or a switch-off takes effect with no restart
    if (started) return;
    started = true;
    await ensureIndexAsync();
    try {
      const before = await settings
        .stateCollection()
        .findOneAndUpdate(
          { _id: STATE_ID },
          { $set: { open: true, startedAt: settings.now() } },
          { upsert: true, returnDocument: 'before' }
        );
      const doc =
        before && before.value !== undefined && before.ok !== undefined
          ? before.value
          : before;
      if (doc && doc.open === true) {
        const last = doc.lastFlushAt || doc.startedAt || settings.now();
        let day = dayOf(last);
        const today = dayOf(settings.now());
        for (let i = 0; i < MAX_GAP_DAYS && day <= today; i += 1) {
          await markGapAsync(day, 'uncleanStop');
          day = dayOf(dayDate(day).getTime() + DAY_MS);
        }
        logger.log(
          'warn',
          '[Activity] The last stop did not write account history; days marked'
        );
      }
    } catch (e) {
      logger.log(
        'warn',
        '[Activity] Could not read the account history state',
        { error: e.message }
      );
    }
    scheduleHour();
  }

  /** SIGTERM: stop the timers, write what is held, record a clean stop. */
  async function stopAsync() {
    const wasStarted = started;
    started = false;
    if (hourTimer) clearTimeout(hourTimer);
    if (retryTimer) clearTimeout(retryTimer);
    hourTimer = retryTimer = null;
    if (!wasStarted) return;
    await flushAsync();
    // What the final write could not write is lost: its days are marked
    const lost = new Set(retries.map((r) => r.day));
    for (const days of byName.values())
      for (const day of days.keys()) lost.add(day);
    for (const day of lost) await markGapAsync(day, 'dropped');
    retries = [];
    byName = new Map();
    try {
      await settings
        .stateCollection()
        .updateOne(
          { _id: STATE_ID },
          { $set: { open: false, lastFlushAt: settings.now() } },
          { upsert: true }
        );
    } catch (e) {
      // The next start marks the days
    }
  }

  // The earliest time with counts not yet written (now when none)
  function unwrittenSince() {
    let since = time();
    for (const r of retries) if (r.since < since) since = r.since;
    return new Date(since);
  }

  /** Whether counts for the account wait for a retry (the export says so). */
  function waiting(accountId) {
    const id = String(accountId);
    return retries.some((r) => r.id === id);
  }

  /** Counts held in memory, as { by: { key: { day: { field: n } } } } (tests). */
  function pending() {
    const out = (map) =>
      Object.fromEntries(
        [...map].map(([k, days]) => [
          k,
          Object.fromEntries(
            [...days].map(([d, c]) => [d, Object.fromEntries(c)])
          ),
        ])
      );
    return { byId: out(byId), byName: out(byName), retries: retries.length };
  }

  return {
    settings,
    stats,
    add,
    command,
    timed,
    stateUpdate: (username) => add({ username }, 'su'),
    stateReport: perPlatform('sr'),
    query: perPlatform('q'),
    discovery: perPlatform('disc'),
    deviceList: (who) => add(who, 'dl'),
    deviceChange: perPlatform('dn'),
    flushAsync,
    idleAsync,
    addLifetimeAsync,
    forgetAccount,
    readAsync,
    removeAsync,
    countAsync,
    ensureIndexAsync,
    startAsync,
    stopAsync,
    pending,
    waiting,
    size: () => byId.size + byName.size,
    /** When the next hourly write is due (ms), or null when not started. */
    nextFlushAt: () => (started ? nextAt : null),
  };
}

/** One stored day as the export shows it. */
function exportDay(doc) {
  const names = { a: 'alexa', g: 'google' };
  const per = (obj) =>
    Object.fromEntries(
      Object.entries(obj || {}).map(([k, v]) => [names[k] || k, v])
    );
  const latency = {};
  for (const [p, value] of Object.entries(doc.l || {})) {
    latency[names[p] || p] = {
      commandTimes: (value && value.t) || {},
      averages: Object.fromEntries(
        Object.entries((value && value.avg) || {}).map(([cohort, v]) => [
          cohort === 'r' ? 'withSkillRelay' : 'withoutSkillRelay',
          v,
        ])
      ),
    };
  }
  return {
    day: doc.d
      ? new Date(doc.d).toISOString().slice(0, 10)
      : String(doc._id).split(':')[1] || null,
    commands: per(doc.c),
    stateUpdates: doc.su || 0,
    stateReports: per(doc.sr),
    stateQueries: per(doc.q),
    discoveries: per(doc.disc),
    deviceListRequests: doc.dl || 0,
    deviceChangeNotifications: per(doc.dn),
    commandTimes: latency,
  };
}

module.exports = Object.assign(createActivity(), {
  createActivity,
  enabledFromEnv,
  exportDay,
  failedIndexes,
  rangeOf,
  dayOf,
  MAX_ENTRIES,
  RETENTION_DAYS,
  RETRY_KEEP_MS,
  TTL_INDEX,
  OUTCOME,
  PLATFORM,
});
