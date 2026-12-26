'use strict';
///////////////////////////////////////////////////////////////////////////
// Server-rendered SVG charts for the admin statistics page
///////////////////////////////////////////////////////////////////////////
// No scripts or chart library: each chart is an SVG string drawn here and
// styled by classes in site.css (.viz-*), so it follows the light and dark
// themes. Colour carries one meaning each: Alexa (viz-alexa) and Google
// (viz-google) are the same two hues everywhere; everything else is the
// neutral ink (viz-neutral). Status colours are not used in charts.
//
// Accessibility: every chart is role="img" with a <title> and a <desc>
// that give its figures in words, and each bar, column and point carries
// its own <title> with its label and exact value, which browsers show on
// hover. The page also prints the values or keeps them in a table.
// Only numbers and labels from the code's own lists go into a chart.

const DOT = ' · ';
const num = (value) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const fixed = (n) => Math.round(n * 100) / 100;
const fmt = (n) => Number(n || 0).toLocaleString('en-GB');
const esc = (text) =>
  String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const title = (text) => '<title>' + esc(text) + '</title>';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "2026-12-14" as "14 Dec"; "2026-12" as "Dec 26". */
const shortDay = (day) => Number(day.slice(8, 10)) + ' ' + MONTHS[Number(day.slice(5, 7)) - 1];
const shortMonth = (month) => MONTHS[Number(month.slice(5, 7)) - 1] + ' ' + month.slice(2, 4);

/** Round tick values from 0 to at least max: about count steps of 1, 2, 2.5 or 5 x 10^n. */
function ticks(max, count = 4) {
  if (!(max > 0)) return [0, 1];
  const raw = max / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw);
  const out = [];
  for (let v = 0; v < max + step * 0.999; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}
/** Tick text: in full under 10,000, compact (10K, 1.5M) on an axis that reaches it. */
function tickText(value, top) {
  if (top < 10000) return fmt(value);
  if (value >= 1e6) return fmt(Math.round(value / 1e5) / 10) + 'M';
  return fmt(Math.round(value / 100) / 10) + 'K';
}

/** The root element: role="img", labelled by its title and description. */
function root(id, cls, attrs, label, desc, body) {
  return (
    '<svg class="viz ' + cls + '" ' + attrs + ' role="img" aria-labelledby="' + id + '-t ' + id + '-d">' +
    '<title id="' + id + '-t">' + esc(label) + '</title>' +
    '<desc id="' + id + '-d">' + esc(desc) + '</desc>' +
    body +
    '</svg>'
  );
}

/** A chart with no rows: its frame, a baseline and "No data yet", described the same way. */
function noData(id, variant, width, height, label) {
  const body =
    '<line class="viz-axis" x1="0" y1="' + (height - 30) + '" x2="' + width + '" y2="' + (height - 30) + '"></line>' +
    '<text class="viz-tick" x="' + width / 2 + '" y="' + height / 2 + '" text-anchor="middle">No data yet</text>';
  return root(id, 'viz-chart' + (variant ? ' ' + variant : ''), 'viewBox="0 0 ' + width + ' ' + height + '"', label, 'No data yet.', body);
}

/** First, last, lowest and highest of a list of { value, label }; null when none has a value. */
function extremes(points) {
  const real = points.filter((p) => p.value !== null && p.value !== undefined);
  if (!real.length) return null;
  let low = real[0];
  let high = real[0];
  for (const p of real) {
    if (p.value < low.value) low = p;
    if (p.value > high.value) high = p;
  }
  return { low, high, first: real[0], last: real[real.length - 1] };
}

/**
 * A sparkline: points [{ day, value, text }] oldest first, value null for
 * a day with nothing to show (the line breaks there). The latest point is
 * marked, and so is a point with no neighbour to draw a line to.
 * id must be unique on the page.
 */
