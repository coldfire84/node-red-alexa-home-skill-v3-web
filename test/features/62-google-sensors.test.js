'use strict';
// Temperature, humidity and motion sensors in Google Home
// (docs/decisions/0009-google-sensors-and-known-readings.md). Google's
// sensor guide: "Sensors that report data covered by another trait should
// use that trait with the queryOnly* attribute for that trait set to true".
// A reading goes to Google only once a flow has reported it; until every
// trait has one, QUERY answers deviceNotReady. Temperature and motion
// sensors are behind the google-sensors flag (off, test, all); test shows
// them only to the accounts named in GOOGLE_SENSORS_TEST_ACCOUNTS.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');
const google = require('../specs/google-checker');
const testFlags = require('../flags');
const matrix = require('../specs/device-matrix');

const TEMPERATURE_SETTING = 'action.devices.traits.TemperatureSetting';
const HUMIDITY_SETTING = 'action.devices.traits.HumiditySetting';
const OCCUPANCY_SENSING = 'action.devices.traits.OccupancySensing';

module.exports = async (t, { app, broker, fixtures, SRC }) => {
  const ghome = require(path.join(SRC, 'services', 'func-ghome'));
  const sensors = require(path.join(SRC, 'services', 'google-sensors'));
  const humidity = require(path.join(SRC, 'services', 'humidity'));
  const state = require(path.join(SRC, 'services', 'state'));
  const defaults = require(path.join(SRC, 'services', 'default-state'));
  const { Devices } = fixtures;
  const stored = (device) => Devices.findById(device._id).lean();

  const user = await fixtures.createUser({ activeServices: ['Google'] });
  const token = await fixtures.bearerToken(user);
  const action = (body, bearer = token) => request(app).post('/api/ghome/action').set('Authorization', 'Bearer ' + bearer).send(body);
  const sync = async (bearer) => {
    const res = await action({ requestId: 'sync-sensors', inputs: [{ intent: 'action.devices.SYNC' }] }, bearer);
    assert.equal(res.status, 200);
    return Object.fromEntries(res.body.payload.devices.map((d) => [d.id, d]));
  };
  const query = async (devices) => {
    const res = await action({ requestId: 'query-sensors', inputs: [{ intent: 'action.devices.QUERY', payload: { devices: devices.map((d) => ({ id: String(d.endpointId) })) } }] });
    assert.equal(res.status, 200);
    return res.body.payload.devices;
  };
  const report = (device, values) => state.updateDeviceState(user.username, device.endpointId, { state: values });
  const create = (owner, name, capabilities, categories, attributes = { temperatureScale: 'CELSIUS' }) =>
    fixtures.createDevice(owner, {
      friendlyName: name,
      capabilities,
      displayCategories: categories,
      reportState: true,
      attributes: Object.assign({ roomHint: 'Lounge' }, attributes),
      state: defaults.createState({ capabilities, attributes }, '2027-01-01T09:00:00.000Z'),
    });

  // Reports are recorded, not sent
  const savedGoogle = state.reporters.google;
  state.reporters.google = async () => true;

  const celsius = await create(user, 'Lounge Sensor', ['TemperatureSensor'], ['TEMPERATURE_SENSOR']);
  const fahrenheit = await create(user, 'Porch Sensor', ['TemperatureSensor', 'HumiditySensor'], ['TEMPERATURE_SENSOR'], { temperatureScale: 'FAHRENHEIT' });
  const motion = await create(user, 'Hall Motion', ['MotionSensor'], ['MOTION_SENSOR'], {});
  const contact = await create(user, 'Back Door', ['ContactSensor'], ['CONTACT_SENSOR'], {});
  const other = await create(user, 'Odd Sensor', ['TemperatureSensor'], ['OTHER']);
  const thermostat = await fixtures.createDevice(user, {
    friendlyName: 'Lounge Thermostat',
    capabilities: ['ThermostatController', 'TemperatureSensor'],
    displayCategories: ['THERMOSTAT'],
    reportState: true,
    attributes: { temperatureScale: 'CELSIUS', thermostatModes: ['HEAT', 'OFF'] },
    state: { thermostatMode: 'HEAT', thermostatSetPoint: 21, temperature: 19, time: '2027-01-01T09:00:00.000Z' },
  });

  try {
    await t.test('the flag off leaves temperature and motion sensors out; contact sensors stay', async () => {
      const devices = await sync();
      assert.equal(devices[String(celsius.endpointId)], undefined);
      assert.equal(devices[String(motion.endpointId)], undefined);
      assert.ok(devices[String(contact.endpointId)]);
      assert.equal(await state.reportable.google(await stored(celsius), await ghome.offersAsync(user, [celsius])), undefined);
    });

    await t.test('the flag on test shows them to the named accounts only', async () => {
      testFlags.set('google-sensors', 'test');
      const tester = await fixtures.createUser({ activeServices: ['Google'] });
      const testerSensor = await create(tester, 'Office Sensor', ['TemperatureSensor'], ['TEMPERATURE_SENSOR']);
      process.env.GOOGLE_SENSORS_TEST_ACCOUNTS = 'someone-else, ' + tester.username.toUpperCase();
      try {
        const testerDevices = await sync(await fixtures.bearerToken(tester));
        assert.ok(testerDevices[String(testerSensor.endpointId)], 'a named account gets it');
        const devices = await sync();
        assert.equal(devices[String(celsius.endpointId)], undefined, 'others do not');
      } finally {
        delete process.env.GOOGLE_SENSORS_TEST_ACCOUNTS;
      }
      assert.equal((await sync(await fixtures.bearerToken(tester)))[String(testerSensor.endpointId)], undefined, 'none named: none');
    });

    testFlags.set('google-sensors', 'all');
    let synced = {};

    await t.test('SYNC: a temperature sensor is a query-only TemperatureSetting with no modes', async () => {
      synced = await sync();
      assert.deepEqual(synced[String(celsius.endpointId)], {
        id: String(celsius.endpointId),
        type: 'action.devices.types.SENSOR',
        traits: [TEMPERATURE_SETTING],
        name: { name: 'Lounge Sensor' },
        willReportState: true,
        attributes: { queryOnlyTemperatureSetting: true, thermostatTemperatureUnit: 'C' },
        deviceInfo: { manufacturer: 'Node-RED', model: 'Node-RED', hwVersion: '0.1', swVersion: '0.1' },
        roomHint: 'Lounge',
      });
      const f = synced[String(fahrenheit.endpointId)];
      assert.deepEqual(f.traits, [TEMPERATURE_SETTING, HUMIDITY_SETTING]);
      assert.deepEqual(f.attributes, { queryOnlyTemperatureSetting: true, thermostatTemperatureUnit: 'F', queryOnlyHumiditySetting: true });
    });

    await t.test('SYNC: a motion sensor is OccupancySensing with no sensor configuration', async () => {
      const m = synced[String(motion.endpointId)];
      assert.equal(m.type, 'action.devices.types.SENSOR');
      assert.deepEqual(m.traits, [OCCUPANCY_SENSING]);
      assert.deepEqual(m.attributes, {});
      assert.deepEqual(google.checkSyncDevice(m), []);
    });

    await t.test('SYNC: Advanced / other is still left out, and a thermostat is unchanged', async () => {
      assert.equal(synced[String(other.endpointId)], undefined);
      const th = synced[String(thermostat.endpointId)];
      assert.equal(th.type, 'action.devices.types.THERMOSTAT');
      assert.deepEqual(th.traits, [TEMPERATURE_SETTING]);
      assert.deepEqual(th.attributes, { availableThermostatModes: ['heat', 'off'], thermostatTemperatureUnit: 'C' });
    });

    await t.test('QUERY: not ready before the first reading, then every trait', async () => {
      let answers = await query([celsius, fahrenheit, motion]);
      for (const d of [celsius, fahrenheit, motion])
        assert.deepEqual(answers[String(d.endpointId)], { status: 'ERROR', errorCode: 'deviceNotReady' }, d.friendlyName);
      await report(celsius, { temperature: 21.5 });
      await report(fahrenheit, { temperature: 70 });
      answers = await query([fahrenheit]);
      assert.deepEqual(answers[String(fahrenheit.endpointId)], { status: 'ERROR', errorCode: 'deviceNotReady' }, 'humidity still missing');
      await report(fahrenheit, { humidity: 47.6 });
      await report(motion, { motion: 'DETECTED' });
      answers = await query([celsius, fahrenheit, motion]);
      assert.deepEqual(answers[String(celsius.endpointId)], { status: 'SUCCESS', online: true, thermostatTemperatureAmbient: 21.5 });
      assert.deepEqual(answers[String(fahrenheit.endpointId)], { status: 'SUCCESS', online: true, thermostatTemperatureAmbient: 21.1, humidityAmbientPercent: 48 });
      assert.deepEqual(answers[String(motion.endpointId)], { status: 'SUCCESS', online: true, occupancy: 'OCCUPIED' });
      await report(motion, { motion: 'NOT_DETECTED' });
      answers = await query([motion]);
      assert.equal(answers[String(motion.endpointId)].occupancy, 'UNOCCUPIED');
    });

    await t.test('Report State: the same states without online', async () => {
      const offers = await ghome.offersAsync(user, [celsius]);
      assert.deepEqual(await state.reportable.google(await stored(celsius), offers), { thermostatTemperatureAmbient: 21.5 });
      assert.deepEqual(await state.reportable.google(await stored(motion), offers), { occupancy: 'UNOCCUPIED' });
      const fresh = await create(user, 'Spare Sensor', ['TemperatureSensor'], ['TEMPERATURE_SENSOR']);
      assert.equal(await state.reportable.google(await stored(fresh), offers), undefined, 'no reading yet');
    });

    await t.test('humidity for Google: rounded, and only from 1 to 100', () => {
      assert.equal(humidity.googleAmbientPercent(47.6), 48);
      assert.equal(humidity.googleAmbientPercent(100), 100);
      assert.equal(humidity.googleAmbientPercent(0.4), undefined);
      assert.equal(humidity.googleAmbientPercent(-3), undefined);
      const device = { capabilities: ['TemperatureSensor', 'HumiditySensor'], state: { temperature: 20, temperatureTime: 't', humidity: 0.4 } };
      assert.deepEqual(sensors.sensorStates([TEMPERATURE_SETTING, HUMIDITY_SETTING], device), { thermostatTemperatureAmbient: 20 });
      assert.equal(sensors.notReady([TEMPERATURE_SETTING, HUMIDITY_SETTING], device), true);
    });

    await t.test('after a scale change the sensor is not ready until the next report', async () => {
      const before = await stored(celsius);
      const next = { capabilities: before.capabilities, attributes: Object.assign({}, before.attributes, { temperatureScale: 'FAHRENHEIT' }) };
      await Devices.updateOne({ _id: celsius._id }, defaults.editStages(before, next, new Date().toISOString()), { updatePipeline: true });
      await Devices.updateOne({ _id: celsius._id }, { $set: { attributes: next.attributes } });
      let answers = await query([celsius]);
      assert.deepEqual(answers[String(celsius.endpointId)], { status: 'ERROR', errorCode: 'deviceNotReady' });
      await report(celsius, { temperature: 68 });
      answers = await query([celsius]);
      assert.deepEqual(answers[String(celsius.endpointId)], { status: 'SUCCESS', online: true, thermostatTemperatureAmbient: 20 });
    });

    await t.test('a thermostat with Temperature sensor answers as before, with or without the reading time', async () => {
      const expected = { online: true, thermostatMode: 'heat', thermostatTemperatureSetpoint: 21, thermostatTemperatureAmbient: 19 };
      assert.deepEqual(await ghome.queryDeviceStateAsync(await stored(thermostat)), expected);
      await report(thermostat, { temperature: 19 });
      const after = await stored(thermostat);
      assert.ok(after.state.temperatureTime);
      assert.deepEqual(await ghome.queryDeviceStateAsync(after), expected);
      assert.equal(await ghome.notReadyAsync(after), false);
      const copy = Object.assign({}, expected);
      delete copy.online;
      assert.deepEqual(await state.reportable.google(after), copy);
    });

    await t.test('the fallback trait, TemperatureControl: exact SYNC and QUERY shapes', () => {
      const rules = sensors.createSensorRules('TemperatureControl');
      const device = { capabilities: ['TemperatureSensor', 'HumiditySensor'], attributes: { temperatureScale: 'FAHRENHEIT' }, state: { temperature: 70, temperatureTime: 't', humidity: 50 } };
      const traits = ['TemperatureSensor', 'HumiditySensor'].map(rules.sensorTrait);
      assert.deepEqual(traits, ['action.devices.traits.TemperatureControl', HUMIDITY_SETTING]);
      const attributes = rules.sensorAttributes(traits, device);
      assert.deepEqual(attributes, {
        queryOnlyTemperatureControl: true,
        temperatureUnitForUX: 'F',
        temperatureRange: { minThresholdCelsius: -50, maxThresholdCelsius: 60 },
        queryOnlyHumiditySetting: true,
      });
      assert.deepEqual(rules.sensorStates(traits, device), { temperatureAmbientCelsius: 21.1, humidityAmbientPercent: 50 });
      const syncDevice = { id: '1', type: 'action.devices.types.SENSOR', traits, name: { name: 'S' }, willReportState: true, attributes };
      assert.deepEqual(google.checkSyncDevice(syncDevice), []);
      assert.deepEqual(google.checkStates('1', rules.sensorStates(traits, device), syncDevice), []);
      // Outside the declared range: not known
      const hot = Object.assign({}, device, { attributes: { temperatureScale: 'CELSIUS' }, state: { temperature: 61, temperatureTime: 't', humidity: 50 } });
      assert.deepEqual(rules.sensorStates(traits, hot), { humidityAmbientPercent: 50 });
      assert.equal(rules.notReady(traits, hot), true);
    });

    await t.test('every sensor the form allows: SYNC and states follow the checker', async () => {
      // The primary trait's one known gap: Google's page marks the modes
      // as required, with no note for query-only sensors (the owner's test
      // decides, docs/decisions/0009-google-sensors-and-known-readings.md)
      const KNOWN = ': TemperatureSetting requires attribute availableThermostatModes';
      let checked = 0;
      for (const [label, d] of matrix.portalDevices()) {
        if (!['TEMPERATURE_SENSOR', 'MOTION_SENSOR'].includes(d.displayCategories[0]) || d.displayCategories.length !== 1) continue;
        const device = Object.assign({ endpointId: 900 + checked }, d);
        device.state = Object.assign({}, d.state, { temperatureTime: d.state.time, motionTime: d.state.time });
        const synced = await ghome.buildSyncDeviceAsync(device, { sensors: true });
        if (!synced) continue;
        checked += 1;
        assert.deepEqual(google.checkSyncDevice(synced).filter((e) => !e.endsWith(KNOWN)), [], label);
        const states = await ghome.queryDeviceStateAsync(device, { sensors: true });
        assert.deepEqual(google.checkStates(synced.id, states, synced, { allowed: ['online'] }), [], label);
        assert.equal(await ghome.notReadyAsync(device, { sensors: true }), false, label);
      }
      assert.ok(checked >= 3, 'sensors checked: ' + checked);
    });

    await t.test('EXECUTE: any command to a sensor is refused and nothing is sent', async () => {
      const from = broker.published.length;
      const res = await action({
        requestId: 'exec-sensor',
        inputs: [{
          intent: 'action.devices.EXECUTE',
          payload: { commands: [{ devices: [{ id: String(celsius.endpointId) }, { id: String(motion.endpointId) }], execution: [{ command: 'action.devices.commands.ThermostatTemperatureSetpoint', params: { thermostatTemperatureSetpoint: 20 } }] }] },
        }],
      });
      assert.equal(res.status, 200);
      assert.deepEqual(res.body.payload.commands, [{ ids: [String(celsius.endpointId), String(motion.endpointId)], status: 'ERROR', errorCode: 'functionNotSupported' }]);
      assert.equal(broker.published.slice(from).filter((p) => p.topic.startsWith('command/')).length, 0);
    });

    await t.test('the device form shows Google for temperature and motion sensors', async () => {
      const agent = await fixtures.login(app, user);
      const page = (await agent.get('/devices').set('Accept', 'text/html')).text;
      for (const type of ['TEMPERATURE_SENSOR', 'MOTION_SENSOR']) {
        const at = page.indexOf('for="' + type + '"');
        assert.match(page.slice(at, page.indexOf('</label>', at)), /alt="Google"/, type);
      }
    });
  } finally {
    state.reporters.google = savedGoogle;
  }
};
