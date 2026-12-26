'use strict';
// The statistics page's tiles and thresholds (services/admin-health.js)
// and its charts' text alternatives (services/svg-charts.js): synthetic
// figures only.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { SRC }) => {
  const health = require(path.join(SRC, 'services', 'admin-health'));
  const charts = require(path.join(SRC, 'services', 'svg-charts'));

  const day = (i) => '2026-06-' + String(i + 1).padStart(2, '0');
  const figures = (commands, acknowledged, problems, p95) => ({
    commands,
    acknowledged,
    problems,
    acknowledgedShare: commands ? acknowledged / commands : null,
    problemShare: commands ? problems / commands : null,
    p95,
  });
  function statsWith({ current, previous, nodeRed, devices = 1000, leftOut = 0 }) {
    return {
      usage: {
        health: {
          windowDays: 7,
          current,
          previous,
          daily: Array.from({ length: 30 }, (_, i) => Object.assign({ day: day(i) }, current)),
        },
      },
      nodeRed,
      devices: { total: devices, leftOutOfDiscovery: { total: leftOut } },
    };
  }
  const online = { presenceAvailable: true, clientsOnline: 40, accountsOnline: 35, activeAccounts24h: 50 };

  await t.test('thresholds are named in one place and judged at their edges', () => {
    const T = health.THRESHOLDS;
    assert.deepEqual(Object.keys(T).sort(), ['acknowledgedShare', 'leftOutShare', 'minimumCommands', 'p95Ms', 'problemShare']);
    assert.equal(health.level(0.95, T.acknowledgedShare, true), 'ok');
    assert.equal(health.level(0.949, T.acknowledgedShare, true), 'warning');
    assert.equal(health.level(0.899, T.acknowledgedShare, true), 'critical');
    assert.equal(health.level(999, T.p95Ms), 'ok');
    assert.equal(health.level(1000, T.p95Ms), 'warning');
    assert.equal(health.level(1500, T.p95Ms), 'critical');
    assert.equal(health.level(null, T.p95Ms), 'none');
  });

  await t.test('a healthy service: neutral tiles with changes on the period before', () => {
    const tiles = health.tiles(statsWith({
      current: figures(1000, 980, 8, { ms: 420 }),
      previous: figures(900, 873, 9, { ms: 400 }),
      nodeRed: online,
      leftOut: 3,
    }));
    assert.deepEqual(tiles.map((x) => x.id), ['clients', 'acknowledged', 'p95', 'problems', 'left-out']);
    assert.deepEqual(tiles.map((x) => x.status), ['ok', 'ok', 'ok', 'ok', 'ok']);
    const byId = Object.fromEntries(tiles.map((x) => [x.id, x]));
    assert.equal(byId.acknowledged.value, '98.0%');
    assert.equal(byId.acknowledged.delta, '+1 points on the 7 days before');
    assert.equal(byId.p95.value, 'about 420 ms');
    assert.equal(byId.p95.delta, '+20 ms on the 7 days before');
    assert.equal(byId.problems.value, '0.8%');
    assert.equal(byId.clients.delta, null, 'live figures have no previous period');
    assert.equal(byId.clients.trend, null);
    assert.equal(byId.acknowledged.trend.length, 30);
    assert.deepEqual(health.summary(tiles), { status: 'ok', text: 'Every figure with a limit is inside it.' });
  });

  await t.test('something is wrong: tiles past their thresholds and a summary that names them', () => {
    const tiles = health.tiles(statsWith({
      current: figures(1000, 860, 120, { over: 2000 }),
      previous: figures(1000, 975, 10, { ms: 450 }),
      nodeRed: Object.assign({}, online, { clientsOnline: 0, accountsOnline: 0 }),
      leftOut: 20,
    }));
    const byId = Object.fromEntries(tiles.map((x) => [x.id, x]));
    assert.equal(byId.clients.status, 'critical');
    assert.equal(byId.acknowledged.status, 'critical');
    assert.equal(byId.p95.status, 'critical');
    assert.equal(byId.p95.value, 'over 2 s');
    assert.equal(byId.p95.delta, null, 'an open bucket has no exact change');
    assert.equal(byId.problems.status, 'critical');
    assert.equal(byId['left-out'].status, 'warning');
    const s = health.summary(tiles);
    assert.equal(s.status, 'critical');
    assert.match(s.text, /^Over its limit: Node-RED clients connected, commands acknowledged, time to acknowledge, no answer or an error\./);
    assert.match(s.text, /Needs a look: left out of Alexa discovery\.$/);
  });

  await t.test('too few commands are not judged; presence not read is not counted', () => {
    const tiles = health.tiles(statsWith({
      current: figures(10, 5, 5, { ms: 1800 }),
      previous: figures(0, 0, 0, null),
      nodeRed: { presenceAvailable: false },
    }));
    assert.deepEqual(tiles.map((x) => x.status), ['none', 'none', 'none', 'none', 'ok']);
    assert.equal(tiles[0].value, 'Not counted');
    assert.equal(tiles[1].statusText, 'Too few commands to judge');
    assert.equal(tiles[1].delta, null);
  });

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
};
