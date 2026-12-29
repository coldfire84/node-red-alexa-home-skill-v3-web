'use strict';
// Each account has a device-list revision (devicesRevision), raised once
// after every write to its devices and before the request is answered:
// create, edit, delete, a delete by an administrator (on the owner, never on
// the administrator), the devices API's bulk update and a create undone for
// the device limit; account deletion raises it once. If the raise fails or
// matches no account, the request is answered with an error, and Alexa and
// Google still hear of the committed write. State updates never raise it. GET /api/v1/devices reads it before the
// list and returns it to the add-in as X-Devices-Revision, so the list is
// always at least as new as its label; the answer is private to the caller.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

const tick = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

module.exports = async (t, { app, broker, fixtures, SRC }) => {
  const { Account, Devices, SITE_ORIGIN } = fixtures;
  const notify = require(path.join(SRC, 'services', 'notify'));
  // Fails the nth raise of this account's revision (Account.updateOne with
  // $inc devicesRevision) while fn runs
  async function failingRaise(id, nth, fn) {
    const updateOne = Account.updateOne;
    const { username } = await Account.findById(id).lean();
    let seen = 0;
    Account.updateOne = function (filter, update) {
      const mine = String(filter._id) === String(id) || (filter._id === undefined && filter.username === username);
      if (update && update.$inc && update.$inc.devicesRevision && mine && ++seen === nth)
        return Promise.reject(new Error('database unavailable'));
      return updateOne.apply(this, arguments);
    };
    try {
      return await fn();
    } finally {
      Account.updateOne = updateOne;
    }
  }
  // As failingRaise, but the nth raise matches no account
  async function unmatchedRaise(id, nth, fn) {
    const updateOne = Account.updateOne;
    const { username } = await Account.findById(id).lean();
    let seen = 0;
    Account.updateOne = function (filter, update) {
      const mine = String(filter._id) === String(id) || (filter._id === undefined && filter.username === username);
      if (update && update.$inc && update.$inc.devicesRevision && mine && ++seen === nth)
        return Promise.resolve({ acknowledged: true, matchedCount: 0, modifiedCount: 0 });
      return updateOne.apply(this, arguments);
    };
    try {
      return await fn();
    } finally {
      Account.updateOne = updateOne;
    }
  }
  const revision = async (id) => (await Account.findById(id).lean()).devicesRevision || 0;
  const body = (name) => ({
    friendlyName: name,
    description: 'Light',
    capabilities: ['PowerController'],
    displayCategories: ['LIGHT'],
    reportState: true,
    attributes: {},
  });

  await t.test('create, edit and delete each raise it once after the write, before the answer', async () => {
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
    // Deleting a device that is not there changes nothing
    const missing = await agent.delete('/device/' + created.body._id).set('Origin', SITE_ORIGIN);
    assert.equal(missing.status, 202);
    assert.equal(await revision(user._id), 3);
  });

  await t.test('a raise that fails answers an error after the write, and leaves nothing behind', async () => {
    const user = await fixtures.createUser();
    const agent = await fixtures.login(app, user);
    const res = await failingRaise(user._id, 1, () => agent.put('/devices').set('Origin', SITE_ORIGIN).send(body('Raise One')));
    assert.equal(res.status, 500);
    assert.equal(await Devices.countDocuments({ username: user.username }), 1, 'the write came first');
    assert.equal(await revision(user._id), 0);
    const stored = await Account.findById(user._id).lean();
    assert.equal(stored.devicesRevisionPending, undefined, 'no pending mark');
    assert.equal(stored.devicesRevisionPublished, undefined, 'no published mark');
    // The bulk update and an edit answer an error too
    const device = await fixtures.createDevice(user);
    const token = await fixtures.bearerToken(user);
    const bulk = await failingRaise(user._id, 1, () =>
      request(app).post('/api/v1/devices').set('Authorization', 'Bearer ' + token).send([{ endpointId: device.endpointId, description: 'Bulk' }])
    );
    assert.equal(bulk.status, 500);
    const edit = await failingRaise(user._id, 1, () =>
      agent
        .post('/device/' + device._id)
        .set('Origin', SITE_ORIGIN)
        .send(Object.assign(body('Raise Edit'), { _id: device._id, username: user.username }))
    );
    assert.equal(edit.status, 500);
  });

  await t.test('Alexa and Google hear about a committed write even when the raise fails', async () => {
    const user = await fixtures.createUser();
    const agent = await fixtures.login(app, user);
    const calls = [];
    const saved = { changed: notify.changed, deleted: notify.deleted, deletedForOwner: notify.deletedForOwner };
    notify.changed = (u, ids) => calls.push(['changed', ids]);
    notify.deleted = (u, ids) => calls.push(['deleted', ids]);
    notify.deletedForOwner = (name, ids) => calls.push(['deletedForOwner', ids]);
    try {
      const created = await failingRaise(user._id, 1, () => agent.put('/devices').set('Origin', SITE_ORIGIN).send(body('Told Lamp')));
      assert.equal(created.status, 500);
      const device = await Devices.findOne({ username: user.username }).lean();
      assert.ok(device, 'the create was committed');
      const edited = await failingRaise(user._id, 1, () =>
        agent
          .post('/device/' + device._id)
          .set('Origin', SITE_ORIGIN)
          .send(Object.assign(body('Told Lamp Two'), { _id: device._id, username: user.username }))
      );
      assert.equal(edited.status, 500);
      const deleted = await failingRaise(user._id, 1, () => agent.delete('/device/' + device._id).set('Origin', SITE_ORIGIN));
      assert.equal(deleted.status, 500);
      const other = await fixtures.createDevice(user);
      const admin = await fixtures.createUser({ superuser: true });
      const adminAgent = await fixtures.login(app, admin);
      const byAdmin = await failingRaise(user._id, 1, () => adminAgent.delete('/device/' + other._id).set('Origin', SITE_ORIGIN));
      assert.equal(byAdmin.status, 500);
      assert.equal(await Devices.countDocuments({ username: user.username }), 0);
      assert.deepEqual(calls.map((c) => c[0]), ['changed', 'changed', 'deleted', 'deletedForOwner']);
      assert.deepEqual(calls.map((c) => String(c[1])), [device.endpointId, device.endpointId, device.endpointId, other.endpointId].map(String));
    } finally {
      Object.assign(notify, saved);
    }
  });

  await t.test('a create undone for the device limit raises it once and tells Node-RED', async () => {
    const user = await fixtures.createUser();
    const agent = await fixtures.login(app, user);
    // Another request filled the account between the count and the insert
    const count = Devices.countDocuments;
    let calls = 0;
    Devices.countDocuments = function (filter) {
      if (filter && filter.username === user.username) return Promise.resolve(++calls === 1 ? 299 : 301);
      return count.apply(this, arguments);
    };
    const saved = Object.assign({}, notify.options);
    notify.options.debounceMs = 60000;
    notify.options.maxWaitMs = 120000;
    const n = broker.published.length;
    try {
      const res = await agent.put('/devices').set('Origin', SITE_ORIGIN).send(body('Over Limit'));
      assert.equal(res.status, 400);
    } finally {
      Devices.countDocuments = count;
    }
    try {
      assert.equal(await Devices.countDocuments({ username: user.username }), 0);
      assert.equal(await revision(user._id), 1);
      await notify.drainAsync();
    } finally {
      Object.assign(notify.options, saved);
    }
    const sent = broker.published.slice(n).filter((p) => p.topic === 'notification/' + user.username + '/system/devices');
    assert.deepEqual(sent.map((p) => JSON.parse(p.message).revision), [1]);
  });

  await t.test('a create whose count after the insert fails still raises it and tells everyone', async () => {
    const user = await fixtures.createUser();
    const agent = await fixtures.login(app, user);
    const count = Devices.countDocuments;
    let counts = 0;
    Devices.countDocuments = function (filter) {
      if (filter && filter.username === user.username && ++counts === 2) return Promise.reject(new Error('database unavailable'));
      return count.apply(this, arguments);
    };
    const calls = [];
    const changed = notify.changed;
    notify.changed = (u, ids) => calls.push(['changed', String(ids)]);
    try {
      const res = await agent.put('/devices').set('Origin', SITE_ORIGIN).send(body('Uncounted'));
      assert.equal(res.status, 500);
    } finally {
      Devices.countDocuments = count;
      notify.changed = changed;
    }
    const device = await Devices.findOne({ username: user.username }).lean();
    assert.ok(device, 'the insert was committed');
    assert.equal(await revision(user._id), 1, 'raised for the committed device');
    assert.deepEqual(calls, [['changed', String(device.endpointId)]]);
  });

  await t.test('a create undone for the device limit tells Node-RED only after the raise was tried, even when it fails', async () => {
    for (const raise of ['works', 'fails']) {
      const user = await fixtures.createUser();
      const agent = await fixtures.login(app, user);
      const count = Devices.countDocuments;
      let counts = 0;
      Devices.countDocuments = function (filter) {
        if (filter && filter.username === user.username) return Promise.resolve(++counts === 1 ? 299 : 301);
        return count.apply(this, arguments);
      };
      const order = [];
      const updateOne = Account.updateOne;
      Account.updateOne = function (filter, update) {
        if (update && update.$inc && update.$inc.devicesRevision && String(filter._id) === String(user._id)) {
          order.push('raise');
          if (raise === 'fails') return Promise.reject(new Error('database unavailable'));
        }
        return updateOne.apply(this, arguments);
      };
      const revised = notify.revised;
      notify.revised = () => order.push('revised');
      try {
        const res = await agent.put('/devices').set('Origin', SITE_ORIGIN).send(body('Over Limit ' + raise));
        assert.equal(res.status, raise === 'works' ? 400 : 500, raise);
      } finally {
        Devices.countDocuments = count;
        Account.updateOne = updateOne;
        notify.revised = revised;
      }
      assert.deepEqual(order, ['raise', 'revised'], raise);
      assert.equal(await Devices.countDocuments({ username: user.username }), 0, raise);
    }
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

  await t.test('the bulk update raises it once after its writes', async () => {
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

  await t.test('the bulk update answers 500 when the raise fails, and still tells Alexa and Google', async () => {
    const user = await fixtures.createUser();
    const device = await fixtures.createDevice(user);
    const token = await fixtures.bearerToken(user);
    const calls = [];
    const changed = notify.changed;
    notify.changed = (u, ids) => calls.push(ids);
    try {
      const res = await failingRaise(user._id, 1, () =>
        request(app).post('/api/v1/devices').set('Authorization', 'Bearer ' + token).send([{ endpointId: device.endpointId, description: 'Bulk Raise' }])
      );
      assert.equal(res.status, 500);
    } finally {
      notify.changed = changed;
    }
    assert.equal((await Devices.findById(device._id).lean()).description, 'Bulk Raise');
    assert.deepEqual(calls.map(String), [String(device.endpointId)]);
  });

  await t.test('a bulk update that meets a changed device part-way raises it once for what it wrote', async () => {
    const user = await fixtures.createUser();
    const a = await fixtures.createDevice(user);
    const b = await fixtures.createDevice(user);
    const token = await fixtures.bearerToken(user);
    // b changes after the check and before its write
    const updateOne = Devices.updateOne;
    Devices.updateOne = function (filter) {
      if (filter && String(filter._id) === String(b._id))
        return updateOne.call(this, { _id: b._id }, { $set: { description: 'Elsewhere' } }).then(() => updateOne.apply(this, arguments));
      return updateOne.apply(this, arguments);
    };
    const calls = [];
    const changed = notify.changed;
    notify.changed = (u, ids) => calls.push(ids);
    try {
      const res = await request(app)
        .post('/api/v1/devices')
        .set('Authorization', 'Bearer ' + token)
        .send([
          { endpointId: a.endpointId, description: 'First' },
          { endpointId: b.endpointId, description: 'Second' },
        ]);
      assert.equal(res.status, 409, res.text);
    } finally {
      Devices.updateOne = updateOne;
      notify.changed = changed;
    }
    assert.equal(await revision(user._id), 1);
    assert.deepEqual(calls.map(String), [String(a.endpointId)]);
  });

  await t.test('a raise that matches no account is a failure in every device route', async () => {
    const user = await fixtures.createUser();
    const agent = await fixtures.login(app, user);
    const token = await fixtures.bearerToken(user);
    // The write is committed before the raise
    const created = await unmatchedRaise(user._id, 1, () => agent.put('/devices').set('Origin', SITE_ORIGIN).send(body('Unmatched')));
    assert.equal(created.status, 500, 'create');
    assert.equal(await Devices.countDocuments({ username: user.username }), 1);
    const device = await fixtures.createDevice(user);
    const edited = await unmatchedRaise(user._id, 1, () =>
      agent
        .post('/device/' + device._id)
        .set('Origin', SITE_ORIGIN)
        .send(Object.assign(body('Unmatched Edit'), { _id: device._id, username: user.username }))
    );
    assert.equal(edited.status, 500, 'edit');
    const bulk = await unmatchedRaise(user._id, 1, () =>
      request(app).post('/api/v1/devices').set('Authorization', 'Bearer ' + token).send([{ endpointId: device.endpointId, description: 'Unmatched Bulk' }])
    );
    assert.equal(bulk.status, 500, 'bulk');
    const deleted = await unmatchedRaise(user._id, 1, () => agent.delete('/device/' + device._id).set('Origin', SITE_ORIGIN));
    assert.equal(deleted.status, 500, 'delete');
    assert.equal(await Devices.countDocuments({ _id: device._id }), 0, 'deleted');
    const another = await fixtures.createDevice(user);
    const admin = await fixtures.createUser({ superuser: true });
    const adminAgent = await fixtures.login(app, admin);
    const byAdmin = await unmatchedRaise(user._id, 1, () => adminAgent.delete('/device/' + another._id).set('Origin', SITE_ORIGIN));
    assert.equal(byAdmin.status, 500, 'administrator delete');
    assert.equal(await Devices.countDocuments({ _id: another._id }), 0, 'deleted by the administrator');
    // A device whose owner account is gone has no revision to raise: an
    // administrator can still delete it
    const orphan = await fixtures.createDevice(user);
    await Devices.updateOne({ _id: orphan._id }, { $set: { username: 'gone' + Date.now().toString(36) } });
    const orphanDeleted = await adminAgent.delete('/device/' + orphan._id).set('Origin', SITE_ORIGIN);
    assert.equal(orphanDeleted.status, 202);
    assert.equal(await Devices.countDocuments({ _id: orphan._id }), 0);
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
