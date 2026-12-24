'use strict';
// One Alexa inventory per account (services/alexa-inventory.js): discovery,
// change notifications and the resend script send the same endpoints, and
// the statistics page counts them: in endpointId order, with safe defaults
// applied and at most 300; a delete
// that makes room sends the device that moved into the inventory; the 300
// device limit holds when devices are created at the same time.
// Amazon and Google are replaced by fakes (test/platform-fakes.js).
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');
const platformFakes = require('../platform-fakes');

module.exports = async (t, { app, fixtures, SRC }) => {
  const fakes = platformFakes(SRC);
  const notify = require(path.join(SRC, 'services', 'notify'));
  const resend = require(path.join(SRC, 'services', 'resend-device-lists'));
  const AlexaAuth = fixtures.model('alexa-auth');
  const { Account, Devices, SITE_ORIGIN } = fixtures;

  await notify.whenIdle();
  const saved = Object.assign({}, notify.options);

  async function linked() {
    const user = await fixtures.createUser();
    await Account.updateOne({ _id: user._id }, { $set: { activeServices: ['Amazon'] } });
    const grant = await AlexaAuth.AlexaAuthGrantCode.create({ user: user._id, code: 'g-' + user._id, region: 'EU' });
    await AlexaAuth.AlexaAuthRefreshToken.create({ user: user._id, token: 'Atzr|r-' + user._id });
    await AlexaAuth.AlexaAuthAccessToken.create({ user: user._id, grant: grant._id, token: 'Atza|a-' + user._id, expires: new Date(Date.now() + 3600000) });
    return Account.findById(user._id);
  }
  let nextId = 900000;
  const lamp = (user, overrides = {}) => {
    nextId += 1;
    return Object.assign(
      {
        username: user.username,
        endpointId: nextId,
        friendlyName: 'Lamp ' + nextId,
        description: 'Lamp',
        capabilities: ['PowerController'],
        displayCategories: ['LIGHT'],
        reportState: false,
        attributes: {},
      },
      overrides
    );
  };
  // Stored in a shuffled order, so the order MongoDB returns them in is
  // not endpointId order
  async function store(docs) {
    const shuffled = docs.slice();
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = (i * 7919) % (i + 1);
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    await Devices.insertMany(shuffled);
    return docs;
  }
  const ids = (docs) => docs.map((d) => String(d.endpointId));

  const events = (name) =>
    fakes.calls.filter((c) => c.url === fakes.GATEWAY.EU && c.data.event.header.name === name);
  const endpointsOf = (name) => events(name).flatMap((c) => c.data.event.payload.endpoints);
  async function scenario(fn) {
    fakes.install();
    notify.options.debounceMs = 20;
    notify.options.maxWaitMs = 200;
    fakes.on(fakes.GATEWAY.EU, { status: 202, data: '' });
    try {
      await fn();
    } finally {
      await notify.whenIdle();
      fakes.restore();
      Object.assign(notify.options, saved);
    }
  }
  async function discovered(user) {
    const token = await fixtures.bearerToken(user);
    const res = await request(app).get('/api/v1/devices').set('Authorization', 'Bearer ' + token);
    assert.equal(res.status, 200);
    return res.body;
  }

  await t.test('discovery, notifications and resend send the same endpoints, with defaults applied and at most 300', async () => {
    const user = await linked();
    // Valid, with empty descriptions, without categories, with an unknown
    // category, then devices no default can fix (no name, a name too long),
    // then more valid devices than fit
    const docs = [];
    for (let i = 0; i < 100; i++) docs.push(lamp(user));
    for (let i = 0; i < 50; i++) docs.push(lamp(user, { description: '' }));
    for (let i = 0; i < 50; i++) docs.push(lamp(user, { displayCategories: [] }));
    docs.push(lamp(user, { friendlyName: '' }));
    docs.push(lamp(user, { friendlyName: 'x'.repeat(200) }));
    for (let i = 0; i < 49; i++) docs.push(lamp(user, { displayCategories: ['NOT_A_CATEGORY'] }));
    for (let i = 0; i < 60; i++) docs.push(lamp(user));
    await store(docs);
    const invalid = [docs[200], docs[201]];
    const valid = docs.filter((d) => !invalid.includes(d));
    const expected = ids(valid.slice(0, 300));
    assert.equal(valid.length, 309);

    const fromDiscovery = await discovered(user);
    assert.deepEqual(fromDiscovery.map((e) => e.endpointId), expected);
    assert.ok(fromDiscovery.every((e) => e.description && e.displayCategories.length > 0));

    await scenario(async () => {
      notify.changed(user, docs.map((d) => d.endpointId));
      await notify.whenIdle();
      assert.deepEqual(endpointsOf('AddOrUpdateReport').map((e) => e.endpointId), expected, 'notifications');
    });

    await scenario(async () => {
      await resend.resendDeviceListsAsync({ apply: true, accounts: [user._id], log: () => {} });
      assert.deepEqual(endpointsOf('AddOrUpdateReport').map((e) => e.endpointId), expected, 'resend');
    });

    // The shared function says the same, with the reasons
    const inventory = require(path.join(SRC, 'services', 'alexa-inventory'));
    const own = inventory.alexaInventory(await Devices.find({ username: user.username }));
    assert.deepEqual(ids(own.sent), expected);
    assert.deepEqual(ids(own.invalid), ids(invalid));
    assert.deepEqual(own.invalid.map((e) => e.reasons), [['friendlyName.required'], ['friendlyName.length']]);
    assert.deepEqual(ids(own.overLimit), ids(valid.slice(300)));

    // The statistics page counts the same inventory: the account's devices
    // copied to a database of their own
    const mongoose = require(require.resolve('mongoose', { paths: [SRC] }));
    const conn = mongoose.connection.useDb('inventory_stats');
    await conn.dropDatabase();
    try {
      const empty = (name, collection, fields = {}) => conn.models[name] || conn.model(name, new mongoose.Schema(fields, { strict: false, collection, autoIndex: false }));
      const models = { Account: empty('InventoryAccount', 'accounts'), Devices: empty('InventoryDevice', 'devices'), UsageDay: empty('InventoryUsageDay', 'usagedays', { _id: String }) };
      await models.Devices.collection.insertMany(await Devices.find({ username: user.username }, { _id: 0 }).lean());
      const adminStats = require(path.join(SRC, 'services', 'admin-stats'));
      const { devices: d } = await adminStats.createAdminStats({ models: () => models }).computeAsync();
      assert.equal(d.sentToAlexa.devices, expected.length);
      assert.equal(d.sentToAlexa.withDefaults, own.sent.filter((e) => e.fixes.repaired.length > 0).length);
      assert.equal(d.leftOutOfDiscovery.invalid, own.invalid.length);
      assert.deepEqual(d.leftOutOfDiscovery.reasons, [{ name: 'friendlyName.length', count: 1 }, { name: 'friendlyName.required', count: 1 }]);
      assert.equal(d.leftOutOfDiscovery.overLimit, own.overLimit.length);
      assert.equal(d.leftOutOfDiscovery.accountsOverLimit, 1);
    } finally {
      await conn.dropDatabase();
    }
  });

  await t.test('305 valid devices with empty descriptions: discovery sends the first 300 with a default description', async () => {
    const user = await linked();
    const docs = await store(Array.from({ length: 305 }, () => lamp(user, { description: '' })));
    const sent = await discovered(user);
    assert.deepEqual(sent.map((e) => e.endpointId), ids(docs.slice(0, 300)));
    assert.ok(sent.every((e) => e.description === 'Device controlled by Node-RED'));
  });

  await t.test('a change to a device over the limit sends no AddOrUpdateReport', async () => {
    const user = await linked();
    const docs = await store(Array.from({ length: 320 }, () => lamp(user)));
    const token = await fixtures.bearerToken(user);
    await scenario(async () => {
      const res = await request(app)
        .post('/api/v1/devices')
        .set('Authorization', 'Bearer ' + token)
        .send([{ endpointId: docs[318].endpointId, friendlyName: 'Renamed 319' }]);
      assert.equal(res.status, 202);
      await notify.whenIdle();
      assert.equal(events('AddOrUpdateReport').length, 0);
      // A device in the inventory still is sent
      const again = await request(app)
        .post('/api/v1/devices')
        .set('Authorization', 'Bearer ' + token)
        .send([{ endpointId: docs[5].endpointId, friendlyName: 'Renamed 6' }]);
      assert.equal(again.status, 202);
      await notify.whenIdle();
      assert.deepEqual(endpointsOf('AddOrUpdateReport').map((e) => e.endpointId), [String(docs[5].endpointId)]);
    });
  });

  await t.test('deleting one of the first 300 sends the device that moved into the inventory', async () => {
    const user = await linked();
    const docs = await store(Array.from({ length: 320 }, () => lamp(user)));
    const agent = await fixtures.login(app, user);
    await scenario(async () => {
      const gone = await Devices.findOne({ endpointId: docs[10].endpointId });
      const res = await agent.delete('/device/' + gone._id).set('Origin', SITE_ORIGIN);
      assert.equal(res.status, 202);
      await notify.whenIdle();
      assert.deepEqual(endpointsOf('DeleteReport').map((e) => e.endpointId), [String(docs[10].endpointId)]);
      assert.deepEqual(endpointsOf('AddOrUpdateReport').map((e) => e.endpointId), [String(docs[300].endpointId)]);
    });
    // Deleting a device over the limit moves nothing in
    await scenario(async () => {
      const over = await Devices.findOne({ endpointId: docs[315].endpointId });
      await agent.delete('/device/' + over._id).set('Origin', SITE_ORIGIN);
      await notify.whenIdle();
      assert.equal(events('AddOrUpdateReport').length, 0);
    });
  });

  await t.test('devices created at the same time cannot take an account over 300', async () => {
    const user = await fixtures.createUser();
    const agent = await fixtures.login(app, user);
    await store(Array.from({ length: 297 }, () => lamp(user)));
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        agent
          .put('/devices')
          .set('Origin', SITE_ORIGIN)
          .send({ friendlyName: 'Racing Plug ' + i, description: 'Plug', capabilities: ['PowerController'], displayCategories: ['SMARTPLUG'], reportState: false, attributes: {} })
      )
    );
    const created = results.filter((r) => r.status === 201).length;
    for (const r of results.filter((r) => r.status !== 201)) {
      assert.equal(r.status, 400);
      assert.match(r.text, /300 devices/);
    }
    const count = await Devices.countDocuments({ username: user.username });
    assert.ok(count <= 300, count + ' devices');
    assert.equal(count, 297 + created);
    await notify.whenIdle();
  });

  await t.test('devices are indexed by username, matching the existing index (username_1, not unique)', async () => {
    await Devices.init();
    const index = (await Devices.collection.indexes()).find((i) => i.name === 'username_1');
    assert.ok(index, 'username_1 exists');
    assert.deepEqual(index.key, { username: 1 });
    assert.ok(!index.unique);
    // Declared in the schema, so start-up finds the same index and creates nothing
    assert.ok(Devices.schema.indexes().some(([key, options]) => JSON.stringify(key) === '{"username":1}' && !options.unique));
  });
};
