'use strict';
///////////////////////////////////////////////////////////////////////////
// The Unused accounts report (Admin, Unused accounts): counts to plan
// from, read-only. No user names, addresses, ids or lists leave this
// module, and it writes nothing, so it works in preview mode too.
// Superuser accounts and accounts being deleted are left out.
//
// Rows:
//   all            every other account
//   neverSetUp     no devices, and never linked: activeServices empty and
//                  no grant or token for the account in the OAuth models
//                  (models/oauth.js) or the Alexa event models
//                  (models/alexa-auth.js)
//   noUse          no lastSeen of any source, no firstResponse, and no
//                  access token issued to Alexa or Google since tracking
//                  started
//   silent         set up (devices or a link), but within the period no
//                  lastSeen of any source and no access token issued to
//                  Alexa or Google; for 3, 6 (the default observation
//                  period), 9 and 12 months
// Each row also counts its accounts with an unverified email.
//
// A link renewal: Alexa and Google refresh the tokens this site issued
// them, and each refresh creates a new access token, so the latest access
// token's creation time (its ObjectId) is when the link was last renewed.
// That shows Alexa or Google still holds the link, not that a person used
// it, so it is one signal among the others. The Alexa event tokens (the
// other direction) follow the app's own sends and are not counted as use.
//
// The add-in counts come from services/node-red-clients.js: in memory since
// the app started, so a count of now, not a history.
//
// Worked out from one pass over the accounts and one grouping per token
// collection, with a pause every few rows (pacer.js); each read stops
// waiting when the count stops, and has a server time limit. In the live app the
// Find unused accounts task (services/tasks/counts.js) counts it and
// keeps the last result in MongoDB (count-results.js), and the page shows
// it. In preview mode it is counted when the page is opened, and kept for
// 10 minutes.
///////////////////////////////////////////////////////////////////////////
const lastSeen = require('./last-seen');
const {
  createCountStore,
  createOnRequestCount,
  previewGate,
} = require('./count-results');
const {
  createPacer,
  createReads,
  forEachAsync,
  STEPS,
  BATCH_SIZE,
  MAX_TIME_MS,
} = require('./pacer');
const { SETTINGS, addMonths } = require('./inactive-accounts');

const CACHE_MS = 10 * 60 * 1000;
const PERIODS = [3, 6, 9, 12];
const DEFAULT_PERIOD = 6;
const TOP_VERSIONS = 5;

const row = () => ({ count: 0, unverified: 0 });

