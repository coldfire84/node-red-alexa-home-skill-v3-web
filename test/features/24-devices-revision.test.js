'use strict';
// Each account has a device-list revision (devicesRevision), raised by one
// after every write to its devices and before the request is answered:
// create, edit, delete, a delete by an administrator (on the owner, never on
// the administrator), the devices API's bulk update and account deletion.
// State updates never raise it. GET /api/v1/devices reads it before the
// list and returns it to the add-in as X-Devices-Revision, so the list is
// always at least as new as its label; the answer is private to the caller.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

const tick = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

module.exports = async (t, { app, broker, fixtures, SRC }) => {
  const { Account, Devices, SITE_ORIGIN } = fixtures;
  const notify = require(path.join(SRC, 'services', 'notify'));
  const revision = async (id) => (await Account.findById(id).lean()).devicesRevision || 0;
  const body = (name) => ({
    friendlyName: name,
    description: 'Light',
    capabilities: ['PowerController'],
    displayCategories: ['LIGHT'],
    reportState: true,
    attributes: {},
  });

  await t.test('create, edit and delete each raise it once, before the answer', async () => {
    const user = await fixtures.createUser();
    const agent = await fixtures.login(app, user);
    assert.equal(await revision(user._id), 0);
    const created = await agent.put('/devices').set('Origin', SITE_ORIGIN).send(body('Rev Lamp'));
    assert.equal(created.status, 201);
    assert.equal(await revision(user._id), 1);
    const edited = await agent
      .post('/device/' + created.body._id)
      .set('Origin', SITE_ORIGIN)
      .send(Object.assign(body('Rev Lamp Two'), { _id: created.body._id, username: user.username }));
    assert.equal(edited.status, 201);
    assert.equal(await revision(user._id), 2);
    const deleted = await agent.delete('/device/' + created.body._id).set('Origin', SITE_ORIGIN);
    assert.equal(deleted.status, 202);
    assert.equal(await revision(user._id), 3);
    // A refused write changes nothing
    const refused = await agent.put('/devices').set('Origin', SITE_ORIGIN).send(Object.assign(body('Bad'), { description: '' }));
    assert.equal(refused.status, 400);
    assert.equal(await revision(user._id), 3);
  });

  await t.test("an administrator's delete raises the owner's revision, not the administrator's", async () => {
    const owner = await fixtures.createUser();
    const device = await fixtures.createDevice(owner);
    const admin = await fixtures.createUser({ superuser: true });
    const agent = await fixtures.login(app, admin);
    const res = await agent.delete('/device/' + device._id).set('Origin', SITE_ORIGIN);
    assert.equal(res.status, 202);
    assert.equal(await revision(owner._id), 1);
    assert.equal(await revision(admin._id), 0);
  });

  await t.test('the bulk update raises it once', async () => {
    const user = await fixtures.createUser();
    const a = await fixtures.createDevice(user);
    const b = await fixtures.createDevice(user);
    const token = await fixtures.bearerToken(user);
    const res = await request(app)
      .post('/api/v1/devices')
      .set('Authorization', 'Bearer ' + token)
      .send([
        { endpointId: a.endpointId, description: 'First' },
        { endpointId: b.endpointId, description: 'Second' },
      ]);
    assert.equal(res.status, 202, res.text);
    assert.equal(await revision(user._id), 1);
  });

  await t.test('state from Node-RED does not raise it', async () => {
    const user = await fixtures.createUser();
    const device = await fixtures.createDevice(user, { state: { power: 'OFF' } });
    broker.emit('message', 'state/' + user.username + '/' + device.endpointId, Buffer.from(JSON.stringify({ payload: { state: { power: 'ON' } } })), {});
    let stored;
    for (let i = 0; i < 100 && (!stored || stored.power !== 'ON'); i++) {
      await tick();
      stored = (await Devices.findById(device._id).lean()).state;
    }
    assert.equal(stored.power, 'ON');
    assert.equal(await revision(user._id), 0);
  });

  await t.test("account deletion raises it after removing the account's devices", async () => {
    const accountDeletion = require(path.join(SRC, 'services', 'account-deletion'));
    const user = await fixtures.createUser();
    await fixtures.createDevice(user);
    await accountDeletion.removeRecordsAsync(user);
    assert.equal(await Devices.countDocuments({ username: user.username }), 0);
    assert.equal(await revision(user._id), 1);
  });

  await t.test('GET /api/v1/devices returns the revision to the add-in, privately', async () => {
    const user = await fixtures.createUser();
    await fixtures.createDevice(user);
    await Account.updateOne({ _id: user._id }, { $set: { devicesRevision: 7 } });
    const res = await request(app).get('/api/v1/devices').set('Authorization', fixtures.basicAuth(user));
    assert.equal(res.status, 200);
    assert.equal(res.headers['x-devices-revision'], '7');
    assert.match(res.headers['cache-control'], /\bprivate\b/);
    assert.match(res.headers['vary'] || '', /authorization/i);
    assert.equal(res.headers['access-control-expose-headers'], undefined);
    // An account that never changed a device: 0
    const fresh = await fixtures.createUser();
    const none = await request(app).get('/api/v1/devices').set('Authorization', fixtures.basicAuth(fresh));
    assert.equal(none.headers['x-devices-revision'], '0');
    // Alexa (bearer) gets the list as before, without the header
    const token = await fixtures.bearerToken(user);
    const alexa = await request(app).get('/api/v1/devices').set('Authorization', 'Bearer ' + token);
    assert.equal(alexa.status, 200);
    assert.equal(alexa.headers['x-devices-revision'], undefined);
    assert.match(alexa.headers['cache-control'], /\bprivate\b/);
  });

  await t.test('the revision is read before the list: a write landing between them is never labelled older', async () => {
    const user = await fixtures.createUser();
    await fixtures.createDevice(user);
    await Account.updateOne({ _id: user._id }, { $set: { devicesRevision: 3 } });
    // A device is added (and the revision raised) just after the list is read
    const find = Devices.find;
    let raced = false;
    Devices.find = function (filter) {
      const query = find.apply(this, arguments);
      if (!raced && filter && filter.username === user.username) {
        raced = true;
        const exec = query.exec.bind(query);
        query.exec = async () => {
          const list = await exec();
          await Devices.create({ username: user.username, friendlyName: 'Late', description: 'x', capabilities: ['PowerController'], displayCategories: ['LIGHT'], attributes: {} });
          await Account.updateOne({ _id: user._id }, { $inc: { devicesRevision: 1 } });
          return list;
        };
      }
      return query;
    };
    try {
      const res = await request(app).get('/api/v1/devices').set('Authorization', fixtures.basicAuth(user));
      assert.ok(raced, 'the list was read');
      assert.equal(res.body.length, 1, 'the list from before the write');
      assert.equal(res.headers['x-devices-revision'], '3', 'labelled with the revision read before it');
    } finally {
      Devices.find = find;
    }
  });

  await notify.whenIdle();
};
