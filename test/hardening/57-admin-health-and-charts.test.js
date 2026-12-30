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
  const online = { availabilityRead: true, clientsOnline: 40, accountsOnline: 35, activeAccounts24h: 50, answeredAccounts24h: 45, answeredWithAvailability24h: 30, availabilitySubscription: 'granted' };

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
    assert.equal(byId.acknowledged.delta, '+1 points against the previous 7 days');
    assert.equal(byId.p95.value, 'about 420 ms');
    assert.equal(byId.p95.delta, '+20 ms against the previous 7 days');
    assert.equal(byId.problems.value, '0.8%');
    assert.equal(byId.clients.delta, null, 'live figures have no previous period');
    assert.equal(byId.clients.trend, null);
    assert.equal(byId.acknowledged.trend.length, 30);
    assert.deepEqual(health.summary(tiles), { status: 'ok', text: 'All figures are within their limits.' });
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
    assert.match(s.text, /^Over the limit for Node-RED add-ins connected, commands acknowledged, time to acknowledge, no answer or error\./);
    assert.match(s.text, /Near the limit for left out of Alexa discovery\.$/);
  });

  await t.test('too few commands are not judged; availability not read is not counted', () => {
    const tiles = health.tiles(statsWith({
      current: figures(10, 5, 5, { ms: 1800 }),
      previous: figures(0, 0, 0, null),
      nodeRed: { availabilityRead: false },
    }));
    assert.deepEqual(tiles.map((x) => x.status), ['none', 'none', 'none', 'none', 'ok']);
    assert.equal(tiles[0].value, '—');
    assert.equal(tiles[1].statusText, 'Too few commands to judge');
    assert.equal(tiles[1].delta, null);
  });

  await t.test('judged from exactly 50 commands: 49 shows no status, 50 does', () => {
    const at = (n) => health.tiles(statsWith({ current: figures(n, Math.round(n * 0.8), n - Math.round(n * 0.8), { ms: 1600 }), previous: figures(0, 0, 0, null), nodeRed: online }));
    assert.equal(health.THRESHOLDS.minimumCommands, 50);
    assert.deepEqual(at(49).map((x) => x.status), ['ok', 'none', 'none', 'none', 'ok']);
    assert.equal(at(49)[1].statusText, 'Too few commands to judge');
    assert.deepEqual(at(50).map((x) => x.status), ['ok', 'critical', 'critical', 'critical', 'ok']);
  });

  await t.test('p95 covers answers in time only: late answers are not in it', () => {
    const adminStats = require(path.join(SRC, 'services', 'admin-stats'));
    // 90 Alexa commands acknowledged under 250 ms, 10 answered at 1.7 s,
    // after Alexa stopped waiting at 1.5 s (counted as late)
    const doc = { commands: { alexa: { TurnOn: { success: 90, late: 10 } } }, latency: { alexa: { lt250: 90, lt2000: 10 } } };
    const h = adminStats.healthOf(adminStats.dayTotals(doc));
    assert.equal(h.commands, 100);
    assert.equal(h.acknowledgedShare, 0.9);
    assert.equal(h.problemShare, 0.1, 'the late answers are in the problem share');
    assert.deepEqual(h.p95, { ms: 238 }, 'not about 1,750 ms: the late answers are left out');
    // Google waits 2 s: an answer at 1.7 s is in time there
    const google = { commands: { google: { OnOff: { success: 100 } } }, latency: { google: { lt250: 90, lt2000: 10 } } };
    assert.deepEqual(adminStats.healthOf(adminStats.dayTotals(google)).p95, { ms: 1750 });
    // Nothing answered in time: no p95
    assert.equal(adminStats.healthOf(adminStats.dayTotals({ latency: { alexa: { timeout: 5, over2000: 2 } } })).p95, null);
    // A deadline set between bucket limits: Alexa at 1.2 s, ten answers at
    // 1.1 s, all in the 1 to 1.5 s bucket. The bucket counts as in time and
    // a rank inside it reads as the deadline, never blank or below it
    const straddle = { commands: { alexa: { TurnOn: { success: 10 } } }, latency: { alexa: { lt1500: 10 } } };
    const at1200 = { alexa: 1200, google: 2000 };
    assert.deepEqual(adminStats.healthOf(adminStats.dayTotals(straddle), at1200).p95, { ms: 1200 });
    // With the default deadlines the same bucket is wholly in time
    assert.deepEqual(adminStats.healthOf(adminStats.dayTotals(straddle), { alexa: 1500, google: 2000 }).p95, { ms: 1475 });
    // A rank below the straddling bucket is read as usual
    const mixed = { latency: { alexa: { lt250: 96, lt1500: 4 } } };
    assert.deepEqual(adminStats.healthOf(adminStats.dayTotals(mixed), at1200).p95, { ms: 247 });
    // An answer past the 1.2 s deadline (1.5 to 2 s bucket) is not in it
    const late = { latency: { alexa: { lt250: 90, lt2000: 10 } } };
    assert.deepEqual(adminStats.healthOf(adminStats.dayTotals(late), at1200).p95, { ms: 238 });
    const tile = health.tiles(statsWith({ current: figures(100, 90, 10, h.p95), previous: figures(0, 0, 0, null), nodeRed: online }))[2];
    assert.equal(tile.value, 'about 238 ms');
    assert.match(tile.sub, /^Answers in time/);
  });

  await t.test('no client connected is critical only when Node-RED with availability answered commands in the last 24 hours', () => {
    const clientsTile = (nr) => health.tiles(statsWith({ current: figures(100, 99, 1, { ms: 300 }), previous: figures(0, 0, 0, null), nodeRed: Object.assign({ availabilityRead: true, availabilitySubscription: 'granted', clientsOnline: 0, accountsOnline: 0 }, nr) }))[0];
    // State reports alone (activeAccounts24h) do not raise it
    assert.equal(clientsTile({ activeAccounts24h: 12, answeredAccounts24h: 0, answeredWithAvailability24h: 0 }).status, 'ok');
    // Nor do add-ins before 0.5, which send no availability
    assert.equal(clientsTile({ activeAccounts24h: 12, answeredAccounts24h: 3, answeredWithAvailability24h: 0 }).status, 'ok');
    const critical = clientsTile({ activeAccounts24h: 12, answeredAccounts24h: 3, answeredWithAvailability24h: 1 });
    assert.equal(critical.status, 'critical');
    assert.equal(critical.statusText, 'No add-in is connected, but add-ins from version 0.5 answered commands in the last 24 hours');
    // The broker's actual answer to the availability subscription decides
    // whether clients are counted at all
    for (const grant of ['refused', 'failed']) {
      const refused = clientsTile({ availabilitySubscription: grant, clientsOnline: 3, answeredWithAvailability24h: 0 });
      assert.equal(refused.status, 'critical', grant);
      assert.equal(refused.value, '—');
      assert.equal(refused.sub, 'Availability subscription ' + grant);
      assert.equal(refused.statusText, 'The broker did not grant the availability subscription');
    }
    for (const grant of ['pending', 'disconnected', null]) {
      const waiting = clientsTile({ availabilitySubscription: grant, clientsOnline: 3 });
      assert.equal(waiting.status, 'none', String(grant));
      assert.equal(waiting.sub, 'Availability subscription ' + (grant || 'not known'));
      assert.equal(waiting.value, '—');
    }
    // The counter keeps answered commands apart from state reports
    const { createNodeRedClients } = require(path.join(SRC, 'services', 'node-red-clients'));
    const counter = createNodeRedClients({ availabilityRead: () => true, now: () => 0 });
    counter.handle('state/s1/1', Buffer.from('{}'), {});
    assert.equal(counter.summary().activeAccounts24h, 1);
    assert.equal(counter.summary().answeredAccounts24h, 0);
    // One state-only account with no availability: it is in the active count and
    // in "without availability" (counted from those), not in answered commands
    assert.deepEqual(
      [counter.summary().activeAccounts24h, counter.summary().withoutAvailability24h, counter.summary().answeredAccounts24h],
      [1, 1, 0]
    );
    counter.handle('response/s2/1', Buffer.from('{}'), {});
    assert.equal(counter.summary().answeredAccounts24h, 1);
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
};