function createReport({
  models = () => {
    const oauth = require('../models/oauth');
    const alexa = require('../models/alexa-auth');
    return {
      Account: require('../models/account'),
      Devices: require('../models/devices'),
      linkModels: [
        oauth.GrantCode,
        oauth.AccessToken,
        oauth.RefreshToken,
        alexa.AlexaAuthGrantCode,
        alexa.AlexaAuthAccessToken,
        alexa.AlexaAuthRefreshToken,
      ],
      AccessToken: oauth.AccessToken,
    };
  },
  nodeRedClients = () => require('./node-red-clients'),
  clock = () => new Date(),
  cacheMs = CACHE_MS,
  trackingStart = SETTINGS.trackingStart,
  store = createCountStore({ id: 'unused-accounts' }),
  gate,
} = {}) {
  /**
   * The add-in counts: online now by version, and older add-ins without
   * availability messages.
   */
  function addIns() {
    const s = nodeRedClients().summary();
    const top = s.versions.slice(0, TOP_VERSIONS);
    const other = s.versions
      .slice(TOP_VERSIONS)
      .reduce((n, v) => n + v.clients, 0);
    return {
      // Counted only while the broker grants the availability subscription,
      // as on the Statistics page (services/admin-health.js)
      counted:
        s.availabilityRead === true && s.availabilitySubscription === 'granted',
      subscription: s.availabilitySubscription || null,
      accountsOnline: s.accountsOnline,
      clientsOnline: s.clientsOnline,
      versions: other ? top.concat({ version: 'other', clients: other }) : top,
      withoutAvailability24h: s.withoutAvailability24h,
    };
  }

  /** Counts; stops at its next pause when signal is aborted. */
  async function computeAsync({ signal } = {}) {
    const reads = createReads({ signal });
    try {
      return await countAsync(reads, signal);
    } finally {
      // After a stop the reads still going get a short while to settle
      await reads.settledAsync();
    }
  }

  async function countAsync(reads, signal) {
    const { Account, Devices, linkModels, AccessToken } = models();
    const now = clock();
    const rows = createPacer({ signal, every: STEPS.rows });
    // A grouping read in batches, each row given to fn, with pauses
    const grouped = (Model, pipeline, fn) =>
      forEachAsync(
        reads.each(
          Model.aggregate(pipeline, { maxTimeMS: MAX_TIME_MS }).cursor({
            batchSize: BATCH_SIZE,
          })
        ),
        fn,
        rows
      );
    const linked = new Set();
    for (const Model of linkModels) {
      await grouped(
        Model,
        [{ $match: { user: { $ne: null } } }, { $group: { _id: '$user' } }],
        (u) => linked.add(String(u._id))
      );
    }
    // When each account's link was last renewed (latest access token)
    const renewed = new Map();
    await grouped(
      AccessToken,
      [
        { $match: { user: { $ne: null } } },
        { $group: { _id: '$user', last: { $max: '$_id' } } },
      ],
      (r) => renewed.set(String(r._id), r.last.getTimestamp())
    );
    const withDevices = new Set();
    await grouped(Devices, [{ $group: { _id: '$username' } }], (d) =>
      withDevices.add(d._id)
    );
    const periods = PERIODS.map((months) => {
      const since = addMonths(now, -months);
      return {
        months,
        since,
        sinceDay: lastSeen.dayOf(since),
        highlighted: months === DEFAULT_PERIOD,
        incomplete: since < trackingStart,
        ...row(),
      };
    });
    const counts = { all: row(), neverSetUp: row(), noUse: row() };
    const add = (r, unverified) => {
      r.count += 1;
      if (unverified) r.unverified += 1;
    };
    const cursor = Account.find(
      {
        superuser: { $ne: true },
        admin: { $ne: true },
        type: { $ne: 'service' },
        'deleting.at': null,
      },
      null,
      { maxTimeMS: MAX_TIME_MS }
    )
      .select('username isVerified activeServices lastSeen firstResponse')
      .lean()
      .cursor({ batchSize: BATCH_SIZE });
    const pass = createPacer({ signal, every: STEPS.accounts });
    // The loop closes the cursor when it ends (reads.each)
    for await (const a of reads.each(cursor)) {
      if (pass.due()) await pass.pause();
      const id = String(a._id);
      const unverified = a.isVerified !== true;
      add(counts.all, unverified);
      const setUp =
        withDevices.has(a.username) ||
        (Array.isArray(a.activeServices) && a.activeServices.length > 0) ||
        linked.has(id);
      const seen = lastSeen.latestOf(a.lastSeen);
      const token = renewed.get(id);
      if (!setUp) add(counts.neverSetUp, unverified);
      if (!seen && !a.firstResponse && !(token && token >= trackingStart))
        add(counts.noUse, unverified);
      if (!setUp) continue;
      for (const p of periods) {
        const used =
          (seen && seen >= p.sinceDay) || (token && token >= p.since);
        if (!used) add(p, unverified);
      }
    }
    return {
      at: now,
      trackingStart,
      rows: counts,
      periods: periods.map(({ sinceDay, ...p }) => p),
    };
  }

  // Preview mode: counted when the page is opened
  const onRequest = createOnRequestCount({
    name: 'Unused Accounts',
    countAsync: ({ signal }) => computeAsync({ signal }),
    clock,
    cacheMs,
    gate,
  });

  const withAddIns = (value, cached) =>
    Object.assign({ cached }, value, { addIns: addIns() });

  /**
   * Counted when asked (preview mode), kept for cacheMs; refresh counts
   * again. Once stopped with nothing counted: { unavailable: true }.
   */
  async function getAsync({ refresh = false } = {}) {
    const { value, fresh, unavailable } = await onRequest.getAsync({
      refresh,
    });
    if (unavailable) return { unavailable: true };
    return withAddIns(value, !fresh);
  }

  /**
   * The count of the Find unused accounts task: counts, and keeps the
   * result when live() is still true. Resolves the run's summary.
   */
  async function countAndSaveAsync({
    signal,
    live = () => true,
    runId,
    previewAsync,
  } = {}) {
    const started = Date.now();
    const value = await computeAsync({ signal });
    // What Delete unused accounts would do now (Find unused accounts):
    // { warnings, reminders, deletions }, counts only
    if (previewAsync) value.deletionPreview = await previewAsync();
    const countMs = Date.now() - started;
    if (live()) await store.saveAsync({ at: value.at, value, runId });
    const summary = { accounts: value.rows.all.count, countMs };
    if (value.deletionPreview)
      Object.assign(summary, {
        unusedForAYear:
          (value.periods.find((p) => p.months === 12) || {}).count || 0,
        warnings: value.deletionPreview.warnings,
        reminders: value.deletionPreview.reminders,
        deletions: value.deletionPreview.deletions,
      });
    return summary;
  }

  /** The stored report with the add-in counts, or null when none is stored. */
  async function storedAsync() {
    const stored = await store.readAsync();
    return stored ? withAddIns(stored.value, true) : null;
  }

  return {
    store,
    getAsync,
    countAndSaveAsync,
    storedAsync,
    computeAsync,
    clearCache: onRequest.clear,
    stopAsync: onRequest.stopAsync,
  };
}

// One preview count at a time, this one or Statistics
module.exports = Object.assign(createReport({ gate: previewGate }), {
  createReport,
  PERIODS,
  DEFAULT_PERIOD,
  CACHE_MS,
});
