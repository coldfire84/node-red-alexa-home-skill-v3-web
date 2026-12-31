'use strict';
// Anonymous daily usage totals (services/usage.js): counted in memory,
// written as one $inc upsert per day once a minute and on shutdown, kept
// for 400 days, and never linked to an account or a device.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

const tick = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

module.exports = async (t, { app, broker, fixtures, SRC }) => {
  const usage = require(path.join(SRC, 'services', 'usage'));
  const mongoose = require(require.resolve('mongoose', { paths: [SRC] }));
  const db = mongoose.connection.db;
  const DAY_MS = 24 * 60 * 60 * 1000;

  // An isolated counter writing to its own collection, on a clock the test sets
  function isolated(name, overrides = {}) {
    const collection = db.collection(name);
    const writes = [];
    let clock = new Date('2026-03-01T12:00:00Z');
    const counter = usage.createUsage(
      Object.assign(
        {
          now: () => clock,
          collection: () => ({
            updateOne: (...args) => {
              writes.push(args);
              return collection.updateOne(...args);
            },
            createIndex: (...args) => collection.createIndex(...args),
          }),
        },
        overrides
      )
    );
    return {
      counter,
      collection,
      writes,
      setClock: (value) => {
        clock = new Date(value);
      },
    };
  }

  await t.test('counts are written as one $inc upsert per day', async () => {
    const { counter, collection, writes } = isolated('usagedays_test_inc');
    counter.command('alexa', 'PowerController:TurnOn', 'success', 120);
    counter.command('alexa', 'PowerController:TurnOn', 'success', 300);
    counter.command('google', 'OnOff', 'timeout');
    counter.command('google', 'OnOff', 'nodeRedError', 1700);
    counter.discovery('alexa', { devices: 4, leftOut: 1 });
    counter.notification('google', 'sent');
    counter.stateReport();
    await counter.flushAsync();
    assert.equal(writes.length, 1, 'one write for the day');
    const [filter, update, options] = writes[0];
    assert.deepEqual(filter, { _id: '2026-03-01' });
    assert.deepEqual(options, { upsert: true });
    assert.deepEqual(Object.keys(update).sort(), ['$inc', '$setOnInsert']);
    assert.deepEqual(update.$setOnInsert, { day: new Date('2026-03-01T00:00:00Z') });
    assert.deepEqual(counter.pendingCounts(), {}, 'nothing left pending');
    // A second flush adds to the totals
    counter.command('alexa', 'PowerController:TurnOn', 'success', 2400);
    await counter.flushAsync();
    const doc = await collection.findOne({ _id: '2026-03-01' });
    assert.deepEqual(doc, {
      _id: '2026-03-01',
      day: new Date('2026-03-01T00:00:00Z'),
      commands: {
        alexa: { 'PowerController:TurnOn': { success: 3 } },
        google: { OnOff: { timeout: 1, nodeRedError: 1 } },
      },
      latency: {
        alexa: { lt250: 1, lt500: 1, over2000: 1 },
        google: { timeout: 1, lt2000: 1 },
      },
      discovery: { alexa: { calls: 1, devices: 4, leftOut: 1 } },
      notifications: { google: { sent: 1 } },
      stateReports: { received: 1 },
      // Commands per UTC hour (from 0.62)
      hours: { alexa: { 12: 3 }, google: { 12: 2 } },
    });
  });

  await t.test('an Alexa answer after the Lambda stopped waiting (1.5 s) counts as late; Google keeps 2 s', async () => {
    const { counter } = isolated('usagedays_test_late');
    const now = counter.settings.now().getTime();
    const NAME = { alexa: 'PowerController:TurnOn', google: 'OnOff' };
    const waiting = (platform, ms, key) => ({ timestamp: now - ms, usage: { platform, name: NAME[platform], key } });
    assert.deepEqual(usage.DEADLINE_MS, { alexa: 1500, google: 2000 });
    counter.settle(waiting('alexa', 1200, 'a1'), 'success');
    counter.settle(waiting('alexa', 1700, 'a2'), 'success');
    counter.settle(waiting('alexa', 1700, 'a3'), 'nodeRedError');
    counter.settle(waiting('google', 1700, 'g1'), 'success');
    counter.settle(waiting('alexa', 2100, 'a4'), 'timeout');
    // At the deadline exactly: late, and in the first bucket past it
    counter.settle(waiting('alexa', 1500, 'a5'), 'success');
    counter.settle(waiting('alexa', 1499, 'a6'), 'success');
    assert.deepEqual(counter.pendingCounts()['2026-03-01'], {
      'commands.alexa.PowerController:TurnOn.success': 2,
      'latency.alexa.lt1500': 2,
      'commands.alexa.PowerController:TurnOn.late': 3,
      'latency.alexa.lt2000': 3,
      'commands.google.OnOff.success': 1,
      'latency.google.lt2000': 1,
      'commands.alexa.PowerController:TurnOn.timeout': 1,
      'latency.alexa.timeout': 1,
      'hours.alexa.12': 6,
      'hours.google.12': 1,
    });
    // The Alexa deadline is configurable; nonsense keeps 1.5 s
    assert.equal(usage.msFromEnv('1200', 1500), 1200);
    for (const value of [undefined, '', '0', '-5', 'abc']) assert.equal(usage.msFromEnv(value, 1500), 1500);
    const custom = usage.createUsage({ now: counter.settings.now, deadlines: { alexa: 1000, google: 2000 } });
    custom.settle(waiting('alexa', 1200, 'c1'), 'success');
    assert.equal(custom.pendingCounts()['2026-03-01']['commands.alexa.PowerController:TurnOn.late'], 1);
  });

  await t.test('nothing pending, nothing written', async () => {
    const { counter, writes } = isolated('usagedays_test_empty');
    await counter.flushAsync();
    assert.equal(writes.length, 0);
  });

  await t.test('counts after midnight UTC go to the next day', async () => {
    const { counter, collection, setClock } = isolated('usagedays_test_rollover');
    setClock('2026-03-01T23:59:59.900Z');
    counter.stateReport();
    setClock('2026-03-02T00:00:00.100Z');
    counter.stateReport();
    counter.stateReport();
    await counter.flushAsync();
    const docs = await collection.find({}).sort({ _id: 1 }).toArray();
    assert.deepEqual(
      docs.map((d) => [d._id, d.stateReports.received]),
      [['2026-03-01', 1], ['2026-03-02', 2]]
    );
  });

  await t.test('the timer writes pending counts', async () => {
    const { counter, collection } = isolated('usagedays_test_timer', {
      flushIntervalMs: 30,
    });
    counter.start();
    counter.stateReport();
    for (let i = 0; i < 50 && !(await collection.findOne({})); i++) await tick();
    await counter.stopAsync();
    assert.equal((await collection.findOne({ _id: '2026-03-01' })).stateReports.received, 1);
  });

  await t.test('shutdown writes what is pending', async () => {
    const { counter, collection } = isolated('usagedays_test_shutdown');
    counter.start();
    counter.notification('alexa', 'failed');
    await counter.stopAsync();
    const doc = await collection.findOne({ _id: '2026-03-01' });
    assert.equal(doc.notifications.alexa.failed, 1);
  });

  await t.test('a failed write is kept for the next flush', async () => {
    const collection = db.collection('usagedays_test_retry');
    let fail = true;
    const counter = usage.createUsage({
      now: () => new Date('2026-03-01T12:00:00Z'),
      collection: () => ({
        updateOne: (...args) => {
          if (fail) {
            fail = false;
            return Promise.reject(new Error('not connected'));
          }
          return collection.updateOne(...args);
        },
        deleteMany: (...args) => collection.deleteMany(...args),
      }),
    });
    counter.stateReport();
    await counter.flushAsync();
    assert.deepEqual(counter.pendingCounts(), {
      '2026-03-01': { 'stateReports.received': 1 },
    });
    counter.stateReport();
    await counter.flushAsync();
    assert.equal((await collection.findOne({})).stateReports.received, 2);
  });

  await t.test('days are kept for 400 days by a TTL index, created at start-up', async () => {
    const { counter, collection } = isolated('usagedays_test_retention');
    assert.equal(await counter.ensureIndexAsync(), true);
    assert.equal(await counter.ensureIndexAsync(), true, 'creating it again is harmless');
    const expected = { key: { day: 1 }, name: usage.TTL_INDEX, expireAfterSeconds: 400 * 24 * 60 * 60 };
    const ttl = (await collection.indexes()).find((i) => i.name === usage.TTL_INDEX);
    assert.deepEqual({ key: ttl.key, name: ttl.name, expireAfterSeconds: ttl.expireAfterSeconds }, expected);
    // The web app created it on the real collection when it started
    const started = (await db.collection('usagedays').indexes()).find((i) => i.name === usage.TTL_INDEX);
    assert.ok(started, 'TTL index on usagedays');
    assert.equal(started.expireAfterSeconds, expected.expireAfterSeconds);
  });

  await t.test('a retry of the same request counts once, within 10 minutes', async () => {
    const { counter, setClock } = isolated('usagedays_test_dedupe');
    counter.command('alexa', 'PowerController:TurnOn', 'timeout', undefined, 'msg-1');
    counter.command('alexa', 'PowerController:TurnOn', 'success', 100, 'msg-1');
    counter.command('alexa', 'PowerController:TurnOn', 'success', 100, 'msg-2');
    // The same id on the other platform is another request
    counter.command('google', 'OnOff', 'success', 100, 'msg-1');
    counter.discovery('google', { devices: 2 }, 'sync-1');
    counter.discovery('google', { devices: 2 }, 'sync-1');
    setClock(new Date('2026-03-01T12:00:00Z').getTime() + usage.DEDUPE_MS + 1);
    counter.command('alexa', 'PowerController:TurnOn', 'success', 100, 'msg-1');
    assert.deepEqual(counter.pendingCounts()['2026-03-01'], {
      'commands.alexa.PowerController:TurnOn.timeout': 1,
      'commands.alexa.PowerController:TurnOn.success': 2,
      'latency.alexa.timeout': 1,
      'latency.alexa.lt250': 2,
      'commands.google.OnOff.success': 1,
      'latency.google.lt250': 1,
      'hours.alexa.12': 3,
      'hours.google.12': 1,
      'discovery.google.calls': 1,
      'discovery.google.devices': 2,
    });
  });

  await t.test('the superuser, disabled accounts and the service account are not counted', async () => {
    const { counter } = isolated('usagedays_test_excluded');
    for (const user of [{ superuser: true, active: true }, { superuser: false, active: false }, undefined]) {
      const counts = counter.forUser(user);
      counts.command('alexa', 'PowerController:TurnOn', 'failed', 'x');
      counts.discovery('alexa', { devices: 1 });
      assert.equal(counts.tracker('alexa', 'PowerController:TurnOn', 'y'), undefined);
    }
    counter.stateReport(process.env.MQTT_USER);
    assert.deepEqual(counter.pendingCounts(), {});
    const member = counter.forUser({ superuser: false, active: true });
    assert.deepEqual(member.tracker('alexa', 'PowerController:TurnOn', 'k'), { platform: 'alexa', name: 'PowerController:TurnOn', key: 'k' });
    member.command('alexa', 'PowerController:TurnOn', 'failed', 'x');
    counter.stateReport('someone');
    assert.deepEqual(counter.pendingCounts()['2026-03-01'], {
      'commands.alexa.PowerController:TurnOn.failed': 1,
      'hours.alexa.12': 1,
      'stateReports.received': 1,
    });
  });

  await t.test('only known names are counted; others count as "other"', async () => {
    assert.equal(
      usage.alexaName({ namespace: 'Alexa.PowerController', name: 'TurnOn' }),
      'PowerController:TurnOn'
    );
    for (const header of [
      // Syntactically valid, but not a directive the service handles
      { namespace: 'Alexa.PowerController', name: 'TurnOnKitchenForBob' },
      { namespace: 'Alexa.BobsController', name: 'TurnOn' },
      { namespace: 'Alexa', name: 'ReportState' },
      { namespace: 'Alexa.Power$Controller', name: 'TurnOn' },
      { namespace: 'Alexa.PowerController', name: 'Turn.On' },
      { namespace: 'Other.PowerController', name: 'TurnOn' },
      { namespace: 'Alexa.A.B', name: 'TurnOn' },
      {},
      undefined,
    ]) {
      assert.equal(usage.alexaName(header), 'other', JSON.stringify(header));
    }
    assert.equal(usage.googleName('action.devices.commands.OnOff'), 'OnOff');
    assert.equal(usage.googleName('action.devices.commands.$where'), 'other');
    assert.equal(usage.googleName({}), 'other');
    assert.equal(usage.googleName('action.devices.commands.OnOffBobsLamp'), 'other');
    assert.equal(usage.googleName('action.devices.commands.selectChannel'), 'selectChannel');
    assert.equal(usage.displayName('PowerController:TurnOn'), 'PowerController.TurnOn');
    // Every listed name is one the name functions give
    for (const [iface, names] of Object.entries(usage.ALEXA_DIRECTIVES)) {
      for (const name of names) assert.equal(usage.alexaName({ namespace: 'Alexa.' + iface, name }), iface + ':' + name);
    }
    for (const name of usage.GOOGLE_COMMANDS) assert.equal(usage.googleName('action.devices.commands.' + name), name);
    // A name given to the counter directly is checked too: unknown names
    // are written as "other"
    const { counter, collection } = isolated('usagedays_test_names');
    counter.command('google', 'BobsSecretName', 'success');
    counter.command('alexa', 'PowerController:TurnOnBob', 'failed');
    counter.command('alexa', 'PowerController:TurnOn', 'failed');
    await counter.flushAsync();
    assert.deepEqual((await collection.findOne({ _id: '2026-03-01' })).commands, {
      google: { other: { success: 1 } },
      alexa: { other: { failed: 1 }, 'PowerController:TurnOn': { failed: 1 } },
    });
    // Unknown platforms and outcomes are not counted
    counter.command('siri', 'x', 'success');
    counter.command('alexa', 'PowerController:TurnOn', 'exploded');
    assert.deepEqual(counter.pendingCounts(), {});
  });

  await t.test('an invented directive or command sent to the service is stored as "other"', async () => {
    const user = await fixtures.createUser();
    const plug = await fixtures.createDevice(user, { friendlyName: 'Invented Plug' });
    const token = await fixtures.bearerToken(user);
    await usage.flushAsync();
    const invented = 'TurnOnSecretHolidayMode';
    const res = await request(app)
      .post('/api/v1/command2')
      .set('Authorization', 'Bearer ' + token)
      .send({
        directive: {
          header: { namespace: 'Alexa.PowerController', name: invented, payloadVersion: '3', messageId: 'usage-invented', correlationToken: 'c' },
          endpoint: { scope: { type: 'BearerToken', token }, endpointId: String(plug.endpointId), cookie: {} },
          payload: {},
        },
      });
    assert.notEqual(res.status, 200);
    const counted = usage.pendingCounts()[usage.dayOf(new Date())] || {};
    assert.ok(Object.keys(counted).some((k) => k.startsWith('commands.alexa.other.')), JSON.stringify(counted));
    await usage.flushAsync();
    const doc = await db.collection('usagedays').findOne({ _id: usage.dayOf(new Date()) });
    assert.ok(!JSON.stringify(doc).includes(invented), 'the invented name is not stored');
    assert.ok(doc.commands.alexa.other, 'counted as other');
  });

  await t.test('retries are remembered for the newest requests: the oldest are forgotten first, one at a time', async () => {
    const { counter, setClock } = isolated('usagedays_test_dedupe_full', { dedupeMax: 3 });
    const start = new Date('2026-03-01T12:00:00Z').getTime();
    const send = (key) => counter.command('google', 'OnOff', 'success', 10, key);
    for (const [i, key] of ['r1', 'r2', 'r3'].entries()) {
      setClock(start + i);
      send(key);
    }
    setClock(start + 10);
    send('r4'); // full: r1, the oldest, is forgotten
    send('r2'); // still remembered: not counted again
    send('r3');
    send('r1'); // forgotten: counted again
    assert.equal(counter.pendingCounts()['2026-03-01']['commands.google.OnOff.success'], 5);
    // Expired keys are forgotten as time passes
    setClock(start + 10 + usage.DEDUPE_MS);
    send('r4');
    assert.equal(counter.pendingCounts()['2026-03-01']['commands.google.OnOff.success'], 6);
  });

  await t.test('during a long MongoDB outage, pending days are bounded and at most one flush waits', async () => {
    let clock = new Date('2026-03-01T12:00:00Z');
    let calls = 0;
    let release;
    let hang = false;
    const counter = usage.createUsage({
      now: () => clock,
      maxPendingDays: 3,
      collection: () => ({
        updateOne: () => {
          calls += 1;
          if (hang) return new Promise((resolve) => (release = resolve));
          return Promise.reject(new Error('not connected'));
        },
      }),
    });
    for (let day = 1; day <= 5; day++) {
      clock = new Date('2026-03-0' + day + 'T12:00:00Z');
      counter.stateReport();
      await counter.flushAsync();
    }
    assert.deepEqual(Object.keys(counter.pendingCounts()), ['2026-03-03', '2026-03-04', '2026-03-05']);
    // A write that does not return: later flushes share one follow-up
    const slow = usage.createUsage({ now: () => clock, collection: () => ({ updateOne: (...a) => counterCollection(...a) }) });
    const counterCollection = () => {
      calls += 1;
      if (hang) return new Promise((resolve) => (release = resolve));
      return Promise.reject(new Error('not connected'));
    };
    slow.stateReport();
    hang = true;
    calls = 0;
    const first = slow.flushAsync();
    slow.stateReport();
    const followUps = [slow.flushAsync(), slow.flushAsync(), slow.flushAsync()];
    assert.equal(followUps[0], followUps[1]);
    assert.equal(followUps[1], followUps[2]);
    await tick();
    assert.equal(calls, 1, 'one write at a time');
    hang = false;
    release();
    await first;
    await Promise.all(followUps);
    assert.equal(calls, 2, 'the write, then one follow-up');
  });

  await t.test('commands, discovery and state from the service are counted without personal data', async () => {
    const user = await fixtures.createUser();
    const plug = await fixtures.createDevice(user, {
      friendlyName: 'Usage Plug',
      capabilities: ['PowerController'],
      displayCategories: ['SMARTPLUG'],
    });
    // One device with no name Alexa can use: left out of discovery
    await fixtures.createDevice(user, { friendlyName: 'N'.repeat(129) });
    const token = await fixtures.bearerToken(user);
    // The app's once-a-minute writer would empty the counts in memory
    // between a command and the reads below: stopped for this test, which
    // writes when it means to (stopAsync writes what is pending first)
    await usage.stopAsync();
    try {
      const today = () => usage.pendingCounts()[usage.dayOf(new Date())] || {};
      const count = (key) => today()[key] || 0;

      // Alexa discovery
      const discovery = await request(app).get('/api/v1/devices').set('Authorization', 'Bearer ' + token);
      assert.equal(discovery.status, 200);
      assert.equal(count('discovery.alexa.calls'), 1);
      assert.equal(count('discovery.alexa.devices'), 1);
      assert.equal(count('discovery.alexa.leftOut'), 1);

      // An acknowledged Alexa command
      const alexaCommand = (messageId) =>
        request(app)
          .post('/api/v1/command2')
          .set('Authorization', 'Bearer ' + token)
          .send({
            directive: {
              header: { namespace: 'Alexa.PowerController', name: 'TurnOn', payloadVersion: '3', messageId, correlationToken: 'c' },
              endpoint: { scope: { type: 'BearerToken', token }, endpointId: String(plug.endpointId), cookie: {} },
              payload: {},
            },
          })
          .then((res) => res);
      const topic = 'command/' + user.username + '/' + plug.endpointId;
      const published = () => broker.published.filter((p) => p.topic === topic).length;
      let before = published();
      const acked = alexaCommand('usage-ack');
      while (published() === before) await tick(5);
      broker.emit('message', 'response/' + user.username + '/' + plug.endpointId, Buffer.from(JSON.stringify({ messageId: 'usage-ack', success: true })));
      assert.equal((await acked).status, 200);
      assert.equal(count('commands.alexa.PowerController:TurnOn.success'), 1);
      assert.equal(count('latency.alexa.lt250'), 1);

      // An Alexa command Node-RED never answers: counted once, as a timeout
      before = published();
      const unanswered = alexaCommand('usage-timeout');
      while (published() === before) await tick(5);
      assert.equal((await unanswered).status, 504);
      broker.emit('message', 'response/' + user.username + '/' + plug.endpointId, Buffer.from(JSON.stringify({ messageId: 'usage-timeout', success: true })));
      assert.equal(count('commands.alexa.PowerController:TurnOn.timeout'), 1);
      assert.equal(count('latency.alexa.timeout'), 1);
      assert.equal(count('commands.alexa.PowerController:TurnOn.success'), 1, 'a late answer is not counted again');

      // Google SYNC and EXECUTE
      const google = (body) =>
        request(app).post('/api/ghome/action').set('Authorization', 'Bearer ' + token).send(body).then((res) => res);
      const sync = await google({ requestId: 'usage-sync', inputs: [{ intent: 'action.devices.SYNC' }] });
      assert.equal(sync.status, 200);
      assert.equal(count('discovery.google.calls'), 1);
      assert.equal(count('discovery.google.devices'), sync.body.payload.devices.length);
      // Google retrying the same SYNC counts once
      await google({ requestId: 'usage-sync', inputs: [{ intent: 'action.devices.SYNC' }] });
      assert.equal(count('discovery.google.calls'), 1);
      before = published();
      const execute = google({
        requestId: 'usage-exec',
        inputs: [{
          intent: 'action.devices.EXECUTE',
          payload: { commands: [{ devices: [{ id: String(plug.endpointId) }], execution: [{ command: 'action.devices.commands.OnOff', params: { on: true } }] }] },
        }],
      });
      while (published() === before) await tick(5);
      // Node-RED echoes the id each message carries
      const lastId = () => JSON.parse(broker.published.filter((p) => p.topic === topic).pop().message).requestId;
      broker.emit('message', 'response/' + user.username + '/' + plug.endpointId, Buffer.from(JSON.stringify({ messageId: lastId(), success: false })));
      assert.equal((await execute).status, 200);
      assert.equal(count('commands.google.OnOff.nodeRedError'), 1);
      // Two executions for one device: counted once, by the device's final
      // result, not by the first acknowledgement
      const successBefore = count('commands.google.OnOff.success');
      before = published();
      const twoSteps = google({
        requestId: 'usage-exec-2',
        inputs: [{ intent: 'action.devices.EXECUTE', payload: { commands: [{ devices: [{ id: String(plug.endpointId) }], execution: [{ command: 'action.devices.commands.OnOff', params: { on: true } }, { command: 'action.devices.commands.OnOff', params: { on: false } }] }] } }],
      });
      while (published() < before + 2) await tick(5);
      const [first, second] = broker.published.filter((p) => p.topic === topic).slice(-2).map((p) => JSON.parse(p.message).requestId);
      broker.emit('message', 'response/' + user.username + '/' + plug.endpointId, Buffer.from(JSON.stringify({ messageId: first, success: true })));
      broker.emit('message', 'response/' + user.username + '/' + plug.endpointId, Buffer.from(JSON.stringify({ messageId: second, success: false })));
      assert.equal((await twoSteps).body.payload.commands[0].errorCode, 'transientError');
      assert.equal(count('commands.google.OnOff.success'), successBefore);
      assert.equal(count('commands.google.OnOff.nodeRedError'), 2);

      // Node-RED reported it is offline (presence, when this build has it):
      // answered at once and counted as bridgeOffline, per Alexa message and
      // per Google device
      const { presence } = require(path.join(SRC, 'loaders', 'mqtt'));
      if (presence) {
        const ONLINE = Buffer.from(JSON.stringify({ status: 'online', version: '0.5.0' }));
        broker.emit('message', 'presence/' + user.username + '/nrash-0.5.0-usage', ONLINE);
        broker.emit('message', 'presence/' + user.username + '/nrash-0.5.0-usage', Buffer.alloc(0));
        assert.equal(presence.statusOf(user.username), 'offline');
        // The first command after going offline may be sent as a probe
        presence.shouldFailFast(user.username);
        before = published();
        assert.equal((await alexaCommand('usage-offline')).status, 504);
        await alexaCommand('usage-offline');
        assert.equal(count('commands.alexa.PowerController:TurnOn.bridgeOffline'), 1, 'a retry counts once');
        const offlineExec = await google({
          requestId: 'usage-offline-exec',
          inputs: [{
            intent: 'action.devices.EXECUTE',
            payload: { commands: [{ devices: [{ id: String(plug.endpointId) }], execution: [{ command: 'action.devices.commands.OnOff', params: { on: true } }] }] },
          }],
        });
        assert.equal(offlineExec.body.payload.commands[0].errorCode, 'deviceOffline');
        assert.equal(count('commands.google.OnOff.bridgeOffline'), 1);
        assert.equal(published(), before, 'nothing sent');
        // Back to unknown for later tests
        broker.emit('message', 'state/' + user.username + '/' + plug.endpointId, Buffer.from(JSON.stringify({ payload: { state: { power: 'ON' } } })));
      }

      // A state report
      broker.emit('message', 'state/' + user.username + '/' + plug.endpointId, Buffer.from(JSON.stringify({ payload: { state: { power: 'ON' } } })));
      assert.equal(count('stateReports.received'), presence ? 2 : 1);

      // Malformed messages from the broker: ignored, not counted, and later
      // messages still work
      const countsBefore = JSON.stringify(today());
      const state = 'state/' + user.username + '/' + plug.endpointId;
      const response = 'response/' + user.username + '/' + plug.endpointId;
      for (const [badTopic, payload] of [
        [state, Buffer.from('not json')],
        [state, Buffer.from('null')],
        [state, Buffer.alloc(0)],
        [state, Buffer.from(JSON.stringify({ payload: { pad: 'x'.repeat(70 * 1024) } }))],
        [state + '/extra', Buffer.from('{}')],
        [response, Buffer.from('{"messageId":')],
        [response, Buffer.alloc(0)],
        ['response/' + user.username, Buffer.from('{}')],
      ]) {
        assert.doesNotThrow(() => broker.emit('message', badTopic, payload, {}), badTopic.slice(0, 40));
      }
      assert.equal(JSON.stringify(today()), countsBefore, 'nothing counted');
      broker.emit('message', state, Buffer.from(JSON.stringify({ payload: { state: { power: 'ON' } } })), {});
      assert.equal(count('stateReports.received'), presence ? 3 : 2);

      // Written: counters only, nothing about the account or its devices
      await usage.flushAsync();
      const doc = await db.collection('usagedays').findOne({ _id: usage.dayOf(new Date()) });
      const text = JSON.stringify(doc);
      for (const secret of [user.username, user.email, String(user._id), 'Usage Plug', 'usage-ack', token]) {
        assert.ok(!text.includes(secret), 'must not contain ' + secret);
      }
      const allowed = new RegExp(
        '^(_id|day|stateReports\\.received' +
          '|commands\\.(alexa|google)\\.[A-Za-z][A-Za-z0-9]*(:[A-Za-z][A-Za-z0-9]*)?\\.(' + usage.OUTCOMES.join('|') + ')' +
          '|latency\\.(alexa|google)\\.(' + usage.LATENCY_FIELDS.join('|') + ')' +
          '|discovery\\.(alexa|google)\\.(calls|devices|leftOut)' +
          '|notifications\\.(alexa|google)\\.(' + usage.NOTIFICATION_OUTCOMES.join('|') + ')' +
          // From 0.62: commands per hour, command times by part, minutes up
          // and offline, Request Sync calls, days marked incomplete
          '|hours\\.(alexa|google)\\.\\d{2}' +
          '|lat\\.(alexa|google)\\.(total|service|node_red|relay)\\.(le\\d+|inf)' +
          '|lat\\.(alexa|google)\\.avg\\.(r|n)\\.(n|total|service|node_red|relay)' +
          '|lat\\.(alexa|google)\\.flow\\.(n|ms)|lat\\.alexa\\.relayDropped' +
          '|avail\\.(upMinutes|offlineMinutes)|gsync\\.(calls|failed)' +
          '|gaps\\.(uncleanStop|dropped|capped))$'
      );
      const leaves = [];
      (function walk(value, prefix) {
        if (value && typeof value === 'object' && !(value instanceof Date)) {
          for (const [k, v] of Object.entries(value)) walk(v, prefix ? prefix + '.' + k : k);
        } else leaves.push([prefix, value]);
      })(doc, '');
      for (const [key, value] of leaves) {
        assert.match(key, allowed);
        if (key !== '_id' && key !== 'day') assert.equal(typeof value, 'number', key);
      }
    } finally {
      usage.start();
    }
  });
};
