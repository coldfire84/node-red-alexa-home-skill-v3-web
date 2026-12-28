'use strict';
// State from Node-RED (state/<username>/<endpointId>, handled by
// updateDeviceState in src/services/state.js): each field's check, one row
// per value. The accepted ranges are the ones the add-in has always been
// held to; only the checks that were wrong changed (a numeric channel was
// refused, a negative colour temperature was accepted, a message without
// payload.state failed with an error instead of an alert).
const assert = require('assert/strict');
const path = require('path');

const tick = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

module.exports = async (t, { SRC, broker, fixtures }) => {
  const { updateDeviceState } = require(path.join(SRC, 'services', 'state'));
  const { Devices } = fixtures;
  const user = await fixtures.createUser();
  // A device with a stored value for every field a delta or set point needs
  const device = await fixtures.createDevice(user, {
    state: { power: 'OFF', percentage: 50, rangeValue: 1, thermostatSetPoint: 20, volume: 10 },
    attributes: { thermostatModes: ['HEAT', 'COOL'] },
  });
  const send = (payload) => updateDeviceState(user.username, device.endpointId, payload);
  // accepted: the state was taken; refused: alerts for Node-RED
  const verdict = (result) =>
    result.outcome === 'invalid' && result.alerts.length
      ? 'refused'
      : ['updated', 'unchanged'].includes(result.outcome)
        ? 'accepted'
        : 'other:' + result.outcome;

  // [field, value, expected, stored (for set fields: what is stored)]
  const rows = [
    ['brightness', 0, 'accepted'],
    ['brightness', 100, 'accepted'],
    ['brightness', -1, 'refused'],
    ['brightness', 101, 'refused'],
    ['brightness', '50', 'refused'],
    ['channel', '101', 'accepted'],
    ['channel', 7, 'accepted'],
    ['channel', true, 'refused'],
    ['channel', { n: 1 }, 'refused'],
    ['colorTemperature', 2700, 'accepted'],
    ['colorTemperature', 0, 'accepted'],
    ['colorTemperature', 10000, 'accepted'],
    ['colorTemperature', -1, 'refused'],
    ['colorTemperature', -5000, 'refused'],
    ['colorTemperature', 10001, 'refused'],
    ['colorTemperature', '2700', 'refused'],
    ['contact', 'DETECTED', 'accepted'],
    ['contact', 'NOT_DETECTED', 'accepted'],
    ['contact', 'open', 'refused'],
    ['input', 'HDMI1', 'accepted'],
    ['input', 1, 'refused'],
    ['lock', 'LOCKED', 'accepted'],
    ['lock', 'UNLOCKED', 'accepted'],
    ['lock', 'locked', 'refused'],
    ['mode', 'Wash.Cycle', 'accepted'],
    ['mode', 1, 'refused'],
    ['motion', 'DETECTED', 'accepted'],
    ['motion', 'moving', 'refused'],
    ['mute', true, 'accepted'],
    ['mute', false, 'accepted'],
    ['mute', 'true', 'refused'],
    ['percentage', 0, 'accepted'],
    ['percentage', 100, 'accepted'],
    ['percentage', 101, 'refused'],
    ['percentage', -1, 'refused'],
    ['percentageDelta', -100, 'accepted', false],
    ['percentageDelta', 100, 'accepted', false],
    ['percentageDelta', 101, 'refused'],
    ['percentageDelta', '5', 'refused'],
    ['playback', 'Play', 'accepted'],
    ['playback', 1, 'refused'],
    ['rangeValue', 3, 'accepted'],
    ['rangeValue', '3', 'refused'],
    ['rangeValueDelta', -2, 'accepted', false],
    ['rangeValueDelta', '2', 'refused'],
    ['temperature', 21.5, 'accepted'],
    ['temperature', '21.5', 'refused'],
    ['thermostatSetPoint', 22, 'accepted'],
    ['thermostatSetPoint', '22', 'refused'],
    ['targetSetpointDelta', 1, 'accepted', false],
    ['targetSetpointDelta', '1', 'refused'],
    ['thermostatMode', 'COOL', 'accepted'],
    ['thermostatMode', 1, 'refused'],
    ['volume', 20, 'accepted'],
    ['volume', '20', 'refused'],
    ['volumeDelta', -5, 'accepted', false],
    ['volumeDelta', '5', 'refused'],
    ['power', 'ON', 'accepted'],
    ['power', 'on', 'refused'],
  ];
  for (const [field, value, expected, checkStored = true] of rows) {
    await t.test(field + ' ' + JSON.stringify(value) + ': ' + expected, async () => {
      const result = await send({ state: { [field]: value } });
      assert.equal(verdict(result), expected);
      const stored = (await Devices.findById(device._id)).state;
      if (expected === 'accepted' && checkStored) assert.deepEqual(stored[field], value);
      if (expected === 'refused') {
        assert.notDeepEqual(stored[field], value, 'not stored');
        assert.match(result.alerts[0], new RegExp('^\\[' + device.friendlyName + '\\] Invalid '));
      }
    });
  }

  await t.test('colour: hue, saturation and brightness together', async () => {
    assert.equal(verdict(await send({ state: { colorHue: 120, colorSaturation: 1, colorBrightness: 0.5 } })), 'accepted');
    assert.equal((await Devices.findById(device._id)).state.colorHue, 120);
    for (const bad of [{ colorHue: 361 }, { colorSaturation: 1.1 }, { colorBrightness: -0.1 }, { colorHue: '120' }])
      assert.equal(
        verdict(await send({ state: Object.assign({ colorHue: 120, colorSaturation: 1, colorBrightness: 0.5 }, bad) })),
        'refused',
        JSON.stringify(bad)
      );
  });

  await t.test('payload.state must be an object: refused with an alert, not an error', async () => {
    for (const payload of [{}, { state: null }, { state: 'ON' }, { state: ['ON'] }, undefined]) {
      const result = await send(payload);
      assert.equal(verdict(result), 'refused', JSON.stringify(payload));
      assert.match(result.alerts[0], /payload\.state \(object\)/);
    }
  });
  await t.test('outcomes: updated, unchanged, unknownDevice, error', async () => {
    const lamp = await fixtures.createDevice(user, { state: { power: 'OFF' } });
    const to = (payload, id = lamp.endpointId) => updateDeviceState(user.username, id, payload);
    assert.deepEqual(await to({ state: { power: 'ON' } }), { outcome: 'updated' });
    assert.deepEqual(await to({ state: { power: 'ON' } }), { outcome: 'unchanged' });
    assert.deepEqual(await to({ state: { power: 'ON' } }, 999999), { outcome: 'unknownDevice' });
    const other = await fixtures.createUser();
    assert.deepEqual(await updateDeviceState(other.username, lamp.endpointId, { state: { power: 'OFF' } }), { outcome: 'unknownDevice' });
    // An id that is not a device id is not read
    assert.deepEqual(await to({ state: { power: 'ON' } }, 'not-a-number'), { outcome: 'invalid', alerts: [] });
    const findOne = fixtures.Devices.findOne;
    fixtures.Devices.findOne = () => {
      throw new Error('database unavailable');
    };
    try {
      assert.deepEqual(await to({ state: { power: 'OFF' } }), { outcome: 'error' });
    } finally {
      fixtures.Devices.findOne = findOne;
    }
  });

  await t.test('over MQTT: refused state sends its alerts to Node-RED for that device', async () => {
    const topic = 'message/' + user.username + '/' + device.endpointId;
    const before = broker.published.filter((p) => p.topic === topic).length;
    broker.emit('message', 'state/' + user.username + '/' + device.endpointId, Buffer.from(JSON.stringify({ payload: { state: { brightness: 200 } } })));
    let sent = [];
    for (let i = 0; i < 50 && sent.length <= before; i++) {
      await tick();
      sent = broker.published.filter((p) => p.topic === topic);
    }
    assert.equal(sent.length, before + 1);
    assert.match(JSON.parse(sent.at(-1).message).message, /Invalid brightness state/);
  });

  await t.test('the module runs in strict mode and leaves no globals behind', async () => {
    const source = require('fs').readFileSync(path.join(SRC, 'services', 'state.js'), 'utf8');
    assert.match(source, /^'use strict';/);
    assert.equal(typeof globalThis.sendGoogleStateUpdate, 'undefined');
  });
};
