'use strict';
// State from Node-RED is bounded before any database read: the endpoint
// id from the topic is read as a device id first (so "007" and "7" are
// one device, in the cache of unknown devices and in the queues), the
// updates waiting are capped for each account and for the whole app, and
// an update merged into one waiting takes only the known state fields and
// stays under a size limit.
const assert = require('assert/strict');
const path = require('path');

const tick = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

module.exports = async (t, { SRC, broker, fixtures }) => {
  const state = require(path.join(SRC, 'services', 'state'));
  const { updateDeviceState, pendingFor } = state;
  const { Devices } = fixtures;

  // Each read of a device waits until release() is called
  function slowDatabase() {
    const findOne = Devices.findOne;
    let reads = 0;
    let open;
    const gate = new Promise((resolve) => (open = resolve));
    Devices.findOne = function () {
      reads += 1;
      const query = findOne.apply(this, arguments);
      const exec = query.exec.bind(query);
      query.then = (ok, fail) => gate.then(exec).then(ok, fail);
      return query;
    };
    return {
      reads: () => reads,
      release() {
        open();
        Devices.findOne = findOne;
      },
    };
  }

  await t.test('one device whatever the spelling of its id', async () => {
    const user = await fixtures.createUser();
    const device = await fixtures.createDevice(user);
    const db = slowDatabase();
    let all;
    try {
      all = [
        updateDeviceState(user.username, String(device.endpointId), { state: { power: 'ON' } }),
        updateDeviceState(user.username, '00' + device.endpointId, { state: { power: 'OFF' } }),
        updateDeviceState(user.username, device.endpointId, { state: { power: 'ON' } }),
      ];
      // One being applied, two waiting behind it in the same queue
      assert.equal(state.pendingForAccount(user.username), 3);
      assert.equal(pendingFor(user.username, '0' + device.endpointId), 2);
    } finally {
      db.release();
    }
    await Promise.all(all);
    const bad = await updateDeviceState(user.username, 'lamp', { state: { power: 'ON' } });
    assert.equal(bad.outcome, 'invalid');
  });

  await t.test('over MQTT: the id is read before the cache of unknown devices and the lookup', async () => {
    const { stateMessages } = require(path.join(SRC, 'loaders', 'mqtt'));
    const user = await fixtures.createUser();
    const findOne = Devices.findOne;
    let reads = 0;
    Devices.findOne = function (filter) {
      if (filter && filter.username === user.username) reads += 1;
      return findOne.apply(this, arguments);
    };
    try {
      broker.emit('message', 'state/' + user.username + '/000987654', Buffer.from(JSON.stringify({ payload: { state: { power: 'ON' } } })));
      for (let i = 0; i < 50 && !stateMessages.knownMissing(user.username, 987654); i++) await tick(10);
      assert.equal(stateMessages.knownMissing(user.username, 987654), true, 'cached under the device id');
      const before = reads;
      broker.emit('message', 'state/' + user.username + '/987654', Buffer.from(JSON.stringify({ payload: { state: { power: 'ON' } } })));
      broker.emit('message', 'state/' + user.username + '/not-a-device', Buffer.from(JSON.stringify({ payload: { state: { power: 'ON' } } })));
      await tick(50);
      assert.equal(reads, before, 'no lookup for a cached device or an id that is not one');
    } finally {
      Devices.findOne = findOne;
    }
  });

  await t.test('each account has a cap on updates waiting, checked before any read', async () => {
    const user = await fixtures.createUser();
    const other = await fixtures.createUser();
    const cap = state.LIMITS.perAccount;
    const db = slowDatabase();
    const sent = [];
    let early;
    try {
      for (let i = 0; i < cap + 50; i++) sent.push(updateDeviceState(user.username, 900000 + i, { state: { power: 'ON' } }));
      assert.equal(state.pendingForAccount(user.username), cap);
      early = await Promise.race([Promise.all(sent.slice(cap)), tick(5).then(() => null)]);
      // Another account is not held up by it
      sent.push(updateDeviceState(other.username, 900000, { state: { power: 'ON' } }));
      assert.equal(state.pendingForAccount(other.username), 1);
    } finally {
      db.release();
    }
    assert.ok(early, 'updates over the cap are answered at once');
    for (const r of early) assert.equal(r.outcome, 'busy');
    await Promise.all(sent);
    assert.equal(state.pendingForAccount(user.username), 0);
    assert.equal(state.pendingTotal(), 0);
  });

  await t.test('the app has a cap on updates waiting across accounts', async () => {
    const users = [await fixtures.createUser(), await fixtures.createUser()];
    const total = state.LIMITS.total;
    state.LIMITS.total = 10;
    const db = slowDatabase();
    const sent = [];
    try {
      for (let i = 0; i < 8; i++) sent.push(updateDeviceState(users[0].username, 910000 + i, { state: { power: 'ON' } }));
      for (let i = 0; i < 8; i++) sent.push(updateDeviceState(users[1].username, 910000 + i, { state: { power: 'ON' } }));
      assert.equal(state.pendingTotal(), 10);
    } finally {
      state.LIMITS.total = total;
      db.release();
    }
    const results = await Promise.all(sent);
    assert.equal(results.filter((r) => r.outcome === 'busy').length, 6);
  });

  await t.test('after a reconnect, each device with a write running still takes its latest state', async () => {
    const user = await fixtures.createUser();
    const cap = state.LIMITS.perAccount;
    const devices = await Promise.all(Array.from({ length: cap }, (_, i) => fixtures.createDevice(user, { friendlyName: 'Burst ' + i, state: { power: 'OFF' } })));
    const db = slowDatabase();
    const sent = [];
    let fresh;
    try {
      // One write running for each device: the account is at its cap
      for (const d of devices) sent.push(updateDeviceState(user.username, d.endpointId, { state: { power: 'ON', brightness: 10 } }));
      assert.equal(state.pendingForAccount(user.username), cap);
      // The fresh state for each device waits behind its running write
      fresh = devices.map((d, i) => updateDeviceState(user.username, d.endpointId, { state: { power: 'OFF', brightness: i % 100 } }));
      // A second fresh update merges into the one waiting (latest wins)
      const merged = await updateDeviceState(user.username, devices[0].endpointId, { state: { brightness: 77 } });
      assert.equal(merged.outcome, 'merged');
      for (const d of devices) assert.equal(pendingFor(user.username, d.endpointId), 1);
    } finally {
      db.release();
    }
    const results = await Promise.all(fresh);
    assert.equal(results.filter((r) => r.outcome === 'busy').length, 0);
    await Promise.all(sent);
    const stored = await Devices.find({ _id: { $in: devices.map((d) => d._id) } }).lean();
    const byId = new Map(stored.map((d) => [String(d._id), d.state]));
    devices.forEach((d, i) => {
      const s = byId.get(String(d._id));
      assert.equal(s.power, 'OFF', 'device ' + i);
      assert.equal(s.brightness, i === 0 ? 77 : i % 100, 'device ' + i);
    });
    assert.equal(state.pendingTotal(), 0);
  });

  await t.test('a merged update takes the known state fields only and stays under the size limit', async () => {
    const user = await fixtures.createUser();
    const device = await fixtures.createDevice(user, { state: { power: 'OFF' } });
    const db = slowDatabase();
    const sent = [];
    let merged;
    let tooBig;
    try {
      // One being applied and MAX_PENDING waiting: the queue is full
      for (let i = 0; i <= state.MAX_PENDING; i++) sent.push(updateDeviceState(user.username, device.endpointId, { state: { brightness: i } }));
      const junk = {};
      for (let i = 0; i < 200; i++) junk['extra' + i] = 'x'.repeat(100);
      merged = await updateDeviceState(user.username, device.endpointId, Object.assign({ other: 'y'.repeat(1000) }, { state: Object.assign({ power: 'ON' }, junk) }));
      const last = state.waitingPayloads(user.username, device.endpointId).at(-1);
      assert.deepEqual(Object.keys(last.state).sort(), ['brightness', 'power']);
      assert.equal(last.other, undefined, 'only the state is merged');
      tooBig = await updateDeviceState(user.username, device.endpointId, { state: { channel: 'z'.repeat(state.LIMITS.mergedBytes) } });
      assert.equal(state.waitingPayloads(user.username, device.endpointId).at(-1).state.channel, undefined);
    } finally {
      db.release();
    }
    assert.equal(merged.outcome, 'merged');
    assert.equal(tooBig.outcome, 'busy');
    await Promise.all(sent);
    const stored = (await Devices.findById(device._id).lean()).state;
    assert.equal(stored.power, 'ON');
    assert.equal(stored.extra0, undefined);
  });
};
