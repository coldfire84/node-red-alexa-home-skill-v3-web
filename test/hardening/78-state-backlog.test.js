'use strict';
// State from Node-RED while the database is slow (services/state.js): at
// most MAX_PENDING updates wait for one device, on every path; later ones
// are merged into the last one waiting, in order, so no field is lost and
// the last value wins, and are answered at once as merged. Every report settles, a rejected one counting as failed, and each
// report has its own id, so a late answer to an older report never
// decides a newer one.
const assert = require('assert/strict');
const path = require('path');

const tick = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

module.exports = async (t, { SRC, fixtures }) => {
  const state = require(path.join(SRC, 'services', 'state'));
  const { updateDeviceState, reporters, pendingFor, MAX_PENDING } = state;
  const { Devices } = fixtures;

  await t.test('a slow database: the backlog for a device stays bounded, merged in order, every caller answered', async () => {
    const user = await fixtures.createUser();
    const device = await fixtures.createDevice(user, { state: { power: 'OFF', brightness: 0, volume: 0 } });
    const findOne = Devices.findOne;
    let reads = 0;
    Devices.findOne = function (filter) {
      if (filter && filter.endpointId === device.endpointId) reads += 1;
      const query = findOne.apply(this, arguments);
      const exec = query.exec.bind(query);
      query.then = (ok, fail) => tick(5).then(exec).then(ok, fail);
      return query;
    };
    const sent = [];
    let most = 0;
    try {
      for (let i = 0; i < 60; i++) {
        const fields = { brightness: i };
        if (i === 30) fields.volume = 7;
        if (i === 59) fields.power = 'ON';
        sent.push(updateDeviceState(user.username, device.endpointId, { state: fields }));
        most = Math.max(most, pendingFor(user.username, device.endpointId));
      }
      // Merged updates are answered before the backlog is read
      const early = await Promise.race([Promise.all(sent.slice(MAX_PENDING + 1)), tick(1).then(() => null)]);
      assert.ok(early, 'merged updates answered at once');
      for (const r of early) assert.equal(r.outcome, 'merged');
      const results = await Promise.all(sent);
      assert.equal(results.length, 60);
      for (const r of results.slice(0, MAX_PENDING + 1))
        assert.ok(['updated', 'unchanged'].includes(r.outcome), r.outcome);
    } finally {
      Devices.findOne = findOne;
    }
    assert.ok(most <= MAX_PENDING, 'at most ' + MAX_PENDING + ' waiting, saw ' + most);
    assert.equal(pendingFor(user.username, device.endpointId), 0);
    // Two reads per update applied: no more than the bound allows
    assert.ok(reads <= 2 * (MAX_PENDING + 1), 'reads: ' + reads);
    const stored = (await Devices.findOne({ _id: device._id }).lean()).state;
    assert.equal(stored.brightness, 59);
    assert.equal(stored.volume, 7, 'a field from a merged update is kept');
    assert.equal(stored.power, 'ON');
  });

  await t.test('a backlog without state objects: a state update takes the last place, the cap holds', async () => {
    const user = await fixtures.createUser();
    const device = await fixtures.createDevice(user, { state: { brightness: 0 } });
    const findOne = Devices.findOne;
    Devices.findOne = function () {
      const query = findOne.apply(this, arguments);
      const exec = query.exec.bind(query);
      query.then = (ok, fail) => tick(5).then(exec).then(ok, fail);
      return query;
    };
    const send = (payload) => updateDeviceState(user.username, device.endpointId, payload);
    const sent = [];
    let most = 0;
    try {
      sent.push(send({ state: { brightness: 1 } }));
      for (let i = 0; i < MAX_PENDING; i++) sent.push(send({}));
      for (let i = 2; i <= 6; i++) {
        sent.push(send({ state: { brightness: i } }));
        most = Math.max(most, pendingFor(user.username, device.endpointId));
      }
      const results = await Promise.all(sent);
      assert.equal(results[MAX_PENDING].outcome, 'invalid', 'the last one without state gave its place');
      assert.ok(['updated', 'merged'].includes(results[MAX_PENDING + 1].outcome));
      assert.deepEqual(
        results.slice(MAX_PENDING + 2).map((r) => r.outcome),
        ['merged', 'merged', 'merged', 'merged']
      );
    } finally {
      Devices.findOne = findOne;
    }
    assert.ok(most <= MAX_PENDING, 'at most ' + MAX_PENDING + ' waiting, saw ' + most);
    const stored = (await Devices.findOne({ _id: device._id }).lean()).state;
    assert.equal(stored.brightness, 6);
  });

  await t.test('a report that rejects is settled and counted as failed', async () => {
    const saved = Object.assign({}, reporters);
    const linked = await fixtures.createUser();
    await fixtures.Account.updateOne({ _id: linked._id }, { $set: { activeServices: ['Amazon'] } });
    const device = await fixtures.createDevice(linked, { state: { brightness: 10 } });
    const send = () => updateDeviceState(linked.username, device.endpointId, { state: { brightness: 20 } });
    try {
      reporters.alexa = async () => {
        throw new Error('gateway down');
      };
      assert.equal((await send()).outcome, 'updated');
      await tick();
      // Not treated as reported: the same state is sent again
      assert.equal((await send()).outcome, 'updated');
      await tick();
      reporters.alexa = () => {
        throw new Error('thrown at once');
      };
      assert.equal((await send()).outcome, 'updated');
      await tick();
      assert.equal((await send()).outcome, 'updated');
    } finally {
      Object.assign(reporters, saved);
    }
  });

  await t.test('a late answer to an older report does not decide a newer one', async () => {
    const saved = Object.assign({}, reporters);
    const linked = await fixtures.createUser();
    await fixtures.Account.updateOne({ _id: linked._id }, { $set: { activeServices: ['Amazon'] } });
    const device = await fixtures.createDevice(linked, { state: { brightness: 0 } });
    const send = (brightness) => updateDeviceState(linked.username, device.endpointId, { state: { brightness } });
    const answers = [];
    try {
      reporters.alexa = () =>
        new Promise((resolve) => {
          answers.push(resolve);
        });
      assert.equal((await send(1)).outcome, 'updated');
      assert.equal((await send(2)).outcome, 'updated');
      answers[1](true);
      await tick();
      assert.equal((await send(3)).outcome, 'updated');
      // The first report fails late; the third succeeds
      answers[0](false);
      await tick();
      answers[2](true);
      await tick();
      assert.equal((await send(3)).outcome, 'unchanged');
    } finally {
      Object.assign(reporters, saved);
    }
  });
};
