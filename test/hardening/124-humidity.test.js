'use strict';
// Humidity as an interface (docs/decisions/0008-humidity-as-an-interface.md).
// A temperature sensor or thermostat may tick Humidity (HumiditySensor);
// a flow then sends state.humidity, the relative humidity in percent.
// Alexa gets Alexa.HumiditySensor relativeHumidity, declared as soon as the
// interface is ticked and reported only once a valid reading is stored,
// with its own sample time. Google gets thermostatHumidityAmbient on a
// thermostat whose TemperatureSetting state is complete (mode, setpoint
// and room temperature). A reading for a device without the interface is
// dropped without an alert; an out-of-range one is refused. A thermostat
// with no valid mode or setpoint is answered deviceNotReady in QUERY, and
// its trait is left out of Report State.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');
const alexaSchema = require('../specs/alexa-schema');
const google = require('../specs/google-checker');

const discover = (endpoints) => ({
  event: {
    header: {
      namespace: 'Alexa.Discovery',
      name: 'Discover.Response',
      payloadVersion: '3',
      messageId: 'humidity-1',
    },
    payload: { endpoints },
  },
});

module.exports = async (t, { app, fixtures, SRC }) => {
  const humidity = require(path.join(SRC, 'services', 'humidity'));
  const alexa = require(path.join(SRC, 'services', 'func-alexa'));
  const ghome = require(path.join(SRC, 'services', 'func-ghome'));
  const state = require(path.join(SRC, 'services', 'state'));
  const { Devices, SITE_ORIGIN } = fixtures;

  await t.test('a reading is a number from 0 to 100', () => {
    for (const good of [0, 45.5, 100])
      assert.equal(humidity.isHumidity(good), true, String(good));
    for (const bad of [-1, 100.1, NaN, Infinity, '50', null, undefined])
      assert.equal(humidity.isHumidity(bad), false, String(bad));
    assert.equal(humidity.sampleTime(null), undefined);
    assert.equal(humidity.sampleTime({ time: 't1', humidityTime: 't0' }), 't0');
    assert.equal(humidity.sampleTime({ time: 't1' }), 't1');
  });

  const user = await fixtures.createUser({
    activeServices: ['Amazon', 'Google'],
  });
  const token = await fixtures.bearerToken(user);
  const sensor = await fixtures.createDevice(user, {
    friendlyName: 'Bathroom Sensor',
    capabilities: ['TemperatureSensor', 'HumiditySensor'],
    displayCategories: ['TEMPERATURE_SENSOR'],
    reportState: true,
    attributes: { temperatureScale: 'CELSIUS' },
    state: { temperature: 20, time: '2027-01-01T09:00:00.000Z' },
  });
  const plain = await fixtures.createDevice(user, {
    friendlyName: 'Hall Sensor',
    capabilities: ['TemperatureSensor'],
    displayCategories: ['TEMPERATURE_SENSOR'],
    reportState: true,
    attributes: { temperatureScale: 'CELSIUS' },
    state: { temperature: 20, time: '2027-01-01T09:00:00.000Z' },
  });
  const thermostat = await fixtures.createDevice(user, {
    friendlyName: 'Lounge Thermostat',
    capabilities: [
      'ThermostatController',
      'TemperatureSensor',
      'HumiditySensor',
    ],
    displayCategories: ['THERMOSTAT'],
    reportState: true,
    attributes: {
      temperatureScale: 'CELSIUS',
      thermostatModes: ['HEAT', 'OFF'],
    },
    state: {
      thermostatMode: 'HEAT',
      thermostatSetPoint: 21,
      time: '2027-01-01T09:00:00.000Z',
    },
  });
  const stored = (device) => Devices.findById(device._id).lean();

  await t.test(
    'Alexa discovery declares the interface before any reading',
    async () => {
      const [endpoint] = await alexa.buildEndpointsAsync([
        await stored(sensor),
      ]);
      const capability = endpoint.capabilities.find(
        (c) => c.interface === 'Alexa.HumiditySensor'
      );
      assert.deepEqual(capability.properties.supported, [
        { name: 'relativeHumidity' },
      ]);
      assert.equal(capability.properties.retrievable, true);
      assert.equal(capability.properties.proactivelyReported, true);
      assert.ok(
        endpoint.capabilities.some(
          (c) => c.interface === 'Alexa.EndpointHealth'
        )
      );
      assert.deepEqual(alexaSchema.validate(discover([endpoint])), []);
      const properties = await alexa.queryDeviceStateAsync(
        await stored(sensor)
      );
      assert.equal(
        properties.some((p) => p.namespace === 'Alexa.HumiditySensor'),
        false,
        'no reading yet: nothing made up'
      );
    }
  );

  await t.test(
    'a reading is stored with its own time and reported to Alexa',
    async () => {
      const outcome = await state.updateDeviceState(
        user.username,
        sensor.endpointId,
        {
          state: { humidity: 45.5 },
        }
      );
      assert.equal(outcome.outcome, 'updated');
      const first = await stored(sensor);
      assert.equal(first.state.humidity, 45.5);
      assert.ok(first.state.humidityTime);
      const properties = await state.reportable.alexa(first);
      const reported = properties.find(
        (p) => p.namespace === 'Alexa.HumiditySensor'
      );
      assert.deepEqual(
        {
          name: reported.name,
          value: reported.value,
          timeOfSample: reported.timeOfSample,
        },
        {
          name: 'relativeHumidity',
          value: 45.5,
          timeOfSample: first.state.humidityTime,
        }
      );
      const change = alexa.buildChangeReport(first, properties);
      change.event.endpoint.scope.token = 'Atza|token';
      assert.deepEqual(alexaSchema.validate(change), []);

      // A later temperature reading leaves the humidity's sample time alone
      await new Promise((r) => setTimeout(r, 5));
      await state.updateDeviceState(user.username, sensor.endpointId, {
        state: { temperature: 21, humidity: 45.5 },
      });
      const second = await stored(sensor);
      assert.equal(second.state.temperature, 21);
      assert.equal(second.state.humidityTime, first.state.humidityTime);
      assert.notEqual(second.state.time, first.state.time);
    }
  );

  await t.test('an out-of-range reading is refused with an alert', async () => {
    const outcome = await state.updateDeviceState(
      user.username,
      sensor.endpointId,
      {
        state: { humidity: 150, temperature: 22 },
      }
    );
    assert.equal(outcome.outcome, 'invalid');
    assert.deepEqual(outcome.alerts, [
      '[Bathroom Sensor] Invalid humidity state, expecting payload.state.humidity (number, 0-100)',
    ]);
    assert.equal((await stored(sensor)).state.humidity, 45.5);
  });

  await t.test(
    'a reading for a device without the interface is dropped, the rest applies',
    async () => {
      const outcome = await state.updateDeviceState(
        user.username,
        plain.endpointId,
        {
          state: { humidity: 50, temperature: 19 },
        }
      );
      assert.equal(outcome.outcome, 'updated');
      assert.equal(outcome.alerts, undefined);
      const after = await stored(plain);
      assert.equal(after.state.temperature, 19);
      assert.equal(after.state.humidity, undefined);
      assert.equal(after.state.humidityTime, undefined);
    }
  );

  await t.test(
    'a reading applied just as Humidity is unticked is not stored',
    async () => {
      const device = await fixtures.createDevice(user, {
        friendlyName: 'Utility Sensor',
        capabilities: ['TemperatureSensor', 'HumiditySensor'],
        displayCategories: ['TEMPERATURE_SENSOR'],
        reportState: true,
        attributes: { temperatureScale: 'CELSIUS' },
        state: { temperature: 20, time: '2027-01-01T09:00:00.000Z' },
      });
      // The untick lands after the state update read the device and before
      // it writes
      const findOne = Devices.findOne;
      Devices.findOne = function (...args) {
        Devices.findOne = findOne;
        return findOne.apply(this, args).then(async (doc) => {
          await Devices.updateOne(
            { _id: device._id },
            { $pull: { capabilities: 'HumiditySensor' } }
          );
          return doc;
        });
      };
      try {
        const outcome = await state.updateDeviceState(
          user.username,
          device.endpointId,
          {
            state: { temperature: 23, humidity: 60 },
          }
        );
        assert.equal(outcome.outcome, 'updated');
      } finally {
        Devices.findOne = findOne;
      }
      const after = await stored(device);
      assert.equal(
        after.state.temperature,
        23,
        'the rest of the reading is stored'
      );
      assert.equal(after.state.humidity, undefined);
      assert.equal(after.state.humidityTime, undefined);
    }
  );

  await t.test('a stored reading that is not valid is never sent', async () => {
    const bad = Object.assign(await stored(sensor), {});
    bad.state = Object.assign({}, bad.state, { humidity: 'damp' });
    const properties = await alexa.queryDeviceStateAsync(bad);
    assert.equal(
      properties.some((p) => p.namespace === 'Alexa.HumiditySensor'),
      false
    );
  });

  const query = async (device) => {
    const res = await request(app)
      .post('/api/ghome/action')
      .set('Authorization', 'Bearer ' + token)
      .send({
        requestId: 'humidity-query',
        inputs: [
          {
            intent: 'action.devices.QUERY',
            payload: { devices: [{ id: String(device.endpointId) }] },
          },
        ],
      });
    assert.equal(res.status, 200);
    return res.body;
  };
  const syncOf = async (device) => ({
    [device.endpointId]: await ghome.buildSyncDeviceAsync(await stored(device)),
  });

  await t.test(
    'Google: humidity only on a complete thermostat state',
    async () => {
      await state.updateDeviceState(user.username, thermostat.endpointId, {
        state: { humidity: 40 },
      });
      let body = await query(thermostat);
      let states = body.payload.devices[thermostat.endpointId];
      assert.equal(states.thermostatTemperatureSetpoint, 21);
      assert.equal(
        states.thermostatHumidityAmbient,
        undefined,
        'no room temperature yet'
      );
      await state.updateDeviceState(user.username, thermostat.endpointId, {
        state: { temperature: 20 },
      });
      body = await query(thermostat);
      states = body.payload.devices[thermostat.endpointId];
      assert.deepEqual(
        [
          states.thermostatMode,
          states.thermostatTemperatureSetpoint,
          states.thermostatTemperatureAmbient,
          states.thermostatHumidityAmbient,
        ],
        ['heat', 21, 20, 40]
      );
      assert.deepEqual(google.checkQuery(body, await syncOf(thermostat)), []);
      const report = await state.reportable.google(await stored(thermostat));
      assert.equal(report.thermostatHumidityAmbient, 40);
    }
  );

  await t.test(
    'Google: a thermostat with no setpoint or mode is not ready',
    async () => {
      for (const [label, unset] of [
        ['no setpoint', { 'state.thermostatSetPoint': 1 }],
        ['no mode', { 'state.thermostatMode': 1 }],
      ]) {
        const device = await fixtures.createDevice(user, {
          friendlyName: 'Spare Thermostat ' + label,
          capabilities: ['ThermostatController'],
          displayCategories: ['THERMOSTAT'],
          reportState: true,
          attributes: {
            temperatureScale: 'CELSIUS',
            thermostatModes: ['HEAT', 'OFF'],
          },
          state: {
            thermostatMode: 'HEAT',
            thermostatSetPoint: 21,
            time: '2027-01-01T09:00:00.000Z',
          },
        });
        await Devices.updateOne({ _id: device._id }, { $unset: unset });
        const body = await query(device);
        assert.deepEqual(
          body.payload.devices[device.endpointId],
          { status: 'ERROR', errorCode: 'deviceNotReady' },
          label
        );
        assert.equal(
          await state.reportable.google(await stored(device)),
          undefined,
          label
        );
      }
    }
  );

  await t.test('unticking Humidity removes the stored reading', async () => {
    const agent = await fixtures.login(app, user);
    const current = await stored(sensor);
    const res = await agent
      .post('/device/' + sensor._id)
      .set('Origin', SITE_ORIGIN)
      .send(
        Object.assign({}, current, {
          _id: String(current._id),
          capabilities: ['TemperatureSensor'],
        })
      );
    assert.equal(res.status, 201);
    const after = await stored(sensor);
    assert.equal(after.state.humidity, undefined);
    assert.equal(after.state.humidityTime, undefined);
    assert.equal(after.state.temperature, 21);
  });

  await t.test(
    'the devices page offers Humidity and shows the reading',
    async () => {
      const agent = await fixtures.login(app, user);
      const page = await agent.get('/devices');
      assert.equal(page.status, 200);
      assert.match(page.text, /id="HumiditySensor" value="HumiditySensor"/);
      assert.match(page.text, /40% humidity/);
      assert.match(page.text, /var CLIMATE_OPTIONAL = \['HumiditySensor'\]/);
    }
  );
  await t.test(
    'Humidity is refused on other device types, on create and on edit',
    async () => {
      const agent = await fixtures.login(app, user);
      const lamp = {
        friendlyName: 'Damp Lamp',
        description: 'Lamp',
        capabilities: ['PowerController', 'HumiditySensor'],
        displayCategories: ['LIGHT'],
        reportState: true,
        attributes: {},
      };
      const created = await agent
        .put('/devices')
        .set('Origin', SITE_ORIGIN)
        .send(lamp);
      assert.equal(created.status, 400);
      assert.equal(
        await Devices.countDocuments({ friendlyName: 'Damp Lamp' }),
        0
      );
      const light = await fixtures.createDevice(user, {
        friendlyName: 'Porch Light',
        capabilities: ['PowerController'],
        displayCategories: ['LIGHT'],
      });
      const current = await stored(light);
      const edited = await agent
        .post('/device/' + light._id)
        .set('Origin', SITE_ORIGIN)
        .send(
          Object.assign({}, current, {
            _id: String(current._id),
            capabilities: ['PowerController', 'HumiditySensor'],
          })
        );
      assert.equal(edited.status, 400);
      assert.deepEqual((await stored(light)).capabilities, ['PowerController']);
    }
  );

  await t.test(
    'a state message that shadows hasOwnProperty is read by its own fields',
    async () => {
      const device = await fixtures.createDevice(user, {
        friendlyName: 'Attic Sensor',
        capabilities: ['TemperatureSensor', 'HumiditySensor'],
        displayCategories: ['TEMPERATURE_SENSOR'],
        attributes: { temperatureScale: 'CELSIUS' },
        state: { temperature: 20, time: '2027-01-01T09:00:00.000Z' },
      });
      const outcome = await state.updateDeviceState(
        user.username,
        device.endpointId,
        { state: { hasOwnProperty: 1, temperature: 24, humidity: 41 } }
      );
      assert.equal(outcome.outcome, 'updated');
      const after = await stored(device);
      assert.equal(after.state.temperature, 24);
      assert.equal(after.state.humidity, 41);
      assert.equal(Object.hasOwn(after.state, 'hasOwnProperty'), false);
    }
  );
};
