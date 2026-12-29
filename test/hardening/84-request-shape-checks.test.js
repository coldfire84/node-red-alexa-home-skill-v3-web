'use strict';
// Request values are checked for their type and shape before a lookup:
// a device name that is not text, an endpointId that is not a canonical
// device id, a device id that is not an ObjectId, sign-in fields that are
// not text, and ids in the path that cannot name a record. A command goes
// to the matched device's own id, whatever spelling of it was sent.
const assert = require('assert/strict');
const request = require('supertest');

const tick = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms));

module.exports = async (t, { app, broker, fixtures, SRC }) => {
  const { SITE_ORIGIN, PASSWORD, Devices, Account } = fixtures;

  await t.test('a device name that is not text is refused before the duplicate check', async () => {
    const user = await fixtures.createUser();
    const existing = await fixtures.createDevice(user);
    const agent = await fixtures.login(app, user);
    const before = await Devices.countDocuments({ username: user.username });
    const res = await agent
      .put('/devices')
      .set('Origin', SITE_ORIGIN)
      .send({
        friendlyName: [existing.friendlyName],
        description: 'A lamp',
        capabilities: ['PowerController'],
        displayCategories: ['LIGHT'],
        reportState: true,
        attributes: {},
      });
    assert.equal(res.status, 400);
    assert.match(res.text, /Enter a name/);
    assert.equal(await Devices.countDocuments({ username: user.username }), before);
  });

  const command = (token, endpointId, messageId) =>
    request(app)
      .post('/api/v1/command2')
      .set('Authorization', 'Bearer ' + token)
      .send({
        directive: {
          header: { namespace: 'Alexa.PowerController', name: 'TurnOn', payloadVersion: '3', messageId, correlationToken: 'corr' },
          endpoint: { scope: { type: 'BearerToken', token }, endpointId, cookie: {} },
          payload: {},
        },
      });

  await t.test('a command goes to the matched device id, not the spelling sent', async () => {
    const user = await fixtures.createUser();
    const device = await fixtures.createDevice(user, { capabilities: ['PowerController'], displayCategories: ['SMARTPLUG'] });
    const token = await fixtures.bearerToken(user);
    const messageId = 'canonical-' + Date.now();
    const from = broker.published.length;
    const pending = command(token, '00' + device.endpointId, messageId).then((res) => res);
    let published;
    for (let i = 0; i < 100 && !published; i++) {
      published = broker.published.slice(from).find((p) => p.topic.startsWith('command/' + user.username + '/'));
      if (!published) await tick();
    }
    assert.ok(published, 'a command was published');
    assert.equal(published.topic, 'command/' + user.username + '/' + device.endpointId);
    broker.emit('message', 'response/' + user.username + '/' + device.endpointId, Buffer.from(JSON.stringify({ messageId, success: true })));
    const res = await pending;
    assert.equal(res.status, 200);
  });

  await t.test('an endpointId that is not a canonical device id is refused without a command', async () => {
    const user = await fixtures.createUser();
    const device = await fixtures.createDevice(user, { capabilities: ['PowerController'], displayCategories: ['SMARTPLUG'] });
    const token = await fixtures.bearerToken(user);
    const from = broker.published.length;
    for (const endpointId of [device.endpointId + 0.5, ' ' + device.endpointId, '1e3', '99999999999999999999', -1, 2 ** 60, true, [device.endpointId]]) {
      const res = await command(token, endpointId, 'bad-' + Date.now());
      assert.equal(res.status, 404, JSON.stringify(endpointId));
    }
    assert.equal(broker.published.slice(from).filter((p) => p.topic.startsWith('command/')).length, 0);
  });

  await t.test('the device update API reads an endpointId only as a decimal string or a whole number', async () => {
    const user = await fixtures.createUser();
    const device = await fixtures.createDevice(user);
    const token = await fixtures.bearerToken(user);
    const update = (endpointId) =>
      request(app)
        .post('/api/v1/devices')
        .set('Authorization', 'Bearer ' + token)
        .send([{ endpointId, description: 'Changed ' + JSON.stringify(endpointId) }]);
    for (const endpointId of [[device.endpointId], [String(device.endpointId)], { 0: device.endpointId }, device.endpointId + 0.5, '1e3']) {
      const res = await update(endpointId);
      assert.equal(res.status, 400, JSON.stringify(endpointId));
    }
    assert.equal((await Devices.findById(device._id).lean()).description, 'Test lamp');
    assert.equal((await update(String(device.endpointId))).status, 202);
    assert.equal((await update(device.endpointId)).status, 202);
  });

  await t.test('a device edit with an _id that is not an ObjectId finds no device', async () => {
    const user = await fixtures.createUser();
    const device = await fixtures.createDevice(user);
    const agent = await fixtures.login(app, user);
    for (const _id of ['not-an-id', String(device._id) + '0', String(device._id).slice(1)]) {
      const res = await agent
        .post('/device/' + device._id)
        .set('Origin', SITE_ORIGIN)
        .send({ _id, username: user.username, friendlyName: 'Renamed', description: 'x', capabilities: ['PowerController'], displayCategories: ['LIGHT'], attributes: {} });
      assert.equal(res.status, 404, _id);
    }
    assert.equal((await Devices.findById(device._id).lean()).friendlyName, device.friendlyName);
  });

  await t.test('sign-in needs a username and password that are text', async () => {
    const passport = require(require.resolve('passport', { paths: [SRC] }));
    const local = passport._strategy('local');
    const user = await fixtures.createUser();
    const findByUsername = Account.findByUsername;
    let lookups = 0;
    Account.findByUsername = function () {
      lookups += 1;
      return findByUsername.apply(this, arguments);
    };
    try {
      for (const [username, password] of [[[user.username], PASSWORD], [user.username, [PASSWORD]], [{ $gt: '' }, PASSWORD], ['', PASSWORD], [user.username, '']]) {
        const outcome = await new Promise((resolve) => local._verify(username, password, (err, found, info) => resolve({ err, found, info })));
        assert.equal(outcome.err, null, JSON.stringify(username));
        assert.equal(outcome.found, false, JSON.stringify(username));
      }
      assert.equal(lookups, 0, 'no account was looked up');
      const ok = await new Promise((resolve) => local._verify(user.username, PASSWORD, (err, found) => resolve(found)));
      assert.equal(ok.username, user.username);
    } finally {
      Account.findByUsername = findByUsername;
    }
  });

  await t.test('ids in the path that cannot name a record are answered 404', async () => {
    const admin = await fixtures.createUser({ superuser: true });
    const user = await fixtures.createUser();
    const asAdmin = await fixtures.login(app, admin);
    const asUser = await fixtures.login(app, user);
    for (const id of ['not-an-id', 'abc', '0'.repeat(23)]) {
      const send = (agent, method, path, body) => agent[method](path).set('Origin', SITE_ORIGIN).send(body || {});
      assert.equal((await send(asAdmin, 'post', '/account/' + id, { email: user.email, country: 'GB' })).status, 404, 'POST /account ' + id);
      assert.equal((await send(asAdmin, 'delete', '/account/' + id)).status, 404, 'DELETE /account ' + id);
      assert.equal((await send(asAdmin, 'delete', '/tokens/' + id)).status, 404, 'DELETE /tokens ' + id);
      assert.equal((await send(asAdmin, 'delete', '/device/' + id)).status, 404, 'DELETE /device (superuser) ' + id);
      assert.equal((await send(asUser, 'delete', '/device/' + id)).status, 404, 'DELETE /device ' + id);
    }
    assert.ok(await Account.exists({ _id: user._id }));
  });

  await t.test('a GetState lookup that fails is answered, not left open', async () => {
    const user = await fixtures.createUser();
    const device = await fixtures.createDevice(user);
    const findOne = Devices.findOne;
    Devices.findOne = () => {
      throw new Error('lookup failed');
    };
    try {
      const res = await request(app)
        .get('/api/v1/getstate/' + device.endpointId)
        .set('Authorization', fixtures.basicAuth(user))
        .timeout(3000);
      assert.equal(res.status, 500);
    } finally {
      Devices.findOne = findOne;
    }
  });
};
