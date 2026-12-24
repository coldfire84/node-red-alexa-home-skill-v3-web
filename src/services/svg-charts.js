'use strict';
///////////////////////////////////////////////////////////////////////////
// Small inline SVG charts for the admin statistics page
///////////////////////////////////////////////////////////////////////////
// Server-rendered, no scripts or libraries. Each chart repeats figures that
// are also in a table next to it, so the charts are hidden from assistive
// technology (aria-hidden) and the tables carry the data. Only numbers go
// into the SVG.
const num = (value) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const fixed = (n) => Math.round(n * 10) / 10;
const svg = (width, height, body) =>
  '<svg class="stat-chart" width="' +
  width +
  '" height="' +
  height +
  '" viewBox="0 0 ' +
  width +
  ' ' +
  height +
  '" aria-hidden="true" focusable="false">' +
  body +
  '</svg>';

/** A horizontal bar: value as a share of max. */
function bar(value, max, width = 160) {
  const share = num(max) ? num(value) / num(max) : 0;
  const w = fixed(Math.max(share > 0 ? 1 : 0, share * width));
  return svg(
    width,
    10,
    '<rect class="stat-track" x="0" y="1" width="' +
      width +
      '" height="8" rx="2"></rect>' +
      '<rect class="stat-fill" x="0" y="1" width="' +
      w +
      '" height="8" rx="2"></rect>'
  );
}

/**
 * One bar split into parts: [{ value, tone }] with tone 0 to 6 (the
 * stat-tone-N classes on the page).
 */
function stack(parts, width = 320) {
  const total = parts.reduce((s, p) => s + num(p.value), 0);
  if (!total) {
    return svg(
      width,
      14,
      '<rect class="stat-track" x="0" y="1" width="' +
        width +
        '" height="12" rx="2"></rect>'
    );
  }
  let x = 0;
  let body = '';
  for (const part of parts) {
    const w = (num(part.value) / total) * width;
    if (w <= 0) continue;
    body +=
      '<rect class="stat-tone-' +
      (Number(part.tone) || 0) +
      '" x="' +
      fixed(x) +
      '" y="1" width="' +
      fixed(w) +
      '" height="12"></rect>';
    x += w;
  }
  return svg(width, 14, body);
}

/**
 * Daily columns, stacked: rows [{ values: [a, b] }], oldest first. Series
 * use tones 0 and 1.
 */
function columns(rows, width = 640, height = 120) {
  const totals = rows.map((r) => r.values.reduce((s, v) => s + num(v), 0));
  const max = Math.max(1, ...totals);
  const step = width / Math.max(1, rows.length);
  const gap = Math.min(2, step / 4);
  let body =
    '<line class="stat-axis" x1="0" y1="' +
    (height - 0.5) +
    '" x2="' +
    width +
    '" y2="' +
    (height - 0.5) +
    '"></line>';
  rows.forEach((row, i) => {
    let y = height - 1;
    row.values.forEach((value, series) => {
      const h = (num(value) / max) * (height - 4);
      if (h <= 0) return;
      y -= h;
      body +=
        '<rect class="stat-tone-' +
        series +
        '" x="' +
        fixed(i * step + gap / 2) +
        '" y="' +
        fixed(y) +
        '" width="' +
        fixed(step - gap) +
        '" height="' +
        fixed(h) +
        '"></rect>';
    });
  });
  return svg(width, height, body);
}

module.exports = { bar, stack, columns };
