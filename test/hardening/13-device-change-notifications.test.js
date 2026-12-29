'use strict';
// Device changes reach Alexa (AddOrUpdateReport, DeleteReport) and Google
// (Request Sync): debounced per account, one send in flight per platform,
// built from the current devices, and errors handled per platform.
// Amazon and Google are replaced by fakes (test/platform-fakes.js).
const assert = require('assert/strict');
const crypto = require('crypto');
const path = require('path');
const request = require('supertest');
const { Writable } = require('stream');
const platformFakes = require('../platform-fakes');

module.exports = async (t, { app, fixtures, SRC }) => {
  const fakes = platformFakes(SRC);
  const notify = require(path.join(SRC, 'services', 'notify'));
  const homegraph = require(path.join(SRC, 'services', 'homegraph'));
  const alexaDiscovery = require(path.join(SRC, 'services', 'alexa-discovery'));
  const AlexaAuth = fixtures.model('alexa-auth');
  const { Account, Devices, SITE_ORIGIN } = fixtures;
  const GOOGLE_TOKEN = 'https://accounts.google.com/o/oauth2/token';
  const REQUEST_SYNC = 'https://homegraph.googleapis.com/v1/devices:requestSync';

  // Changes made by earlier suites are sent (or skipped) before the fakes go in
  await notify.whenIdle();
  const saved = Object.assign({}, notify.options);
  const { privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });

  async function linked(services = ['Amazon', 'Google'], overrides = {}) {
    const user = await fixtures.createUser(overrides);
    await Account.updateOne({ _id: user._id }, { $set: { activeServices: services } });
    if (services.includes('Amazon')) {
      const grant = await AlexaAuth.AlexaAuthGrantCode.create({ user: user._id, code: 'g-' + user._id, region: 'EU' });
      await AlexaAuth.AlexaAuthRefreshToken.create({ user: user._id, token: 'Atzr|r-' + user._id });
      await AlexaAuth.AlexaAuthAccessToken.create({ user: user._id, grant: grant._id, token: 'Atza|a-' + user._id, expires: new Date(Date.now() + 3600000) });
    }
    return Account.findById(user._id);
  }
  const events = (name) =>
    fakes.calls.filter((c) => c.url === fakes.GATEWAY.EU && (!name || c.data.event.header.name === name));
  const syncs = () => fakes.calls.filter((c) => c.url === REQUEST_SYNC);

  function start() {
    fakes.install();
    homegraph.setServiceAccount({ client_email: 'sa@test-project.iam.gserviceaccount.test', private_key: privateKey });
    notify.options.debounceMs = 40;
    notify.options.maxWaitMs = 400;
    fakes.on(GOOGLE_TOKEN, { status: 200, data: { access_token: 'ya29.fake-home-graph', expires_in: 3600 } });
    fakes.on(REQUEST_SYNC, { status: 200, data: {} });
    fakes.on(fakes.GATEWAY.EU, { status: 202, data: '' });
  }
  async function finish() {
    await notify.whenIdle();
    fakes.restore();
    homegraph.setServiceAccount(null);
    Object.assign(notify.options, saved);
  }
  async function scenario(fn) {
    start();
    try {
      await fn();
    } finally {
      await finish();
    }
  }

  await t.test('NOTIFY_DEBOUNCE_MS accepts 0; unset or invalid values keep 3 s', async () => {
    assert.equal(notify.debounceFromEnv('0', 3000), 0);
    assert.equal(notify.debounceFromEnv('500', 3000), 500);
    for (const value of [undefined, '', ' ', 'abc', '-1', '1.5']) {
      assert.equal(notify.debounceFromEnv(value, 3000), 3000, String(value));
    }
  });

  await t.test('discovery declares the Alexa and EndpointHealth interfaces on every endpoint, once', async () => {
    const user = await fixtures.createUser();
    const token = await fixtures.bearerToken(user);
    await fixtures.createDevice(user, { friendlyName: 'Blind', capabilities: ['RangeController'], displayCategories: ['EXTERIOR_BLIND'], attributes: { rangeController: { minimumValue: 0, maximumValue: 100 } } });
    await fixtures.createDevice(user, { friendlyName: 'Lamp', capabilities: ['PowerController', 'BrightnessController'] });
    const res = await request(app).get('/api/v1/devices').set('Authorization', 'Bearer ' + token);
    assert.equal(res.status, 200);
    assert.equal(res.body.length, 2);
    for (const endpoint of res.body) {
      const interfaces = endpoint.capabilities.map((c) => c.interface);
      assert.equal(interfaces.filter((i) => i === 'Alexa').length, 1, endpoint.friendlyName);
      const health = endpoint.capabilities.filter((c) => c.interface === 'Alexa.EndpointHealth');
      assert.equal(health.length, 1);
      assert.deepEqual(health[0].properties.supported, [{ name: 'connectivity' }]);
      assert.equal(health[0].properties.retrievable, true);
    }
  });

  await t.test('a burst of edits sends one AddOrUpdateReport and one Request Sync, with the latest data', async () => {
    await scenario(async () => {
      const user = await linked();
      const lamp = await fixtures.createDevice(user, { friendlyName: 'Garage Light' });
      const agent = await fixtures.login(app, user);
      for (const name of ['Garage Light 1', 'Garage Light 2', 'Garage Light 3']) {
        const doc = (await Devices.findById(lamp._id)).toJSON();
        const res = await agent.post('/device/' + lamp._id).set('Origin', SITE_ORIGIN).send(Object.assign(doc, { friendlyName: name, capabilities: ['PowerController', 'BrightnessController'] }));
        assert.equal(res.status, 201);
      }
      await notify.whenIdle();
      const reports = events('AddOrUpdateReport');
      assert.equal(reports.length, 1);
      const payload = reports[0].data.event.payload;
      assert.equal(payload.scope.type, 'BearerToken');
      assert.equal(payload.scope.token, 'Atza|a-' + user._id);
      assert.equal(payload.endpoints.length, 1);
      assert.equal(payload.endpoints[0].endpointId, String(lamp.endpointId));
      assert.equal(payload.endpoints[0].friendlyName, 'Garage Light 3');
      assert.ok(payload.endpoints[0].capabilities.some((c) => c.interface === 'Alexa.BrightnessController'));
      assert.equal(reports[0].data.event.header.namespace, 'Alexa.Discovery');
      assert.equal(syncs().length, 1);
      // Synchronous, so Google's errors (404 when not linked) come back
      assert.deepEqual(syncs()[0].data, { agentUserId: String(user._id), async: false });
      assert.equal(syncs()[0].options.headers.Authorization, 'Bearer ya29.fake-home-graph');
      assert.ok(!syncs()[0].url.includes('key='), 'no API key');
    });
  });

  await t.test('creating a device and the Node-RED devices API notify too', async () => {
    await scenario(async () => {
      const user = await linked();
      const agent = await fixtures.login(app, user);
      const created = await agent.put('/devices').set('Origin', SITE_ORIGIN).send({ friendlyName: 'New Plug', description: 'Plug', capabilities: ['PowerController'], displayCategories: ['SMARTPLUG'], reportState: true, attributes: {} });
      assert.equal(created.status, 201);
      await notify.whenIdle();
      assert.deepEqual(events('AddOrUpdateReport')[0].data.event.payload.endpoints.map((e) => e.friendlyName), ['New Plug']);

      fakes.calls.length = 0;
      const token = await fixtures.bearerToken(user);
      const res = await request(app).post('/api/v1/devices').set('Authorization', 'Bearer ' + token).send([{ endpointId: created.body.endpointId, friendlyName: 'Renamed Plug' }]);
      assert.equal(res.status, 202);
      await notify.whenIdle();
      assert.deepEqual(events('AddOrUpdateReport')[0].data.event.payload.endpoints.map((e) => e.friendlyName), ['Renamed Plug']);
      assert.equal(syncs().length, 1);
    });
  });

  await t.test('deleting a device sends a DeleteReport with its endpointId; a change then delete sends only the delete', async () => {
    await scenario(async () => {
      const user = await linked();
      const keep = await fixtures.createDevice(user, { friendlyName: 'Keep' });
      const gone = await fixtures.createDevice(user, { friendlyName: 'Gone' });
      const agent = await fixtures.login(app, user);
      const doc = (await Devices.findById(gone._id)).toJSON();
      await agent.post('/device/' + gone._id).set('Origin', SITE_ORIGIN).send(Object.assign(doc, { friendlyName: 'Gone 2' }));
      const res = await agent.delete('/device/' + gone._id).set('Origin', SITE_ORIGIN);
      assert.equal(res.status, 202);
      await notify.whenIdle();
      assert.equal(events('AddOrUpdateReport').length, 0);
      const deletes = events('DeleteReport');
      assert.equal(deletes.length, 1);
      assert.deepEqual(deletes[0].data.event.payload.endpoints, [{ endpointId: String(gone.endpointId) }]);
      assert.equal(deletes[0].data.event.payload.scope.token, 'Atza|a-' + user._id);
      assert.equal(syncs().length, 1);
      assert.ok(await Devices.findById(keep._id));
    });
  });

  await t.test('a superuser deleting a device notifies on behalf of the owner', async () => {
    await scenario(async () => {
      const owner = await linked();
      const device = await fixtures.createDevice(owner, { friendlyName: 'Owned' });
      const admin = await fixtures.createUser();
      await Account.updateOne({ _id: admin._id }, { $set: { superuser: true } });
      const agent = await fixtures.login(app, admin);
      const res = await agent.delete('/device/' + device._id).set('Origin', SITE_ORIGIN);
      assert.equal(res.status, 202);
      await notify.whenIdle();
      const deletes = events('DeleteReport');
      assert.equal(deletes.length, 1);
      assert.equal(deletes[0].data.event.payload.scope.token, 'Atza|a-' + owner._id);
      assert.equal(syncs().length, 1);
      assert.equal(syncs()[0].data.agentUserId, String(owner._id));
    });
  });

  await t.test('one send in flight per platform and account; changes made meanwhile go in the next send', async () => {
    await scenario(async () => {
      const user = await linked();
      const first = await fixtures.createDevice(user, { friendlyName: 'First' });
      const second = await fixtures.createDevice(user, { friendlyName: 'Second' });
      let inFlight = 0;
      let most = 0;
      let release;
      const gate = new Promise((resolve) => (release = resolve));
      const slow = async () => {
        inFlight += 1;
        most = Math.max(most, inFlight);
        await gate;
        inFlight -= 1;
        return { status: 202, data: '' };
      };
      fakes.on(fakes.GATEWAY.EU, slow);
      fakes.on(REQUEST_SYNC, slow);
      try {
        notify.changed(user, first.endpointId);
        for (let i = 0; i < 100 && events().length === 0; i++) await new Promise((r) => setTimeout(r, 10));
        assert.equal(events().length, 1, 'first send started');
        notify.changed(user, second.endpointId);
        await new Promise((r) => setTimeout(r, notify.options.debounceMs * 3));
        assert.equal(events().length, 1, 'second send waits for the first');
        assert.equal(syncs().length, 1);
      } finally {
        // Never leave the sends waiting, even when an assertion failed
        release();
      }
      await notify.whenIdle();
      assert.equal(most, 2, 'one Alexa and one Google request at a time');
      const sent = events('AddOrUpdateReport').map((c) => c.data.event.payload.endpoints.map((e) => e.friendlyName));
      assert.deepEqual(sent, [['First'], ['Second']]);
      assert.equal(syncs().length, 2);
    });
  });

  await t.test('Google 404 marks Google inactive for that account only; Alexa is unaffected', async () => {
    await scenario(async () => {
      const user = await linked();
      const other = await linked();
      const device = await fixtures.createDevice(user);
      fakes.on(REQUEST_SYNC, { status: 404, data: { error: { code: 404, status: 'NOT_FOUND' } } });
      notify.changed(user, device.endpointId);
      await notify.whenIdle();
      assert.deepEqual((await Account.findById(user._id)).activeServices, ['Amazon']);
      assert.deepEqual((await Account.findById(other._id)).activeServices, ['Amazon', 'Google']);
      assert.equal(events('AddOrUpdateReport').length, 1);
      // No more Request Syncs for that account
      fakes.calls.length = 0;
      notify.changed(user, device.endpointId);
      await notify.whenIdle();
      assert.equal(syncs().length, 0);
    });
  });

  await t.test('Google 429 and 5xx are retried later; a 401 gets a new token once', async () => {
    await scenario(async () => {
      const user = await linked(['Google']);
      const device = await fixtures.createDevice(user);
      fakes.on(REQUEST_SYNC, [{ status: 429, data: {} }, { status: 503, data: {} }, { status: 401, data: {} }, { status: 200, data: {} }]);
      notify.changed(user, device.endpointId);
      await notify.whenIdle();
      assert.equal(syncs().length, 4);
      assert.ok(fakes.sleeps.length >= 2 && fakes.sleeps.every((ms) => ms >= 5000));
      assert.equal(fakes.calls.filter((c) => c.url === GOOGLE_TOKEN).length, 2, 'token renewed after the 401');
      assert.equal(notify.stats.google.sent > 0, true);
      assert.deepEqual((await Account.findById(user._id)).activeServices, ['Google']);
    });
  });

  await t.test('nothing is sent for platforms the account does not use, or for a deleted account', async () => {
    await scenario(async () => {
      const none = await linked([]);
      const device = await fixtures.createDevice(none);
      notify.changed(none, device.endpointId);
      const gone = await linked();
      notify.changed(gone, 12345);
      await Account.deleteOne({ _id: gone._id });
      await notify.whenIdle();
      assert.equal(fakes.calls.length, 0);
    });
  });

  await t.test('without a Home Graph key no Request Sync is attempted', async () => {
    await scenario(async () => {
      homegraph.setServiceAccount(null);
      const user = await linked(['Google']);
      notify.changed(user, 1);
      await notify.whenIdle();
      assert.equal(syncs().length, 0);
    });
  });

  await t.test('large device lists are split into events of at most 300 endpoints', async () => {
    const endpoints = Array.from({ length: 650 }, (_, i) => ({ endpointId: String(i) }));
    assert.deepEqual(alexaDiscovery.batches(endpoints).map((b) => b.length), [300, 300, 50]);
    const big = Array.from({ length: 40 }, (_, i) => ({ endpointId: String(i), description: 'x'.repeat(10000) }));
    const split = alexaDiscovery.batches(big);
    assert.ok(split.length > 1);
    assert.ok(split.every((b) => Buffer.byteLength(JSON.stringify(b)) < 256 * 1024));
  });

  // Database errors: Account.findById (or findOne) rejects for the first
  // failures calls that match, then works again
  function failing(method, failures, matches = () => true) {
    const original = Account[method];
    let left = failures;
    Account[method] = function (...args) {
      if (left > 0 && matches(...args)) {
        left -= 1;
        return Promise.reject(new Error('connection lost'));
      }
      return original.apply(this, args);
    };
    return () => {
      Account[method] = original;
    };
  }
  function captureLogs() {
    const winston = require(require.resolve('winston', { paths: [SRC] }));
    const logger = require(path.join(SRC, 'loaders', 'logger'));
    const lines = [];
    const capture = new winston.transports.Stream({
      level: 'silly',
      format: winston.format.simple(),
      stream: new Writable({
        write(chunk, encoding, done) {
          lines.push(chunk.toString());
          done();
        },
      }),
    });
    logger.add(capture);
    return { lines, stop: () => logger.remove(capture) };
  }

  await t.test('a database error while sending: the changes are kept and sent on a later try', async () => {
    await scenario(async () => {
      notify.options.retryBaseMs = 10;
      const user = await linked();
      const gone = await fixtures.createDevice(user, { friendlyName: 'Retried' });
      const agent = await fixtures.login(app, user);
      // The account lookup fails twice, then works
      const restore = failing('findById', 2);
      try {
        const res = await agent.delete('/device/' + gone._id).set('Origin', SITE_ORIGIN);
        assert.equal(res.status, 202);
        await notify.whenIdle();
      } finally {
        restore();
      }
      const deletes = events('DeleteReport');
      assert.equal(deletes.length, 1, 'the delete is still sent');
      assert.deepEqual(deletes[0].data.event.payload.endpoints, [{ endpointId: String(gone.endpointId) }]);
      assert.equal(syncs().length, 1, 'and the Request Sync');
    });
  });

  await t.test('after the last try the changes are dropped with an error in the log', async () => {
    await scenario(async () => {
      notify.options.retryBaseMs = 5;
      notify.options.retryAttempts = 3;
      const user = await linked();
      const logs = captureLogs();
      const abandoned = notify.stats.abandoned;
      let calls = 0;
      const restore = failing('findById', Infinity, () => (calls += 1));
      try {
        notify.deleted(user, 424242);
        await notify.whenIdle();
      } finally {
        restore();
        logs.stop();
      }
      assert.equal(calls, 6, 'three tries for each platform');
      assert.equal(fakes.calls.length, 0);
      assert.equal(notify.stats.abandoned - abandoned, 2);
      const gaveUp = logs.lines.filter((l) => l.startsWith('error') && l.includes('Gave up after database errors'));
      assert.equal(gaveUp.length, 2, logs.lines.join(''));
      assert.ok(gaveUp.some((l) => l.includes('"deleted":1')), gaveUp.join(''));
    });
  });

  await t.test('a superuser delete: a failed owner lookup is retried; a missing owner sends nothing', async () => {
    await scenario(async () => {
      notify.options.retryBaseMs = 10;
      const owner = await linked();
      const device = await fixtures.createDevice(owner, { friendlyName: 'Owned Retry' });
      const admin = await fixtures.createUser();
      await Account.updateOne({ _id: admin._id }, { $set: { superuser: true } });
      const agent = await fixtures.login(app, admin);
      // Only notify.js's owner lookup (with a projection) fails, not the
      // route's check that the owner exists before raising its revision
      const restore = failing('findOne', 2, (filter, projection) => projection !== undefined && filter && filter.username === owner.username);
      try {
        const res = await agent.delete('/device/' + device._id).set('Origin', SITE_ORIGIN);
        assert.equal(res.status, 202);
        await notify.whenIdle();
      } finally {
        restore();
      }
      const deletes = events('DeleteReport');
      assert.equal(deletes.length, 1);
      assert.deepEqual(deletes[0].data.event.payload.endpoints, [{ endpointId: String(device.endpointId) }]);
      // No owner account: nothing to tell
      const orphan = await fixtures.createDevice({ username: 'no-such-owner' }, { friendlyName: 'Orphan' });
      const res = await agent.delete('/device/' + orphan._id).set('Origin', SITE_ORIGIN);
      assert.equal(res.status, 202);
      assert.equal(await notify.deletedForOwner('no-such-owner', orphan.endpointId), 'noOwner');
      await notify.whenIdle();
      assert.equal(events('DeleteReport').length, 1);
      assert.equal(await Devices.findById(orphan._id), null);
    });
  });

  await t.test('on shutdown pending changes are sent at once, within a time limit', async () => {
    const shutdown = require(path.join(SRC, 'loaders', 'shutdown'));
    await scenario(async () => {
      // Without the shutdown these would wait a minute
      notify.options.debounceMs = 60000;
      notify.options.maxWaitMs = 120000;
      const user = await linked();
      const device = await fixtures.createDevice(user, { friendlyName: 'Drained' });
      notify.deleted(user, device.endpointId);
      let exited;
      const ended = new Promise((resolve) => (exited = resolve));
      shutdown.onSignals({ signals: ['SIGUSR2'], tasks: [() => notify.drainAsync()], budgetMs: 2000, exit: exited });
      process.emit('SIGUSR2', 'SIGUSR2');
      assert.equal(await ended, 0);
      assert.equal(events('DeleteReport').length, 1, 'sent before the process ends');
      assert.equal(syncs().length, 1);
    });
    // A task that does not finish is abandoned when the time is up
    const started = Date.now();
    assert.equal(await shutdown.runTasksAsync([() => new Promise(() => {})], 50), 'timeout');
    assert.ok(Date.now() - started < 1000);
  });
};
