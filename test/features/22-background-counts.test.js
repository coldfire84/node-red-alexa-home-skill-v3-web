'use strict';
// Statistics and Unused accounts open at once (services/background-count.js):
// in the live app each is counted on a timer, one count at a time, a failed
// count keeps the last result, and Count again counts in the background.
// The device counts read only the fields the rules need, with the same
// results as reading whole devices.
const assert = require('assert/strict');
const path = require('path');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

module.exports = async (t, { app, fixtures, SRC }) => {
  const { createBackgroundCount } = require(path.join(SRC, 'services', 'background-count'));
  const adminStats = require(path.join(SRC, 'services', 'admin-stats'));
  const report = require(path.join(SRC, 'services', 'unused-accounts-report'));
  const mongoose = require(require.resolve('mongoose', { paths: [SRC] }));
  const { Account } = fixtures;

  // A count that takes ms and records how many run at once
  function counter({ ms = 0, fail = () => false } = {}) {
    const c = { runs: 0, running: 0, most: 0 };
    c.countAsync = async () => {
      c.runs += 1;
      c.running += 1;
      c.most = Math.max(c.most, c.running);
      try {
        await sleep(ms);
        if (fail(c.runs)) throw new Error('count ' + c.runs + ' failed');
        return { n: c.runs };
      } finally {
        c.running -= 1;
      }
    };
    return c;
  }
  const quietLog = () => {
    const lines = [];
    return { lines, log: () => ({ log: (level, message) => lines.push(level + ' ' + message) }) };
  };

  await t.test('not started: counted when asked and kept for cacheMs; refresh counts again', async () => {
    let now = 0;
    const c = counter();
    const b = createBackgroundCount({ name: 'Test', countAsync: c.countAsync, clock: () => new Date(now), cacheMs: 1000 });
    const [one, two] = await Promise.all([b.getAsync(), b.getAsync()]);
    assert.equal(c.runs, 1, 'two requests share one count');
    assert.deepEqual([one.fresh, two.fresh, one.value.n], [true, true, 1]);
    now = 999;
    assert.deepEqual(await b.getAsync(), { value: { n: 1 }, fresh: false, counting: false });
    now = 1000;
    assert.equal((await b.getAsync()).value.n, 2);
    assert.equal((await b.getAsync({ refresh: true })).value.n, 3);
  });

  await t.test('started: counted after the first delay, then on each interval, never two at once', async () => {
    const c = counter({ ms: 30 });
    const b = createBackgroundCount({ name: 'Test', countAsync: c.countAsync, firstDelayMs: 20, intervalMs: 10, waitMs: 1000 });
    b.start();
    b.start();
    assert.equal(c.runs, 0, 'nothing counted at start');
    await sleep(200);
    // A request while the timer counts joins its count
    await b.getAsync({ refresh: true });
    await sleep(100);
    await b.stopAsync();
    const runs = c.runs;
    assert.ok(runs >= 3, runs + ' counts');
    assert.equal(c.most, 1, 'one count at a time');
    await sleep(80);
    assert.equal(c.runs, runs, 'no count after stop');
    assert.equal(b.started(), false);
  });

  await t.test('started: the last result at once; Count again waits at most waitMs, then shows the new result', async () => {
    let slow = false;
    const c = counter();
    const countAsync = async () => {
      if (slow) await sleep(150);
      return c.countAsync();
    };
    const b = createBackgroundCount({ name: 'Test', countAsync, firstDelayMs: 60000, waitMs: 40 });
    b.start();
    // No result yet: counted on request
    assert.deepEqual(await b.getAsync(), { value: { n: 1 }, fresh: true, counting: false });
    // Long after cacheMs, still the last result, without counting
    assert.deepEqual(await b.getAsync(), { value: { n: 1 }, fresh: false, counting: false });
    // A quick count: the request waits for it
    assert.deepEqual(await b.getAsync({ refresh: true }), { value: { n: 2 }, fresh: true, counting: false });
    // A slow count: the last result, and the page says a count is going
    slow = true;
    const started = Date.now();
    const pending = await b.getAsync({ refresh: true });
    assert.ok(Date.now() - started < 140, 'answered before the count finished');
    assert.deepEqual(pending, { value: { n: 2 }, fresh: false, counting: true });
    await sleep(200);
    assert.deepEqual(await b.getAsync(), { value: { n: 3 }, fresh: false, counting: false });
    await b.stopAsync();
  });

  await t.test('a failed count is logged and the last good result is kept', async () => {
    const c = counter({ fail: (run) => run === 2 });
    const { lines, log } = quietLog();
    const b = createBackgroundCount({ name: 'Test', countAsync: c.countAsync, firstDelayMs: 60000, intervalMs: 10, waitMs: 1000, log });
    b.start();
    assert.equal((await b.getAsync()).value.n, 1);
    const after = await b.getAsync({ refresh: true });
    assert.deepEqual(after, { value: { n: 1 }, fresh: false, counting: false });
    assert.deepEqual(lines, ['warn [Test] Count failed, the last result is kept']);
    await b.stopAsync();
    // Not started and no result: the request sees the failure
    const d = createBackgroundCount({ name: 'Test', countAsync: async () => { throw new Error('down'); }, log });
    await assert.rejects(d.getAsync(), /down/);
  });

  await t.test('stopping waits for a count in progress', async () => {
    const c = counter({ ms: 60 });
    const b = createBackgroundCount({ name: 'Test', countAsync: c.countAsync, firstDelayMs: 0, intervalMs: 10000 });
    b.start();
    await sleep(10);
    assert.equal(c.running, 1);
    await b.stopAsync();
    assert.equal(c.running, 0, 'finished before stop resolved');
  });

  await t.test('a failed Statistics query waits for the device scan before another count or stop', async () => {
    let scans = 0;
    let scanning = 0;
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const models = () => ({
      Account: { aggregate: async () => { throw new Error('accounts down'); } },
      Devices: {
        find: () => ({ lean: () => ({ cursor: () => (async function* () {
          scans += 1;
          scanning += 1;
          try { await gate; } finally { scanning -= 1; }
        })() }) }),
      },
      UsageDay: { find: () => ({ lean: async () => [] }) },
    });
    const stats = adminStats.createAdminStats({ models, firstDelayMs: 60000, intervalMs: 60000, waitMs: 20 });
    stats.start();
    const outcome = (p) => p.then(() => 'counted', (e) => e.message);
    const first = outcome(stats.getAsync());
    await sleep(30);
    assert.equal(scanning, 1, 'the device scan is still going');
    // The account query has failed: a refresh joins the same count
    const second = outcome(stats.getAsync({ refresh: true }));
    await sleep(30);
    assert.equal(scans, 1, 'no second count while the scan runs');
    let stopped = false;
    const stop = stats.stopAsync().then(() => { stopped = true; });
    await sleep(30);
    assert.equal(stopped, false, 'stop waits for the scan');
    release();
    await stop;
    assert.equal(scanning, 0);
    assert.deepEqual([await first, await second], ['accounts down', 'accounts down']);
    assert.equal(scans, 1);
  });

  await t.test('after stop no count starts: a request gets the last result, or unavailable', async () => {
    const c = counter();
    const b = createBackgroundCount({ name: 'Test', countAsync: c.countAsync, firstDelayMs: 60000, waitMs: 1000 });
    b.start();
    assert.equal((await b.getAsync()).value.n, 1);
    await b.stopAsync();
    const kept = { value: { n: 1 }, fresh: false, counting: false };
    assert.deepEqual(await b.getAsync({ refresh: true }), kept);
    assert.deepEqual(await b.getAsync(), kept);
    const unavailable = { value: null, fresh: false, counting: false, unavailable: true };
    b.clear();
    assert.deepEqual(await b.getAsync({ refresh: true }), unavailable);
    // Not started (preview mode), then stopped: the same
    const d = createBackgroundCount({ name: 'Test', countAsync: c.countAsync });
    await d.stopAsync();
    assert.deepEqual(await d.getAsync({ refresh: true }), unavailable);
    assert.equal(c.runs, 1, 'one count, before stop');
    // The services say unavailable without reading the database
    const models = () => { throw new Error('read after stop'); };
    const stats = adminStats.createAdminStats({ models });
    const unused = report.createReport({ models });
    for (const service of [stats, unused]) {
      service.start();
      await service.stopAsync();
      assert.deepEqual(await service.getAsync({ refresh: true }), { unavailable: true });
    }
  });

  await t.test('the device counts are the same when only the fields the rules need are read', async () => {
    const conn = mongoose.connection.useDb('stats_device_fields');
    await conn.dropDatabase();
    const Devices = conn.models.FieldsDevice || conn.model('FieldsDevice', new mongoose.Schema({}, { strict: false, collection: 'devices', autoIndex: false }));
    const odd = [
      { friendlyName: 'Heating', description: 'Hall', capabilities: ['ThermostatController', 'TemperatureSensor'], displayCategories: ['THERMOSTAT'], reportState: true, attributes: { temperatureScale: 'CELSIUS', thermostatModes: ['HEAT', 'OFF'], temperatureRange: { temperatureMin: 10, temperatureMax: 30 }, availableModes: [{ big: 'x'.repeat(500) }] } },
      { friendlyName: 'Cooler', description: 'Bad modes', capabilities: ['ThermostatController'], displayCategories: ['THERMOSTAT'], attributes: { temperatureScale: 'KELVIN', thermostatModes: ['AUTO'], temperatureRange: { temperatureMin: '30', temperatureMax: '10' } } },
      { friendlyName: 'Warm light', description: 'Lamp', capabilities: ['ColorTemperatureController', 'ColorTemperatureController'], displayCategories: ['LIGHT', 'NOT_A_TYPE'], attributes: { colorTemperatureRange: { temperatureMinK: 9000, temperatureMaxK: 1000 } } },
      { friendlyName: 'Strange attrs', description: 'x', capabilities: ['TemperatureSensor'], displayCategories: ['TEMPERATURE_SENSOR'], attributes: 'not an object' },
      { friendlyName: 'Null attrs', description: '', capabilities: [], displayCategories: [], attributes: null, reportState: 'yes' },
      { friendlyName: 'Bad name!', description: 'd'.repeat(200), capabilities: ['Unknown'], displayCategories: ['OTHER'], cookie: { extraDetail1: 5 } },
      { friendlyName: 'Cookie', description: 'ok', capabilities: ['PowerController'], displayCategories: ['SWITCH'], cookie: { extraDetail1: 'a', extraDetail2: 'b' }, state: { power: 'ON', big: 'y'.repeat(1000) } },
      { description: 'No name', capabilities: ['PowerController'], displayCategories: ['SWITCH'] },
      { friendlyName: 'Array attrs', description: 'x', capabilities: ['ThermostatController'], displayCategories: ['THERMOSTAT'], attributes: [{ temperatureScale: 'CELSIUS' }] },
    ];
    const docs = [];
    let endpointId = 1;
    odd.forEach((d, i) => docs.push(Object.assign({ username: 'odd' + (i % 3), endpointId: endpointId++ }, d)));
    // One account over the Alexa device limit, and enough devices for pauses
    for (let i = 0; i < 1300; i++) {
      docs.push({ username: i < 320 ? 'big' : 'many' + (i % 40), endpointId: endpointId++, friendlyName: 'Lamp ' + i, description: 'Lamp', capabilities: ['PowerController'], displayCategories: ['LIGHT'], reportState: i % 2 === 0, attributes: {}, state: { power: 'OFF' } });
    }
    await Devices.collection.insertMany(docs);
    // Before: every stored field but state, as the query read before
    const whole = await Devices.find({}, { state: 0, _id: 0, __v: 0 }).lean();
    const wholeModel = {
      find: () => ({ lean: () => ({ cursor: () => (async function* () { yield* whole; })() }) }),
    };
    const before = await adminStats.deviceStatsAsync(wholeModel);
    const after = await adminStats.deviceStatsAsync(Devices);
    assert.deepEqual(after, before);
    assert.equal(after.total, docs.length);
    assert.ok(after.withProblems >= 6, 'the fixture has devices with problems');
    assert.ok(after.leftOutOfDiscovery.overLimit > 0, 'and one account over the limit');
    // The event loop runs while devices are counted
    let turns = 0;
    let going = true;
    const spin = () => { if (going) { turns += 1; setImmediate(spin); } };
    setImmediate(spin);
    await adminStats.deviceStatsAsync(wholeModel);
    going = false;
    assert.ok(turns >= 2, turns + ' turns of the event loop');
    await conn.dropDatabase();
  });

  await t.test('the pages say when a count is still going, with a link to load them again', async () => {
    const admin = await fixtures.createUser();
    await Account.updateOne({ _id: admin._id }, { $set: { superuser: true } });
    const agent = await fixtures.login(app, admin);
    adminStats.clearCache();
    report.clearCache();
    let page = await agent.get('/admin/stats');
    assert.doesNotMatch(page.text, /data-counting/);
    page = await agent.get('/admin/unused-accounts');
    assert.doesNotMatch(page.text, /data-counting/);
    const realStats = adminStats.getAsync;
    const realReport = report.getAsync;
    adminStats.getAsync = async (o) => Object.assign(await realStats(o), { counting: true });
    report.getAsync = async (o) => Object.assign(await realReport(o), { counting: true });
    try {
      page = await agent.get('/admin/stats?refresh=1');
      assert.match(page.text, /The app is counting again\. <a href="\/admin\/stats">Reload the page<\/a> in a moment to see the new figures\./);
      page = await agent.get('/admin/unused-accounts?refresh=1');
      assert.match(page.text, /The app is counting again\. <a href="\/admin\/unused-accounts">Reload the page<\/a> in a moment to see the new figures\./);
    } finally {
      adminStats.getAsync = realStats;
      report.getAsync = realReport;
    }
  });

  await t.test('the live services start and stop their timers', async () => {
    for (const service of [adminStats, report]) {
      assert.equal(typeof service.start, 'function');
      service.start();
      await service.stopAsync();
    }
  });

  await t.test('stopped with no result, the pages say the app is restarting', async () => {
    const admin = await fixtures.createUser();
    await Account.updateOne({ _id: admin._id }, { $set: { superuser: true } });
    const agent = await fixtures.login(app, admin);
    adminStats.clearCache();
    report.clearCache();
    for (const [url, heading] of [['/admin/stats', 'Statistics'], ['/admin/unused-accounts', 'Unused accounts']]) {
      const page = await agent.get(url + '?refresh=1');
      assert.equal(page.status, 503, url);
      assert.match(page.text, new RegExp('<h1>' + heading + '</h1>'));
      assert.ok(page.text.includes('The app is restarting. <a href="' + url + '">Reload the page</a> in a minute to see the figures.'), url);
    }
  });
};
