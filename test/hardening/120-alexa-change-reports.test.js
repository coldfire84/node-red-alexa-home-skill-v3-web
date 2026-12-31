'use strict';
// Alexa change reports from state sent by Node-RED (Alexa.ChangeReport):
// "You include only property values that changed in the Payload object",
// the other properties go in context; a sensor reading is a
// PHYSICAL_INTERACTION, as in Amazon's MotionSensor, ContactSensor and
// TemperatureSensor examples. Before, every report marked every property
// as changed, with cause APP_INTERACTION.
const assert = require('assert/strict');
const path = require('path');
const alexaSchema = require('../specs/alexa-schema');

const tick = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

module.exports = async (t, { SRC, fixtures }) => {
  const alexa = require(path.join(SRC, 'services', 'func-alexa'));
  const state = require(path.join(SRC, 'services', 'state'));
  const user = await fixtures.createUser();
  await fixtures.Account.updateOne({ _id: user._id }, { $set: { activeServices: ['Amazon'] } });
  const sent = [];
  const saved = Object.assign({}, state.alexaReporting);
  state.alexaReporting.enabled = true;
  state.alexaReporting.send = async (u, report) => {
    report.event.endpoint.scope.token = 'Atza|token';
    sent.push(report);
    return { ok: true, outcome: 'accepted' };
  };
  const update = async (device, s) => {
    const result = await state.updateDeviceState(user.username, device.endpointId, { state: s });
    await tick();
    return result;
  };
  const last = () => sent[sent.length - 1];
  const names = (properties) => properties.map((p) => p.namespace + '.' + p.name).sort();
  const valid = (report) => assert.deepEqual(alexaSchema.validate(report), []);
  const device = (type, capabilities, s = {}) =>
    fixtures.createDevice(user, {
      displayCategories: [type],
      capabilities,
      reportState: true,
      attributes: { temperatureScale: 'CELSIUS' },
      state: s,
    });

  try {
    await t.test('a motion sensor: DETECTED is changed, with cause PHYSICAL_INTERACTION', async () => {
      const sensor = await device('MOTION_SENSOR', ['MotionSensor'], { motion: 'NOT_DETECTED' });
      const from = sent.length;
      await update(sensor, { motion: 'DETECTED' });
      assert.equal(sent.length, from + 1);
      const report = last();
      valid(report);
      assert.equal(report.event.payload.change.cause.type, 'PHYSICAL_INTERACTION');
      assert.deepEqual(names(report.event.payload.change.properties), ['Alexa.MotionSensor.detectionState']);
      assert.equal(report.event.payload.change.properties[0].value, 'DETECTED');
      assert.deepEqual(names(report.context.properties), ['Alexa.EndpointHealth.connectivity']);
    });

    await t.test('contact and temperature readings are PHYSICAL_INTERACTION too', async () => {
      const door = await device('CONTACT_SENSOR', ['ContactSensor'], { contact: 'NOT_DETECTED' });
      await update(door, { contact: 'DETECTED' });
      valid(last());
      assert.equal(last().event.payload.change.cause.type, 'PHYSICAL_INTERACTION');
      const thermostat = await fixtures.createDevice(user, {
        displayCategories: ['THERMOSTAT'],
        capabilities: ['ThermostatController', 'TemperatureSensor'],
        reportState: true,
        attributes: { temperatureScale: 'CELSIUS', thermostatModes: ['HEAT'] },
        state: { thermostatSetPoint: 20, thermostatMode: 'HEAT', temperature: 19 },
      });
      await update(thermostat, { temperature: 19.5 });
      valid(last());
      assert.equal(last().event.payload.change.cause.type, 'PHYSICAL_INTERACTION');
      assert.deepEqual(names(last().event.payload.change.properties), ['Alexa.TemperatureSensor.temperature']);
      assert.deepEqual(names(last().context.properties), [
        'Alexa.EndpointHealth.connectivity',
        'Alexa.ThermostatController.targetSetpoint',
        'Alexa.ThermostatController.thermostatMode',
      ]);
      // A new setpoint is not a sensor reading
      await update(thermostat, { thermostatSetPoint: 21 });
      valid(last());
      assert.equal(last().event.payload.change.cause.type, 'APP_INTERACTION');
      assert.deepEqual(names(last().event.payload.change.properties), ['Alexa.ThermostatController.targetSetpoint']);
    });

    await t.test('a light: only what changed is in change, the rest in context', async () => {
      const light = await device('LIGHT', ['PowerController', 'BrightnessController'], { power: 'OFF', brightness: 40 });
      await update(light, { power: 'ON' });
      const report = last();
      valid(report);
      assert.equal(report.event.payload.change.cause.type, 'APP_INTERACTION');
      assert.deepEqual(names(report.event.payload.change.properties), ['Alexa.PowerController.powerState']);
      assert.deepEqual(names(report.context.properties), [
        'Alexa.BrightnessController.brightness',
        'Alexa.EndpointHealth.connectivity',
      ]);
    });

    await t.test('a change Alexa is not told about sends no report', async () => {
      const tv = await device('LIGHT', ['PowerController', 'Speaker'], { power: 'ON', volume: 10 });
      const from = sent.length;
      assert.equal((await update(tv, { volume: 20 })).outcome, 'updated');
      assert.equal(sent.length, from);
    });

    await t.test('after a failed report every property is in change again', async () => {
      const light = await device('LIGHT', ['PowerController', 'BrightnessController'], { power: 'OFF', brightness: 40 });
      const send = state.alexaReporting.send;
      state.alexaReporting.send = async (u, report) => {
        sent.push(report);
        return { ok: false, outcome: 'error' };
      };
      try {
        await update(light, { power: 'ON' });
      } finally {
        state.alexaReporting.send = send;
      }
      await update(light, { power: 'ON' });
      assert.deepEqual(names(last().event.payload.change.properties), [
        'Alexa.BrightnessController.brightness',
        'Alexa.EndpointHealth.connectivity',
        'Alexa.PowerController.powerState',
      ]);
      assert.deepEqual(last().context.properties, []);
      valid(last());
    });

    await t.test('every device type with Report state on is reported: sensors on any type, switches', async () => {
      for (const [type, capabilities, before, after, property] of [
        ['OTHER', ['MotionSensor'], { motion: 'NOT_DETECTED' }, { motion: 'DETECTED' }, 'Alexa.MotionSensor.detectionState'],
        ['OTHER', ['ContactSensor'], { contact: 'NOT_DETECTED' }, { contact: 'DETECTED' }, 'Alexa.ContactSensor.detectionState'],
        ['TEMPERATURE_SENSOR', ['TemperatureSensor'], { temperature: 18 }, { temperature: 18.5 }, 'Alexa.TemperatureSensor.temperature'],
        ['SWITCH', ['PowerController'], { power: 'OFF' }, { power: 'ON' }, 'Alexa.PowerController.powerState'],
      ]) {
        const d = await device(type, capabilities, before);
        const from = sent.length;
        await update(d, after);
        assert.equal(sent.length, from + 1, type + ' ' + capabilities);
        valid(last());
        assert.deepEqual(names(last().event.payload.change.properties), [property]);
      }
      // Report state off: nothing
      const quiet = await fixtures.createDevice(user, {
        displayCategories: ['MOTION_SENSOR'],
        capabilities: ['MotionSensor'],
        reportState: false,
        state: { motion: 'NOT_DETECTED' },
      });
      const from = sent.length;
      await update(quiet, { motion: 'DETECTED' });
      assert.equal(sent.length, from);
    });

    await t.test('splitChanged: new and different values are changed; no previous means all', async () => {
      const p = (name, value) => ({ namespace: 'Alexa.X', name, value });
      assert.deepEqual(alexa.splitChanged([p('a', 1), p('b', { v: 2 })], [p('a', 1), p('b', { v: 3 })]), {
        changed: [p('b', { v: 2 })],
        unchanged: [p('a', 1)],
      });
      assert.deepEqual(alexa.splitChanged([p('a', 1)], []).changed, [p('a', 1)]);
      assert.deepEqual(alexa.splitChanged([p('a', 1)], undefined).changed, [p('a', 1)]);
    });
  } finally {
    Object.assign(state.alexaReporting, saved);
  }
};
