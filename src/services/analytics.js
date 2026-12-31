'use strict';
///////////////////////////////////////////////////////////////////////////
// Service analytics: the figures behind /admin/analytics
//
// collectAsync() runs in the Refresh analytics task (tasks/counts.js, kept
// with the rest of the count in count-results.js). It reads the daily
// totals (usagedays, one document per UTC day, written by usage.js) for
// the last DAYS_KEPT days into small rows, and the busiest accounts of the
// last 1, 7 and 30 days from the per-account days (accountdays,
// activity.js), as account ids and counts. Nothing else is stored.
//
// viewOf() works out the page for a range (Today, 7 days, 30 days) when the
// page is opened: the figures, their change on the previous period of the
// same length, the targets, and the list of figures above target.
//
// Service errors and user-side failures are kept apart (metrics.js SIDE):
// only service errors count against the target.
///////////////////////////////////////////////////////////////////////////
const metrics = require('./metrics');
const usage = require('./usage');

const DAY_MS = 24 * 60 * 60 * 1000;
const DAYS_KEPT = 60;
const RANGES = { today: 1, '7': 7, '30': 30 };
const TOP = 25;
const MAX_TIME_MS = 20000;
const PARTS = ['total', 'service', 'node_red', 'relay'];
const NB = metrics.BUCKET_FIELDS.length;
const PLATFORM_KEYS = { alexa: 'a', google: 'g' };
// Targets (design: review after a month of data)
const TARGETS = {
  availability: 0.999,
  serviceErrorRate: 0.005,
  p95Ms: 1500,
};
// Fewer commands than this in a period: the rates and latency are shown
// but not judged
const MIN_COMMANDS = 50;
// 99.9% of 30 days
const BUDGET_MINUTES = 30 * 24 * 60 * (1 - TARGETS.availability);
// The outcome groups on the page, in order
const GROUPS = [
  { key: 'success', label: 'Success', side: 'none', outcomes: ['success', 'challenge', 'invalidValue'] },
  { key: 'service', label: 'Service error', side: 'service', outcomes: ['failed'] },
  { key: 'offline', label: 'Bridge not connected', side: 'user', outcomes: ['bridgeOffline'] },
  { key: 'device', label: 'Device error', side: 'user', outcomes: ['nodeRedError', 'deviceOffline', 'unknownDevice'] },
  { key: 'noAnswer', label: 'No answer from bridge', side: 'user', outcomes: ['timeout', 'late', 'notAnswering'] },
];

const dayOf = (d) => new Date(d).toISOString().slice(0, 10);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** The days from first to last, both included, as YYYY-MM-DD. */
function daysBetween(first, last) {
  const out = [];
  for (let t = Date.parse(first + 'T00:00:00Z'); t <= Date.parse(last + 'T00:00:00Z'); t += DAY_MS)
    out.push(dayOf(t));
  return out;
}

/** One usagedays document as a small row; null when there is none. */
function compactDay(doc) {
  if (!doc) return null;
  const row = { p: {} };
  for (const platform of usage.PLATFORMS) {
    const o = {};
    const names = (doc.commands && doc.commands[platform]) || {};
    for (const byOutcome of Object.values(names))
      for (const [outcome, n] of Object.entries(byOutcome || {}))
        if (num(n) > 0) o[outcome] = (o[outcome] || 0) + num(n);
    const l = {};
    const lat = (doc.lat && doc.lat[platform]) || {};
    for (const part of PARTS) {
      const buckets = lat[part];
      if (!buckets) continue;
      l[part] = metrics.BUCKET_FIELDS.map((f) => num(buckets[f]));
    }
    row.p[platform] = { o, l };
  }
  if (doc.avail) row.avail = [num(doc.avail.upMinutes), num(doc.avail.offlineMinutes)];
  return row;
}

/**
 * The stored part of a Refresh analytics run. UsageDay: the model; at: the
 * count time.
 */
async function collectAsync({ UsageDay, at, reads }) {
  const last = dayOf(at);
  const first = dayOf(Date.parse(last + 'T00:00:00Z') - (DAYS_KEPT - 1) * DAY_MS);
  const query = UsageDay.find({ _id: { $gte: first, $lte: last } }, null, { maxTimeMS: MAX_TIME_MS }).lean();
  const docs = reads ? await reads.read(query) : await query;
  const byDay = new Map(docs.map((d) => [String(d._id), d]));
  const days = daysBetween(first, last).map((day) => Object.assign({ day }, compactDay(byDay.get(day)) || { none: true }));
  // The busiest accounts are not kept here: the page reads them from the
  // account history when it opens (topAccountsAsync), so they go when it does
  return { at, days };
}

/**
 * The busiest accounts of the last 1, 7 and 30 days: ids and counts. Read
 * in account order (the _id starts with the account id), so only one
 * account's rows and the best TOP of each range are held at a time.
 */
