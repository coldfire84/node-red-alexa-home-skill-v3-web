'use strict';
// State from Node-RED that changes nothing is a no-op for every field:
// nothing stored, nothing reported to Alexa or Google (outcome
// 'unchanged'). Before, only power and temperature were compared, and a
// message whose power matched was dropped whole, losing any other field
// it changed.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { SRC, fixtures }) => {
  const { updateDeviceState } = require(path.join(SRC, 'services', 'state'));
  const { Devices } = fixtures;
  const user = await fixtures.createUser();

  // One state per field the add-in sends
  const states = [
    { brightness: 40 },
    { channel: '101' },
    { colorHue: 120, colorSaturation: 0.5, colorBrightness: 0.8 },
    { colorTemperature: 2700 },
    { contact: 'DETECTED' },
    { input: 'HDMI1' },
    { lock: 'LOCKED' },
    { mode: 'Wash.Cycle' },
    { motion: 'DETECTED' },
    { mute: true },
    { percentage: 30 },
    { playback: 'Play' },
    { power: 'ON' },
    { rangeValue: 3 },
    { thermostatSetPoint: 21, thermostatMode: 'HEAT' },
    { temperature: 19.5 },
    { volume: 12 },
  ];

  await t.test('the same state twice: stored once, then unchanged, for every field', async () => {
    for (const state of states) {
      const device = await fixtures.createDevice(user, { attributes: { thermostatModes: ['HEAT', 'COOL'] } });
      const send = () => updateDeviceState(user.username, device.endpointId, { state });
      const first = await send();
      assert.equal(first.outcome, 'updated', JSON.stringify(state));
      const stored = (await Devices.findOne({ _id: device._id }).lean()).state;
      const second = await send();
      assert.equal(second.outcome, 'unchanged', JSON.stringify(state));
      // Not even the time is written again
      assert.deepEqual((await Devices.findOne({ _id: device._id }).lean()).state, stored);
    }
  });

  await t.test('a message that changes one field among unchanged ones is stored', async () => {
    const device = await fixtures.createDevice(user, { state: { power: 'ON', brightness: 10 } });
    const result = await updateDeviceState(user.username, device.endpointId, { state: { power: 'ON', brightness: 60 } });
    assert.equal(result.outcome, 'updated');
    const stored = (await Devices.findOne({ _id: device._id }).lean()).state;
    assert.equal(stored.brightness, 60);
    assert.equal(stored.power, 'ON');
    const off = await updateDeviceState(user.username, device.endpointId, { state: { power: 'OFF' } });
    assert.equal(off.outcome, 'updated');
  });

  await t.test('updates for one device are handled in the order received', async () => {
    const device = await fixtures.createDevice(user, { state: { brightness: 10 } });
    const send = (brightness) => updateDeviceState(user.username, device.endpointId, { state: { brightness } });
    // Not awaited one by one: each must see the one before it saved
    const results = await Promise.all([send(60), send(10)]);
    assert.deepEqual(results.map((r) => r.outcome), ['updated', 'updated']);
    assert.equal((await Devices.findOne({ _id: device._id }).lean()).state.brightness, 10);
  });

  await t.test('after a failed report the same state is stored and reported again', async () => {
    const { reporters } = require(path.join(SRC, 'services', 'state'));
    const saved = Object.assign({}, reporters);
    const linked = await fixtures.createUser();
    await fixtures.Account.updateOne({ _id: linked._id }, { $set: { activeServices: ['Amazon'] } });
    const device = await fixtures.createDevice(linked, { state: { brightness: 10 } });
    const send = () => updateDeviceState(linked.username, device.endpointId, { state: { brightness: 20 } });
    const tick = () => new Promise((resolve) => setTimeout(resolve, 20));
    let calls = 0;
    try {
      reporters.alexa = async () => {
        calls += 1;
        return false;
      };
      assert.equal((await send()).outcome, 'updated');
      await tick();
      // The report failed: not treated as unchanged
      assert.equal((await send()).outcome, 'updated');
      await tick();
      reporters.alexa = async () => {
        calls += 1;
        return true;
      };
      assert.equal((await send()).outcome, 'updated');
      await tick();
      // Reported now: the same state again is unchanged
      assert.equal((await send()).outcome, 'unchanged');
      assert.equal(calls, 3);
    } finally {
      Object.assign(reporters, saved);
    }
  });

  await t.test('values keep their type; numbers must be finite; partial colour changes and deltas', async () => {
    // A number where a numeric string was stored is a change
    const legacy = await fixtures.createDevice(user, { state: { channel: '7' } });
    assert.equal((await updateDeviceState(user.username, legacy.endpointId, { state: { channel: 7 } })).outcome, 'updated');
    assert.equal((await updateDeviceState(user.username, legacy.endpointId, { state: { channel: 7 } })).outcome, 'unchanged');
    // Infinity (1e999 in JSON) is refused, never stored as null
    const hot = await fixtures.createDevice(user, { state: { temperature: null } });
    const r = await updateDeviceState(user.username, hot.endpointId, JSON.parse('{"state":{"temperature":1e999}}'));
    assert.equal(r.outcome, 'invalid');
    assert.match(r.alerts[0], /numbers must be finite/);
    // One colour part changed
    const lamp = await fixtures.createDevice(user, { state: { colorHue: 120, colorSaturation: 0.5, colorBrightness: 0.8 } });
    assert.equal((await updateDeviceState(user.username, lamp.endpointId, { state: { colorHue: 121, colorSaturation: 0.5, colorBrightness: 0.8 } })).outcome, 'updated');
    assert.equal((await Devices.findOne({ _id: lamp._id }).lean()).state.colorHue, 121);
    // A delta with no stored value to add to changes nothing
    const speaker = await fixtures.createDevice(user, { state: {} });
    assert.equal((await updateDeviceState(user.username, speaker.endpointId, { state: { volumeDelta: 5 } })).outcome, 'unchanged');
    assert.equal(((await Devices.findOne({ _id: speaker._id }).lean()).state || {}).volume, undefined);
  });

  await t.test('deltas that change nothing, and an empty state, are unchanged', async () => {
    const device = await fixtures.createDevice(user, { state: { volume: 10, percentage: 50, rangeValue: 2 } });
    for (const state of [{ volumeDelta: 0 }, { percentageDelta: 0 }, { rangeValueDelta: 0 }, {}]) {
      const r = await updateDeviceState(user.username, device.endpointId, { state });
      assert.equal(r.outcome, 'unchanged', JSON.stringify(state));
    }
    const r = await updateDeviceState(user.username, device.endpointId, { state: { volumeDelta: 2 } });
    assert.equal(r.outcome, 'updated');
    assert.equal((await Devices.findOne({ _id: device._id }).lean()).state.volume, 12);
  });
};
