'use strict';
const testFlags = require('../flags');
// Last commands (services/recent-commands.js): the last 20 per account,
// at most the configured number of accounts (least recently used dropped
// first), dropped after 24 hours with no command by the sweep and ignored
// at read before it, empty after a restart, nothing without
// RECORD_TRAFFIC=1; through the app the ring gets the command, its result
// and time; the export names devices within the account only ("Deleted
// device" otherwise); deletion drops the ring.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const HOUR = 60 * 60 * 1000;

module.exports = async (t, { app, broker, fixtures, SRC }) => {
  const recent = require(path.join(SRC, 'services', 'recent-commands'));
  const { createRecentCommands } = recent;

  function ring(options = {}) {
    const clock = { now: 1e12 };
    const r = createRecentCommands(Object.assign({ enabled: () => true, now: () => clock.now }, options));
    return { r, clock };
  }
  const cmd = (i) => ({ platform: 'alexa', endpointId: String(i), name: 'PowerController.TurnOn', outcome: 'success' });

  await t.test('at most 20 per account, newest first', () => {
    const { r, clock } = ring();
    for (let i = 0; i < 25; i += 1) {
      clock.now += 1000;
      r.add('a', cmd(i));
    }
    const list = r.read('a');
    assert.equal(list.length, 20);
    assert.equal(list[0].endpointId, '24');
    assert.equal(list[19].endpointId, '5');
    assert.deepEqual(Object.keys(list[0]).sort(), ['at', 'endpointId', 'ms', 'name', 'outcome', 'platform']);
  });

  await t.test('at most maxAccounts accounts, the least recently used dropped first', () => {
    const { r } = ring({ maxAccounts: 3 });
    r.add('a', cmd(1));
    r.add('b', cmd(2));
    r.add('c', cmd(3));
    r.add('a', cmd(4)); // a is now the most recent
    r.add('d', cmd(5));
    assert.equal(r.size(), 3);
    assert.deepEqual(r.read('b'), [], 'b was the least recently used');
    assert.equal(r.read('a').length, 2);
    assert.equal(recent.MAX_ACCOUNTS, 5000);
    assert.equal(recent.PER_ACCOUNT, 20);
    // The whole store stays within its bound
    const big = ring();
    for (let i = 0; i < 6000; i += 1) for (let j = 0; j < 21; j += 1) big.r.add('acct' + i, cmd(j));
    assert.equal(big.r.size(), 5000);
    assert.equal(big.r.entries(), 5000 * 20);
  });

  await t.test('after 24 hours with no command: ignored at read, removed by the sweep', () => {
    const { r, clock } = ring();
    r.add('a', cmd(1));
    r.add('b', cmd(2));
    clock.now += 23 * HOUR;
    r.add('b', cmd(3));
    clock.now += 2 * HOUR;
    assert.deepEqual(r.read('a'), [], 'past its expiry before the sweep');
    assert.equal(r.read('b').length, 2, 'b had a command an hour ago... 2 hours ago');
    r.add('c', cmd(4));
    clock.now += 25 * HOUR;
    r.sweep();
    assert.equal(r.size(), 0);
    // A command after the expiry, before the sweep, starts a new ring
    clock.now += 0;
    r.add('a', cmd(9));
    assert.deepEqual(r.read('a').map((e) => e.endpointId), ['9']);
    // The sweep timer starts once and stops
    r.start();
    r.start();
    r.stop();
  });

  await t.test('after forget, a command still under way is not recorded for an hour', () => {
    const { r, clock } = ring();
    r.add('a', cmd(1));
    r.forget('a');
    assert.equal(r.add('a', cmd(2)), null);
    clock.now += 61 * 60 * 1000;
    assert.ok(r.add('a', cmd(3)));
  });

  await t.test('nothing until the flag notice-recording is on, and empty after a restart', () => {
    assert.equal(recent.enabledFromEnv(), false);
    try {
      testFlags.set('notice-recording', 'on');
      assert.equal(recent.enabledFromEnv(), true);
    } finally {
      testFlags.reset();
    }
    const off = createRecentCommands({ enabled: () => false });
    assert.equal(off.add('a', cmd(1)), null);
    assert.equal(off.size(), 0);
    const { r } = ring();
    r.add('a', cmd(1));
    const restarted = createRecentCommands({ enabled: () => true });
    assert.deepEqual(restarted.read('a'), []);
    assert.equal(r.add(null, cmd(1)), null);
  });

  // Through the app -----------------------------------------------------
  const saved = recent.settings.enabled;
  recent.settings.enabled = () => true;
  try {
    const send = (topic, payload) => broker.emit('message', topic, Buffer.from(JSON.stringify(payload)), { retain: false });
    const user = await fixtures.createUser();
    const lamp = await fixtures.createDevice(user, { friendlyName: 'Hall Lamp' });
    const plug = await fixtures.createDevice(user, { friendlyName: 'Desk Plug' });
    const other = await fixtures.createUser();
    const theirs = await fixtures.createDevice(other, { friendlyName: 'Their Lamp' });
    const token = await fixtures.bearerToken(user);
    const published = (d) => broker.published.filter((p) => p.topic === 'command/' + user.username + '/' + d.endpointId);

    await t.test('through the app: the command, the platform, its result and its time', async () => {
      const before = published(lamp).length;
      const pending = request(app)
        .post('/api/v1/command2')
        .set('Authorization', 'Bearer ' + token)
        .send({ directive: { header: { namespace: 'Alexa.PowerController', name: 'TurnOn', payloadVersion: '3', messageId: 'recent-1', correlationToken: 'c' }, endpoint: { scope: { type: 'BearerToken', token }, endpointId: String(lamp.endpointId), cookie: {} }, payload: {} } })
        .then((r) => r);
      while (published(lamp).length === before) await tick();
      send('response/' + user.username + '/' + lamp.endpointId, { messageId: 'recent-1', success: true });
      assert.equal((await pending).status, 200);
      await tick(20);
      const [entry] = recent.read(user._id);
      assert.equal(entry.platform, 'alexa');
      assert.equal(entry.endpointId, String(lamp.endpointId));
      assert.equal(entry.name, 'PowerController.TurnOn');
      assert.equal(entry.outcome, 'success');
      assert.equal(typeof entry.ms, 'number');
    });

    await t.test('the export names devices within the account only; deletion drops the ring', async () => {
      // A device deleted since, and a device id of another account
      recent.add(user._id, { platform: 'google', endpointId: String(plug.endpointId), name: 'OnOff', outcome: 'timeout' });
      recent.add(user._id, { platform: 'google', endpointId: String(theirs.endpointId), name: 'OnOff', outcome: 'failed' });
      const Devices = require(path.join(SRC, 'models', 'devices'));
      await Devices.deleteOne({ _id: plug._id });
      const { exportAccountAsync } = require(path.join(SRC, 'services', 'account-export'));
      const data = await exportAccountAsync({ id: String(user._id) });
      assert.deepEqual(
        data.recentCommands.map((e) => [e.device, e.from, e.result]),
        [
          ['Deleted device', 'Google', 'failed'],
          ['Deleted device', 'Google', 'timeout'],
          ['Hall Lamp', 'Alexa', 'success'],
        ]
      );
      assert.ok(!JSON.stringify(data.recentCommands).includes('Their Lamp'));
      assert.equal(typeof data.about.recentCommands, 'string');
      const { deleteAccountAsync } = require(path.join(SRC, 'services', 'account-deletion'));
      assert.equal(await deleteAccountAsync(user, { reason: 'self' }), true);
      assert.deepEqual(recent.read(user._id), []);
    });
  } finally {
    recent.settings.enabled = saved;
  }
};