function sparkline(points, { id, label, width = 132, height = 36 } = {}) {
  const pad = 5;
  const box = 'width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + ' ' + height + '"';
  const e = extremes(points);
  const step = (width - 2 * pad) / Math.max(1, points.length - 1);
  if (!e) {
    return root(id, 'viz-spark', box, label, 'No data in this period.',
      '<line class="viz-grid" x1="' + pad + '" y1="' + (height - pad) + '" x2="' + (width - pad) + '" y2="' + (height - pad) + '"></line>');
  }
  const flat = e.high.value === e.low.value;
  const span = flat ? Math.abs(e.high.value) || 1 : e.high.value - e.low.value;
  const lo = flat ? e.low.value - span / 2 : e.low.value;
  const y = (v) => fixed(height - pad - ((v - lo) / span) * (height - 2 * pad));
  let path = '';
  let open = false;
  points.forEach((p, i) => {
    if (p.value === null || p.value === undefined) {
      open = false;
      return;
    }
    path += (open ? 'L' : 'M') + fixed(pad + i * step) + ' ' + y(p.value);
    open = true;
  });
  let hits = '';
  points.forEach((p, i) => {
    hits +=
      '<rect class="viz-hit" x="' + fixed(pad + (i - 0.5) * step) + '" y="0" width="' + fixed(step) + '" height="' + height + '">' +
      title(p.day + DOT + (p.value === null || p.value === undefined ? 'no commands' : p.text)) + '</rect>';
  });
  const lastIndex = points.lastIndexOf(e.last);
  const has = (i) => i >= 0 && i < points.length && points[i].value !== null && points[i].value !== undefined;
  let dots = '';
  points.forEach((p, i) => {
    if (i !== lastIndex && has(i) && !has(i - 1) && !has(i + 1)) {
      dots += '<circle class="viz-spark-dot" cx="' + fixed(pad + i * step) + '" cy="' + y(p.value) + '" r="2"></circle>';
    }
  });
  const body =
    '<path class="viz-spark-line" d="' + path + '"></path>' + dots +
    '<circle class="viz-spark-end" cx="' + fixed(pad + lastIndex * step) + '" cy="' + y(e.last.value) + '" r="3"></circle>' +
    hits;
  const desc =
    'Daily, ' + points[0].day + ' to ' + points[points.length - 1].day + '. Latest ' + e.last.text + ' on ' + e.last.day +
    '; lowest ' + e.low.text + ' on ' + e.low.day + '; highest ' + e.high.text + ' on ' + e.high.day + '.';
  return root(id, 'viz-spark', box, label, desc, body);
}

/**
 * A line chart of daily counts: rows [{ day, <key>: n }] oldest first;
 * series [{ key, name, cls }]. Axes with round ticks and labelled
 * gridlines, a 2px line per series, the latest value named at each line's
 * end. Hovering a day shows its values. width x height is the viewBox:
 * draw one for wide screens and one for phones (variant: viz-wide or
 * viz-narrow, which site.css shows by screen width).
 */
