'use strict';
// Refresh analytics and Find unused accounts as scheduled tasks
// (services/tasks/counts.js): daily, read-only, the last result stored in
// MongoDB (services/count-results.js) and shown by the pages, Count again
// through the task's Run now, a clean stop at shutdown, and short pauses
// of the event loop (services/pacer.js). Preview mode counts when a page
// is opened (services/count-results.js createOnRequestCount). The device
// counts read only the fields the rules need, with the same results as
// reading whole devices.
const assert = require('assert/strict');
const path = require('path');
const { performance } = require('perf_hooks');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

module.exports = async (t, { app, fixtures, SRC }) => {
  const { createOnRequestCount, createCountStore } = require(path.join(SRC, 'services', 'count-results'));
  const adminStats = require(path.join(SRC, 'services', 'admin-stats'));
  const report = require(path.join(SRC, 'services', 'unused-accounts-report'));
  const tasks = require(path.join(SRC, 'services', 'scheduled-tasks'));
  const counts = require(path.join(SRC, 'services', 'tasks', 'counts'));
  const pacer = require(path.join(SRC, 'services', 'pacer'));
  const ScheduledTask = require(path.join(SRC, 'models', 'scheduled-task'));
  const TaskRun = require(path.join(SRC, 'models', 'task-run'));
  const AdminAudit = require(path.join(SRC, 'models', 'admin-audit'));
  const CountResult = require(path.join(SRC, 'models', 'count-result'));
  const mongoose = require(require.resolve('mongoose', { paths: [SRC] }));
  const { Account, SITE_ORIGIN } = fixtures;
  const NAMES = ['refresh-analytics', 'find-unused-accounts'];
  const clean = async () => {
    await ScheduledTask.deleteMany({ _id: { $in: NAMES } });
    await TaskRun.deleteMany({ task: { $in: NAMES } });
    await AdminAudit.deleteMany({ subject: { $in: NAMES.map((n) => 'task:' + n) } });
    await CountResult.deleteMany({});
  };
  await clean();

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
  // An async cursor over rows, as Mongoose gives
  const cursorOf = (rows, seen) => {
    const it = (async function* () {
      for (const row of rows) {
        if (seen) seen.read += 1;
        yield row;
      }
    })();
    it.close = async () => {};
    return it;
  };

  await t.test('preview mode: counted when asked, kept for cacheMs, one count at a time; refresh counts again', async () => {
    let now = 0;
    const c = counter({ ms: 10 });
    const b = createOnRequestCount({ name: 'Test', countAsync: c.countAsync, clock: () => new Date(now), cacheMs: 1000 });
    const [one, two] = await Promise.all([b.getAsync(), b.getAsync()]);
    assert.equal(c.runs, 1, 'two requests share one count');
    assert.equal(c.most, 1);
    assert.deepEqual([one.fresh, two.fresh, one.value.n], [true, true, 1]);
    now = 999;
    assert.deepEqual(await b.getAsync(), { value: { n: 1 }, fresh: false });
    now = 1000;
    assert.equal((await b.getAsync()).value.n, 2);
    assert.equal((await b.getAsync({ refresh: true })).value.n, 3);
  });

  await t.test('preview mode: a failed count is logged and the request sees it', async () => {
    const { lines, log } = quietLog();
    const d = createOnRequestCount({ name: 'Test', countAsync: async () => { throw new Error('down'); }, log });
    await assert.rejects(d.getAsync(), /down/);
    assert.deepEqual(lines, ['warn [Test] Count failed']);
  });

  await t.test('preview mode: stop waits for a count in progress, and no count starts after it', async () => {
    const c = counter({ ms: 60 });
    const b = createOnRequestCount({ name: 'Test', countAsync: c.countAsync, cacheMs: 0 });
    const first = b.getAsync();
    await sleep(10);
    assert.equal(c.running, 1);
    await b.stopAsync();
    assert.equal(c.running, 0, 'finished before stop resolved');
    assert.equal((await first).value.n, 1);
    assert.deepEqual(await b.getAsync({ refresh: true }), { value: { n: 1 }, fresh: false });
    b.clear();
    assert.deepEqual(await b.getAsync({ refresh: true }), { value: null, fresh: false, unavailable: true });
    assert.equal(c.runs, 1, 'one count, before stop');
    // The services say unavailable without reading the database
    const models = () => { throw new Error('read after stop'); };
    for (const service of [adminStats.createAdminStats({ models }), report.createReport({ models })]) {
      await service.stopAsync();
      assert.deepEqual(await service.getAsync({ refresh: true }), { unavailable: true });
    }
  });

  await t.test('a failed Statistics query waits for the device scan before the count ends', async () => {
    let scanning = 0;
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const models = () => ({
      Account: { aggregate: async () => { throw new Error('accounts down'); } },
      Devices: {
        find: () => ({ lean: () => ({ cursor: () => (async function* () {
          scanning += 1;
          try { await gate; } finally { scanning -= 1; }
        })() }) }),
      },
      UsageDay: { find: () => ({ lean: async () => [] }) },
    });
    const stats = adminStats.createAdminStats({ models });
    let ended = false;
    const count = stats.countAndSaveAsync().then(() => 'counted', (e) => e.message).finally(() => { ended = true; });
    await sleep(30);
    assert.equal(scanning, 1, 'the device scan is still going');
    assert.equal(ended, false, 'the count waits for it');
    release();
    assert.equal(await count, 'accounts down');
    assert.equal(scanning, 0);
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

  // The longest stretch the event loop is held while fn runs: the longest
  // gap between two turns of a setImmediate loop
  async function longestHoldMs(fn) {
    let last = performance.now();
    let most = 0;
    let going = true;
    const spin = () => {
      const now = performance.now();
      most = Math.max(most, now - last);
      last = now;
      if (going) setImmediate(spin);
    };
    setImmediate(spin);
    try {
      await fn();
    } finally {
      going = false;
    }
    // The stretch up to the end of fn
    return Math.max(most, performance.now() - last);
  }
  // Made-up data held in memory: the cursors give their rows without any
  // wait for I/O, so only the pauses let the event loop turn
  function memoryModels({ devices: deviceCount, accounts: accountCount }) {
    const devices = [];
    for (let i = 0; i < deviceCount; i++) {
      devices.push({ username: 'mem' + (i % accountCount), endpointId: i, friendlyName: 'Lamp ' + i, description: 'Lamp', capabilities: i % 7 === 0 ? ['PowerController', 'BrightnessController'] : ['PowerController'], displayCategories: ['LIGHT'], reportState: i % 2 === 0, attributes: {} });
    }
    const accounts = [];
    for (let i = 0; i < accountCount; i++) {
      accounts.push({ _id: 'id' + i, username: 'mem' + i, isVerified: i % 5 !== 0, activeServices: i % 3 ? ['Amazon'] : [], lastSeen: i % 4 ? { alexa: new Date(Date.UTC(2026, 11, 1 + (i % 20))) } : {} });
    }
    const users = accounts.map((a) => ({ _id: a._id, last: { getTimestamp: () => new Date(Date.UTC(2026, 10, 1)) } }));
    const grouping = (rows) => ({ aggregate: () => ({ cursor: () => cursorOf(rows) }) });
    return {
      stats: { Devices: { find: () => ({ lean: () => ({ cursor: () => cursorOf(devices) }) }) } },
      report: () => ({
        Account: { find: () => ({ select: () => ({ lean: () => ({ cursor: () => cursorOf(accounts) }) }) }) },
        Devices: grouping(accounts.map((a) => ({ _id: a.username }))),
        // As many as the app reads (models/oauth.js, models/alexa-auth.js)
        linkModels: [grouping(users), grouping(users), grouping(users), grouping(users), grouping(users), grouping(users)],
        AccessToken: grouping(users),
      }),
    };
  }
  const HOLD_LIMIT_MS = 25;

  await t.test('no pass of the counts holds the event loop for long', async () => {
    const mem = memoryModels({ devices: 50000, accounts: 15000 });
    const unused = report.createReport({ models: mem.report, nodeRedClients: () => ({ summary: () => ({ versions: [] }) }) });
    // Once first, so the code is compiled before it is timed
    await adminStats.deviceStatsAsync(mem.stats.Devices);
    await unused.computeAsync();
    const paced = {
      devices: await longestHoldMs(() => adminStats.deviceStatsAsync(mem.stats.Devices)),
      unused: await longestHoldMs(() => unused.computeAsync()),
    };
    // The check works: with pauses too far apart, it sees the long stretch
    const steps = Object.assign({}, pacer.STEPS);
    for (const k of Object.keys(pacer.STEPS)) pacer.STEPS[k] = 1e9;
    let unpaced;
    try {
      unpaced = {
        devices: await longestHoldMs(() => adminStats.deviceStatsAsync(mem.stats.Devices)),
        unused: await longestHoldMs(() => unused.computeAsync()),
      };
    } finally {
      Object.assign(pacer.STEPS, steps);
    }
    console.log('# longest hold of the event loop, ms: with pauses ' + JSON.stringify(paced) + ', without ' + JSON.stringify(unpaced));
    for (const [pass, ms] of Object.entries(paced)) assert.ok(ms < HOLD_LIMIT_MS, pass + ' held the event loop for ' + ms.toFixed(1) + ' ms');
    for (const [pass, ms] of Object.entries(unpaced)) assert.ok(ms > HOLD_LIMIT_MS, pass + ' without pauses: ' + ms.toFixed(1) + ' ms');
  });

  await t.test('an aborted signal stops a count at its next pause', async () => {
    const seen = { read: 0 };
    const rows = [...Array(5000).keys()].map((i) => ({ username: 'a' + (i % 100), endpointId: i }));
    const Devices = { find: () => ({ lean: () => ({ cursor: () => cursorOf(rows, seen) }) }) };
    const controller = new AbortController();
    const count = adminStats.deviceStatsAsync(Devices, { signal: controller.signal });
    controller.abort('app stopped');
    await assert.rejects(count, (e) => e instanceof pacer.CountStopped && e.reason === 'app stopped');
    assert.ok(seen.read <= pacer.STEPS.devices, seen.read + ' devices read');
  });

  await t.test('a stored result is read back whole, and an older count never replaces a newer one', async () => {
    const store = createCountStore({ id: 'test-count' });
    try {
      assert.equal(await store.readAsync(), null);
      const at = new Date('2026-12-28T01:00:00Z');
      assert.equal(await store.saveAsync({ at, value: { n: 1, when: at, nested: { list: [1, 2], none: undefined } }, runId: 'r1' }), true);
      assert.deepEqual(await store.readAsync(), { at, value: { n: 1, when: at, nested: { list: [1, 2] } } });
      const later = new Date(at.getTime() + 1000);
      assert.equal(await store.saveAsync({ at: later, value: { n: 2 } }), true);
      assert.equal(await store.saveAsync({ at, value: { n: 3 } }), false, 'older');
      assert.equal(await store.saveAsync({ at: later, value: { n: 4 } }), false, 'same time');
      assert.deepEqual((await store.readAsync()).value, { n: 2 });
    } finally {
      await store.clearAsync();
    }
    // The figures of both pages come back as they were counted
    const fixed = new Date();
    const plain = (v) => JSON.parse(JSON.stringify(v));
    const stats = adminStats.createAdminStats({
      models: () => ({ Account: fixtures.Account, Devices: fixtures.Devices, UsageDay: require(path.join(SRC, 'models', 'usage-day')) }),
      now: () => fixed,
      store: createCountStore({ id: 'test-statistics' }),
    });
    const unused = report.createReport({ clock: () => fixed, store: createCountStore({ id: 'test-unused-accounts' }) });
    try {
      await stats.countAndSaveAsync();
      const storedStats = (await stats.store.readAsync()).value;
      assert.ok(storedStats.computedAt instanceof Date);
      assert.deepEqual(plain(storedStats), plain(Object.assign(await stats.computeAsync(), { computeMs: storedStats.computeMs })));
      await unused.countAndSaveAsync();
      const storedUnused = (await unused.store.readAsync()).value;
      assert.ok(storedUnused.at instanceof Date);
      assert.deepEqual(plain(storedUnused), plain(await unused.computeAsync()));
    } finally {
      await stats.store.clearAsync();
      await unused.store.clearAsync();
    }
  });

  await t.test('two daily read-only tasks, on from the start, at 01:00 and 02:00 UTC', async () => {
    assert.deepEqual(
      NAMES.map((name) => { const task = tasks.get(name); return [task.title, task.hourUtc, task.readOnly, task.onByDefault, task.needs.length]; }),
      [['Refresh analytics', 1, true, true, 0], ['Find unused accounts', 2, true, true, 0]]
    );
    assert.equal(tasks.get('inactive-accounts').hourUtc, 3, 'after both counts');
    for (const name of NAMES) await tasks.ensureAsync(tasks.get(name));
    const docs = await ScheduledTask.find({ _id: { $in: NAMES } }).sort({ _id: 1 }).lean();
    assert.deepEqual(docs.map((d) => [d._id, d.enabled, d.hourUtc, d.nextRunAt.getUTCHours(), d.nextRunAt > new Date()]), [
      ['find-unused-accounts', true, 2, 2, true],
      ['refresh-analytics', true, 1, 1, true],
    ]);
    const status = await tasks.statusAsync();
    const shown = status.tasks.find((x) => x.name === 'refresh-analytics');
    assert.deepEqual([shown.readOnly, shown.page], [true, { href: '/admin/analytics', title: 'Service analytics' }]);
    await clean();
  });

  await t.test('the renamed tasks: the old document and run history move to the new name once', async () => {
    await clean();
    const OLD = ['count-statistics', 'count-unused-accounts'];
    await ScheduledTask.deleteMany({ _id: { $in: OLD } });
    await ScheduledTask.create({ _id: 'count-statistics', enabled: false, hourUtc: 5, nextRunAt: null, version: 3, request: null, lease: null, lastRun: null, failures: { count: 1, retries: 0 } });
    await TaskRun.create({ _id: 'aabbccdd00112233', task: 'count-statistics', mode: 'apply', trigger: 'schedule', status: 'ok', startedAt: new Date(), finishedAt: new Date(), counts: { accounts: 1 } });
    await tasks.ensureAsync(tasks.get('refresh-analytics'));
    const moved = await ScheduledTask.findById('refresh-analytics').lean();
    assert.deepEqual([moved.enabled, moved.hourUtc, moved.version, moved.failures.count], [false, 5, 3, 1], 'the settings kept');
    assert.equal(await ScheduledTask.countDocuments({ _id: { $in: OLD } }), 0, 'the old document is gone');
    assert.equal(await TaskRun.countDocuments({ task: 'refresh-analytics', _id: 'aabbccdd00112233' }), 1, 'the run history moved');
    // Once only: a second start changes nothing
    await tasks.ensureAsync(tasks.get('refresh-analytics'));
    assert.equal((await ScheduledTask.findById('refresh-analytics').lean()).hourUtc, 5);
    await TaskRun.deleteMany({ _id: 'aabbccdd00112233' });
    await clean();
  });

  const admin = await fixtures.createUser();
  await Account.updateOne({ _id: admin._id }, { $set: { admin: true } });
  const agent = await fixtures.login(app, admin);
  const someone = await fixtures.login(app, await fixtures.createUser());
  const post = (a, url, body) => a.post(url).set('Origin', SITE_ORIGIN).send(body);

  await t.test('a task page says what it counts, with no test run and nothing about email', async () => {
    for (const [name, page, title] of [['refresh-analytics', '/admin/analytics', 'Service analytics'], ['find-unused-accounts', '/admin/tasks/inactive-accounts', 'Delete unused accounts']]) {
      const res = await agent.get('/admin/tasks/' + name);
      assert.equal(res.status, 200);
      assert.ok(res.text.includes('<a class="btn-c ghost" href="' + page + '">' + title + ' '), name);
      assert.ok(res.text.includes('A run counts again and replaces the figures on ' + title + '.'), name);
      assert.doesNotMatch(res.text, /data-value="dry"|Dry run|Emails sent today|No mail/, name);
      assert.doesNotMatch(res.text, /data-open-confirm/, name);
      assert.match(res.text, /<span class="sp ok">On<\/span>/, name);
    }
    // A test run is refused
    const dry = await post(agent, '/admin/tasks/refresh-analytics/run', { mode: 'dry' });
    assert.deepEqual([dry.status, dry.body.error], [409, 'This task has no test run.']);
    await clean();
  });

  await t.test('with no stored result the pages offer Count now and count nothing during the request', async () => {
    await clean();
    const realStats = adminStats.computeAsync;
    const realReport = report.computeAsync;
    let counted = 0;
    adminStats.computeAsync = report.computeAsync = async () => { counted += 1; throw new Error('counted during the request'); };
    try {
      for (const [url, heading, name] of [['/admin/analytics', 'Service analytics', 'refresh-analytics']]) {
        const page = await agent.get(url);
        assert.equal(page.status, 200, url);
        assert.match(page.text, new RegExp('<h1>' + heading + '</h1>'));
        assert.match(page.text, /There are no figures\. Start a count to see them\./);
        assert.match(page.text, /data-count-start>Count now<\/button>/);
        assert.ok(page.text.includes('data-count-task="' + name + '" data-count-page="' + url + '"'), url);
        assert.match(page.text, /task counts the figures every day at 01:00 UTC\./);
        assert.match(page.text, /<script src="\/static\/js\/admin-count\.js(?:\?v=[0-9a-f]{12})?"><\/script>/);
      }
    } finally {
      adminStats.computeAsync = realStats;
      report.computeAsync = realReport;
    }
    assert.equal(counted, 0);
  });

  await t.test('Run now starts the count task; the run shows who started it, and the page the new figures', async () => {
    await clean();
    await adminStats.countAndSaveAsync();
    const first = await CountResult.findById('statistics').lean();
    // Same checks as every task action: superuser, JSON, from this site
    assert.equal((await post(someone, '/admin/tasks/refresh-analytics/run', { mode: 'apply' })).status, 403);
    assert.equal((await agent.post('/admin/tasks/refresh-analytics/run').send({ mode: 'apply' })).status, 403, 'no origin');
    assert.equal((await agent.post('/admin/tasks/refresh-analytics/run').set('Origin', SITE_ORIGIN).type('form').send('mode=apply')).status, 415);
    // Switched off: Run now still works for a read-only task
    await tasks.ensureAsync(tasks.get('refresh-analytics'));
    await ScheduledTask.updateOne({ _id: 'refresh-analytics' }, { $set: { enabled: false, nextRunAt: null } });
    const asked = await post(agent, '/admin/tasks/refresh-analytics/run', { mode: 'apply' });
    assert.equal(asked.status, 200, JSON.stringify(asked.body));
    assert.equal(asked.body.requested, true);
    // Waiting: the page says a count is in progress
    let page = await agent.get('/admin/analytics');
    assert.match(page.text, /A count is in progress\. The new figures show when it finishes\. <a href="\/admin\/analytics">Reload the page<\/a> to see them\./);
    assert.doesNotMatch(page.text, /Count again/);
    await tasks.tick();
    const run = await TaskRun.findOne({ task: 'refresh-analytics' }).lean();
    assert.deepEqual([run.mode, run.trigger, run.by, run.status], ['apply', 'admin', admin.username, 'ok']);
    assert.deepEqual(Object.keys(run.counts).sort(), ['accounts', 'countMs', 'devices']);
    assert.ok(run.counts.accounts >= 1 && run.counts.devices >= 0 && run.counts.countMs >= 0);
    assert.equal(await AdminAudit.countDocuments({ subject: 'task:refresh-analytics', action: 'run', by: admin.username }), 1);
    const second = await CountResult.findById('statistics').lean();
    assert.equal(second.runId, run._id);
    assert.ok(second.at >= first.at);
    page = await agent.get('/admin/analytics');
    assert.doesNotMatch(page.text, /data-counting/);
    const F = require(path.join(SRC, 'services', 'admin-format'));
    assert.ok(page.text.includes('<span class="stamp">Figures to ' + F.when(second.value.computedAt) + '</span>'));
    // The run history on the task page has the summary in words
    const taskPage = await agent.get('/admin/tasks/refresh-analytics');
    assert.match(taskPage.text, /<span class="sec">[\d,]+ accounts?, [\d,]+ devices?<\/span>/);
    assert.ok(taskPage.text.includes('Run now<span class="sec">' + admin.username + '</span>'));
    // Unused accounts the same way
    await post(agent, '/admin/tasks/find-unused-accounts/run', { mode: 'apply' });
    await tasks.tick();
    const unusedRun = await TaskRun.findOne({ task: 'find-unused-accounts' }).lean();
    assert.deepEqual([unusedRun.status, unusedRun.by, Object.keys(unusedRun.counts).sort()], ['ok', admin.username, ['accounts', 'countMs', 'deletions', 'reminders', 'unusedForAYear', 'warnings']]);
    // Its counts are what Delete unused accounts shows before a run
    page = await agent.get('/admin/tasks/inactive-accounts');
    assert.match(page.text, /From Find unused accounts, \d+ \w{3}, \d\d:\d\d/);
    assert.match(page.text, /<div class="kpi-l">First warnings<\/div><div class="kpi-v">[\d,]+<\/div>/);
    await clean();
  });

  await t.test('Count now on the page: the script asks for Run now and says the figures show when the count finishes', async () => {
    const vm = require('vm');
    const fs = require('fs');
    const js = fs.readFileSync(path.join(SRC, 'interfaces', 'static', 'js', 'admin-count.js'), 'utf8');
    const node = (attrs = {}) => ({
      attrs, children: [], textContent: '', className: '', disabled: false, listeners: {},
      getAttribute(n) { return this.attrs[n]; },
      hasAttribute(n) { return Object.hasOwn(this.attrs, n); },
      setAttribute(n, v) { this.attrs[n] = v; },
      addEventListener(type, fn) { this.listeners[type] = fn; },
      appendChild(c) { this.children.push(c); this.textContent += c.textContent; return c; },
      querySelector(sel) { return sel === '[data-count-start]' ? button : message; },
    });
    const button = node();
    const message = node();
    const box = node({ 'data-count-task': 'refresh-analytics', 'data-count-page': '/admin/analytics' });
    const sent = [];
    let answer = { ok: true, status: 200, body: { ok: true, requested: true } };
    const sandbox = {
      window: {},
      document: {
        querySelector: () => box,
        querySelectorAll: () => [box],
        createTextNode: (text) => ({ textContent: text }),
        createElement: () => ({ textContent: '', href: '' }),
      },
      fetch: (url, options) => {
        sent.push([url, options.method, options.headers['Content-Type'], options.body]);
        return Promise.resolve({ ok: answer.ok, status: answer.status, redirected: false, json: () => Promise.resolve(answer.body) });
      },
    };
    vm.runInNewContext(js, sandbox);
    await button.listeners.click();
    await sleep(5);
    assert.deepEqual(sent, [['/admin/tasks/refresh-analytics/run', 'POST', 'application/json', '{"mode":"apply"}']]);
    assert.equal(message.textContent, 'The count has started. The new figures show when it finishes. Reload the page to see them.');
    assert.equal(message.children[1].href, '/admin/analytics');
    assert.equal(button.disabled, true);
    answer = { ok: false, status: 409, body: { error: 'A run is in progress. Wait for it to finish.' } };
    button.disabled = false;
    await button.listeners.click();
    await sleep(5);
    assert.equal(message.textContent, 'A run is in progress. Wait for it to finish.');
    assert.equal(message.attrs.role, 'alert');
    assert.equal(button.disabled, false);
  });

  await t.test('at shutdown a count in progress stops at its next pause and is recorded; no count starts after', async () => {
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const seen = { read: 0 };
    const rows = [];
    for (let i = 0; i < 20 * pacer.STEPS.devices; i++) rows.push({ username: 'stop' + (i % 50), endpointId: i, capabilities: ['PowerController'], displayCategories: ['LIGHT'] });
    let stored = 0;
    const stats = adminStats.createAdminStats({
      models: () => ({
        Account: fixtures.Account,
        Devices: { find: () => ({ lean: () => ({ cursor: () => (async function* () {
          for (const row of rows) {
            seen.read += 1;
            // Slow devices: the run is still going when the app stops
            if (seen.read === pacer.STEPS.devices) await gate;
            yield row;
          }
        })() }) }) },
        UsageDay: require(path.join(SRC, 'models', 'usage-day')),
      }),
      store: { saveAsync: async () => { stored += 1; return true; }, readAsync: async () => null },
    });
    const task = counts.countTask({ name: 'count-stop-test', title: 'Stop test', description: 'x', hourUtc: 1, page: { href: '/admin/analytics', title: 'Statistics' }, facts: [], service: () => stats });
    const runner = tasks.createRunner({ options: { firstCheckMs: 60000, heartbeatMs: 0, stopWaitMs: 3000 } });
    runner.register(task);
    try {
      await runner.ensureAsync(task);
      await runner.requestRunAsync('count-stop-test', { mode: 'apply', by: 'tester' });
      const checked = runner.tick();
      for (let i = 0; i < 100 && seen.read < pacer.STEPS.devices; i++) await sleep(5);
      assert.ok(runner.running, 'a run is going');
      const stopping = runner.stopAsync();
      release();
      assert.equal(await stopping, true, 'stopped and recorded in time');
      await checked;
      assert.ok(seen.read < rows.length, 'stopped part way: ' + seen.read);
      assert.equal(stored, 0, 'nothing stored');
      const run = await TaskRun.findOne({ task: 'count-stop-test' }).lean();
      assert.deepEqual([run.status, run.reason], ['interrupted', 'app stopped']);
      // After stop: a waiting Run now does not start
      const read = seen.read;
      await ScheduledTask.updateOne({ _id: 'count-stop-test' }, { $set: { request: { mode: 'apply', by: 'tester', at: new Date() } } });
      await runner.tick();
      await sleep(20);
      assert.equal(seen.read, read, 'no count after stop');
      assert.equal(await TaskRun.countDocuments({ task: 'count-stop-test' }), 1);
    } finally {
      release();
      await ScheduledTask.deleteOne({ _id: 'count-stop-test' });
      await TaskRun.deleteMany({ task: 'count-stop-test' });
      await AdminAudit.deleteMany({ subject: 'task:count-stop-test' });
    }
  });

  await t.test('at shutdown a count whose database read never answers stops within the budget', async () => {
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    const seen = { options: [], closed: 0 };
    // A device cursor whose next batch never comes, and whose close waits too
    const heldCursor = () => ({
      [Symbol.asyncIterator]: () => ({ next: () => held.then(() => ({ done: true })) }),
      close: () => { seen.closed += 1; return held; },
    });
    const heldModels = () => ({
      Account: fixtures.Account,
      Devices: { find: (filter, fields, options) => { seen.options.push(options); return { lean: () => ({ cursor: heldCursor }) }; } },
      UsageDay: require(path.join(SRC, 'models', 'usage-day')),
    });
    let stored = 0;
    const stats = adminStats.createAdminStats({ models: heldModels, store: { saveAsync: async () => { stored += 1; return true; }, readAsync: async () => null } });
    const task = counts.countTask({ name: 'count-held-test', title: 'Held test', description: 'x', hourUtc: 1, page: { href: '/admin/analytics', title: 'Statistics' }, facts: [], service: () => stats });
    const runner = tasks.createRunner({ options: { firstCheckMs: 60000, heartbeatMs: 0, stopWaitMs: 3000 } });
    runner.register(task);
    try {
      await runner.ensureAsync(task);
      await runner.requestRunAsync('count-held-test', { mode: 'apply', by: 'tester' });
      const checked = runner.tick();
      for (let i = 0; i < 100 && seen.options.length === 0; i++) await sleep(5);
      await sleep(20);
      assert.ok(runner.running, 'a run is going');
      assert.equal(seen.options[0].maxTimeMS, pacer.MAX_TIME_MS, 'the read has a server time limit');
      const started = Date.now();
      // The read stays held well past the deadline
      assert.equal(await runner.stopAsync(), true, 'stopped and recorded in time');
      const tookMs = Date.now() - started;
      assert.ok(tookMs < 3000, 'within the budget: ' + tookMs + ' ms');
      assert.ok(tookMs >= pacer.SETTLE_MS - 50, 'waited for the read to settle first: ' + tookMs + ' ms');
      await checked;
      assert.equal(seen.closed, 1, 'the open cursor was closed');
      assert.equal(stored, 0, 'nothing stored');
      const run = await TaskRun.findOne({ task: 'count-held-test' }).lean();
      assert.deepEqual([run.status, run.reason], ['interrupted', 'app stopped']);

      // Preview mode: the page's count is stopped the same way
      const previewStats = adminStats.createAdminStats({ models: heldModels });
      const page = previewStats.getAsync();
      await sleep(20);
      const previewStarted = Date.now();
      await previewStats.stopAsync();
      assert.ok(Date.now() - previewStarted < 3000, 'preview stop within the budget');
      assert.deepEqual(await page, { unavailable: true });
    } finally {
      release();
      await ScheduledTask.deleteOne({ _id: 'count-held-test' });
      await TaskRun.deleteMany({ task: 'count-held-test' });
      await AdminAudit.deleteMany({ subject: 'task:count-held-test' });
    }
  });

  await t.test('preview mode: Statistics and Unused accounts count one at a time; a stop refuses the waiting count', async () => {
    const { createCountGate, previewGate } = require(path.join(SRC, 'services', 'count-results'));
    let running = 0;
    let most = 0;
    const reads = { stats: 0, unused: 0 };
    // Each read takes a while and records how many counts read at once
    const slow = (name, rows) => ({
      [Symbol.asyncIterator]: async function* () {
        reads[name] += 1;
        running += 1;
        most = Math.max(most, running);
        try { await sleep(30); yield* rows; } finally { running -= 1; }
      },
      close: async () => {},
    });
    const grouping = { aggregate: () => ({ cursor: () => slow('unused', []) }) };
    const statsModels = () => ({
      Account: fixtures.Account,
      Devices: { find: () => ({ lean: () => ({ cursor: () => slow('stats', []) }) }) },
      UsageDay: { find: () => ({ lean: async () => [] }) },
    });
    const reportModels = () => ({
      Account: { find: () => ({ select: () => ({ lean: () => ({ cursor: () => slow('unused', []) }) }) }) },
      Devices: grouping,
      linkModels: [grouping],
      AccessToken: grouping,
    });
    const noClients = () => ({ summary: () => ({ versions: [] }) });
    const make = (gate) => [
      adminStats.createAdminStats({ models: statsModels, gate }),
      report.createReport({ models: reportModels, nodeRedClients: noClients, gate }),
    ];
    let [stats, unused] = make(createCountGate());
    const [a, b] = await Promise.all([stats.getAsync(), unused.getAsync()]);
    assert.ok(!a.unavailable && !b.unavailable);
    assert.equal(most, 1, 'one count read at a time');
    assert.ok(reads.stats > 0 && reads.unused > 0);

    // Stopped while one counts and the other waits: the waiting one never reads
    [stats, unused] = make(createCountGate());
    reads.stats = reads.unused = 0;
    const first = stats.getAsync({ refresh: true });
    const second = unused.getAsync({ refresh: true });
    await sleep(10);
    await stats.stopAsync();
    assert.deepEqual(await first, { unavailable: true });
    assert.deepEqual(await second, { unavailable: true });
    assert.equal(reads.unused, 0, 'the waiting count did not start');
    assert.deepEqual(await unused.getAsync({ refresh: true }), { unavailable: true });
    assert.equal(reads.unused, 0, 'nor one asked for after the stop');
    assert.equal(previewGate.stopped(), false, 'the app gate is untouched');

    // The pages themselves (the app's own services): opened together, the
    // second count waits for the first
    const preview = require(path.join(SRC, 'services', 'preview'));
    const Devices = require(path.join(SRC, 'models', 'devices'));
    const { GrantCode } = require(path.join(SRC, 'models', 'oauth'));
    const realEnabled = preview.enabled;
    let releaseDevices;
    const devicesHeld = new Promise((resolve) => { releaseDevices = resolve; });
    let devicesAsked = 0;
    let grantsAsked = 0;
    const realGrantAggregate = GrantCode.aggregate;
    // The device scan waits until released
    Devices.find = () => {
      devicesAsked += 1;
      return { lean: () => ({ cursor: () => ({
        [Symbol.asyncIterator]: () => ({ next: () => devicesHeld.then(() => ({ done: true })) }),
        close: async () => {},
      }) }) };
    };
    GrantCode.aggregate = function (...args) { grantsAsked += 1; return realGrantAggregate.apply(this, args); };
    preview.enabled = () => true;
    adminStats.clearCache();
    report.clearCache();
    try {
      const statsPage = agent.get('/admin/analytics').then((r) => r);
      for (let i = 0; i < 100 && devicesAsked === 0; i++) await sleep(5);
      assert.equal(devicesAsked, 1, 'the Statistics count is reading');
      // A second count waits its turn (the Unused accounts page is gone;
      // its report still shares the gate)
      const unusedCount = report.getAsync();
      await sleep(100);
      assert.equal(grantsAsked, 0, 'the Unused accounts count waits its turn');
      releaseDevices();
      const [s] = await Promise.all([statsPage, unusedCount]);
      assert.equal(s.status, 200);
      assert.ok(grantsAsked > 0, 'then it counted');
    } finally {
      releaseDevices();
      preview.enabled = realEnabled;
      delete Devices.find;
      GrantCode.aggregate = realGrantAggregate;
      adminStats.clearCache();
      report.clearCache();
    }
  });

  await t.test('the stored Statistics result has no names, addresses or ids, and stays small', async () => {
    const conn = mongoose.connection.useDb('stats_privacy');
    await conn.dropDatabase();
    const model = (name, from, collection) => conn.models[name] || conn.model(name, from.schema, collection);
    const A = model('PrivacyAccount', fixtures.Account, 'accounts');
    const D = model('PrivacyDevice', require(path.join(SRC, 'models', 'devices')), 'devices');
    const U = model('PrivacyUsage', require(path.join(SRC, 'models', 'usage-day')), 'usagedays');
    const ACCOUNTS = 3000;
    const DEVICES = 20000;
    const day = (n) => new Date(Date.UTC(2026, 11, 28) - n * 24 * 60 * 60 * 1000);
    const accounts = [];
    for (let i = 0; i < ACCOUNTS; i++) {
      accounts.push({
        _id: new mongoose.Types.ObjectId(),
        username: 'privuser' + i,
        email: 'privmail' + i + '@example.test',
        created: day(i % 900),
        isVerified: i % 3 !== 0,
        active: i % 50 !== 0,
        activeServices: i % 2 ? ['Amazon'] : i % 5 ? ['Google'] : [],
        lastSeen: { alexa: day(i % 120), nodeRed: day(i % 10) },
        addInVersion: '1.' + (i % 7) + '.0',
      });
    }
    const devices = [];
    for (let i = 0; i < DEVICES; i++) {
      devices.push({
        username: 'privuser' + (i % ACCOUNTS),
        endpointId: i,
        friendlyName: 'privdevice' + i,
        description: 'privdescription' + i,
        displayCategories: ['LIGHT', 'PRIVCATEGORY' + i],
        capabilities: ['PowerController', 'PrivCapability' + i],
        reportState: i % 2 === 0,
        attributes: {},
      });
    }
    await A.collection.insertMany(accounts);
    await D.collection.insertMany(devices);
    const store = createCountStore({ id: 'statistics-fixture-test' });
    const stats = adminStats.createAdminStats({
      models: () => ({ Account: A, Devices: D, UsageDay: U }),
      now: () => day(0),
      store,
    });
    try {
      await stats.countAndSaveAsync();
      const doc = await CountResult.collection.findOne({ _id: 'statistics-fixture-test' });
      assert.ok(doc && doc.value, 'stored');
      assert.equal(doc.value.accounts.total, ACCOUNTS);
      assert.equal(doc.value.devices.total, DEVICES);
      const text = JSON.stringify(doc);
      assert.doesNotMatch(text, /priv/i, 'no username, email, device name or description');
      for (const a of accounts) {
        if (text.includes(String(a._id))) assert.fail('an account id is in the stored result');
      }
      const bytes = mongoose.mongo.BSON.calculateObjectSize(doc);
      console.log('# stored Statistics result for ' + ACCOUNTS + ' accounts and ' + DEVICES + ' devices: ' + bytes + ' bytes');
      assert.ok(bytes < 512 * 1024, bytes + ' bytes, well under the 16 MB document limit');
    } finally {
      await store.clearAsync();
      await conn.dropDatabase();
    }
  });
  await t.test('a read after a stop never starts, and a started read is handled', async () => {
    const ac = new AbortController();
    const reads = pacer.createReads({ signal: ac.signal });
    ac.abort();
    let started = false;
    await assert.rejects(async () => reads.read(() => { started = true; return Promise.resolve(1); }), pacer.CountStopped);
    assert.equal(started, false, 'a function read does not start after the stop');
    let unhandled = null;
    const onUnhandled = (e) => { unhandled = e; };
    process.on('unhandledRejection', onUnhandled);
    try {
      const late = Promise.reject(new Error('late'));
      await assert.rejects(async () => reads.read(late), pacer.CountStopped);
      let calls = 0;
      const cursor = { [Symbol.asyncIterator]: () => ({ next: () => { calls += 1; return Promise.reject(new Error('closed')); } }), close: () => {} };
      await assert.rejects(async () => { for await (const x of reads.each(cursor)) void x; }, pacer.CountStopped);
      assert.equal(calls, 0, 'a cursor is not read after the stop');
      await sleep(20);
      assert.equal(unhandled, null, 'no unhandled rejection');
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });
};
