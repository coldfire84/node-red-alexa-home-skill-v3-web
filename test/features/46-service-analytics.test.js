'use strict';
// Service analytics (services/analytics.js): the figures for each range
// from the stored daily rows, service errors apart from user-side
// failures, the targets judged at their edges, the change on the previous
// period, the error budget, the list of figures above target, and the
// busiest accounts. Synthetic figures only.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { app, fixtures, SRC }) => {
  const analytics = require(path.join(SRC, 'services', 'analytics'));
  const metrics = require(path.join(SRC, 'services', 'metrics'));
  const AT = new Date('2026-12-30T12:00:00Z');
  const DAY_MS = 24 * 60 * 60 * 1000;
  const dayOf = (offset) => new Date(Date.parse('2026-12-30T00:00:00Z') - offset * DAY_MS).toISOString().slice(0, 10);
  // A bucket array with n commands in the bucket that holds ms
  const lat = (n, ms) => {
    const counts = {};
    counts[metrics.bucketField(ms)] = n;
    return counts;
  };
  // One usagedays document: commands by outcome per platform, the time
  // of all of them, minutes up and offline
  const doc = (offset, { alexa = {}, google = {}, alexaMs = 300, googleMs = 300, up = 1440, off = 0 } = {}) => {
    const d = { _id: dayOf(offset), commands: {}, lat: {}, avail: { upMinutes: up, offlineMinutes: off } };
    for (const [platform, outcomes, ms] of [['alexa', alexa, alexaMs], ['google', google, googleMs]]) {
      d.commands[platform] = { TurnOn: outcomes };
      const n = Object.values(outcomes).reduce((s, x) => s + x, 0);
      d.lat[platform] = { total: lat(n, ms), service: lat(n, 20), node_red: lat(n, Math.max(1, ms - 30)) };
    }
    return d;
  };
  // 60 days of rows, newest last: docs by offset (0 = today); other days
  // have no figures
  const stored = (docs, top) => {
    const byDay = new Map(docs.map((d) => [d._id, d]));
    const days = analytics.daysBetween(dayOf(59), dayOf(0)).map((day) => Object.assign({ day }, analytics.compactDay(byDay.get(day)) || { none: true }));
    return { at: AT, days, top: top || { today: [], '7': [], '30': [] } };
  };
  // Today is half over at AT: 720 minutes so far
  const steady = (outcomes, extra = {}) => Array.from({ length: 30 }, (_, i) => doc(i, Object.assign({ alexa: outcomes, google: outcomes }, extra, i === 0 ? { up: 720 } : {})));

  await t.test('each outcome is on its side: only failed is a service error', () => {
    const outcomes = { success: 10, challenge: 1, invalidValue: 1, failed: 2, nodeRedError: 3, timeout: 4, late: 5, bridgeOffline: 6, deviceOffline: 7, notAnswering: 8 };
    const v = analytics.viewOf(stored([doc(0, { alexa: outcomes })]), 'today');
    const al = v.platforms.find((p) => p.key === 'alexa');
    assert.equal(al.requests.value, 47);
    assert.equal(al.serviceErrors.value, 2 / 47);
    assert.equal(al.userFailures.value, (3 + 4 + 5 + 6 + 7 + 8) / 47);
    const n = Object.fromEntries(al.groups.map((g) => [g.key, g.n]));
    assert.deepEqual(n, { success: 12, service: 2, offline: 6, device: 10, noAnswer: 17 });
    assert.equal(al.groups.reduce((s, g) => s + g.share, 0).toFixed(6), '1.000000', 'shares add up');
    // Google is counted apart
    assert.equal(v.platforms.find((p) => p.key === 'google').requests.value, 0);
  });

  await t.test('service error rate: judged from 50 commands; under, at and over 0.5%', () => {
    const judge = (success, failed) => analytics.viewOf(stored([doc(0, { alexa: { success, failed } })]), 'today').health.serviceErrors.status;
    assert.equal(judge(48, 1), 'none', '49 commands are not judged');
    assert.equal(judge(1000 - 4, 4), 'ok', '0.4%');
    assert.equal(judge(1000 - 5, 5), 'warn', 'at 0.5%');
    assert.equal(judge(1000 - 6, 6), 'warn', '0.6%');
    // User-side failures never count against the target
    assert.equal(analytics.viewOf(stored([doc(0, { alexa: { success: 500, timeout: 500 } })]), 'today').health.serviceErrors.status, 'ok');
  });

  await t.test('latency p95 from the buckets: under and over 1,500 ms, Google apart from Alexa', () => {
    const v = analytics.viewOf(stored([doc(0, { alexa: { success: 100 }, google: { success: 100 }, alexaMs: 1200, googleMs: 1800 })]), 'today');
    const [al, go] = v.platforms;
    assert.ok(al.p95.value.ms < 1500 && al.p95.status === 'ok', JSON.stringify(al.p95.value));
    assert.ok(go.p95.value.ms >= 1500 && go.p95.status === 'warn', JSON.stringify(go.p95.value));
    assert.deepEqual(v.above.map((x) => [x.metric, x.scope]), [['Latency p95', 'Google Home']]);
    // Over 2 s: the last bound, marked
    assert.deepEqual(analytics.percentile([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5], 0.95), { ms: 2000, over: true });
    assert.equal(analytics.percentile(new Array(16).fill(0), 0.95), null);
  });

  await t.test('availability: under, at and over 99.9%, and the error budget in minutes', () => {
    const avail = (off) => analytics.viewOf(stored(steady({ success: 100 }, { off })), '7').health.availability;
    // A whole day up with 1 minute offline is 99.93%
    assert.equal(avail(1).status, 'ok');
    assert.equal(avail(2).status, 'warn', '99.86%');
    const a = avail(1);
    // Budget: 43.2 minutes in 30 days. Today counts 12 hours so far; the
    // first day of figures counts from its first minute
    assert.equal(Math.round(a.budget.allowed * 10) / 10, 43.2);
    assert.ok(a.budget.used >= 29 && a.budget.used <= 30 + 720, String(a.budget.used));
    // No availability figures: no value, not judged
    const none = analytics.viewOf(stored([]), '7').health.availability;
    assert.deepEqual([none.value, none.status, none.budget], [null, 'none', null]);
  });

  await t.test('the change compares with the previous period of the same length', () => {
    const docs = [];
    for (let i = 0; i < 14; i++) docs.push(doc(i, { alexa: { success: i < 7 ? 200 : 100 } }));
    const v = analytics.viewOf(stored(docs), '7');
    const al = v.platforms[0];
    assert.equal(al.requests.value, 1400);
    assert.equal(al.requests.previous, 700);
    const today = analytics.viewOf(stored(docs), 'today').platforms[0];
    assert.deepEqual([today.requests.value, today.requests.previous], [200, 200], 'today against yesterday');
    const month = analytics.viewOf(stored(docs), '30').platforms[0];
    assert.deepEqual([month.requests.value, month.requests.previous], [2100, 0]);
    // A range with no days of figures says so
    assert.equal(analytics.viewOf(stored([]), '30').noData, true);
  });

  await t.test('above target: none, one, several, with the day each began', () => {
    assert.deepEqual(analytics.viewOf(stored(steady({ success: 1000 })), '7').above, []);
    // Service errors from 3 days ago
    const docs = Array.from({ length: 30 }, (_, i) => doc(i, { alexa: i < 3 ? { success: 990, failed: 10 } : { success: 1000 }, google: { success: 1000 } }));
    const one = analytics.viewOf(stored(docs), 'today').above;
    assert.deepEqual(one.map((x) => [x.metric, x.scope, x.since]), [['Service error rate', 'Service', dayOf(2)], ['Service error rate', 'Alexa', dayOf(2)]]);
    const several = analytics.viewOf(stored(Array.from({ length: 30 }, (_, i) => doc(i, { alexa: { success: 900, failed: 100 }, google: { success: 1000 }, googleMs: 1800, off: 30 }))), '7').above;
    assert.deepEqual(several.map((x) => x.metric + ' / ' + x.scope), ['Availability / Service', 'Service error rate / Service', 'Service error rate / Alexa', 'Latency p95 / Google Home']);
    // Runtime figures past their targets join the list, for the last 5 minutes
    const runtime = { collecting: false, lagP99Ms: { value: 140, target: 100, status: 'warning' }, elu: { value: 0.2, target: 0.7, status: 'ok' }, cpu: { value: 0.1, target: 0.7, status: 'ok' }, rssBytes: { value: 1, target: 2, status: 'ok' } };
    const rt = analytics.viewOf(stored(steady({ success: 1000 })), '7', { runtime }).above;
    assert.deepEqual(rt.map((x) => [x.metric, x.scope, x.live]), [['Event loop lag p99', 'Runtime', true]]);
  });

  await t.test('a day with no figures after the record began counts as down', () => {
    const docs = steady({ success: 1000 }).filter((d) => d._id !== dayOf(3));
    const a = analytics.viewOf(stored(docs), '7').health.availability;
    assert.ok(a.value < 0.9, 'a whole day missing is a day down: ' + a.value);
    // Before the first day with figures, nothing is counted
    const early = analytics.viewOf(stored(steady({ success: 1000 }).filter((d) => d._id >= dayOf(2))), '7').health.availability;
    assert.ok(early.value > 0.99);
  });

  await t.test('a percentile past the last bucket stays marked as over', () => {
    const slow = steady({ success: 100 }, { alexaMs: 9000 });
    const row = analytics.viewOf(stored(slow), '7').platforms[0].latency.slice(-1)[0];
    assert.equal(row.over.p95, true);
    const charts = require(path.join(SRC, 'services', 'analytics-charts'));
    const svg = charts.latencyChart({ id: 'x', rows: [row], deadline: 8000, cls: 'al', name: 'Alexa' });
    assert.match(svg, /<desc[^>]*>[^<]*p95 over 2,000 ms/);
    assert.match(svg, /<title>[^<]*p95 over 2,000 ms[^<]*<\/title><\/rect>/, 'the hover text too');
  });

  await t.test('range and sort names must be own keys', async () => {
    assert.equal(analytics.viewOf(stored(steady({ success: 10 })), 'constructor').range, '7');
  });

  await t.test('the busiest accounts: per range, ids and counts only, failed and p95', async () => {
    const day = (offset) => new Date(Date.parse(dayOf(offset) + 'T00:00:00Z'));
    const docs = [
      { a: 'acc1', d: day(0), c: { a: { ok: 10, timeout: 2 } }, l: { a: { t: { le300: 12 } } } },
      { a: 'acc2', d: day(3), c: { g: { ok: 50, refused: 5 } } },
      { a: 'acc3', d: day(20), c: { a: { ok: 99 } } },
    ];
    const seen = {};
    const collection = {
      find: (query, options) => {
        seen.query = query;
        seen.options = options;
        return { [Symbol.asyncIterator]: async function* () { for (const d of docs) yield d; } };
      },
    };
    const top = await analytics.topAccountsAsync(() => collection, AT);
    assert.equal(seen.query.d.$gte.toISOString().slice(0, 10), dayOf(29));
    assert.ok(seen.options.maxTimeMS > 0);
    assert.deepEqual(top.today.map((r) => [r.id, r.n, r.failed]), [['acc1', 12, 2]]);
    assert.deepEqual(top['7'].map((r) => r.id), ['acc2', 'acc1']);
    assert.deepEqual(top['30'].map((r) => r.id), ['acc3', 'acc2', 'acc1']);
    assert.equal(top['7'][0].failed, 0, 'refusals are not failures');
    assert.ok(top.today[0].p95.ms > 200 && top.today[0].p95.ms <= 300);
    assert.deepEqual(Object.keys(top['30'][0]).sort(), ['a', 'failed', 'g', 'id', 'n', 'p95']);
    // No collection: no list
    assert.deepEqual(await analytics.topAccountsAsync(null, AT), { today: [], '7': [], '30': [] });
  });

  await t.test('the page: top accounts by name, never admin or service accounts, sortable', async () => {
    const adminStats = require(path.join(SRC, 'services', 'admin-stats'));
    const { Account } = fixtures;
    const busy = await fixtures.createUser();
    const quiet = await fixtures.createUser();
    const other = await fixtures.createUser();
    const admin = await fixtures.createUser({ admin: true });
    const agent = await fixtures.login(app, admin);
    const mongoose = require(require.resolve('mongoose', { paths: [SRC] }));
    const accountDays = mongoose.connection.collection('accountdays');
    // Read from the account history when the page opens: yesterday only
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const d = new Date(yesterday + 'T00:00:00Z');
    const counts = [{ a: { ok: 499, timeout: 1 } }, { g: { ok: 10, timeout: 10 } }, { a: { ok: 10 } }];
    await accountDays.insertMany(
      [busy, quiet, admin].map((u, i) => ({ _id: String(u._id) + ':' + yesterday, a: u._id, d, c: counts[i] }))
    );
    const value = await adminStats.computeAsync();
    assert.equal(value.analytics.top, undefined, 'no copy of the busiest accounts is stored');
    await adminStats.store.saveAsync({ at: value.computedAt, value });
    try {
      let page = (await agent.get('/admin/analytics')).text;
      const table = (html) => html.slice(html.indexOf('Accounts with the most requests'), html.indexOf('</table>', html.indexOf('Accounts with the most requests')));
      let rows = table(page);
      assert.ok(rows.indexOf(busy.username) < rows.indexOf(quiet.username), 'by requests');
      assert.ok(!page.includes(admin.username + '</a>'), 'no admin account in the list');
      assert.ok(!page.includes(other.username), 'no other account named on the page');
      for (const u of [busy, quiet]) assert.ok(!page.includes(u.email), 'no email address');
      assert.match(rows, /<th scope="col" class="n" aria-sort="descending"><a href="\?range=7&amp;sort=requests#traffic">Requests/);
      rows = table((await agent.get('/admin/analytics?sort=failed')).text);
      assert.ok(rows.indexOf(quiet.username) < rows.indexOf(busy.username), 'by failed share');
      assert.match(rows, /aria-sort="descending"><a href="\?range=7&amp;sort=failed#traffic">Failed/);
      // Another range: its own list
      page = (await agent.get('/admin/analytics?range=today')).text;
      assert.match(page, /No account figures for this range\./);
    } finally {
      await adminStats.store.clearAsync();
      await accountDays.deleteMany({ a: { $in: [busy._id, quiet._id, admin._id] } });
      await Account.deleteMany({ _id: { $in: [busy._id, quiet._id, other._id, admin._id] } });
    }
  });
  await t.test('the page shows the stored bridge records once RECORD_BRIDGES is on', async () => {
    const adminStats = require(path.join(SRC, 'services', 'admin-stats'));
    const mongoose = require(require.resolve('mongoose', { paths: [SRC] }));
    const bridges = mongoose.connection.collection('bridges');
    const admin = await fixtures.createUser({ admin: true });
    const agent = await fixtures.login(app, admin);
    const value = await adminStats.computeAsync();
    await adminStats.store.saveAsync({ at: value.computedAt, value });
    const before = { record: process.env.RECORD_BRIDGES, latest: process.env.ADD_IN_LATEST };
    const expireAt = new Date(Date.now() + DAY_MS);
    await bridges.insertMany([
      { username: 'fleet-a', bridgeId: 'b1', status: 'online', version: '0.5.0', expireAt },
      { username: 'fleet-b', bridgeId: 'b1', status: 'offline', since: new Date(Date.now() - 2 * DAY_MS), expireAt },
    ]);
    try {
      delete process.env.RECORD_BRIDGES;
      let page = (await agent.get('/admin/analytics')).text;
      assert.ok(!page.includes('Offline over 24 hours'), 'no stored figures while recording is off');
      process.env.RECORD_BRIDGES = '1';
      process.env.ADD_IN_LATEST = '0.5.0';
      page = (await agent.get('/admin/analytics')).text;
      assert.match(page, /Offline over 24 hours<\/span><\/div><div class="kpi-v">1</);
      assert.match(page, /On the latest add-in<\/span><\/div><div class="kpi-v">100(\.0)?<small>%/);
    } finally {
      for (const [k, v] of [['RECORD_BRIDGES', before.record], ['ADD_IN_LATEST', before.latest]]) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      await bridges.deleteMany({ username: { $in: ['fleet-a', 'fleet-b'] } });
      await adminStats.store.clearAsync();
      await fixtures.Account.deleteMany({ _id: admin._id });
    }
  });
};
