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
