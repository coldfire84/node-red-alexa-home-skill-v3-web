'use strict';
///////////////////////////////////////////////////////////////////////////
// What My Devices shows about the account's Node-RED bridges
///////////////////////////////////////////////////////////////////////////
// Reads the records services/bridges.js keeps and turns them into rows for
// the page: name, status and since, add-in version, device count and first
// seen, in first-seen order so a bridge that goes offline keeps its place.
//
// - An offline bridge is shown as unknown ("checking") for its first two
//   minutes, so a Node-RED restart does not flash offline.
// - Unknown after a service restart is never shown as offline.
// - An add-in before 0.5 reports no status: its record ("legacy") is shown
//   as one row, only when no 0.5 bridge is recorded.
// - The add-in releases (config/add-in-releases.json) give the newest
//   release and the oldest supported one: a bridge on an older add-in
//   shows an update line, one below the oldest supported says it is no
//   longer supported, and a release with a known problem says so.
//
// The connection history covers the last 7 days (UTC days, today
// included): online periods from the record's history, gaps between them
// shorter than two minutes joined (a reconnect is not an outage).
///////////////////////////////////////////////////////////////////////////
const bridges = require('./bridges');
const releases = require('../config/add-in-releases');

const DAY_MS = 24 * 60 * 60 * 1000;
const SETTLE_MS = 2 * 60 * 1000;
const JOIN_MS = 2 * 60 * 1000;
const HISTORY_DAYS = 7;
const RECENT_MS = 30 * DAY_MS;

const time = (d) => (d ? new Date(d).getTime() : NaN);

/** The newest add-in release (config/add-in-releases.json). */
function latestRelease() {
  return releases.releases().latest;
}

/** Whether release a is older than release b (both x.y.z, compared by number). */
function older(a, b) {
  return releases.compare(a, b) === -1;
}

/** Online periods within [from, to], closed, sorted, short gaps joined. */
function periodsWithin(history, from, to, nowMs, online) {
  const out = [];
  const list = (Array.isArray(history) ? history : [])
    .map((p) => ({ on: time(p && p.on), off: p && p.off ? time(p.off) : NaN }))
    .filter((p) => Number.isFinite(p.on))
    .sort((a, b) => a.on - b.on);
  list.forEach((p, i) => {
    // An open period is still going only for an online bridge, and only
    // when it is the last one
    let off = p.off;
    if (!Number.isFinite(off))
      off = online && i === list.length - 1 ? nowMs : p.on;
    const on = Math.max(p.on, from);
    off = Math.min(off, to);
    if (off <= on) return;
    const last = out[out.length - 1];
    if (last && on - last.off < JOIN_MS) last.off = Math.max(last.off, off);
    else out.push({ on, off });
  });
  return out;
}

/** Offline time within [from, now]: the gaps between online periods. */
function gapsOf(periods, from, nowMs, status) {
  const gaps = [];
  let at = from;
  for (const p of periods) {
    if (p.on - at >= JOIN_MS) gaps.push({ on: at, off: p.on });
    at = Math.max(at, p.off);
  }
  // The time since the last period counts only when the bridge is offline
  // (unknown is not offline; online has an open period)
  if (status === 'offline' && nowMs - at >= JOIN_MS)
    gaps.push({ on: at, off: nowMs });
  return gaps;
}

/**
 * The page's view of the account's bridges.
 * records: from bridges.forAccountAsync(); enabled: bridge records on;
 * lastSeen: the account's lastSeen.nodeRed; latest: newest add-in or null.
 */
