'use strict';
// The text alternatives of the Admin charts (services/svg-charts.js and
// services/analytics-charts.js): synthetic figures only.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { SRC }) => {
  const charts = require(path.join(SRC, 'services', 'svg-charts'));
  const viz = require(path.join(SRC, 'services', 'analytics-charts'));

  const day = (i) => '2026-06-' + String(i + 1).padStart(2, '0');
  // Text alternatives: an image role, a title and a description with the
  // figures, and a hover title on every mark
  const titles = (svg) => [...svg.matchAll(/<title(?: id="[^"]+")?>([^<]*)<\/title>/g)].map((m) => m[1]);
  function described(svg, id) {
    assert.match(svg, new RegExp('^<svg class="viz [^"]*"[^>]* role="img" aria-labelledby="' + id + '-t ' + id + '-d">'));
    assert.match(svg, new RegExp('<title id="' + id + '-t">[^<]+</title><desc id="' + id + '-d">[^<]+</desc>'));
    return svg.match(/<desc[^>]*>([^<]*)<\/desc>/)[1];
  }

  await t.test('line chart: axes, end labels, a title per day and per point', () => {
    const rows = Array.from({ length: 30 }, (_, i) => ({ day: day(i), alexa: 2000 + i * 10, google: 500 + i }));
    const svg = charts.lineChart({ id: 'c', rows, series: [{ key: 'alexa', name: 'Alexa', cls: 'viz-alexa' }, { key: 'google', name: 'Google', cls: 'viz-google' }], label: 'Commands per day' });
    const desc = described(svg, 'c');
    assert.match(desc, /Totals: Alexa 64,350, Google 15,435 commands/);
    assert.match(desc, /Latest day: Alexa 2,290, Google 529/);
    const t = titles(svg);
    assert.ok(t.includes('2026-06-14 · Alexa 2,130 commands · Google 513 commands'), 'a day band');
    assert.ok(t.includes('2026-06-14 · Alexa 2,130 commands'), 'a point');
    assert.equal(svg.split('class="viz-point').length - 1, 60, 'a point per day and series');
    assert.equal(svg.split('<g class="viz-day">').length - 1, 30);
    assert.match(svg, /class="viz-tick"[^>]*>3,000</, 'round, labelled ticks');
  });

  await t.test('columns, bars and sparklines carry a title per mark; names are escaped', () => {
    const months = Array.from({ length: 12 }, (_, i) => ({ label: '2026-' + String(i + 1).padStart(2, '0'), value: i * 3 }));
    const columns = charts.columnChart({ id: 'm', rows: months, label: 'Accounts created per month', unit: 'accounts' });
    assert.match(described(columns, 'm'), /Highest 33 in 2026-12; lowest 0 in 2026-01; latest 33 in 2026-12/);
    assert.equal(columns.split('<g class="viz-col">').length - 1, 12);
    assert.ok(titles(columns).includes('2026-05 · 12 accounts'));

    const bars = charts.barChart({ id: 'b', rows: [{ name: 'LIGHT', values: [30] }, { name: '<b>', values: [0] }], series: [{ name: 'Devices', cls: 'viz-neutral' }], label: 'By category', unit: 'devices' });
    assert.equal(described(bars, 'b'), 'LIGHT: 30; &lt;b&gt;: 0.');
    assert.ok(titles(bars).includes('LIGHT · 30 devices'));
    assert.doesNotMatch(bars, /<b>/);

    const two = charts.barChart({ id: 'o', rows: [{ name: 'Acknowledged', values: [0.97, 0.9] }], series: [{ name: 'Alexa', cls: 'viz-alexa' }, { name: 'Google', cls: 'viz-google' }], label: 'Outcomes', format: (n) => Math.round(n * 100) + '%', max: 1 });
    assert.equal(described(two, 'o'), 'Acknowledged: Alexa 97%, Google 90%.');
    assert.deepEqual(titles(two).slice(1), ['Acknowledged · Alexa 97%', 'Acknowledged · Google 90%']);
    // Small shares are drawn on the chart's own scale: the largest bar is full length
    const small = charts.barChart({ id: 'x', rows: [{ name: 'Timeout', values: [0.004, 0.006] }], series: [{ name: 'Alexa', cls: 'viz-alexa' }, { name: 'Google', cls: 'viz-google' }], label: 'Other outcomes' });
    assert.match(small, /class="viz-bar viz-google" x="0" y="\d+" width="84%"/);
    assert.match(small, /class="viz-bar viz-alexa" x="0" y="\d+" width="56%"/);

    const points = Array.from({ length: 30 }, (_, i) => ({ day: day(i), value: i === 3 ? null : 0.9 + i / 1000, text: (90 + i / 10).toFixed(1) + '%' }));
    const spark = charts.sparkline(points, { id: 's', label: 'Commands acknowledged' });
    assert.match(described(spark, 's'), /Latest 92\.9% on 2026-06-30; lowest 90\.0% on 2026-06-01/);
    assert.equal(spark.split('class="viz-hit"').length - 1, 30);
    assert.ok(titles(spark).includes('2026-06-04 · no commands'));
    assert.match(spark, /d="M[^"]*M/, 'the line breaks on a day with no commands');
  });
  await t.test('with no rows, line and column charts say so instead of failing', () => {
    const line = charts.lineChart({ id: 'e1', rows: [], series: [{ key: 'alexa', name: 'Alexa', cls: 'viz-alexa' }], label: 'Commands per day' });
    assert.equal(described(line, 'e1'), 'No data yet.');
    assert.match(line, />No data yet</);
    const cols = charts.columnChart({ id: 'e2', rows: [], label: 'Accounts created per month', unit: 'accounts' });
    assert.equal(described(cols, 'e2'), 'No data yet.');
    assert.match(cols, />No data yet</);
  });

  await t.test('sparkline: a day with no neighbour gets its own mark', () => {
    const p = (day, value) => ({ day, value, text: String(value) });
    const svg = charts.sparkline([p('d1', null), p('d2', 3), p('d3', null), p('d4', 4), p('d5', 5)], { id: 's1', label: 'Trend' });
    assert.equal(svg.split('class="viz-spark-dot"').length - 1, 1, 'd2 stands alone; d4 and d5 form a line');
    assert.equal(svg.split('class="viz-spark-end"').length - 1, 1);
  });

  await t.test('Service analytics charts: titled, described, a title per mark, no data drawn as no data', () => {
    const rows = Array.from({ length: 7 }, (_, i) => ({ day: day(i), p50: 200 + i, p95: 900 + i, p99: i === 3 ? null : 1400 }));
    const lat = viz.latencyChart({ id: 'l', rows, deadline: 1500, cls: 'al', name: 'Alexa' });
    assert.match(described(lat, 'l'), /^Latest day 7 Jun: p50 206 ms, p95 906 ms, p99 1,400 ms\.$/);
    assert.match(lat, /<line class="ref"[^>]*\/><text class="ref-t"[^>]*>Alexa deadline 1,500 ms</);
    assert.equal((lat.match(/<rect class="viz-hit"/g) || []).length, 7, 'a hover title a day');
    assert.match(lat, /4 Jun: p50 203 ms, p95 903 ms, p99 no data/);
    assert.match(lat, /d="M[^"]*M/, 'the p99 line breaks on the day with no figure');
    const traffic = viz.trafficChart({ id: 'tr', rows: rows.map((r, i) => ({ day: r.day, alexa: i * 10, google: 5 })) });
    assert.match(described(traffic, 'tr'), /^Totals: Alexa 210, Google Home 35 requests\.$/);
    assert.match(traffic, /<title>7 Jun: Alexa 60, Google Home 5<\/title>/);
    const parts = viz.partsChart({ id: 'p', name: 'Google Home', parts: { relay: { p50: null, p95: null }, service: { p50: { ms: 20 }, p95: { ms: 40 } }, node_red: { p50: { ms: 200 }, p95: { ms: 700 } } } });
    assert.match(described(parts, 'p'), /^p50: this service 20 ms, bridge and device 200 ms\. p95: this service 40 ms, bridge and device 700 ms\.$/);
    const spark = viz.kspark([{ day: day(0), value: 1 }, { day: day(1), value: null }, { day: day(2), value: 3 }], { label: 'Requests per day', target: 2 });
    assert.match(spark, /^<svg class="viz kspark" [^>]*role="img" aria-label="Requests per day">/);
    assert.match(spark, /<line class="t"/, 'the target, dashed');
    assert.equal(viz.kspark([{ day: day(0), value: null }], { label: 'x' }), '', 'nothing to draw');
    assert.match(viz.latencyChart({ id: 'n', rows: [], deadline: 2000, cls: 'go', name: 'Google Home' }), /<desc id="n-d">No data yet\.<\/desc>/);
  });
};