async function topAccountsAsync(accountDays, at) {
  const out = { today: [], '7': [], '30': [] };
  const collection = accountDays && accountDays();
  if (!collection) return out;
  const today = Date.parse(dayOf(at) + 'T00:00:00Z');
  const from = new Date(today - 29 * DAY_MS);
  const best = { today: [], '7': [], '30': [] };
  const order = (x, y) => y.n - x.n || (x.id < y.id ? -1 : 1);
  let current = null;
  let rows = null;
  const close = () => {
    if (!rows) return;
    for (const range of Object.keys(best)) {
      if (!rows[range].seen) continue;
      const list = best[range];
      list.push(rows[range]);
      if (list.length > TOP * 2) list.sort(order).splice(TOP);
    }
  };
  const cursor = collection.find(
    { d: { $gte: from } },
    { projection: { a: 1, d: 1, c: 1, 'l.a.t': 1, 'l.g.t': 1 }, sort: { _id: 1 }, maxTimeMS: MAX_TIME_MS }
  );
  for await (const doc of cursor) {
    const id = String(doc.a);
    if (id !== current) {
      close();
      current = id;
      rows = {};
      for (const range of Object.keys(best)) rows[range] = { id, n: 0, failed: 0, a: 0, g: 0, t: new Array(NB).fill(0), seen: false };
    }
    const age = Math.round((today - new Date(doc.d).getTime()) / DAY_MS);
    for (const range of Object.keys(best)) {
      if (age >= RANGES[range]) continue;
      const row = rows[range];
      row.seen = true;
      for (const k of ['a', 'g']) {
        const c = (doc.c && doc.c[k]) || {};
        for (const [outcome, n] of Object.entries(c)) {
          row.n += num(n);
          row[k] += num(n);
          if (outcome !== 'ok' && outcome !== 'refused') row.failed += num(n);
        }
        const t = doc.l && doc.l[k] && doc.l[k].t;
        if (t) metrics.BUCKET_FIELDS.forEach((f, i) => (row.t[i] += num(t[f])));
      }
    }
  }
  close();
  for (const range of Object.keys(best))
    out[range] = best[range]
      .sort(order)
      .slice(0, TOP)
      .map((r) => ({ id: r.id, n: r.n, failed: r.failed, a: r.a, g: r.g, p95: percentile(r.t, 0.95) }));
  return out;
}

/**
 * A percentile in ms from bucket counts (metrics.BUCKET_FIELDS order),
 * by straight-line interpolation inside its bucket, as Prometheus does.
 * In the last bucket (over 2 s) it is the last bound, marked over: true.
 */
function percentile(counts, q) {
  const total = counts.reduce((s, n) => s + n, 0);
  if (!total) return null;
  const rank = q * total;
  let seen = 0;
  for (let i = 0; i < counts.length; i++) {
    if (seen + counts[i] >= rank && counts[i] > 0) {
      if (i >= metrics.BUCKETS_MS.length) return { ms: metrics.BUCKETS_MS[metrics.BUCKETS_MS.length - 1], over: true };
      const lo = i === 0 ? 0 : metrics.BUCKETS_MS[i - 1];
      const hi = metrics.BUCKETS_MS[i];
      return { ms: Math.round(lo + ((rank - seen) / counts[i]) * (hi - lo)), over: false };
    }
    seen += counts[i];
  }
  return { ms: metrics.BUCKETS_MS[metrics.BUCKETS_MS.length - 1], over: true };
}

const addBuckets = (into, from) => {
  if (!from) return into;
  for (let i = 0; i < NB; i++) into[i] += num(from[i]);
  return into;
};

/** The totals of some days for one platform, or both when platform is null. */
function totalsOf(rows, platform) {
  const t = { n: 0, groups: {}, side: { none: 0, service: 0, user: 0 }, l: {}, days: 0 };
  for (const g of GROUPS) t.groups[g.key] = 0;
  for (const part of PARTS) t.l[part] = new Array(NB).fill(0);
  for (const row of rows) {
    if (!row || row.none) continue;
    t.days += 1;
    for (const p of platform ? [platform] : usage.PLATFORMS) {
      const pr = row.p[p];
      if (!pr) continue;
      for (const [outcome, n] of Object.entries(pr.o)) {
        t.n += n;
        const side = metrics.SIDE[outcome] || 'none';
        t.side[side] += n;
        const g = GROUPS.find((x) => x.outcomes.includes(outcome));
        if (g) t.groups[g.key] += n;
      }
      for (const part of PARTS) addBuckets(t.l[part], pr.l[part]);
    }
  }
  t.serviceRate = t.n ? t.side.service / t.n : null;
  t.userRate = t.n ? t.side.user / t.n : null;
  t.p50 = percentile(t.l.total, 0.5);
  t.p95 = percentile(t.l.total, 0.95);
  t.p99 = percentile(t.l.total, 0.99);
  return t;
}