function viewOf({
  records = [],
  enabled = true,
  lastSeen = null,
  now = new Date(),
  latest = latestRelease(),
} = {}) {
  const data = Object.assign({}, releases.releases(), latest ? { latest } : {});
  const nowMs = time(now);
  const seen = Number.isFinite(time(lastSeen)) ? new Date(lastSeen) : null;
  const view = {
    enabled,
    latest,
    seen,
    rows: [],
    legacy: null,
    state: 'none',
    history: null,
  };
  if (!enabled) {
    view.state = seen ? 'seen' : 'never';
    return view;
  }
  const dayStart = Math.floor(nowMs / DAY_MS) * DAY_MS;
  const from = dayStart - (HISTORY_DAYS - 1) * DAY_MS;
  const to = dayStart + DAY_MS;
  for (const r of records) {
    if (!r || r.bridgeId === bridges.LEGACY) {
      if (r)
        view.legacy = {
          lastAnswered: r.lastTrafficAt ? new Date(r.lastTrafficAt) : null,
          firstSeen: r.firstSeen ? new Date(r.firstSeen) : null,
        };
      continue;
    }
    const since = Number.isFinite(time(r.since)) ? new Date(r.since) : null;
    let status = ['online', 'offline', 'unknown'].includes(r.status)
      ? r.status
      : 'unknown';
    let checking = status === 'unknown';
    if (status === 'offline' && since && nowMs - since.getTime() < SETTLE_MS) {
      status = 'unknown';
      checking = true;
    }
    const version =
      r.version && r.version !== 'unknown' ? String(r.version) : null;
    const firstSeen = Number.isFinite(time(r.firstSeen))
      ? new Date(r.firstSeen)
      : null;
    const start = Math.max(from, firstSeen ? firstSeen.getTime() : from);
    const periods = periodsWithin(
      r.history,
      start,
      nowMs,
      nowMs,
      r.status === 'online'
    );
    const offline = gapsOf(periods, start, nowMs, r.status);
    view.rows.push({
      id: String(r.bridgeId),
      short: bridges.shortName(r.bridgeId),
      status,
      checking,
      since: status === 'unknown' && r.sinceApprox ? null : since,
      version,
      update: latest && version && older(version, latest) ? latest : null,
      // 'unsupported', 'problem', 'problem-no-update', 'update' or null
      support: version ? releases.supportOf(version, data) : null,
      devices:
        typeof r.devices === 'number' && r.devices >= 0 ? r.devices : null,
      firstSeen,
      periods,
      offlineCount: offline.length,
      offlineMs: offline.reduce((n, g) => n + (g.off - g.on), 0),
      wholeWeek: !firstSeen || firstSeen.getTime() <= from,
    });
  }
  if (view.rows.length) {
    view.state = 'bridges';
    view.legacy = null;
    view.history = { from, to, now: nowMs, days: HISTORY_DAYS };
  } else if (view.legacy) view.state = 'legacy';
  else if (seen && nowMs - seen.getTime() < RECENT_MS) view.state = 'seen';
  else view.state = 'never';
  return view;
}

const esc = (text) =>
  String(text).replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]
  );
const fx = (n) => Math.round(n * 100) / 100;

/**
 * The 7-day timeline as SVG: one bar per bridge, online periods filled.
 * names: the bridge names as shown; dayLabels: one label per day;
 * label: the chart's accessible name; narrow: the phone layout (names
 * above the bars).
 */
function timelineSvg({
  id,
  rows,
  names,
  history,
  dayLabels,
  label,
  onlineText,
  narrow = false,
}) {
  const width = narrow ? 360 : 1000;
  const left = narrow ? 0 : 110;
  const right = narrow ? 350 : 990;
  const rowH = narrow ? 46 : 34;
  const barTop = narrow ? 18 : 6;
  const span = history.to - history.from;
  const x = (ms) => left + ((ms - history.from) / span) * (right - left);
  const height = rows.length * rowH + (narrow ? 8 : 30);
  const parts = [];
  for (let d = 0; d <= history.days; d += 1) {
    const gx = fx(left + (d / history.days) * (right - left));
    parts.push(
      '<line class="viz-grid" x1="' +
        gx +
        '" x2="' +
        gx +
        '" y1="2" y2="' +
        (rows.length * rowH + 4) +
        '"/>'
    );
    if (!narrow && d < history.days) {
      const cx = fx(left + ((d + 0.5) / history.days) * (right - left));
      parts.push(
        '<text class="viz-tick" x="' +
          cx +
          '" y="' +
          (rows.length * rowH + 22) +
          '" text-anchor="middle">' +
          esc(dayLabels[d]) +
          '</text>'
      );
    }
  }
  rows.forEach((row, i) => {
    const y = i * rowH + barTop;
    parts.push(
      narrow
        ? '<text class="viz-name" x="0" y="' +
            (y - 5) +
            '">' +
            esc(names[i]) +
            '</text>'
        : '<text class="viz-name" x="0" y="' +
            (y + 15) +
            '">' +
            esc(names[i]) +
            '</text>'
    );
    const start = row.wholeWeek
      ? history.from
      : Math.max(history.from, row.firstSeen.getTime());
    const end = Math.min(history.now, history.to);
    if (end > start) {
      parts.push(
        '<rect class="off" x="' +
          fx(x(start)) +
          '" y="' +
          y +
          '" width="' +
          fx(x(end) - x(start)) +
          '" height="20" rx="4"/>'
      );
    }
    for (const p of row.periods) {
      const w = Math.max(1, x(p.off) - x(p.on));
      parts.push(
        '<rect class="on" x="' +
          fx(x(p.on)) +
          '" y="' +
          y +
          '" width="' +
          fx(w) +
          '" height="20" rx="4"><title>' +
          esc(onlineText) +
          '</title></rect>'
      );
    }
  });
  return (
    '<svg class="viz" id="' +
    esc(id) +
    '" viewBox="0 0 ' +
    width +
    ' ' +
    height +
    '" role="img" aria-labelledby="' +
    esc(id) +
    '-t">' +
    '<title id="' +
    esc(id) +
    '-t">' +
    esc(label) +
    '</title>' +
    parts.join('') +
    '</svg>'
  );
}

module.exports = {
  viewOf,
  timelineSvg,
  latestRelease,
  older,
  periodsWithin,
  gapsOf,
  SETTLE_MS,
  JOIN_MS,
  HISTORY_DAYS,
};