function lineChart({ id, rows, series, label, unit = 'commands', width = 1040, height = 280, xEvery = 7, variant = '' }) {
  if (!rows || !rows.length) return noData(id, variant, width, height, label);
  const m = { top: 14, right: width < 500 ? 84 : 120, bottom: 30, left: 50 };
  const pw = width - m.left - m.right;
  const ph = height - m.top - m.bottom;
  const max = Math.max(1, ...rows.flatMap((r) => series.map((s) => num(r[s.key]))));
  const yTicks = ticks(max, height < 240 ? 3 : 4);
  const top = yTicks[yTicks.length - 1];
  const x = (i) => fixed(m.left + (rows.length > 1 ? (i / (rows.length - 1)) * pw : pw / 2));
  const y = (v) => fixed(m.top + ph - (num(v) / top) * ph);
  let grid = '';
  for (const t of yTicks) {
    grid +=
      '<line class="' + (t === 0 ? 'viz-axis' : 'viz-grid') + '" x1="' + m.left + '" y1="' + y(t) + '" x2="' + (m.left + pw) + '" y2="' + y(t) + '"></line>' +
      '<text class="viz-tick" x="' + (m.left - 8) + '" y="' + y(t) + '" dy="0.32em" text-anchor="end">' + tickText(t, top) + '</text>';
  }
  // Day labels counted back from the latest day, so the latest is labelled
  for (let i = rows.length - 1; i >= 0; i -= xEvery) {
    grid +=
      '<line class="viz-axis" x1="' + x(i) + '" y1="' + (m.top + ph) + '" x2="' + x(i) + '" y2="' + (m.top + ph + 4) + '"></line>' +
      '<text class="viz-tick" x="' + x(i) + '" y="' + (m.top + ph + 18) + '" text-anchor="middle">' + shortDay(rows[i].day) + '</text>';
  }
  let lines = '';
  for (const s of series) {
    lines += '<path class="viz-line ' + s.cls + '" d="' + rows.map((r, i) => (i ? 'L' : 'M') + x(i) + ' ' + y(r[s.key])).join('') + '"></path>';
  }
  // End labels: the latest value of each series, moved apart if they would
  // overlap, with a leader line back to the line's end
  const last = rows.length - 1;
  const ends = series.map((s) => ({ s, y: y(rows[last][s.key]), ly: y(rows[last][s.key]) })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) {
    if (ends[i].ly - ends[i - 1].ly < 32) ends[i].ly = ends[i - 1].ly + 32;
  }
  const overflow = ends.length ? ends[ends.length - 1].ly + 18 - (m.top + ph + 6) : 0;
  if (overflow > 0) for (const end of ends) end.ly -= overflow;
  let labels = '';
  for (const end of ends) {
    const value = rows[last][end.s.key];
    labels +=
      (Math.abs(end.ly - end.y) > 2
        ? '<line class="viz-leader" x1="' + (x(last) + 6) + '" y1="' + end.y + '" x2="' + (x(last) + 13) + '" y2="' + end.ly + '"></line>'
        : '') +
      '<circle class="viz-end ' + end.s.cls + '" cx="' + x(last) + '" cy="' + end.y + '" r="4">' +
      title(rows[last].day + DOT + end.s.name + ' ' + fmt(value) + ' ' + unit) + '</circle>' +
      '<text class="viz-label" x="' + (x(last) + 16) + '" y="' + end.ly + '" dy="-0.2em">' + esc(end.s.name) + '</text>' +
      '<text class="viz-value" x="' + (x(last) + 16) + '" y="' + end.ly + '" dy="1em">' + fmt(value) + '</text>';
  }
  // Hover: one band per day with its values, a crosshair and the points
  const step = pw / Math.max(1, rows.length - 1);
  let hits = '';
  rows.forEach((r, i) => {
    hits +=
      '<g class="viz-day">' +
      title(r.day + DOT + series.map((s) => s.name + ' ' + fmt(r[s.key]) + ' ' + unit).join(DOT)) +
      '<rect class="viz-hit" x="' + fixed(x(i) - step / 2) + '" y="' + m.top + '" width="' + fixed(step) + '" height="' + ph + '"></rect>' +
      '<line class="viz-cross" x1="' + x(i) + '" y1="' + m.top + '" x2="' + x(i) + '" y2="' + (m.top + ph) + '"></line>' +
      series.map((s) => '<circle class="viz-point ' + s.cls + '" cx="' + x(i) + '" cy="' + y(r[s.key]) + '" r="4">' +
        title(r.day + DOT + s.name + ' ' + fmt(r[s.key]) + ' ' + unit) + '</circle>').join('') +
      '</g>';
  });
  const totals = series.map((s) => s.name + ' ' + fmt(rows.reduce((sum, r) => sum + num(r[s.key]), 0)));
  const peaks = series.map((s) => {
    const e = extremes(rows.map((r) => ({ value: num(r[s.key]), label: r.day })));
    return s.name + ' highest ' + fmt(e.high.value) + ' on ' + e.high.label;
  });
  const desc =
    'Per day, ' + rows[0].day + ' to ' + rows[last].day + '. Totals: ' + totals.join(', ') + ' ' + unit + '. ' +
    peaks.join('; ') + '. Latest day: ' + series.map((s) => s.name + ' ' + fmt(rows[last][s.key])).join(', ') + '.';
  return root(id, 'viz-chart' + (variant ? ' ' + variant : ''), 'viewBox="0 0 ' + width + ' ' + height + '"', label, desc, grid + lines + hits + labels);
}

