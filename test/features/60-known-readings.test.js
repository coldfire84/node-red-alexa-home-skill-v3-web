'use strict';
// Known readings (src/services/readings.js): a temperature or motion value
// counts as a reading only once a flow has reported one. The service then
// stores its time (temperatureTime, motionTime), as it does humidityTime.
// The starting values a new sensor gets (default-state.js) are not
// readings.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { fixtures, SRC }) => {
  const readings = require(path.join(SRC, 'services', 'readings'));
  const defaults = require(path.join(SRC, 'services', 'default-state'));
  const state = require(path.join(SRC, 'services', 'state'));
  const { bridgeDetails } = require(path.join(SRC, 'services', 'bridge-details'));
  const { Devices } = fixtures;
  const stored = (device) => Devices.findById(device._id).lean();
  const report = (user, device, values) => state.updateDeviceState(user.username, device.endpointId, { state: values });

  // Reports are recorded, not sent
  const sent = { google: [], alexa: [] };
  const savedReporting = Object.assign({}, state.alexaReporting);
  const savedGoogle = state.reporters.google;
  state.alexaReporting.enabled = true;
  state.alexaReporting.send = async (u, changeReport) => {
    sent.alexa.push(changeReport);
    return true;
  };
  state.reporters.google = async (u, d) => {
    sent.google.push(d.endpointId);
    return true;
  };
  const user = await fixtures.createUser({ activeServices: ['Amazon', 'Google'] });
  const newSensor = (name, capabilities, categories, attributes = { temperatureScale: 'CELSIUS' }) =>
    fixtures.createDevice(user, {
      friendlyName: name,
      capabilities,
      displayCategories: categories,
      reportState: true,
      attributes,
      state: defaults.createState({ capabilities, attributes }, '2027-01-01T09:00:00.000Z'),
    });

  try {
    await t.test('a new sensor starts from 22 degrees, which is not a reading', async () => {
      const sensor = await newSensor('Lounge Sensor', ['TemperatureSensor'], ['TEMPERATURE_SENSOR']);
      const s = await stored(sensor);
      assert.equal(s.state.temperature, 22);
      assert.equal(s.state.temperatureTime, undefined);
      assert.equal(readings.isKnown(s, 'temperature'), false);
    });

    await t.test('the first report stores the time, even when it equals the default', async () => {
      const sensor = await newSensor('Hall Sensor', ['TemperatureSensor'], ['TEMPERATURE_SENSOR']);
      sent.google.length = 0;
      const first = await report(user, sensor, { temperature: 22 });
      assert.equal(first.outcome, 'updated');
      const s1 = await stored(sensor);
      assert.ok(s1.state.temperatureTime, 'time stored');
      assert.equal(readings.isKnown(s1, 'temperature'), true);
      await new Promise((r) => setTimeout(r, 20));
      assert.ok(sent.google.includes(sensor.endpointId), 'Google is told');

      const again = await report(user, sensor, { temperature: 22 });
      assert.equal(again.outcome, 'unchanged');
      assert.equal((await stored(sensor)).state.temperatureTime, s1.state.temperatureTime);

      await new Promise((r) => setTimeout(r, 5));
      assert.equal((await report(user, sensor, { temperature: 23 })).outcome, 'updated');
      const s3 = await stored(sensor);
      assert.notEqual(s3.state.temperatureTime, s1.state.temperatureTime);
    });

    await t.test('an invalid reading stores no time and gives an alert', async () => {
      const sensor = await newSensor('Attic Sensor', ['TemperatureSensor'], ['TEMPERATURE_SENSOR']);
      const outcome = await report(user, sensor, { temperature: 'hot' });
      assert.equal(outcome.outcome, 'invalid');
      assert.equal(outcome.alerts.length, 1);
      assert.equal((await stored(sensor)).state.temperatureTime, undefined);
    });

    await t.test('motion works the same way', async () => {
      const sensor = await newSensor('Porch Motion', ['MotionSensor'], ['MOTION_SENSOR'], {});
      const s0 = await stored(sensor);
      assert.equal(s0.state.motion, 'NOT_DETECTED');
      assert.equal(readings.isKnown(s0, 'motion'), false);
      assert.equal((await report(user, sensor, { motion: 'NOT_DETECTED' })).outcome, 'updated');
      const s1 = await stored(sensor);
      assert.ok(s1.state.motionTime);
      assert.equal(readings.isKnown(s1, 'motion'), true);
      await new Promise((r) => setTimeout(r, 5));
      assert.equal((await report(user, sensor, { motion: 'DETECTED' })).outcome, 'updated');
      assert.notEqual((await stored(sensor)).state.motionTime, s1.state.motionTime);
      const bad = await report(user, sensor, { motion: 'MAYBE' });
      assert.equal(bad.outcome, 'invalid');
    });

    await t.test('a scale change removes the temperature and its time', async () => {
      const sensor = await newSensor('Garage Sensor', ['TemperatureSensor'], ['TEMPERATURE_SENSOR']);
      await report(user, sensor, { temperature: 18 });
      const before = await stored(sensor);
      assert.ok(before.state.temperatureTime);
      const next = { capabilities: ['TemperatureSensor'], attributes: { temperatureScale: 'FAHRENHEIT' } };
      await Devices.updateOne({ _id: sensor._id }, defaults.editStages(before, next, new Date().toISOString()), { updatePipeline: true });
      await Devices.updateOne({ _id: sensor._id }, { $set: { attributes: next.attributes } });
      const after = await stored(sensor);
      assert.equal(after.state.temperatureTime, undefined);
      assert.equal(readings.isKnown(after, 'temperature'), false);
    });

    await t.test('unticking Temperature sensor on a thermostat removes the time and keeps the temperature', async () => {
      const capabilities = ['ThermostatController', 'TemperatureSensor'];
      const attributes = { temperatureScale: 'CELSIUS', thermostatModes: ['HEAT'] };
      const thermostat = await newSensor('Lounge Thermostat', capabilities, ['THERMOSTAT'], attributes);
      await report(user, thermostat, { temperature: 19.5 });
      const before = await stored(thermostat);
      assert.ok(before.state.temperatureTime);
      const next = { capabilities: ['ThermostatController'], attributes };
      await Devices.updateOne({ _id: thermostat._id }, defaults.editStages(before, next, new Date().toISOString()), { updatePipeline: true });
      await Devices.updateOne({ _id: thermostat._id }, { $set: { capabilities: next.capabilities } });
      const after = await stored(thermostat);
      assert.equal(after.state.temperature, 19.5);
      assert.equal(after.state.temperatureTime, undefined);
      assert.equal(readings.isKnown(after, 'temperature'), true, 'no default without the interface');
    });

    await t.test('a thermostat without Temperature sensor stores no time', async () => {
      const attributes = { temperatureScale: 'CELSIUS', thermostatModes: ['HEAT'] };
      const thermostat = await newSensor('Study Thermostat', ['ThermostatController'], ['THERMOSTAT'], attributes);
      assert.equal((await report(user, thermostat, { temperature: 20 })).outcome, 'updated');
      assert.equal((await stored(thermostat)).state.temperatureTime, undefined);
    });

    await t.test('the bridge device list never carries the time fields', async () => {
      const sensor = await newSensor('Cellar Sensor', ['TemperatureSensor', 'MotionSensor'], ['TEMPERATURE_SENSOR']);
      await report(user, sensor, { temperature: 12, motion: 'DETECTED' });
      const details = bridgeDetails(await stored(sensor));
      assert.equal(details.temperatureScale, 'CELSIUS');
      assert.doesNotMatch(JSON.stringify(details), /temperatureTime|motionTime/);
    });

    await t.test('a report that only adds the time sends Alexa nothing', async () => {
      const sensor = await newSensor('Landing Sensor', ['TemperatureSensor'], ['TEMPERATURE_SENSOR']);
      // Alexa already has 22 (the starting value, from discovery)
      await state.reportable.alexa(await stored(sensor));
      sent.alexa.length = 0;
      assert.equal((await report(user, sensor, { temperature: 22 })).outcome, 'updated');
      await new Promise((r) => setTimeout(r, 50));
      const changed = sent.alexa.filter((r) => r.event.endpoint.endpointId === String(sensor.endpointId));
      assert.equal(changed.length, 0);
    });
  } finally {
    Object.assign(state.alexaReporting, savedReporting);
    state.reporters.google = savedGoogle;
  }
};