/** Availability of some days: { value, upMinutes, windowMinutes } or null. */
function availabilityOf(rows, allRows, at) {
  let up = 0;
  let window = 0;
  const last = dayOf(at);
  // The first day with figures starts the record: a day after it with no
  // figures at all counts as down (no web process saved a minute)
  const first = allRows.findIndex((r) => r && r.avail);
  for (const row of rows) {
    if (!row) continue;
    const i = allRows.indexOf(row);
    if (first < 0 || i < first) continue;
    let minutes = 1440;
    if (row.day === last) minutes = Math.max(1, Math.floor((new Date(at).getTime() - Date.parse(last + 'T00:00:00Z')) / 60000));
    if (!row.avail) {
      window += minutes;
      continue;
    }
    // The first day with figures: counted from the first minute recorded
    if (i === first) minutes = Math.min(minutes, Math.max(1, row.avail[0]));
    up += Math.min(minutes, Math.max(0, row.avail[0] - row.avail[1]));
    window += minutes;
  }
  if (!window) return null;
  return { value: Math.min(1, up / window), upMinutes: up, windowMinutes: window };
}

const status = (bad, judged = true) => (!judged ? 'none' : bad ? 'warn' : 'ok');

/**
 * The page for one range. stored: the collectAsync result; range: 'today',
 * '7' or '30'; runtime: runtime-sampler.js summary().
 */