/**
 * Columns, one series in the neutral ink: rows [{ label, value }] oldest
 * first. Round ticks, labelled gridlines, the latest column's value on
 * its cap.
 */
function columnChart({ id, rows, label, unit, width = 520, height = 220, xEvery = 3, xLabel = shortMonth, variant = '' }) {
  if (!rows || !rows.length) return noData(id, variant, width, height, label);
  const m = { top: 22, right: 8, bottom: 30, left: 44 };
  const pw = width - m.left - m.right;
  const ph = height - m.top - m.bottom;
  const max = Math.max(1, ...rows.map((r) => num(r.value)));
  const yTicks = ticks(max, 3);
  const top = yTicks[yTicks.length - 1];
  const step = pw / Math.max(1, rows.length);
  const bw = Math.min(24, step - 2);
  const base = m.top + ph;
  const y = (v) => fixed(base - (num(v) / top) * ph);
  let body = '';
  for (const t of yTicks) {
    body +=
      '<line class="' + (t === 0 ? 'viz-axis' : 'viz-grid') + '" x1="' + m.left + '" y1="' + y(t) + '" x2="' + (m.left + pw) + '" y2="' + y(t) + '"></line>' +
      '<text class="viz-tick" x="' + (m.left - 8) + '" y="' + y(t) + '" dy="0.32em" text-anchor="end">' + tickText(t, top) + '</text>';
  }
  rows.forEach((r, i) => {
    const cx = m.left + step * i + step / 2;
    const h = (num(r.value) / top) * ph;
    body += '<g class="viz-col">' + title(r.label + DOT + fmt(r.value) + ' ' + unit) +
      '<rect class="viz-hit" x="' + fixed(cx - step / 2) + '" y="' + m.top + '" width="' + fixed(step) + '" height="' + ph + '"></rect>';
    if (h > 0) {
      // Rounded at the data end, square at the baseline
      const r4 = Math.min(4, h, bw / 2);
      const l = fixed(cx - bw / 2);
      const rr = fixed(cx + bw / 2);
      const t = fixed(base - h);
      body +=
        '<path class="viz-bar viz-neutral" d="M' + l + ' ' + base + 'V' + fixed(base - h + r4) +
        'Q' + l + ' ' + t + ' ' + fixed(l + r4) + ' ' + t + 'H' + fixed(rr - r4) +
        'Q' + rr + ' ' + t + ' ' + rr + ' ' + fixed(base - h + r4) + 'V' + base + 'Z"></path>';
    }
    body += '</g>';
    if ((rows.length - 1 - i) % xEvery === 0) {
      body += '<text class="viz-tick" x="' + fixed(cx) + '" y="' + (base + 18) + '" text-anchor="middle">' + esc(xLabel(r.label)) + '</text>';
    }
  });
  const last = rows[rows.length - 1];
  const lastX = m.left + step * (rows.length - 1) + step / 2;
  body += '<text class="viz-value" x="' + fixed(lastX + bw / 2) + '" y="' + fixed(y(last.value) - 7) + '" text-anchor="end">' + fmt(last.value) + '</text>';
  const e = extremes(rows.map((r) => ({ value: num(r.value), label: r.label })));
  const desc =
    rows[0].label + ' to ' + last.label + ', ' + fmt(rows.reduce((s, r) => s + num(r.value), 0)) + ' ' + unit + ' in all. ' +
    'Highest ' + fmt(e.high.value) + ' in ' + e.high.label + '; lowest ' + fmt(e.low.value) + ' in ' + e.low.label +
    '; latest ' + fmt(last.value) + ' in ' + last.label + '.';
  return root(id, 'viz-chart' + (variant ? ' ' + variant : ''), 'viewBox="0 0 ' + width + ' ' + height + '"', label, desc, body);
}

