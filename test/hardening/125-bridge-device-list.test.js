'use strict';
// The Node-RED add-in's device list (GET /api/v1/devices with Basic auth)
// gives each device's `bridge` details (services/bridge-details.js): the
// last stored values a state node builds relative changes on, only while
// they pass the state checks and belong to an interface the device has,
// and the device's temperature scale for thermostats and temperature
// sensors. After Node-RED starts, add-in 0.6.0 uses them until the flow
// reports. The list holds stored state, so it is never stored by a cache.
// Alexa's list (bearer) is unchanged.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');
const alexaSchema = require('../specs/alexa-schema');

const discover = (endpoints) => ({
  event: {
    header: {
      namespace: 'Alexa.Discovery',
      name: 'Discover.Response',
      payloadVersion: '3',
      messageId: 'bridge-list-1',
    },
    payload: { endpoints },
  },
});

module.exports = async (t, { app, fixtures, SRC }) => {
  const { RESTORABLE_PROPERTIES, bridgeDetails } = require(
    path.join(SRC, 'services', 'bridge-details')
  );
  const user = await fixtures.createUser({ activeServices: ['Amazon'] });
  const other = await fixtures.createUser();
  const token = await fixtures.bearerToken(user);
  const time = '2027-01-01T09:00:00.000Z';
  const light = await fixtures.createDevice(user, {
    friendlyName: 'Desk Lamp',
    capabilities: ['PowerController', 'BrightnessController'],
    displayCategories: ['LIGHT'],
    reportState: true,
    // percentage is left from an interface the lamp no longer has
    state: { power: 'ON', brightness: 40, percentage: 30, time },
  });
  const formWritten = await fixtures.createDevice(user, {
    friendlyName: 'Old Fan',
    capabilities: [
      'PowerController',
      'PercentageController',
      'RangeController',
    ],
    displayCategories: ['FAN'],
    reportState: true,
    state: { power: 'OFF', percentage: '75', rangeValue: 'abc', time },
  });
  const outOfRange = await fixtures.createDevice(user, {
    friendlyName: 'Hall Light',
    capabilities: [
      'PowerController',
      'BrightnessController',
      'ColorTemperatureController',
    ],
    displayCategories: ['LIGHT'],
    reportState: true,
    attributes: {
      colorTemperatureRange: { temperatureMinK: 2200, temperatureMaxK: 6500 },
      commandOnlyColorSetting: false,
    },
    state: { power: 'ON', brightness: 150, colorTemperature: 2700, time },
  });
  const fahrenheit = await fixtures.createDevice(user, {
    friendlyName: 'Hall Thermostat',
    capabilities: ['ThermostatController', 'TemperatureSensor'],
    displayCategories: ['THERMOSTAT'],
    reportState: true,
    attributes: {
      temperatureScale: 'FAHRENHEIT',
      thermostatModes: ['HEAT', 'OFF'],
    },
    state: {
      thermostatSetPoint: 70,
      thermostatMode: 'HEAT',
      temperature: 68,
      time,
    },
  });
  const noScale = await fixtures.createDevice(user, {
    friendlyName: 'Study Sensor',
    capabilities: ['TemperatureSensor'],
    displayCategories: ['TEMPERATURE_SENSOR'],
    reportState: true,
    state: { temperature: 19, time },
  });
  const contact = await fixtures.createDevice(user, {
    friendlyName: 'Back Door',
    capabilities: ['ContactSensor'],
    displayCategories: ['CONTACT_SENSOR'],
    reportState: true,
    state: { contact: 'DETECTED', time },
  });
  const speaker = await fixtures.createDevice(user, {
    friendlyName: 'Kitchen Speaker',
    capabilities: ['Speaker'],
    displayCategories: ['SPEAKER'],
    reportState: true,
    state: { volume: 35, mute: false, time },
  });
  await fixtures.createDevice(other, {
    friendlyName: 'Not Mine',
    capabilities: ['PowerController'],
    displayCategories: ['SWITCH'],
    state: { power: 'ON', time },
  });

  const basicList = () =>
    request(app)
      .get('/api/v1/devices')
      .set('Authorization', fixtures.basicAuth(user));
  const byId = (list) => Object.fromEntries(list.map((e) => [e.endpointId, e]));

  await t.test(
    'the add-in list: only this account, never stored by a cache',
    async () => {
      const res = await basicList();
      assert.equal(res.status, 200);
      assert.equal(res.headers['cache-control'], 'private, no-store');
      assert.ok(
        (res.headers.vary || '').toLowerCase().includes('authorization')
      );
      assert.deepEqual(res.body.map((e) => e.friendlyName).sort(), [
        'Back Door',
        'Desk Lamp',
        'Hall Light',
        'Hall Thermostat',
        'Kitchen Speaker',
        'Old Fan',
        'Study Sensor',
      ]);
    }
  );

  await t.test(
    'bridge: valid restorable values of ticked interfaces, and the scale',
    async () => {
      const list = byId((await basicList()).body);
      assert.deepEqual(list[light.endpointId].bridge, {
        state: { brightness: 40 },
      });
      assert.equal(
        list[formWritten.endpointId].bridge,
        undefined,
        'form-written strings are left out'
      );
      assert.deepEqual(
        list[outOfRange.endpointId].bridge,
        { state: { colorTemperature: 2700 } },
        'brightness 150 is left out'
      );
      assert.deepEqual(list[fahrenheit.endpointId].bridge, {
        state: { thermostatSetPoint: 70 },
        temperatureScale: 'FAHRENHEIT',
      });
      assert.deepEqual(
        list[noScale.endpointId].bridge,
        { temperatureScale: 'CELSIUS' },
        'no scale stored: Celsius, as the service uses'
      );
      assert.equal(
        list[contact.endpointId].bridge,
        undefined,
        'nothing to give'
      );
      assert.deepEqual(list[speaker.endpointId].bridge, {
        state: { volume: 35 },
      });
      for (const endpoint of Object.values(list)) {
        if (!endpoint.bridge) continue;
        for (const key of Object.keys(endpoint.bridge))
          assert.ok(['state', 'temperatureScale'].includes(key), key);
        for (const key of Object.keys(endpoint.bridge.state || {}))
          assert.ok(RESTORABLE_PROPERTIES.includes(key), key);
      }
    }
  );

  await t.test(
    'bridge: values that are not finite numbers are never given',
    () => {
      const device = {
        capabilities: ['BrightnessController', 'RangeController', 'Speaker'],
        state: { brightness: NaN, rangeValue: Infinity, volume: null },
      };
      assert.equal(bridgeDetails(device), undefined);
    }
  );

  await t.test(
    'the add-in releases know 0.6.0 as the latest and 0.5 as supported',
    () => {
      const releases = require(path.join(SRC, 'config', 'add-in-releases'));
      const data = JSON.parse(
        require('fs').readFileSync(releases.FILE, 'utf8')
      );
      assert.deepEqual(releases.check(data), []);
      assert.equal(data.latest, '0.6.0');
      assert.deepEqual(data.releaseLines.slice().sort(), ['0.5', '0.6']);
      assert.equal(releases.supportOf('0.6.0', data), null, 'up to date');
      assert.equal(releases.supportOf('0.5.1', data), 'update');
      assert.equal(releases.supportOf('0.4.68', data), 'unsupported');
      // Counted under their own group, in the metrics too
      const metrics = require(path.join(SRC, 'services', 'metrics'));
      assert.equal(metrics.labelValue('addin_version', '0.6.x'), '0.6.x');
      assert.equal(metrics.labelValue('addin_version', '0.5.x'), '0.5.x');
    }
  );

  await t.test('bridge: only values the stored state holds itself', () => {
    const inherited = Object.create({ brightness: 40 });
    assert.equal(
      bridgeDetails({
        capabilities: ['BrightnessController'],
        state: inherited,
      }),
      undefined
    );
    const shadowed = { hasOwnProperty: 1, brightness: 40 };
    assert.deepEqual(
      bridgeDetails({
        capabilities: ['BrightnessController'],
        state: shadowed,
      }),
      { state: { brightness: 40 } }
    );
  });

  await t.test(
    "Alexa's list is unchanged: no bridge, checked on reuse, valid",
    async () => {
      const res = await request(app)
        .get('/api/v1/devices')
        .set('Authorization', 'Bearer ' + token);
      assert.equal(res.status, 200);
      assert.equal(res.headers['cache-control'], 'private, no-cache');
      assert.ok(res.body.length > 0);
      for (const endpoint of res.body)
        assert.equal(endpoint.bridge, undefined, endpoint.friendlyName);
      assert.deepEqual(alexaSchema.validate(discover(res.body)), []);
    }
  );
};
