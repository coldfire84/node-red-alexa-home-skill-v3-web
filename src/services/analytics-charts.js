'use strict';
///////////////////////////////////////////////////////////////////////////
// The charts of Service analytics (admin-analytics.ejs), as SVG strings.
// Every chart is role="img" with a title and a description, and the page
// has the same figures as a table. Colours come from admin.css: the
// platform colours (.al, .go), the stage ramp (.s1 to .s3) and the inks.
///////////////////////////////////////////////////////////////////////////
const { ticks, tickText, shortDay, esc } = require('./svg-charts');

const f = (n) => Number(n).toLocaleString('en-GB');
const r1 = (n) => Math.round(n * 10) / 10;

/**
 * A KPI sparkline: points [{ day, value }] oldest first (null: no data that
 * day, the line breaks). target: drawn dashed. label: the aria-label.
 */
function kspark(points, { label, target, cls = '' } = {}) {
  const W = 200;
  const H = 40;
  const values = points.map((p) => p.value).filter((v) => v !== null && v !== undefined && Number.isFinite(v));
  if (values.length === 0) return '';
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  if (target !== undefined && target !== null) {
    lo = Math.min(lo, target);
    hi = Math.max(hi, target);
  }
  if (hi === lo) {
    hi += 1;
    lo -= 1;
  }
  const pad = (hi - lo) * 0.15;
  lo -= pad;
  hi += pad;
  const n = points.length;
  const x = (i) => (n === 1 ? W - 6 : 2 + (i * (W - 8)) / (n - 1));
  const y = (v) => H - 4 - ((v - lo) / (hi - lo)) * (H - 8);
  const segs = [];
  let seg = [];
  points.forEach((p, i) => {
    if (p.value === null || p.value === undefined || !Number.isFinite(p.value)) {
      if (seg.length) segs.push(seg);
      seg = [];
    } else seg.push([x(i), y(p.value)]);
  });
  if (seg.length) segs.push(seg);
  const line = segs.map((s) => 'M' + s.map((q) => q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join(' L')).join(' ');
  const lastSeg = segs[segs.length - 1];
  const end = lastSeg[lastSeg.length - 1];
  const area = segs
    .filter((s) => s.length > 1)
    .map((s) => 'M' + s.map((q) => q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join(' L') + ' L' + s[s.length - 1][0].toFixed(1) + ' ' + H + ' L' + s[0][0].toFixed(1) + ' ' + H + ' Z')
    .join(' ');
  return (
    '<svg class="viz kspark' + (cls ? ' ' + cls : '') + '" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="' + esc(label) + '">' +
    (area ? '<path class="a" d="' + area + '"/>' : '') +
    (target !== undefined && target !== null ? '<line class="t" x1="0" x2="' + W + '" y1="' + y(target).toFixed(1) + '" y2="' + y(target).toFixed(1) + '"/>' : '') +
    '<path class="l" d="' + line + '"/>' +
    '<circle class="e" cx="' + end[0].toFixed(1) + '" cy="' + end[1].toFixed(1) + '" r="3"/></svg>'
  );
}

function frame(id, W, H, title, desc, body, variant) {
  return (
    '<svg class="viz viz-chart' + (variant ? ' ' + variant : '') + '" id="' + id + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-labelledby="' + id + '-t ' + id + '-d">' +
    '<title id="' + id + '-t">' + esc(title) + '</title><desc id="' + id + '-d">' + esc(desc) + '</desc>' + body + '</svg>'
  );
}

function yAxis(max, L, R, top, bottom, unit) {
  const tks = ticks(max, 4);
  const hi = tks[tks.length - 1] || 1;
  const y = (v) => bottom - (v / hi) * (bottom - top);
  let out = '';
  for (const t of tks)
    out += '<line class="viz-grid" x1="' + L + '" x2="' + R + '" y1="' + y(t).toFixed(1) + '" y2="' + y(t).toFixed(1) + '"/><text class="viz-tick" x="' + (L - 8) + '" y="' + (y(t) + 4).toFixed(1) + '" text-anchor="end">' + (t === 0 ? '0' : tickText(t, hi)) + '</text>';
  return { y, hi, out };
}

/**
 * Latency per day: rows [{ day, p50, p95, p99 }], deadline in ms, the
 * platform's class and name.
 */
function latencyChart({ id, rows, deadline, cls, name, width = 600, height = 220, xEvery = 2, variant = '' }) {
  const L = 48;
  const R = width - 44;
  const top = 18;
  const bottom = height - 28;
  const values = rows.flatMap((r) => [r.p50, r.p95, r.p99]).filter((v) => Number.isFinite(v));
  const ax = yAxis(Math.max(deadline, ...values, 1), L, R, top, bottom);
  const n = rows.length;
  const x = (i) => (n === 1 ? (L + R) / 2 : L + (i * (R - L)) / (n - 1));
  let body = ax.out;
  // A percentile past the last bucket is a floor, not a measurement
  const ms = (r, key) => (Number.isFinite(r[key]) ? (r.over && r.over[key] ? 'over ' : '') + f(r[key]) + ' ms' : 'no data');
  rows.forEach((r, i) => {
    if ((i % xEvery === 0 && n - 1 - i >= xEvery / 2) || i === n - 1)
      body += '<text class="viz-tick" x="' + x(i).toFixed(1) + '" y="' + (height - 8) + '" text-anchor="middle">' + shortDay(r.day) + '</text>';
  });
  body += '<line class="ref" x1="' + L + '" x2="' + R + '" y1="' + ax.y(deadline).toFixed(1) + '" y2="' + ax.y(deadline).toFixed(1) + '"/>';
  body += '<text class="ref-t" x="' + (L + 6) + '" y="' + (ax.y(deadline) - 6).toFixed(1) + '">' + esc(name) + ' deadline ' + f(deadline) + ' ms</text>';
  const series = [['p99', 'p99'], ['p95', cls + '-l'], ['p50', 'p50']];
  for (const [key, c] of series) {
    let d = '';
    let pen = false;
    let last = null;
    rows.forEach((r, i) => {
      if (!Number.isFinite(r[key])) {
        pen = false;
        return;
      }
      d += (pen ? ' L' : 'M') + x(i).toFixed(1) + ' ' + ax.y(r[key]).toFixed(1);
      pen = true;
      last = [x(i), ax.y(r[key]), r[key]];
    });
    if (!d) continue;
    body += '<path class="' + c + '" d="' + d + '"/>';
    body += '<circle class="viz-end" cx="' + last[0].toFixed(1) + '" cy="' + last[1].toFixed(1) + '" r="3.5"/>';
    body += '<text class="viz-tick" x="' + (last[0] + 8).toFixed(1) + '" y="' + (last[1] + 4).toFixed(1) + '">' + key + '</text>';
  }
  rows.forEach((r, i) => {
    const w = n === 1 ? R - L : (R - L) / (n - 1);
    body += '<rect class="viz-hit" x="' + (x(i) - w / 2).toFixed(1) + '" y="' + top + '" width="' + w.toFixed(1) + '" height="' + (bottom - top) + '"><title>' + esc(shortDay(r.day)) + ': p50 ' + ms(r, 'p50') + ', p95 ' + ms(r, 'p95') + ', p99 ' + ms(r, 'p99') + '</title></rect>';
  });
  const latest = [...rows].reverse().find((r) => Number.isFinite(r.p95));
  const desc = latest ? 'Latest day ' + shortDay(latest.day) + ': p50 ' + ms(latest, 'p50') + ', p95 ' + ms(latest, 'p95') + ', p99 ' + ms(latest, 'p99') + '.' : 'No data yet.';
  return frame(id, width, height, name + ' latency p50, p95 and p99 per day, with the ' + f(deadline) + ' ms deadline', desc, body, variant);
}

/** Requests per day, Alexa and Google Home stacked: rows [{ day, alexa, google }]. */
function trafficChart({ id, rows, width = 760, height = 240, xEvery = 7, variant = '' }) {
  const L = 52;
  const R = width - 8;
  const top = 10;
  const bottom = height - 28;
  const ax = yAxis(Math.max(1, ...rows.map((r) => r.alexa + r.google)), L, R, top, bottom);
  const n = rows.length;
  const step = (R - L) / Math.max(1, n);
  const bw = Math.max(3, Math.min(22, step - 4));
  let body = ax.out;
  rows.forEach((r, i) => {
    const cx = L + step * i + step / 2;
    const x0 = (cx - bw / 2).toFixed(1);
    const ya = ax.y(r.alexa);
    const yg = ax.y(r.alexa + r.google);
    const tip = esc(shortDay(r.day)) + ': Alexa ' + f(r.alexa) + ', Google Home ' + f(r.google);
    if (r.alexa > 0) body += '<rect class="al" x="' + x0 + '" y="' + ya.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + (bottom - ya).toFixed(1) + '"><title>' + tip + '</title></rect>';
    if (r.google > 0) body += '<rect class="go" x="' + x0 + '" y="' + yg.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(0, ya - yg - (r.alexa > 0 ? 2 : 0)).toFixed(1) + '"><title>' + tip + '</title></rect>';
    if ((i % xEvery === 0 && n - 1 - i >= xEvery / 2) || i === n - 1)
      body += '<text class="viz-tick" x="' + cx.toFixed(1) + '" y="' + (height - 8) + '" text-anchor="middle">' + shortDay(r.day) + '</text>';
  });
  const sum = (k) => rows.reduce((s, r) => s + r[k], 0);
  return frame(id, width, height, 'Requests per day for ' + n + ' days, Alexa and Google Home stacked', 'Totals: Alexa ' + f(sum('alexa')) + ', Google Home ' + f(sum('google')) + ' requests.', body, variant);
}

const PART_LABELS = { relay: 'Skill relay (estimate)', service: 'This service', node_red: 'Bridge and device' };
const PART_CLASS = { relay: 's1', service: 's2', node_red: 's3' };

/**
 * Where the time goes: for p50 and p95, each part's own percentile, laid
 * end to end. parts: { relay, service, node_red } of { p50, p95 }.
 */
function partsChart({ id, parts, name, width = 600, variant = '' }) {
  const keys = ['relay', 'service', 'node_red'].filter((k) => parts[k] && parts[k].p50);
  const L = 40;
  const R = width - 90;
  const rowsAt = { p50: 8, p95: 48 };
  const total = (q) => keys.reduce((s, k) => s + parts[k][q].ms, 0);
  const max = Math.max(500, total('p50'), total('p95'));
  const tks = ticks(max, 3);
  const hi = tks[tks.length - 1];
  const x = (v) => L + (v / hi) * (R - L);
  let body = '';
  for (const t of tks)
    body += '<line class="viz-grid" x1="' + x(t).toFixed(1) + '" x2="' + x(t).toFixed(1) + '" y1="4" y2="80"/><text class="viz-tick" x="' + x(t).toFixed(1) + '" y="98" text-anchor="middle">' + f(t) + ' ms</text>';
  const words = [];
  for (const q of ['p50', 'p95']) {
    let at = 0;
    body += '<text class="viz-name" x="0" y="' + (rowsAt[q] + 17) + '">' + q + '</text>';
    const said = [];
    keys.forEach((k, i) => {
      const ms = parts[k][q].ms;
      const w = Math.max(2, x(at + ms) - x(at) - (i < keys.length - 1 ? 2 : 0));
      body += '<rect class="' + PART_CLASS[k] + '" x="' + x(at).toFixed(1) + '" y="' + rowsAt[q] + '" width="' + w.toFixed(1) + '" height="24" rx="3"><title>' + esc(PART_LABELS[k]) + ' ' + q + ' ' + f(ms) + ' ms</title></rect>';
      said.push(PART_LABELS[k].toLowerCase() + ' ' + f(ms) + ' ms');
      at += ms;
    });
    body += '<text class="viz-value" x="' + (x(at) + 8).toFixed(1) + '" y="' + (rowsAt[q] + 17) + '">' + f(at) + ' ms</text>';
    words.push(q + ': ' + said.join(', '));
  }
  return frame(id, width, 106, name + ': where the time goes at p50 and p95', words.join('. ') + '.', body, variant);
}

module.exports = { kspark, latencyChart, trafficChart, partsChart, PART_LABELS, PART_CLASS, r1 };