/**
 * Horizontal bars, sorted by the caller, one scale for the whole chart:
 * rows [{ name, values: [n, ...] }]; series [{ name, cls }] (one entry for
 * a single series, which needs no legend). Each row's name sits above its
 * bars and each bar ends in its value, so the chart reads the same at any
 * width: it is drawn in px rows and percentage widths, with no viewBox.
 * format(n, seriesIndex, row): the printed value (default: the count).
 * A row's own cls (and seriesName) replaces the single series' colour and
 * name for that row, as when each row belongs to one platform.
 */
function barChart({ id, rows, series, label, unit, format, max }) {
  const f = format || ((n) => fmt(n));
  // One scale for the chart: its largest value (shares below 1 keep their own scale)
  const top = max || Math.max(...rows.flatMap((r) => r.values.map(num)), 0) || 1;
  const multi = series.length > 1;
  const bar = multi ? 10 : 12;
  const gap = multi ? 5 : 2;
  const nameH = 20;
  const rowGap = 12;
  const rowH = nameH + series.length * bar + (series.length - 1) * gap + rowGap;
  const SPAN = 84; // percent of the width the longest bar takes; the rest holds its value
  let body = '';
  rows.forEach((r, i) => {
    const y0 = i * rowH;
    body += '<text class="viz-name" x="0" y="' + (y0 + 14) + '">' + esc(r.name) + '</text>';
    series.forEach((s, k) => {
      const v = num(r.values[k]);
      const w = fixed((v / top) * SPAN);
      const by = y0 + nameH + k * (bar + gap);
      const text = f(r.values[k], k, r);
      const tip = r.name + DOT + (series.length > 1 ? s.name + ' ' : r.seriesName ? r.seriesName + ' ' : '') + text + (unit ? ' ' + unit : '');
      const cls = r.cls && series.length === 1 ? r.cls : s.cls;
      body += '<g class="viz-row">' + title(tip) +
        '<rect class="viz-hit" x="0" y="' + (by - 1) + '" width="100%" height="' + (bar + gap) + '"></rect>';
      if (v > 0) {
        body += '<rect class="viz-bar ' + cls + '" x="0" y="' + by + '" width="' + w + '%" height="' + bar + '" rx="3"></rect>';
        // Square at the baseline: the rounded start is covered
        if (w >= 1.5) body += '<rect class="viz-bar ' + cls + '" x="0" y="' + by + '" width="4" height="' + bar + '"></rect>';
      } else {
        body += '<rect class="viz-zero" x="0" y="' + by + '" width="1" height="' + bar + '"></rect>';
      }
      body += '<text class="viz-value" x="' + w + '%" dx="6" y="' + (by + bar / 2) + '" dy="0.34em">' + esc(text) + '</text></g>';
    });
  });
  const height = Math.max(rowH, rows.length * rowH - rowGap + 2);
  const desc = rows.length
    ? rows.map((r) => r.name + ': ' + series.map((s, k) => (series.length > 1 ? s.name + ' ' : r.seriesName ? r.seriesName + ' ' : '') + f(r.values[k], k, r)).join(', ')).join('; ') + '.'
    : 'None.';
  return root(id, multi ? 'viz-bars viz-bars-multi' : 'viz-bars', 'width="100%" height="' + height + '"', label, desc, body);
}

module.exports = { sparkline, lineChart, columnChart, barChart, ticks, tickText, shortDay, shortMonth, esc };
