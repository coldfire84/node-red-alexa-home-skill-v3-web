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
// collection: in the live app every 10 minutes in the background
// (background-count.js), otherwise when the page is opened, and kept for
// 10 minutes.
///////////////////////////////////////////////////////////////////////////
const { setImmediate: yieldAsync } = require('node:timers/promises');
const lastSeen = require('./last-seen');
const { createBackgroundCount } = require('./background-count');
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
  intervalMs,
  firstDelayMs,
  waitMs,
} = {}) {
  /** The add-in counts: online now by version, and older add-ins without presence. */
  function addIns() {
    const s = nodeRedClients().summary();
    const top = s.versions.slice(0, TOP_VERSIONS);
    const other = s.versions
      .slice(TOP_VERSIONS)
      .reduce((n, v) => n + v.clients, 0);
    return {
      // Counted only while the broker grants the presence subscription,
      // as on the Statistics page (services/admin-health.js)
      counted:
        s.presenceAvailable === true && s.presenceSubscription === 'granted',
      subscription: s.presenceSubscription || null,
      accountsOnline: s.accountsOnline,
      clientsOnline: s.clientsOnline,
      versions: other ? top.concat({ version: 'other', clients: other }) : top,
      withoutPresence24h: s.withoutPresence24h,
    };
  }

  async function computeAsync() {
    const { Account, Devices, linkModels, AccessToken } = models();
    const now = clock();
    const linked = new Set();
    for (const Model of linkModels) {
      const users = await Model.aggregate([
        { $match: { user: { $ne: null } } },
        { $group: { _id: '$user' } },
      ]);
      for (const u of users) linked.add(String(u._id));
    }
    // When each account's link was last renewed (latest access token)
    const renewed = new Map();
    for (const r of await AccessToken.aggregate([
      { $match: { user: { $ne: null } } },
      { $group: { _id: '$user', last: { $max: '$_id' } } },
    ]))
      renewed.set(String(r._id), r.last.getTimestamp());
    const withDevices = new Set(
      (await Devices.aggregate([{ $group: { _id: '$username' } }])).map(
        (d) => d._id
      )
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
    const rows = { all: row(), neverSetUp: row(), noUse: row() };
    const add = (r, unverified) => {
      r.count += 1;
      if (unverified) r.unverified += 1;
    };
    const cursor = Account.find({
      superuser: { $ne: true },
      'deleting.at': null,
    })
      .select('username isVerified activeServices lastSeen firstResponse')
      .lean()
      .cursor();
    let read = 0;
    try {
      for await (const a of cursor) {
        if (++read % 500 === 0) await yieldAsync();
        const id = String(a._id);
        const unverified = a.isVerified !== true;
        add(rows.all, unverified);
        const setUp =
          withDevices.has(a.username) ||
          (Array.isArray(a.activeServices) && a.activeServices.length > 0) ||
          linked.has(id);
        const seen = lastSeen.latestOf(a.lastSeen);
        const token = renewed.get(id);
        if (!setUp) add(rows.neverSetUp, unverified);
        if (!seen && !a.firstResponse && !(token && token >= trackingStart))
          add(rows.noUse, unverified);
        if (!setUp) continue;
        for (const p of periods) {
          const used =
            (seen && seen >= p.sinceDay) || (token && token >= p.since);
          if (!used) add(p, unverified);
        }
      }
    } finally {
      await cursor.close();
    }
    return {
      at: now,
      trackingStart,
      rows,
      periods: periods.map(({ sinceDay, ...p }) => p),
    };
  }

  const background = createBackgroundCount({
    name: 'Unused Accounts',
    countAsync: computeAsync,
    clock,
    cacheMs,
    intervalMs,
    firstDelayMs,
    waitMs,
  });

  /**
   * The report. Started: the last count at once; refresh counts again in
   * the background. Otherwise counted again when older than cacheMs, or on
   * refresh. counting: a count is still in progress.
   */
  async function getAsync({ refresh = false } = {}) {
    const { value, fresh, counting, unavailable } = await background.getAsync({
      refresh,
    });
    // Shutting down before the first count: no figures
    if (unavailable) return { unavailable: true };
    return Object.assign({ cached: !fresh, counting }, value, {
      addIns: addIns(),
    });
  }

  return {
    getAsync,
    computeAsync,
    clearCache: background.clear,
    start: background.start,
    stopAsync: background.stopAsync,
  };
}

module.exports = Object.assign(createReport(), {
  createReport,
  PERIODS,
  DEFAULT_PERIOD,
  CACHE_MS,
});
