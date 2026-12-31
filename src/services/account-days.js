'use strict';
///////////////////////////////////////////////////////////////////////////
// The per-account days (accountdays, written by activity.js) for the
// Accounts page: for a page of accounts, the commands of each of the last
// 30 days by platform, the total, the failures and the p95. One read per
// page, by account id and day. Counts only.
///////////////////////////////////////////////////////////////////////////
const mongoose = require('mongoose');
const metrics = require('./metrics');
const { percentile } = require('./analytics');

const DAY_MS = 24 * 60 * 60 * 1000;
const DAYS = 30;

/**
 * Map of account id -> { days: [{ day, alexa, google }], n, failed, p95 }
 * for the accounts given. collection(): the accountdays collection.
 */
async function pageAsync(ids, now = new Date(), collection = () => mongoose.connection.collection('accountdays')) {
  const out = new Map();
  if (!ids.length) return out;
  const today = Date.parse(new Date(now).toISOString().slice(0, 10) + 'T00:00:00Z');
  const from = new Date(today - (DAYS - 1) * DAY_MS);
  const days = [];
  for (let t = from.getTime(); t <= today; t += DAY_MS) days.push(new Date(t).toISOString().slice(0, 10));
  // activity.js writes a as an ObjectId when the id is one
  const keys = ids.flatMap((id) =>
    /^[0-9a-f]{24}$/i.test(String(id)) ? [String(id), new mongoose.Types.ObjectId(String(id))] : [String(id)]
  );
  const docs = await collection()
    .find({ a: { $in: keys }, d: { $gte: from, $lt: new Date(today + DAY_MS) } }, { projection: { a: 1, d: 1, c: 1, 'l.a.t': 1, 'l.g.t': 1 }, maxTimeMS: 10000 })
    .toArray();
  for (const doc of docs) {
    const id = String(doc.a);
    let row = out.get(id);
    if (!row) {
      row = { days: days.map((day) => ({ day, alexa: 0, google: 0 })), n: 0, failed: 0, timeouts: 0, t: new Array(metrics.BUCKET_FIELDS.length).fill(0) };
      out.set(id, row);
    }
    const i = days.indexOf(new Date(doc.d).toISOString().slice(0, 10));
    for (const [k, platform] of [['a', 'alexa'], ['g', 'google']]) {
      for (const [outcome, n] of Object.entries((doc.c && doc.c[k]) || {})) {
        const v = Number(n) || 0;
        if (i >= 0) row.days[i][platform] += v;
        row.n += v;
        if (outcome !== 'ok' && outcome !== 'refused') row.failed += v;
        if (outcome === 'timeout') row.timeouts += v;
      }
      const t = doc.l && doc.l[k] && doc.l[k].t;
      if (t) metrics.BUCKET_FIELDS.forEach((f, j) => (row.t[j] += Number(t[f]) || 0));
    }
  }
  for (const row of out.values()) {
    row.p95 = percentile(row.t, 0.95);
    delete row.t;
  }
  return out;
}

module.exports = { pageAsync, DAYS };
