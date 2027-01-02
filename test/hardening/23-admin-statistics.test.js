'use strict';
// The superuser statistics page (/admin/analytics, services/admin-stats.js):
// counts only, each section checked against fixtures in a database of its
// own, the ten-minute cache, access, and the time to count 40,000 accounts
// and 160,000 devices.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

module.exports = async (t, { app, fixtures, SRC }) => {
  const adminStats = require(path.join(SRC, 'services', 'admin-stats'));
  const { createNodeRedClients } = require(path.join(SRC, 'services', 'node-red-clients'));
  const usage = require(path.join(SRC, 'services', 'usage'));
  const mongoose = require(require.resolve('mongoose', { paths: [SRC] }));
  const { Account } = fixtures;

  // Models on a database of their own, so fixtures are exact
  function isolatedModels(dbName) {
    const conn = mongoose.connection.useDb(dbName);
    const model = (name, collection, fields = {}) =>
      conn.models[name] ||
      conn.model(name, new mongoose.Schema(fields, { strict: false, strictQuery: false, collection, autoIndex: false }));
    return {
      conn,
      models: {
        Account: model('StatsAccount', 'accounts'),
        Devices: model('StatsDevice', 'devices'),
        UsageDay: model('StatsUsageDay', 'usagedays', { _id: String }),
      },
    };
  }

  const at = new Date('2026-06-15T12:00:00Z');
  const ago = (ms) => new Date(at.getTime() - ms);
  const fixture = isolatedModels('stats_fixtures');
  await fixture.conn.dropDatabase();
  const { models } = fixture;

  await models.Account.collection.insertMany([
    { username: 'a1', created: new Date('2026-06-01T10:00:00Z'), isVerified: true, active: true, activeServices: ['Amazon'], lastSeen: { alexa: ago(HOUR_MS) } },
    { username: 'a2', created: new Date('2026-05-10T10:00:00Z'), isVerified: false, active: false, activeServices: ['Google'], lastSeen: { google: ago(3 * DAY_MS), portal: ago(40 * DAY_MS) } },
    { username: 'a3', created: new Date('2026-05-20T10:00:00Z'), isVerified: true, active: true, activeServices: ['Amazon', 'Google'], lastSeen: { nodeRed: ago(20 * DAY_MS) } },
    { username: 'a4', isVerified: true, active: true },
    { username: 'a5', created: new Date('2020-01-01T10:00:00Z'), isVerified: false, active: true, activeServices: [], lastSeen: { alexa: ago(200 * DAY_MS) } },
    { username: 'admin', superuser: true, created: new Date('2026-06-01T10:00:00Z'), isVerified: true, active: true },
  ]);
  const lamp = (username, i) => ({
    username,
    endpointId: i,
    friendlyName: 'Lamp ' + i,
    description: 'Lamp',
    capabilities: ['PowerController'],
    displayCategories: ['LIGHT'],
    reportState: true,
    attributes: {},
  });
  const many = [];
  for (let i = 0; i < 302; i++) many.push(lamp('big', i));
  await models.Devices.collection.insertMany(
    many.concat([
      Object.assign(lamp('small', 1000), { friendlyName: 'Lamp, kitchen!' }),
      Object.assign(lamp('small', 1001), { displayCategories: ['NOT_A_CATEGORY'], capabilities: ['PowerController', 'MadeUpController'] }),
      Object.assign(lamp('small', 1002), { displayCategories: ['SMARTPLUG'], reportState: false }),
    ])
  );
  const day = (days) => usage.dayOf(ago(days * DAY_MS));
  await models.UsageDay.collection.insertMany([
    {
      _id: day(0),
      commands: {
        alexa: { 'PowerController:TurnOn': { success: 4, timeout: 1 }, 'BrightnessController:SetBrightness': { success: 2 } },
        google: { OnOff: { success: 2, nodeRedError: 1 } },
      },
      latency: { alexa: { lt250: 5, lt500: 1, timeout: 1 }, google: { lt1000: 3 } },
      discovery: { alexa: { calls: 2, devices: 10, leftOut: 1 }, google: { calls: 1, devices: 5, leftOut: 0 } },
      notifications: { alexa: { sent: 3, failed: 1 }, google: { sent: 2, skipped: 4 } },
      stateReports: { received: 9 },
    },
    { _id: day(1), commands: { alexa: { 'PowerController:TurnOn': { success: 4 } } } },
    // Outside the 30 days shown
    { _id: day(40), commands: { alexa: { 'PowerController:TurnOff': { success: 100 } } } },
  ]);

  const nodeRed = createNodeRedClients({ now: () => at.getTime(), availabilityRead: () => true });
  let clock = at;
  const stats = adminStats.createAdminStats({ models: () => models, nodeRedClients: nodeRed, now: () => clock });

  await t.test('accounts: totals, verification, linking, months and last seen', async () => {
    const { accounts: a } = await stats.computeAsync();
    assert.equal(a.total, 5, 'admin accounts are not counted');
    assert.equal(a.verified, 3);
    assert.equal(a.unverified, 2);
    assert.equal(a.disabled, 1);
    assert.deepEqual(a.linked, { alexaOnly: 1, googleOnly: 1, both: 1, neither: 2 });
    assert.equal(a.createdByMonth.length, 24);
    assert.deepEqual(a.createdByMonth.slice(-2), [{ month: '2026-05', count: 2 }, { month: '2026-06', count: 1 }]);
    assert.equal(a.createdByMonth[0].month, '2024-07');
    assert.equal(a.createdEarlier, 1);
    assert.equal(a.createdUnknown, 1);
    assert.deepEqual(a.seen.any, { today: 1, week: 1, month: 1, quarter: 0, older: 1, never: 1 });
    assert.deepEqual(a.seen.alexa, { today: 1, week: 0, month: 0, quarter: 0, older: 1, never: 3 });
    assert.deepEqual(a.seen.google, { today: 0, week: 1, month: 0, quarter: 0, older: 0, never: 4 });
    assert.deepEqual(a.seen.nodeRed, { today: 0, week: 0, month: 1, quarter: 0, older: 0, never: 4 });
    assert.deepEqual(a.seen.portal, { today: 0, week: 0, month: 0, quarter: 1, older: 0, never: 4 });
    // Unique enabled accounts; a2 (seen by Google 3 days ago) is disabled
    assert.deepEqual(a.active, {
      used: { day: 1, week: 1, month: 1 },
      automatic: { day: 0, week: 0, month: 1 },
      automaticOnly: { day: 0, week: 0, month: 1 },
      any: { day: 1, week: 1, month: 2 },
    });
  });

  await t.test('devices: per account, categories, capabilities, problems and discovery', async () => {
    const { devices: d } = await stats.computeAsync();
    assert.equal(d.total, 305);
    assert.equal(d.accountsWithDevices, 2);
    assert.deepEqual(d.perAccount, { median: 3, p90: 302, max: 302, over: { 100: 1, 200: 1, 300: 1 } });
    assert.deepEqual(d.reportState, { on: 304, off: 1 });
    assert.deepEqual(d.categories, [
      { name: 'LIGHT', count: 303 },
      { name: '(other)', count: 1 },
      { name: 'SMARTPLUG', count: 1 },
    ]);
    assert.deepEqual(d.capabilities, [
      { name: 'PowerController', count: 305 },
      { name: '(other)', count: 1 },
    ]);
    assert.equal(d.withProblems, 2);
    const codes = Object.fromEntries(d.problems.map((p) => [p.name, p.count]));
    assert.equal(codes['friendlyName.characters'], 1);
    assert.equal(codes['displayCategories.unknown'], 1);
    // As discovery chooses (alexa-inventory.js): the unknown category gets
    // the default OTHER and is sent; 'big' has 2 devices over the limit
    assert.deepEqual(d.leftOutOfDiscovery, { invalid: 0, accountsWithInvalid: 0, reasons: [], overLimit: 2, accountsOverLimit: 1, total: 2 });
    assert.deepEqual(d.sentToAlexa, { devices: 303, withDefaults: 1, defaults: [{ name: 'displayCategories.unknown', count: 1 }] });
  });

  await t.test('devices: 305 valid devices with empty descriptions are 300 sent with defaults and 5 over the limit', async () => {
    const own = isolatedModels('stats_descriptions');
    await own.conn.dropDatabase();
    try {
      await own.models.Devices.collection.insertMany(
        Array.from({ length: 305 }, (_, i) => Object.assign(lamp('blank', 305 - i), { description: '' }))
      );
      const { devices: d } = await adminStats.createAdminStats({ models: () => own.models, now: () => at }).computeAsync();
      assert.deepEqual(d.leftOutOfDiscovery, { invalid: 0, accountsWithInvalid: 0, reasons: [], overLimit: 5, accountsOverLimit: 1, total: 5 });
      assert.deepEqual(d.sentToAlexa, { devices: 300, withDefaults: 300, defaults: [{ name: 'description.required', count: 300 }] });
    } finally {
      await own.conn.dropDatabase();
    }
  });

  await t.test('usage: last 30 days from the daily totals', async () => {
    const { usage: u } = await stats.computeAsync();
    assert.equal(u.days.length, 30);
    assert.equal(u.days[29].day, '2026-06-15');
    assert.deepEqual(u.days[29], { day: '2026-06-15', alexa: 7, google: 3 });
    assert.deepEqual(u.days[28], { day: '2026-06-14', alexa: 4, google: 0 });
    assert.equal(u.daysWithData, 2);
    assert.deepEqual(u.commands, { alexa: 11, google: 3 });
    assert.deepEqual(u.top, [
      { platform: 'alexa', name: 'PowerController.TurnOn', count: 9, acknowledged: 8 },
      { platform: 'google', name: 'OnOff', count: 3, acknowledged: 2 },
      { platform: 'alexa', name: 'BrightnessController.SetBrightness', count: 2, acknowledged: 2 },
    ]);
    assert.equal(u.outcomes.alexa.success, 10);
    assert.equal(u.outcomes.google.success, 2);
    assert.equal(u.outcomes.alexa.timeout, 1);
    assert.equal(u.outcomes.google.nodeRedError, 1);
    assert.equal(u.latency.alexa.lt250, 5);
    assert.equal(u.latency.google.lt1000, 3);
    assert.deepEqual(u.discovery.alexa, { calls: 2, devices: 10, leftOut: 1 });
    assert.deepEqual(u.notifications.google, { sent: 2, failed: 0, skipped: 4 });
    // The 30 days before the ones shown, for the comparisons
    assert.deepEqual(u.previous, { days: 30, daysWithData: 1, commands: { alexa: 100, google: 0 } });
    assert.equal(u.stateReports, 9);
    // Approximate percentiles, interpolated within a bucket
    // Alexa: past the Lambda's 1.5 s is one open bucket
    assert.deepEqual(u.latencyApprox.alexa, { p50: { ms: 175 }, p95: { over: 1500 }, p99: { over: 1500 } });
    assert.deepEqual(u.deadlines, { alexa: 1500, google: 2000 });
    assert.deepEqual(u.latencyApprox.google, { p50: { ms: 750 }, p95: { ms: 975 }, p99: { ms: 995 } });
    assert.equal(adminStats.approximatePercentile({}, 50), null);
    assert.deepEqual(adminStats.approximatePercentile({ over2000: 1 }, 50), { over: 2000 });
    assert.deepEqual(adminStats.approximatePercentile({ lt2000: 10 }, 50, 1500), { over: 1500 });
    assert.deepEqual(adminStats.approximatePercentile({ lt2000: 10 }, 50, 2000), { ms: 1750 });
    assert.deepEqual(adminStats.approximatePercentile({ lt1500: 10 }, 50, 1200), { over: 1200 }, 'clamped to the deadline');
    assert.deepEqual(adminStats.approximatePercentile({ lt1500: 10 }, 10, 1200), { ms: 1050 });
  });

  await t.test('usage: health figures for the last 7 days, the 7 before and each day', async () => {
    const { usage: u } = await stats.computeAsync();
    const h = u.health;
    assert.equal(h.windowDays, 7);
    // Today and yesterday: 14 commands, 12 acknowledged; a timeout and a
    // Node-RED error are the problems
    assert.equal(h.current.commands, 14);
    assert.equal(h.current.acknowledged, 12);
    assert.equal(h.current.problems, 2);
    assert.equal(h.current.acknowledgedShare, 12 / 14);
    assert.equal(h.current.problemShare, 2 / 14);
    // 9 answers in time (the timeout is left out): Alexa 5 under 250 ms and
    // 1 under 500 ms, Google 3 between 500 ms and 1 s; the 95th percentile
    // falls in the 500 ms to 1 s bucket
    assert.deepEqual(h.current.p95, { ms: 925 });
    // Nothing in the 7 days before: no shares, no p95
    assert.deepEqual(h.previous, { commands: 0, acknowledged: 0, problems: 0, acknowledgedShare: null, problemShare: null, p95: null });
    assert.equal(h.daily.length, 30);
    assert.equal(h.daily[29].day, '2026-06-15');
    assert.equal(h.daily[29].commands, 10);
    assert.equal(h.daily[28].acknowledgedShare, 1);
    assert.equal(h.daily[0].acknowledgedShare, null, 'a day with no commands has no share');
    assert.deepEqual(adminStats.PROBLEM_OUTCOMES, ['timeout', 'late', 'nodeRedError', 'failed']);
  });

  await t.test('Node-RED: clients online, add-in versions and clients without availability', async () => {
    const message = (topic, payload) => nodeRed.handle(topic, Buffer.from(payload));
    message('availability/u1/nrash-0.5.0-aaaa', JSON.stringify({ status: 'online', version: '0.5.0' }));
    message('availability/u1/nrash-0.5.1-bbbb', JSON.stringify({ status: 'online' }));
    message('availability/u2/client-c', JSON.stringify({ status: 'online', version: '0.5.0' }));
    message('availability/u3/client-d', JSON.stringify({ status: 'online', version: '0.5.0' }));
    message('availability/u3/client-d', '');
    message('availability/u5/client-e', JSON.stringify({ status: 'online', version: '<script>' }));
    message('availability/u6/client-f', 'not json');
    message('response/u1/7', '{}');
    message('state/u4/8', '{}');
    const summary = nodeRed.summary();
    assert.deepEqual(summary, {
      availabilityRead: true,
      accountsOnline: 3,
      clientsOnline: 4,
      // The version comes from the message only, never the client ID, and
      // is counted in fixed groups
      versions: [
        { version: '0.5.x', clients: 2 },
        { version: 'unknown', clients: 2 },
      ],
      activeAccounts24h: 2,
      answeredAccounts24h: 1,
      answeredWithAvailability24h: 1,
      withoutAvailability24h: 1,
      availabilitySubscription: null,
      subscriptions: null,
    });
    // Retained messages come again after a reconnect
    nodeRed.reset();
    assert.equal(nodeRed.summary().clientsOnline, 0);
    // The default counter: availability is available when this build subscribes
    // to it (services/mqtt-topics.js)
    assert.equal(require(path.join(SRC, 'services', 'node-red-clients')).summary().availabilityRead, true);
    // At most MAX_CLIENTS clients per account, the oldest dropped
    const { createNodeRedClients, MAX_CLIENTS } = require(path.join(SRC, 'services', 'node-red-clients'));
    const capped = createNodeRedClients({ availabilityRead: () => true });
    const online = Buffer.from(JSON.stringify({ status: 'online', version: '0.5.0' }));
    for (let i = 0; i < MAX_CLIENTS + 5; i++) capped.handle('availability/flood/c' + i, online);
    assert.equal(MAX_CLIENTS, 20);
    assert.equal(capped.summary().clientsOnline, MAX_CLIENTS);
    capped.handle('availability/flood/c0', Buffer.alloc(0));
    assert.equal(capped.summary().clientsOnline, MAX_CLIENTS, 'c0 was the oldest and had been dropped');
  });

  await t.test('Node-RED: at the account limit, accounts already counted keep being refreshed', async () => {
    const { createNodeRedClients } = require(path.join(SRC, 'services', 'node-red-clients'));
    const HOUR = 60 * 60 * 1000;
    let at = Date.UTC(2026, 0, 1);
    const counter = createNodeRedClients({ availabilityRead: () => true, now: () => at, maxAccounts: 3 });
    const state = (user) => counter.handle('state/' + user + '/1', Buffer.from('{}'), {});
    ['full1', 'full2', 'full3'].forEach(state);
    at += 23 * HOUR;
    state('full1'); // still active
    state('full4'); // no room: the others are not 24 hours old yet
    at += 2 * HOUR;
    assert.equal(counter.summary().activeAccounts24h, 1, 'full1 refreshed, the others gone quiet');
  });

  await t.test('Node-RED: malformed messages are not counted; client ID and version lengths are bounded', async () => {
    const { createNodeRedClients } = require(path.join(SRC, 'services', 'node-red-clients'));
    const counter = createNodeRedClients({ availabilityRead: () => true });
    const send = (topic, payload) => counter.handle(topic, Buffer.from(payload), {});
    send('availability/m1/c1', 'not json');
    send('availability/m1/c2', '[1]');
    send('availability/m1/c3', JSON.stringify({ status: 'online', pad: 'x'.repeat(17 * 1024) }));
    send('availability/m1/' + 'c'.repeat(200), JSON.stringify({ status: 'online', version: '0.5.0' }));
    send('availability/m1', JSON.stringify({ status: 'online' }));
    send('availability/m1/c4/x', JSON.stringify({ status: 'online' }));
    send('state/m2/1', 'not json');
    send('state/m2/1', '');
    send('response/m2/1', '{"messageId":');
    send('response/m2/1', JSON.stringify({ messageId: 'big', pad: 'x'.repeat(70 * 1024) }));
    send('state/m2/1/extra', '{}');
    assert.deepEqual(counter.summary(), {
      availabilityRead: true,
      accountsOnline: 0,
      clientsOnline: 0,
      versions: [],
      activeAccounts24h: 0,
      answeredAccounts24h: 0,
      answeredWithAvailability24h: 0,
      withoutAvailability24h: 0,
      availabilitySubscription: null,
      subscriptions: null,
    });
    // The client ID's length is bounded; a version is never read from it
    send('availability/m3/nrash-' + '9'.repeat(5000) + '.0.0-x', JSON.stringify({ status: 'online' }));
    send('availability/m3/nrash-12345.0.0-x', JSON.stringify({ status: 'online' }));
    send('availability/m3/nrash-1234.0.0-x', JSON.stringify({ status: 'online' }));
    assert.deepEqual(counter.summary().versions, [{ version: 'unknown', clients: 2 }]);
  });

  await t.test('results are cached for 10 minutes; refresh counts again', async () => {
    let aggregations = 0;
    const counted = Object.assign({}, models, {
      Account: { aggregate: (...args) => { aggregations += 1; return models.Account.aggregate(...args); } },
    });
    clock = at;
    const cachedStats = adminStats.createAdminStats({ models: () => counted, nodeRedClients: nodeRed, now: () => clock });
    const [first, concurrent] = await Promise.all([cachedStats.getAsync(), cachedStats.getAsync()]);
    assert.equal(aggregations, 1, 'concurrent requests share one count');
    assert.equal(first.fromCache, false);
    assert.equal(concurrent.accounts.total, 5);
    clock = new Date(at.getTime() + adminStats.CACHE_MS - 1);
    assert.equal((await cachedStats.getAsync()).fromCache, true);
    assert.equal(aggregations, 1);
    clock = new Date(at.getTime() + adminStats.CACHE_MS);
    assert.equal((await cachedStats.getAsync()).fromCache, false);
    assert.equal(aggregations, 2);
    assert.equal((await cachedStats.getAsync({ refresh: true })).fromCache, false);
    assert.equal(aggregations, 3);
    clock = at;
  });

  const service = await Account.findOne({ username: process.env.MQTT_USER });
  const member = await fixtures.createUser();
  await fixtures.createDevice(member, { friendlyName: 'Statistics Lamp' });

  await t.test('superuser sees the page; it lists no account or device', async () => {
    const admin = await fixtures.login(app, service, process.env.MQTT_PASSWORD);
    // The page shows the stored count of the Refresh analytics task
    await adminStats.countAndSaveAsync();
    const res = await admin.get('/admin/analytics');
    assert.equal(res.status, 200);
    // The panels in order, each a section named by its heading
    const order = ['health', 'al', 'go', 'runtime', 'traffic', 'bridges', 'checks'];
    let last = -1;
    for (const id of order) {
      const at = res.text.indexOf('<section class="pnl" id="' + id + '" aria-labelledby="' + id + '-h">');
      assert.ok(at > last, 'panel in order: ' + id);
      assert.match(res.text, new RegExp('<h2 id="' + id + '-h">'));
      last = at;
    }
    for (const heading of ['Service health', 'Alexa', 'Google Home', 'Runtime', 'Traffic', 'Bridges', 'Checks'])
      assert.match(res.text, new RegExp('<h2 id="[a-z-]+-h">(<span[^>]*></span>)?' + heading + '( <span class="ctx">|</h2>)'));
    // The anchors other pages and runbooks link to
    for (const anchor of ['health', 'node-red', 'usage', 'platform-availability'])
      assert.match(res.text, new RegExp('id="' + anchor + '"'));
    // Range: links, the current one marked; 7 days by default
    assert.match(res.text, /<nav class="seg" aria-label="Range">\s*<a href="\?range=today">Today<\/a><a href="\?range=7" aria-current="page">7 days<\/a><a href="\?range=30">30 days<\/a>/);
    assert.match((await admin.get('/admin/analytics?range=30')).text, /<a href="\?range=30" aria-current="page">/);
    assert.match((await admin.get('/admin/analytics?range=nonsense')).text, /<a href="\?range=7" aria-current="page">/);
    // Four health KPIs; service errors and the user side apart
    assert.equal(res.text.split('<div class="kpi-l"><span>').length - 1 >= 4 + 8, true);
    for (const label of ['Availability', 'Request rate', 'Service error rate', 'Latency p95'])
      assert.match(res.text, new RegExp('<div class="kpi-l"><span>' + label + '</span>'));
    assert.match(res.text, /User side [^<]+, not counted/);
    assert.match(res.text, /<b class="lg-h">User side, not counted:<\/b>/);
    // The diagnostics parts are closed
    assert.doesNotMatch(res.text, /<details class="stats-part"[^>]* open/);
    // No scripts in the page body, and no inline styles
    const body = res.text.slice(res.text.indexOf('id="admin-stats"'), res.text.indexOf('<footer'));
    assert.doesNotMatch(body, /<style|style="|<script/);
    assert.match(res.text, /<caption>Last seen<\/caption>/);
    // "Without availability" sits under the count it is taken from (accounts that
    // answered or reported state), not under answered commands
    assert.match(
      res.text,
      /answered or reported state<\/th><td class="num">[\d,]+<\/td><\/tr>\s*<tr><th scope="row">Of those, add-ins before version 0\.5<\/th><td class="num">[\d,]+<\/td><\/tr>\s*<tr><th scope="row">Accounts whose bridge answered a/
    );
    // Every chart is an image with a title and a description, or a label
    const svgs = [...res.text.matchAll(/<svg class="viz [^"]*"[^>]*>/g)].map((m) => m[0]);
    assert.ok(svgs.length >= 6, svgs.length + ' charts');
    for (const tag of svgs) {
      assert.match(tag, /role="img"/);
      if (/aria-label="[^"]+"/.test(tag)) continue;
      const [, ids] = tag.match(/aria-labelledby="([^"]+)"/);
      for (const id of ids.split(' ')) assert.match(res.text, new RegExp('<(title|desc) id="' + id + '">[^<]+</'));
    }
    // ... and its figures as a table
    assert.equal(res.text.split('<summary>Figures as a table</summary>').length - 1, 3, 'two platforms and traffic');
    assert.match(res.text, /href="\/admin\/analytics"/, 'linked from the Manage menu');
    for (const secret of [member.username, member.email, 'Statistics Lamp', String(member._id)]) {
      assert.ok(!res.text.includes(secret), 'page must not contain ' + secret);
    }
    // When it was counted shows at the top only, with Refresh now beside
    // it (0.66.1): no sentence and no Count again button at the bottom
    assert.match(res.text, /<span class="stamp">Figures to [^<]+<\/span>\s*<span class="count-again" data-count-task="refresh-analytics"/);
    assert.equal(res.text.split('data-count-task=').length - 1, 1, 'one button');
    assert.doesNotMatch(res.text, /Dates are UTC|Counted at|Count again/);
  });

  await t.test('other users and visitors cannot open it', async () => {
    const agent = await fixtures.login(app, member);
    assert.equal((await agent.get('/admin/analytics')).status, 403);
    const visitor = await request(app).get('/admin/analytics');
    assert.equal(visitor.status, 302);
    assert.equal(visitor.headers.location, '/login');
  });

  // What keeps the count fast as the service grows: accounts in one
  // aggregation, devices in one pass with only the fields it needs, read in
  // batches, and no query per account or device. Checked by the commands
  // the server receives, which do not depend on the machine's load; the
  // time limit is only a generous backstop.
  await t.test('40,000 accounts and 160,000 devices: one aggregation, one device pass, no query per account', async () => {
    const perf = isolatedModels('stats_performance');
    await perf.conn.dropDatabase();
    try {
      const accounts = [];
      const services = [[], ['Amazon'], ['Google'], ['Amazon', 'Google']];
      for (let i = 0; i < 40000; i++) {
        accounts.push({
          username: 'perf' + i,
          email: 'perf' + i + '@example.test',
          created: ago((i % 2000) * DAY_MS),
          isVerified: i % 5 !== 0,
          active: i % 50 !== 0,
          activeServices: services[i % 4],
          lastSeen: i % 3 === 0 ? {} : { alexa: ago((i % 120) * DAY_MS), portal: ago((i % 400) * DAY_MS) },
        });
      }
      await perf.models.Account.collection.insertMany(accounts, { ordered: false });
      const categories = ['LIGHT', 'SMARTPLUG', 'SWITCH', 'THERMOSTAT', 'OTHER'];
      let devices = [];
      for (let i = 0; i < 160000; i++) {
        // Most accounts have a few devices; account 0 has hundreds
        const owner = i < 400 ? 0 : 1 + (i % 11999);
        devices.push({
          username: 'perf' + owner,
          endpointId: i,
          friendlyName: i % 40 === 0 ? 'Lamp #' + i : 'Lamp ' + i,
          description: 'Generated device',
          capabilities: i % 7 === 0 ? ['PowerController', 'BrightnessController', 'ColorController'] : ['PowerController'],
          displayCategories: [categories[i % categories.length]],
          reportState: i % 2 === 0,
          attributes: i % 7 === 0 ? { colorModel: 'hsv' } : {},
          state: { power: 'ON', brightness: 50, time: at.toISOString() },
        });
        if (devices.length === 10000) {
          await perf.models.Devices.collection.insertMany(devices, { ordered: false });
          devices = [];
        }
      }
      const perfStats = adminStats.createAdminStats({ models: () => perf.models, now: () => at });
      // Every command sent to this database while counting
      const client = mongoose.connection.getClient();
      const sent = [];
      const listen = (event) => {
        if (event.databaseName !== 'stats_performance') return;
        const c = event.command;
        sent.push({ name: event.commandName, collection: event.commandName === 'getMore' ? c.collection : c[event.commandName], command: c });
      };
      client.on('commandStarted', listen);
      const started = Date.now();
      let result;
      try {
        result = await perfStats.getAsync();
      } finally {
        client.off('commandStarted', listen);
      }
      const elapsed = Date.now() - started;
      console.log('# statistics for 40,000 accounts and 160,000 devices counted in ' + elapsed + ' ms, ' + sent.length + ' commands');
      assert.equal(result.accounts.total, 40000);
      assert.equal(result.devices.total, 160000);
      assert.equal(result.devices.perAccount.max, 400);
      const on = (collection, name) => sent.filter((s) => s.collection === collection && (!name || s.name === name));
      // Accounts: the figures come from one aggregation; the admin role
      // check adds one find and one count of its own. Never a command per
      // account
      const accountAggregations = on('accounts', 'aggregate').filter((s) => !s.command.pipeline.some((st) => st.$group && st.$group.n));
      assert.equal(accountAggregations.length, 1, 'one aggregation of the accounts');
      assert.ok(on('accounts').length <= 4, on('accounts').length + ' commands on accounts');
      // Devices: one find over the collection with the counted fields only,
      // then its batches; no lookup per device or account
      const finds = on('devices', 'find');
      assert.equal(finds.length, 1, 'one pass over the devices');
      assert.ok(finds[0].command.projection && finds[0].command.projection.state === undefined && finds[0].command.projection.username === 1, 'only the counted fields');
      assert.ok(finds[0].command.maxTimeMS > 0, 'with a server time limit');
      const batches = on('devices', 'getMore').length;
      assert.ok(batches <= Math.ceil(160000 / 200) + 1, batches + ' batches');
      assert.equal(on('devices').length - batches - 1, 0, 'no other device queries');
      // Nothing else grows with the data
      const other = sent.filter((s) => s.name !== 'getMore');
      assert.ok(other.length <= 12, other.map((s) => s.name + ' ' + s.collection).join(', '));
      // A backstop only: well above a busy machine's time
      assert.ok(elapsed < 60000, 'counted in ' + elapsed + ' ms');
    } finally {
      await perf.conn.dropDatabase();
    }
  });

  await fixture.conn.dropDatabase();
};
