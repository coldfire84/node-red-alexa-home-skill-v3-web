'use strict';
// Thermostat temperatures stay in the device's own scale: flows, the
// Node-RED bridge and the stored state all use it. The service converts
// only at its edges (services/temperature-scale.js). Google's commands and
// states are in Celsius ("all temperature values in commands and states
// are in Celsius", TemperatureSetting), so a Google setpoint reaches a
// Fahrenheit thermostat's flow in Fahrenheit, and Google is told the stored
// Fahrenheit values in Celsius. Alexa may send a setpoint or a change in
// either scale (Alexa.ThermostatController); it reaches Node-RED in the
// device's scale. Before, Google showed 70 F as 158 F, a Google setpoint
// went to a Fahrenheit flow in Celsius, and range checks compared numbers
// in different scales. Conversions are exact until the range check, then
// rounded to half a degree Celsius or a whole degree Fahrenheit.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');
const alexaSchema = require('../specs/alexa-schema');
const google = require('../specs/google-checker');

module.exports = async (t, { app, broker, fixtures, SRC }) => {
  const scales = require(path.join(SRC, 'services', 'temperature-scale'));
  const ghome = require(path.join(SRC, 'services', 'func-ghome'));
  const F = { attributes: { temperatureScale: 'FAHRENHEIT' } };
  const C = { attributes: { temperatureScale: 'CELSIUS' } };

  await t.test(
    'conversions: exact both ways, rounded to the step only when converted',
    () => {
      assert.equal(scales.temperatureScaleOf({}), 'CELSIUS', 'no scale stored');
      assert.equal(
        scales.temperatureScaleOf({
          attributes: { temperatureScale: 'fahrenheit' },
        }),
        'FAHRENHEIT'
      );
      const to70 = scales.setpointForDevice(21, 'CELSIUS', F);
      assert.equal(Math.round(to70.exact * 100) / 100, 69.8);
      assert.deepEqual([to70.value, to70.scale], [70, 'FAHRENHEIT']);
      assert.equal(scales.toCelsius(70, F), 21.1);
      assert.equal(
        scales.toCelsius(21.3, C),
        21.3,
        'a Celsius value is passed on as stored'
      );
      // Changes carry no offset
      const up2 = scales.changeForDevice(2, 'CELSIUS', F);
      assert.equal(Math.round(up2.exact * 100) / 100, 3.6);
      assert.deepEqual([up2.value, up2.scale], [4, 'FAHRENHEIT']);
      assert.equal(scales.changeForDevice(3.6, 'FAHRENHEIT', C).value, 2);
      // Half a degree Celsius, a whole degree Fahrenheit
      assert.equal(scales.setpointForDevice(70, 'FAHRENHEIT', C).value, 21);
      assert.equal(scales.setpointForDevice(71, 'FAHRENHEIT', C).value, 21.5);
      assert.equal(scales.changeForDevice(1, 'FAHRENHEIT', C).value, 0.5);
      // A change asked for is never rounded away
      assert.equal(scales.changeForDevice(0.5, 'FAHRENHEIT', C).value, 0.5);
      assert.equal(scales.changeForDevice(-0.5, 'FAHRENHEIT', C).value, -0.5);
      assert.equal(scales.changeForDevice(0.2, 'CELSIUS', F).value, 1);
      // The same scale: exactly as given
      assert.deepEqual(scales.setpointForDevice(21.3, 'CELSIUS', C), {
        exact: 21.3,
        value: 21.3,
        scale: 'CELSIUS',
      });
      assert.deepEqual(scales.changeForDevice(0.2, 'FAHRENHEIT', F), {
        exact: 0.2,
        value: 0.2,
        scale: 'FAHRENHEIT',
      });
    }
  );

  const user = await fixtures.createUser({
    activeServices: ['Amazon', 'Google'],
  });
  const token = await fixtures.bearerToken(user);
  const now = () => new Date().toISOString();
  const fahrenheit = await fixtures.createDevice(user, {
    friendlyName: 'Hall Thermostat',
    capabilities: ['ThermostatController', 'TemperatureSensor'],
    displayCategories: ['THERMOSTAT'],
    attributes: {
      temperatureScale: 'FAHRENHEIT',
      thermostatModes: ['HEAT', 'OFF'],
      temperatureRange: { temperatureMin: 50, temperatureMax: 86 },
    },
    state: {
      thermostatSetPoint: 70,
      thermostatMode: 'HEAT',
      temperature: 70,
      time: now(),
    },
  });
  const celsius = await fixtures.createDevice(user, {
    friendlyName: 'Study Thermostat',
    capabilities: ['ThermostatController'],
    displayCategories: ['THERMOSTAT'],
    attributes: {
      temperatureScale: 'CELSIUS',
      thermostatModes: ['HEAT', 'OFF'],
      temperatureRange: { temperatureMin: 10, temperatureMax: 20 },
    },
    state: { thermostatSetPoint: 18, thermostatMode: 'HEAT', time: now() },
  });

  // The message Node-RED gets for a command, and the answer once it is
  // acknowledged (none when the service refused it)
  const published = async (topic, from) => {
    for (let i = 0; i < 100; i++) {
      const found = broker.published.slice(from).find((p) => p.topic === topic);
      if (found) return JSON.parse(found.message);
      await new Promise((r) => setTimeout(r, 20));
    }
    return undefined;
  };
  const acknowledge = (device, messageId) =>
    broker.emit(
      'message',
      'response/' + user.username + '/' + device.endpointId,
      Buffer.from(JSON.stringify({ messageId, success: true }))
    );
  const execute = async (device, setpoint) => {
    const from = broker.published.length;
    const pending = request(app)
      .post('/api/ghome/action')
      .set('Authorization', 'Bearer ' + token)
      .send({
        requestId: 'scale-' + setpoint,
        inputs: [
          {
            intent: 'action.devices.EXECUTE',
            payload: {
              commands: [
                {
                  devices: [{ id: String(device.endpointId) }],
                  execution: [
                    {
                      command:
                        'action.devices.commands.ThermostatTemperatureSetpoint',
                      params: { thermostatTemperatureSetpoint: setpoint },
                    },
                  ],
                },
              ],
            },
          },
        ],
      })
      .then((r) => r);
    const sent = await published(
      'command/' + user.username + '/' + device.endpointId,
      from
    );
    if (sent) acknowledge(device, sent.requestId);
    const res = await pending;
    assert.equal(res.status, 200);
    return { sent, answer: res.body };
  };
  const syncOf = async (device) => ({
    [device.endpointId]: await ghome.buildSyncDeviceAsync(
      await fixtures.Devices.findById(device._id)
    ),
  });

  await t.test(
    'Google EXECUTE: a setpoint reaches a Fahrenheit flow in Fahrenheit, answered in Celsius',
    async () => {
      const { sent, answer } = await execute(fahrenheit, 21);
      const params = sent.execution.execution[0].params;
      assert.deepEqual(params, {
        thermostatTemperatureSetpoint: 70,
        temperatureScale: 'FAHRENHEIT',
      });
      assert.deepEqual(answer.payload.commands, [
        {
          ids: [String(fahrenheit.endpointId)],
          status: 'SUCCESS',
          states: { online: true, thermostatTemperatureSetpoint: 21.1 },
        },
      ]);
      assert.deepEqual(
        google.checkExecute(answer, await syncOf(fahrenheit)),
        []
      );
    }
  );

  await t.test(
    'Google EXECUTE: the range is checked in the device scale',
    async () => {
      // 35 C is 95 F, above 86 F
      const refused = await execute(fahrenheit, 35);
      assert.equal(refused.sent, undefined, 'nothing sent to Node-RED');
      assert.equal(
        refused.answer.payload.commands[0].errorCode,
        'valueOutOfRange'
      );
      // 10 C is 50 F, the minimum
      const { sent } = await execute(fahrenheit, 10);
      assert.equal(
        sent.execution.execution[0].params.thermostatTemperatureSetpoint,
        50
      );
    }
  );

  await t.test(
    'Google EXECUTE: a Celsius thermostat is sent and answered as Google sent it',
    async () => {
      const { sent, answer } = await execute(celsius, 19.5);
      assert.deepEqual(sent.execution.execution[0].params, {
        thermostatTemperatureSetpoint: 19.5,
        temperatureScale: 'CELSIUS',
      });
      assert.equal(
        answer.payload.commands[0].states.thermostatTemperatureSetpoint,
        19.5
      );
    }
  );

  await t.test(
    'Google QUERY and Report State: a Fahrenheit thermostat in Celsius',
    async () => {
      const res = await request(app)
        .post('/api/ghome/action')
        .set('Authorization', 'Bearer ' + token)
        .send({
          requestId: 'query-scale',
          inputs: [
            {
              intent: 'action.devices.QUERY',
              payload: { devices: [{ id: String(fahrenheit.endpointId) }] },
            },
          ],
        });
      assert.equal(res.status, 200);
      const states = res.body.payload.devices[fahrenheit.endpointId];
      assert.equal(states.thermostatTemperatureSetpoint, 21.1);
      assert.equal(states.thermostatTemperatureAmbient, 21.1);
      assert.deepEqual(
        google.checkQuery(res.body, await syncOf(fahrenheit)),
        []
      );
      const stored = await fixtures.Devices.findById(fahrenheit._id);
      const report = await require(
        path.join(SRC, 'services', 'state')
      ).reportable.google(stored);
      assert.equal(report.thermostatTemperatureSetpoint, 21.1);
      assert.equal(report.thermostatTemperatureAmbient, 21.1);
    }
  );

  let commands = 0;
  const alexaCommand = async (device, name, payload) => {
    const messageId = 'scale-' + name + '-' + ++commands;
    const from = broker.published.length;
    const pending = request(app)
      .post('/api/v1/command2')
      .set('Authorization', 'Bearer ' + token)
      .send({
        directive: {
          header: {
            namespace: 'Alexa.ThermostatController',
            name,
            payloadVersion: '3',
            messageId,
            correlationToken: 'c',
          },
          endpoint: {
            scope: { type: 'BearerToken', token },
            endpointId: String(device.endpointId),
            cookie: {},
          },
          payload,
        },
      })
      .then((r) => r);
    const sent = await published(
      'command/' + user.username + '/' + device.endpointId,
      from
    );
    if (sent) acknowledge(device, messageId);
    const res = await pending;
    return { sent: sent && sent.directive.payload, res };
  };

  await t.test(
    'Alexa: a setpoint in the other scale reaches Node-RED in the device scale',
    async () => {
      const { sent, res } = await alexaCommand(
        fahrenheit,
        'SetTargetTemperature',
        {
          targetSetpoint: { value: 21, scale: 'CELSIUS' },
        }
      );
      assert.deepEqual(sent, {
        targetSetpoint: { value: 70, scale: 'FAHRENHEIT' },
      });
      assert.equal(res.status, 200);
      const setpoint = res.body.context.properties.find(
        (p) => p.name === 'targetSetpoint'
      );
      assert.deepEqual(setpoint.value, { value: 70, scale: 'FAHRENHEIT' });
      assert.deepEqual(alexaSchema.validate(res.body), []);
    }
  );

  await t.test(
    'Alexa: a change in the other scale reaches Node-RED in the device scale',
    async () => {
      const { sent, res } = await alexaCommand(
        celsius,
        'AdjustTargetTemperature',
        {
          targetSetpointDelta: { value: 2, scale: 'FAHRENHEIT' },
        }
      );
      assert.deepEqual(sent, {
        targetSetpointDelta: { value: 1, scale: 'CELSIUS' },
      });
      assert.equal(res.status, 200);
    }
  );

  await t.test(
    'Alexa: the range is checked in the device scale, before rounding',
    async () => {
      // 68.4 F is 20.2 C, above 20 C, though it would round to 20
      const over = await alexaCommand(celsius, 'SetTargetTemperature', {
        targetSetpoint: { value: 68.4, scale: 'FAHRENHEIT' },
      });
      assert.equal(over.res.status, 416);
      assert.equal(over.sent, undefined);
      // A change whose result leaves the range: 85 F plus 2 C (3.6 F)
      await fixtures.Devices.updateOne(
        { _id: fahrenheit._id },
        { $set: { 'state.thermostatSetPoint': 85 } }
      );
      const adjust = await alexaCommand(fahrenheit, 'AdjustTargetTemperature', {
        targetSetpointDelta: { value: 2, scale: 'CELSIUS' },
      });
      assert.equal(adjust.res.status, 416);
      assert.equal(adjust.sent, undefined);
      // With no stored setpoint the result is not known: sent
      await fixtures.Devices.updateOne(
        { _id: fahrenheit._id },
        { $unset: { 'state.thermostatSetPoint': 1 } }
      );
      const unknown = await alexaCommand(
        fahrenheit,
        'AdjustTargetTemperature',
        {
          targetSetpointDelta: { value: 2, scale: 'CELSIUS' },
        }
      );
      assert.deepEqual(unknown.sent, {
        targetSetpointDelta: { value: 4, scale: 'FAHRENHEIT' },
      });
      assert.equal(unknown.res.status, 200);
    }
  );

  await t.test(
    'Alexa: a Celsius thermostat with Celsius commands is sent what Alexa sent',
    async () => {
      const set = await alexaCommand(celsius, 'SetTargetTemperature', {
        targetSetpoint: { value: 19.3, scale: 'CELSIUS' },
      });
      assert.deepEqual(set.sent, {
        targetSetpoint: { value: 19.3, scale: 'CELSIUS' },
      });
      const up = await alexaCommand(celsius, 'AdjustTargetTemperature', {
        targetSetpointDelta: { value: 1, scale: 'CELSIUS' },
      });
      assert.deepEqual(up.sent, {
        targetSetpointDelta: { value: 1, scale: 'CELSIUS' },
      });
      // The stored 18 plus 3 is above 20: refused, as a result out of range
      const over = await alexaCommand(celsius, 'AdjustTargetTemperature', {
        targetSetpointDelta: { value: 3, scale: 'CELSIUS' },
      });
      assert.equal(over.res.status, 416);
    }
  );
  await t.test(
    'Alexa: a setpoint that rounding would take past a limit is refused',
    async () => {
      // 85.5 F plus 0.2 C is 85.86 F, within 86 F, but it is sent as +1 F
      await fixtures.Devices.updateOne(
        { _id: fahrenheit._id },
        { $set: { 'state.thermostatSetPoint': 85.5 } }
      );
      const adjust = await alexaCommand(fahrenheit, 'AdjustTargetTemperature', {
        targetSetpointDelta: { value: 0.2, scale: 'CELSIUS' },
      });
      assert.equal(adjust.res.status, 416);
      assert.equal(adjust.sent, undefined);
      // A limit not on a step: 70.3 F is 21.28 C, within 21.3 C, but it
      // rounds to 21.5 C
      const study = await fixtures.createDevice(user, {
        friendlyName: 'Den Thermostat',
        capabilities: ['ThermostatController'],
        displayCategories: ['THERMOSTAT'],
        attributes: {
          temperatureScale: 'CELSIUS',
          thermostatModes: ['HEAT', 'OFF'],
          temperatureRange: { temperatureMin: 5, temperatureMax: 21.3 },
        },
        state: { thermostatSetPoint: 18, thermostatMode: 'HEAT', time: now() },
      });
      const set = await alexaCommand(study, 'SetTargetTemperature', {
        targetSetpoint: { value: 70.3, scale: 'FAHRENHEIT' },
      });
      assert.equal(set.res.status, 416);
      assert.equal(set.sent, undefined);
    }
  );

  await t.test(
    'Google EXECUTE: a setpoint that rounding would take past a limit is refused',
    async () => {
      // 21.42 C is 70.56 F, within 70.6 F, but it rounds to 71 F
      const porch = await fixtures.createDevice(user, {
        friendlyName: 'Porch Thermostat',
        capabilities: ['ThermostatController'],
        displayCategories: ['THERMOSTAT'],
        attributes: {
          temperatureScale: 'FAHRENHEIT',
          thermostatModes: ['HEAT', 'OFF'],
          temperatureRange: { temperatureMin: 50, temperatureMax: 70.6 },
        },
        state: { thermostatSetPoint: 65, thermostatMode: 'HEAT', time: now() },
      });
      const refused = await execute(porch, 21.42);
      assert.equal(refused.sent, undefined, 'nothing sent to Node-RED');
      assert.equal(
        refused.answer.payload.commands[0].errorCode,
        'valueOutOfRange'
      );
    }
  );

  await t.test(
    'Alexa: a malformed temperature is refused as INVALID_DIRECTIVE, nothing sent',
    async () => {
      for (const payload of [
        {},
        { targetSetpoint: null },
        { targetSetpoint: { value: '21', scale: 'CELSIUS' } },
        { targetSetpoint: { value: 21 } },
        { targetSetpoint: { value: 294, scale: 'KELVIN' } },
      ]) {
        const { sent, res } = await alexaCommand(
          celsius,
          'SetTargetTemperature',
          payload
        );
        assert.equal(res.status, 418, JSON.stringify(payload));
        assert.equal(sent, undefined);
      }
      const { sent, res } = await alexaCommand(
        celsius,
        'AdjustTargetTemperature',
        { targetSetpointDelta: { value: null, scale: 'CELSIUS' } }
      );
      assert.equal(res.status, 418);
      assert.equal(sent, undefined);
    }
  );

  await t.test(
    'Google EXECUTE: a setpoint that is not a number is refused, nothing sent',
    async () => {
      const refused = await execute(celsius, '19');
      assert.equal(refused.sent, undefined);
      assert.equal(
        refused.answer.payload.commands[0].errorCode,
        'valueOutOfRange'
      );
    }
  );

  await t.test('Alexa: an inherited temperature is not read', async () => {
    const alexa = require(path.join(SRC, 'services', 'func-alexa'));
    const validation = await alexa.validateCommandAsync(celsius, {
      user,
      body: {
        directive: {
          header: {
            namespace: 'Alexa.ThermostatController',
            name: 'SetTargetTemperature',
          },
          endpoint: { endpointId: String(celsius.endpointId) },
          payload: {
            targetSetpoint: Object.create({ value: 19, scale: 'CELSIUS' }),
          },
        },
      },
    });
    assert.deepEqual(validation, { status: false, response: 418 });
  });

  await t.test(
    'a conversion that is not finite is out of range, with no range set',
    async () => {
      const open = await fixtures.createDevice(user, {
        friendlyName: 'Barn Thermostat',
        capabilities: ['ThermostatController'],
        displayCategories: ['THERMOSTAT'],
        attributes: {
          temperatureScale: 'FAHRENHEIT',
          thermostatModes: ['HEAT'],
        },
        state: { thermostatSetPoint: 60, thermostatMode: 'HEAT', time: now() },
      });
      // 1e308 C is Infinity in Fahrenheit
      const google = await execute(open, 1e308);
      assert.equal(google.sent, undefined);
      assert.equal(
        google.answer.payload.commands[0].errorCode,
        'valueOutOfRange'
      );
      const alexa = await alexaCommand(open, 'SetTargetTemperature', {
        targetSetpoint: { value: 1e308, scale: 'CELSIUS' },
      });
      assert.equal(alexa.res.status, 416);
      assert.equal(alexa.sent, undefined);
      assert.equal(scales.withinRange([Infinity], {}), false);
    }
  );

  await t.test('withinRange: each value within the configured limits', () => {
    assert.equal(
      scales.withinRange([21], {
        attributes: {
          temperatureRange: { temperatureMin: 5, temperatureMax: 20 },
        },
      }),
      false
    );
    assert.equal(scales.withinRange([21], {}), true, 'no range configured');
  });
};