function viewOf(stored, range, { runtime } = {}) {
  if (!Object.prototype.hasOwnProperty.call(RANGES, range)) range = '7';
  const R = RANGES[range];
  const rows = (stored && stored.days) || [];
  const at = stored ? new Date(stored.at) : new Date();
  const current = rows.slice(-R);
  const previous = rows.slice(-2 * R, -R);
  // Sparklines and charts: at least 7 days
  const shown = rows.slice(-Math.max(R, 7));
  const seconds = (list) =>
    list.reduce((s, row) => {
      if (!row || row.none) return s;
      return s + (row.day === dayOf(at) ? Math.max(1, (at.getTime() - Date.parse(row.day + 'T00:00:00Z')) / 1000) : 86400);
    }, 0);
  const cur = totalsOf(current, null);
  const prev = totalsOf(previous, null);
  const curSeconds = seconds(current);
  const prevSeconds = seconds(previous);
  const avail = availabilityOf(current, rows, at);
  const prevAvail = availabilityOf(previous, rows, at);
  const budgetRows = rows.slice(-30);
  const budgetAvail = availabilityOf(budgetRows, rows, at);
  const budgetUsed = budgetAvail ? Math.max(0, budgetAvail.windowMinutes - budgetAvail.upMinutes) : null;
  const daily = (fn, list = shown) => list.map((row) => ({ day: row.day, value: row && !row.none ? fn(row) : null }));
  const dayTotals = (row, platform) => totalsOf([row], platform);
  const judged = (t) => t.n >= MIN_COMMANDS;

  const health = {
    availability: {
      value: avail ? avail.value : null,
      previous: prevAvail ? prevAvail.value : null,
      target: TARGETS.availability,
      status: avail ? status(avail.value < TARGETS.availability) : 'none',
      trend: daily((row) => {
        const a = availabilityOf([row], rows, at);
        return a ? a.value : null;
      }),
      budget: budgetUsed === null ? null : { used: budgetUsed, allowed: BUDGET_MINUTES, left: Math.max(0, 1 - budgetUsed / BUDGET_MINUTES) },
    },
    rate: {
      value: curSeconds ? cur.n / curSeconds : null,
      previous: prevSeconds ? prev.n / prevSeconds : null,
      trend: daily((row) => dayTotals(row).n / seconds([row])),
    },
    serviceErrors: {
      value: cur.serviceRate,
      previous: prev.serviceRate,
      user: cur.userRate,
      target: TARGETS.serviceErrorRate,
      status: cur.n ? status(cur.serviceRate >= TARGETS.serviceErrorRate, judged(cur)) : 'none',
      trend: daily((row) => dayTotals(row).serviceRate),
    },
    p95: {
      value: cur.p95,
      previous: prev.p95,
      target: TARGETS.p95Ms,
      status: cur.p95 ? status(cur.p95.ms >= TARGETS.p95Ms, judged(cur)) : 'none',
      trend: daily((row) => {
        const p = dayTotals(row).p95;
        return p ? p.ms : null;
      }),
    },
  };

  const platforms = usage.PLATFORMS.map((platform) => {
    const t = totalsOf(current, platform);
    const p = totalsOf(previous, platform);
    const tr = (fn) => daily((row) => fn(dayTotals(row, platform)));
    const parts = {};
    for (const part of ['relay', 'service', 'node_red']) {
      parts[part] = { p50: percentile(t.l[part], 0.5), p95: percentile(t.l[part], 0.95) };
    }
    return {
      key: platform,
      name: platform === 'alexa' ? 'Alexa' : 'Google Home',
      cls: platform === 'alexa' ? 'al' : 'go',
      deadline: usage.DEADLINE_MS[platform],
      requests: { value: t.n, previous: p.n, trend: tr((d) => d.n) },
      serviceErrors: { value: t.serviceRate, previous: p.serviceRate, status: t.n ? status(t.serviceRate >= TARGETS.serviceErrorRate, judged(t)) : 'none', trend: tr((d) => d.serviceRate) },
      userFailures: { value: t.userRate, previous: p.userRate, trend: tr((d) => d.userRate) },
      p95: { value: t.p95, previous: p.p95, status: t.p95 ? status(t.p95.ms >= TARGETS.p95Ms, judged(t)) : 'none', trend: tr((d) => (d.p95 ? d.p95.ms : null)) },
      latency: shown.map((row) => {
        const d = dayTotals(row, platform);
        return { day: row.day, p50: d.p50 && d.p50.ms, p95: d.p95 && d.p95.ms, p99: d.p99 && d.p99.ms, over: { p50: !!(d.p50 && d.p50.over), p95: !!(d.p95 && d.p95.over), p99: !!(d.p99 && d.p99.over) } };
      }),
      parts,
      hasParts: Object.values(parts).some((x) => x.p50),
      groups: GROUPS.map((g) => ({ key: g.key, label: g.label, side: g.side, n: t.groups[g.key], share: t.n ? t.groups[g.key] / t.n : 0 })),
      total: t,
    };
  });

  // Above target: each figure past its target, with the day the run of
  // days past it started
  const since = (fn) => {
    let first = null;
    for (let i = rows.length - 1; i >= 0; i--) {
      const row = rows[i];
      if (!row || row.none || !fn(row)) break;
      first = row.day;
    }
    return first;
  };
  const above = [];
  if (health.availability.status === 'warn')
    above.push({ metric: 'Availability', scope: 'Service', value: health.availability.value, unit: '%', target: TARGETS.availability, sign: '≥', href: '#health', since: since((row) => { const a = availabilityOf([row], rows, at); return a && a.value < TARGETS.availability; }) });
  if (health.serviceErrors.status === 'warn')
    above.push({ metric: 'Service error rate', scope: 'Service', value: health.serviceErrors.value, unit: '%', target: TARGETS.serviceErrorRate, sign: '<', href: '#health', since: since((row) => (dayTotals(row).serviceRate || 0) >= TARGETS.serviceErrorRate) });
  for (const p of platforms) {
    if (p.p95.status === 'warn')
      above.push({ metric: 'Latency p95', scope: p.name, value: p.p95.value.ms, unit: 'ms', target: TARGETS.p95Ms, sign: '<', href: '#' + p.cls, since: since((row) => { const d = dayTotals(row, p.key).p95; return d && d.ms >= TARGETS.p95Ms; }) });
    if (p.serviceErrors.status === 'warn')
      above.push({ metric: 'Service error rate', scope: p.name, value: p.serviceErrors.value, unit: '%', target: TARGETS.serviceErrorRate, sign: '<', href: '#' + p.cls, since: since((row) => (dayTotals(row, p.key).serviceRate || 0) >= TARGETS.serviceErrorRate) });
  }
  const rt = runtime && !runtime.collecting ? runtime : null;
  if (rt)
    for (const [key, metric, unit] of [['lagP99Ms', 'Event loop lag p99', 'ms'], ['elu', 'Event loop utilisation', ''], ['cpu', 'CPU', '%'], ['rssBytes', 'Memory (RSS)', 'MB']])
      if (rt[key] && rt[key].status && rt[key].status !== 'ok')
        above.push({ metric, scope: 'Runtime', value: rt[key].value, unit, target: rt[key].target, sign: '<', href: '#runtime', since: null, live: true });

  const traffic = shown.map((row) => {
    const out = { day: row.day, none: !!row.none };
    for (const p of usage.PLATFORMS) out[p] = row.none ? 0 : totalsOf([row], p).n;
    return out;
  });

  return {
    range,
    days: R,
    at,
    firstDay: current.length ? current[0].day : null,
    noData: current.every((row) => row.none),
    health,
    platforms,
    above,
    traffic,
    // Filled in by the page (topAccountsAsync)
    top: [],
    targets: TARGETS,
  };
}

module.exports = {
  collectAsync,
  topAccountsAsync,
  viewOf,
  percentile,
  totalsOf,
  availabilityOf,
  compactDay,
  daysBetween,
  RANGES,
  TARGETS,
  GROUPS,
  DAYS_KEPT,
  BUDGET_MINUTES,
  MIN_COMMANDS,
};
