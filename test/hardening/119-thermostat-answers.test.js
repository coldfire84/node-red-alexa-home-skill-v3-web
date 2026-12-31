'use strict';
// Alexa answers and state for thermostats carry only what is known and
// valid: Alexa.ThermostatController says "All the properties are optional",
// its modes are AUTO, COOL, ECO, EM_HEAT, HEAT and OFF, and a mode must be
// one the device has (supportedModes). Before, a thermostat with no stored
// mode answered a temperature change with a mode that had no value, and
// Alexa said the device was not responding.
const assert = require('assert/strict');
const path = require('path');
const alexaSchema = require('../specs/alexa-schema');

const ALEXA_MODES = ['AUTO', 'COOL', 'ECO', 'EM_HEAT', 'HEAT', 'OFF'];

module.exports = async (t, { SRC, fixtures }) => {
  const alexa = require(path.join(SRC, 'services', 'func-alexa'));
  const { updateDeviceState } = require(path.join(SRC, 'services', 'state'));
  let id = 119000;
  const thermostat = (state, attributes = {}) => ({
    endpointId: String(++id),
    friendlyName: 'Hall Thermostat',
    description: 'Thermostat',
    capabilities: ['ThermostatController'],
    displayCategories: ['THERMOSTAT'],
    reportState: true,
    attributes: Object.assign(
      { temperatureScale: 'CELSIUS', thermostatModes: ['HEAT', 'OFF'] },
      attributes
    ),
    state,
  });
  const directive = (device, name, payload) => ({
    body: {
      directive: {
        header: {
          namespace: 'Alexa.ThermostatController',
          name,
          payloadVersion: '3',
          messageId: 'm-' + name,
          correlationToken: 'c',
        },
        endpoint: {
          scope: { type: 'BearerToken', token: 't' },
          endpointId: device.endpointId,
          cookie: {},
        },
        payload,
      },
    },
    user: { username: 'spec' },
  });
  const answer = async (device, name, payload) => {
    const response = await alexa.buildCommandResponseAsync(device, directive(device, name, payload));
    assert.deepEqual(alexaSchema.validate(response), [], name);
    return response;
  };
  const property = (properties, name) => properties.filter((p) => p.name === name);
  // Every property has a value; a mode is an Alexa mode the device has
  const valid = (properties, device) => {
    for (const p of properties) assert.ok(p.value !== undefined && p.value !== null, p.name + ' has a value');
    const modes = (device.attributes.thermostatModes || []).map((m) => String(m).toUpperCase());
    for (const p of property(properties, 'thermostatMode')) {
      assert.ok(ALEXA_MODES.includes(p.value), p.value);
      assert.ok(modes.includes(p.value) || p.value === 'HEAT', p.value + ' is one of the device modes');
    }
  };
  const SET = { targetSetpoint: { value: 21, scale: 'CELSIUS' } };
  const UP = { targetSetpointDelta: { value: 1, scale: 'CELSIUS' } };

  await t.test('no stored mode: the answer leaves the mode out', async () => {
    const device = thermostat({ thermostatSetPoint: 20, time: '2026-12-31T10:00:00.000Z' });
    for (const [name, payload] of [['SetTargetTemperature', SET], ['AdjustTargetTemperature', UP]]) {
      const { context } = await answer(device, name, payload);
      valid(context.properties, device);
      assert.deepEqual(property(context.properties, 'thermostatMode'), [], name);
      assert.equal(property(context.properties, 'connectivity').length, 1);
    }
    // Serialised, as the answer is sent: nothing turns into null
    const sent = JSON.parse(JSON.stringify(await answer(device, 'SetTargetTemperature', SET)));
    assert.ok(!JSON.stringify(sent).includes('null'));
  });

  await t.test('a stored mode Alexa does not know, or the device does not have, is left out', async () => {
    for (const mode of ['ON', 'COOL', 'heating', 42]) {
      const device = thermostat({ thermostatSetPoint: 20, thermostatMode: mode, time: '2026-12-31T10:00:00.000Z' });
      const { context } = await answer(device, 'SetTargetTemperature', SET);
      valid(context.properties, device);
      assert.deepEqual(property(context.properties, 'thermostatMode'), [], String(mode));
    }
  });

  await t.test('a valid stored mode in any case is sent in upper case', async () => {
    const device = thermostat({ thermostatSetPoint: 20, thermostatMode: 'heat', time: '2026-12-31T10:00:00.000Z' });
    const { context } = await answer(device, 'SetTargetTemperature', SET);
    assert.deepEqual(property(context.properties, 'thermostatMode').map((p) => p.value), ['HEAT']);
    assert.deepEqual(property(context.properties, 'targetSetpoint').map((p) => p.value), [{ value: 21, scale: 'CELSIUS' }]);
  });

  await t.test('raise the temperature: stored setpoint plus the step, never the step alone', async () => {
    const stored = thermostat({ thermostatSetPoint: 20, thermostatMode: 'HEAT', time: '2026-12-31T10:00:00.000Z' });
    let { context } = await answer(stored, 'AdjustTargetTemperature', UP);
    assert.deepEqual(property(context.properties, 'targetSetpoint').map((p) => p.value), [{ value: 21, scale: 'CELSIUS' }]);
    // A step in Fahrenheit for a Celsius thermostat, and the other way round
    ({ context } = await answer(stored, 'AdjustTargetTemperature', { targetSetpointDelta: { value: 9, scale: 'FAHRENHEIT' } }));
    assert.deepEqual(property(context.properties, 'targetSetpoint')[0].value, { value: 25, scale: 'CELSIUS' });
    const fahrenheit = thermostat({ thermostatSetPoint: 68, time: '2026-12-31T10:00:00.000Z' }, { temperatureScale: 'FAHRENHEIT' });
    ({ context } = await answer(fahrenheit, 'AdjustTargetTemperature', { targetSetpointDelta: { value: -1, scale: 'CELSIUS' } }));
    assert.deepEqual(property(context.properties, 'targetSetpoint')[0].value, { value: 66.2, scale: 'FAHRENHEIT' });
    // Nothing stored: no setpoint in the answer
    const none = thermostat({ time: '2026-12-31T10:00:00.000Z' });
    ({ context } = await answer(none, 'AdjustTargetTemperature', UP));
    assert.deepEqual(property(context.properties, 'targetSetpoint'), []);
    const empty = thermostat(undefined);
    ({ context } = await answer(empty, 'AdjustTargetTemperature', UP));
    valid(context.properties, empty);
    assert.deepEqual(context.properties.map((p) => p.name), ['connectivity']);
  });

  await t.test('set the mode: the mode asked for, the stored setpoint and connectivity', async () => {
    const device = thermostat({ thermostatSetPoint: 19, thermostatMode: 'HEAT', time: '2026-12-31T10:00:00.000Z' });
    const { context } = await answer(device, 'SetThermostatMode', { thermostatMode: { value: 'OFF' } });
    assert.deepEqual(
      context.properties.map((p) => [p.name, p.value]),
      [
        ['targetSetpoint', { value: 19, scale: 'CELSIUS' }],
        ['thermostatMode', 'OFF'],
        ['connectivity', { value: 'OK' }],
      ]
    );
  });

  await t.test('state for Alexa: setpoint and mode each when known and valid', async () => {
    const report = (state) => alexa.queryDeviceStateAsync(thermostat(Object.assign({ time: '2026-12-31T10:00:00.000Z' }, state)));
    const names = (properties) => properties.map((p) => p.name);
    assert.deepEqual(names(await report({ thermostatSetPoint: 20 })), ['targetSetpoint', 'connectivity']);
    assert.deepEqual(names(await report({ thermostatMode: 'OFF' })), ['thermostatMode', 'connectivity']);
    assert.deepEqual(names(await report({ thermostatSetPoint: 20, thermostatMode: 'ON' })), ['targetSetpoint', 'connectivity']);
    const both = await report({ thermostatSetPoint: 20, thermostatMode: 'off' });
    assert.deepEqual(both.map((p) => p.value), [{ value: 20, scale: 'CELSIUS' }, 'OFF', { value: 'OK' }]);
  });

  await t.test('a setpoint from Node-RED is stored when none was stored before', async () => {
    const user = await fixtures.createUser();
    const device = await fixtures.createDevice(user, {
      capabilities: ['ThermostatController'],
      displayCategories: ['THERMOSTAT'],
      attributes: { temperatureScale: 'CELSIUS', thermostatModes: ['HEAT'] },
      state: {},
    });
    const result = await updateDeviceState(user.username, device.endpointId, { state: { thermostatSetPoint: 21 } });
    assert.equal(result.outcome, 'updated');
    assert.equal((await fixtures.Devices.findById(device._id)).state.thermostatSetPoint, 21);
  });
};
