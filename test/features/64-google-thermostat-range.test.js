'use strict';
// A thermostat's temperature range goes to Google
// (thermostatTemperatureRange: "the supported temperature range for this
// device (in degrees Celsius)"), so Google does not offer a setpoint the
// service then refuses. A Fahrenheit range is converted and rounded inwards
// to 0.1 degrees, so every setpoint Google offers converts back inside it.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');
const google = require('../specs/google-checker');

module.exports = async (t, { app, broker, fixtures, SRC }) => {
  const scale = require(path.join(SRC, 'services', 'temperature-scale'));
  const ghome = require(path.join(SRC, 'services', 'func-ghome'));
  const thermostat = (scaleName, min, max) => ({
    capabilities: ['ThermostatController'],
    displayCategories: ['THERMOSTAT'],
    attributes: { temperatureScale: scaleName, thermostatModes: ['HEAT'], temperatureRange: { temperatureMin: min, temperatureMax: max } },
  });

  await t.test('celsiusRange: Celsius as stored, Fahrenheit converted inwards', () => {
    assert.deepEqual(scale.celsiusRange(thermostat('CELSIUS', 5, 30)), { minThresholdCelsius: 5, maxThresholdCelsius: 30 });
    assert.deepEqual(scale.celsiusRange(thermostat('CELSIUS', '16', '28')), { minThresholdCelsius: 16, maxThresholdCelsius: 28 });
    assert.deepEqual(scale.celsiusRange(thermostat('FAHRENHEIT', 45, 85)), { minThresholdCelsius: 7.3, maxThresholdCelsius: 29.4 });
    assert.deepEqual(scale.celsiusRange(thermostat('FAHRENHEIT', '50', '86')), { minThresholdCelsius: 10, maxThresholdCelsius: 30 });
    assert.deepEqual(scale.celsiusRange(thermostat('FAHRENHEIT', 68, 69)), { minThresholdCelsius: 20, maxThresholdCelsius: 20.5 });
  });

  await t.test('celsiusRange: none when missing, invalid or empty after rounding', () => {
    assert.equal(scale.celsiusRange({ attributes: {} }), undefined);
    assert.equal(scale.celsiusRange(thermostat('CELSIUS', '', '30')), undefined);
    assert.equal(scale.celsiusRange(thermostat('CELSIUS', 'x', '30')), undefined);
    assert.equal(scale.celsiusRange(thermostat('CELSIUS', 30, 10)), undefined);
    assert.equal(scale.celsiusRange(thermostat('CELSIUS', 20, 20)), undefined);
    assert.equal(scale.celsiusRange(thermostat('FAHRENHEIT', 50.02, 50.08)), undefined);
    assert.equal(scale.noSetpoint(thermostat('FAHRENHEIT', 50.02, 50.08)), true);
    assert.equal(scale.noSetpoint(thermostat('FAHRENHEIT', 50, 50.1)), false);
    assert.equal(scale.noSetpoint(thermostat('CELSIUS', 20, 20)), false);
  });

  await t.test('celsiusRange: one setpoint left after rounding is advertised as min = max', async () => {
    assert.deepEqual(scale.celsiusRange(thermostat('FAHRENHEIT', 50, 50.1)), { minThresholdCelsius: 10, maxThresholdCelsius: 10 });
    const one = await ghome.buildSyncDeviceAsync(Object.assign({ endpointId: 3, friendlyName: 'O' }, thermostat('FAHRENHEIT', 50, 50.1)));
    assert.deepEqual(one.attributes.thermostatTemperatureRange, { minThresholdCelsius: 10, maxThresholdCelsius: 10 });
    const none = await ghome.buildSyncDeviceAsync(Object.assign({ endpointId: 4, friendlyName: 'N' }, thermostat('FAHRENHEIT', 50.02, 50.08)));
    assert.equal(none.attributes.thermostatTemperatureRange, undefined);
  });

  await t.test('SYNC: a thermostat with a range declares it; one without does not', async () => {
    const withRange = await ghome.buildSyncDeviceAsync(Object.assign({ endpointId: 1, friendlyName: 'T' }, thermostat('FAHRENHEIT', 45, 85)));
    assert.deepEqual(withRange.attributes.thermostatTemperatureRange, { minThresholdCelsius: 7.3, maxThresholdCelsius: 29.4 });
    assert.deepEqual(google.checkSyncDevice(withRange), []);
    const none = await ghome.buildSyncDeviceAsync(Object.assign({ endpointId: 2, friendlyName: 'U' }, thermostat('CELSIUS', 20, 20)));
    assert.equal(none.attributes.thermostatTemperatureRange, undefined);
  });

  const user = await fixtures.createUser({ activeServices: ['Google'] });
  const token = await fixtures.bearerToken(user);
  const action = (body) => request(app).post('/api/ghome/action').set('Authorization', 'Bearer ' + token).send(body);
  const setpoint = async (device, celsius) => {
    const from = broker.published.length;
    const topic = 'command/' + user.username + '/' + device.endpointId;
    const pending = action({
      requestId: 'exec-range',
      inputs: [{ intent: 'action.devices.EXECUTE', payload: { commands: [{ devices: [{ id: String(device.endpointId) }], execution: [{ command: 'action.devices.commands.ThermostatTemperatureSetpoint', params: { thermostatTemperatureSetpoint: celsius } }] }] } }],
    }).then((r) => r);
    let published;
    for (let i = 0; i < 25 && !published; i++) {
      published = broker.published.slice(from).find((p) => p.topic === topic);
      if (!published) await new Promise((r) => setTimeout(r, 20));
    }
    if (published) {
      const message = JSON.parse(published.message);
      broker.emit('message', 'response/' + user.username + '/' + device.endpointId, Buffer.from(JSON.stringify({ messageId: message.requestId, success: true })));
    }
    const res = await pending;
    return { result: res.body.payload.commands[0], sent: published && JSON.parse(published.message).execution.execution[0].params.thermostatTemperatureSetpoint };
  };

  for (const [scaleName, min, max] of [['FAHRENHEIT', 45, 85], ['FAHRENHEIT', 50, 86], ['CELSIUS', 10, 30], ['FAHRENHEIT', 68, 69]]) {
    await t.test('EXECUTE: the limits Google is given are accepted, 0.1 outside refused (' + min + ' to ' + max + ' ' + scaleName + ')', async () => {
      const d = thermostat(scaleName, min, max);
      const device = await fixtures.createDevice(user, Object.assign({ friendlyName: 'Range ' + scaleName + min, reportState: true, state: { thermostatMode: 'HEAT', thermostatSetPoint: min, time: new Date().toISOString() } }, d));
      const range = scale.celsiusRange(d);
      for (const limit of [range.minThresholdCelsius, range.maxThresholdCelsius]) {
        const { result, sent } = await setpoint(device, limit);
        assert.equal(result.status, 'SUCCESS', 'limit ' + limit);
        assert.ok(sent >= min && sent <= max, 'sent within the range: ' + sent);
      }
      for (const outside of [Math.round((range.minThresholdCelsius - 0.1) * 10) / 10, Math.round((range.maxThresholdCelsius + 0.1) * 10) / 10]) {
        const { result, sent } = await setpoint(device, outside);
        assert.equal(result.errorCode, 'valueOutOfRange', 'outside ' + outside);
        assert.equal(sent, undefined);
      }
    });
  }

  await t.test('EXECUTE: a range with one setpoint in Celsius takes only it; one with none takes nothing', async () => {
    const one = await fixtures.createDevice(user, Object.assign({ friendlyName: 'Range one', reportState: true, state: { thermostatMode: 'HEAT', thermostatSetPoint: 50, time: new Date().toISOString() } }, thermostat('FAHRENHEIT', 50, 50.1)));
    assert.deepEqual(scale.celsiusRange(one), { minThresholdCelsius: 10, maxThresholdCelsius: 10 });
    const exact = await setpoint(one, 10);
    assert.equal(exact.result.status, 'SUCCESS');
    assert.equal(exact.sent, 50);
    for (const outside of [9.9, 10.1]) {
      const r = await setpoint(one, outside);
      assert.equal(r.result.errorCode, 'valueOutOfRange', 'outside ' + outside);
      assert.equal(r.sent, undefined);
    }
    const none = await fixtures.createDevice(user, Object.assign({ friendlyName: 'Range none', reportState: true, state: { thermostatMode: 'HEAT', thermostatSetPoint: 50.05, time: new Date().toISOString() } }, thermostat('FAHRENHEIT', 50.02, 50.08)));
    assert.equal(scale.celsiusRange(none), undefined);
    for (const celsius of [9.9, 10, 10.1]) {
      const r = await setpoint(none, celsius);
      assert.equal(r.result.errorCode, 'valueOutOfRange', 'no setpoint: ' + celsius);
      assert.equal(r.sent, undefined);
    }
  });
};
