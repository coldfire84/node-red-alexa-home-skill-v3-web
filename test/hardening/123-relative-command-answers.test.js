'use strict';
// Answers to relative commands ("brighter", "turn it up", "open a bit
// more") carry no value for what changed. Node-RED carries out the
// command, so the service cannot know the result; the real state reaches
// Alexa in the change report and Google in Report State once Node-RED
// reports it. Alexa allows an answer without the property when "the
// result cannot be determined" (state reporting for a smart home skill);
// Google asks for the states after execution "if available". Before, the
// answers held a guess: AdjustBrightness sent the step as the brightness,
// AdjustPercentage could go below 0, a fan was kept within 1 to 10, a
// light with no stored colour temperature got the middle of its range,
// and one with no stored range got no answer at all. Absolute commands
// answer as before.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');
const alexaSchema = require('../specs/alexa-schema');

const TIME = '2026-12-31T10:00:00.000Z';

module.exports = async (t, { app, broker, fixtures, SRC }) => {
  const alexa = require(path.join(SRC, 'services', 'func-alexa'));
  const ghome = require(path.join(SRC, 'services', 'func-ghome'));
  let id = 123000;
  const device = (capabilities, category, attributes, state) => ({
    endpointId: String(++id),
    friendlyName: 'Device ' + id,
    description: 'Device',
    capabilities,
    displayCategories: [category],
    reportState: true,
    attributes,
    state: Object.assign({ time: TIME }, state),
  });
  const RANGE = { temperatureMinK: 2200, temperatureMaxK: 7000 };
  const light = device(
    ['PowerController', 'BrightnessController', 'ColorTemperatureController'],
    'LIGHT',
    { colorTemperatureRange: RANGE },
    { power: 'ON', brightness: 40, colorTemperature: 4000 }
  );
  const lightNoState = device(
    ['PowerController', 'BrightnessController', 'ColorTemperatureController'],
    'LIGHT',
    { colorTemperatureRange: RANGE },
    {}
  );
  const lightNoRange = device(
    ['PowerController', 'BrightnessController', 'ColorTemperatureController'],
    'LIGHT',
    {},
    { colorTemperature: 4000 }
  );
  const percent = device(
    ['PercentageController'],
    'OTHER',
    {},
    { percentage: 5 }
  );
  const blind = device(
    ['RangeController'],
    'INTERIOR_BLIND',
    {},
    { rangeValue: 40 }
  );
  const fan = device(
    ['PowerController', 'RangeController'],
    'FAN',
    {},
    { rangeValue: 3 }
  );
  const speaker = device(
    ['Speaker'],
    'SPEAKER',
    {},
    { volume: 20, mute: false }
  );
  const stepSpeaker = device(['StepSpeaker'], 'SPEAKER', {}, {});
  const thermostat = device(
    ['ThermostatController'],
    'THERMOSTAT',
    { temperatureScale: 'CELSIUS', thermostatModes: ['HEAT', 'OFF'] },
    { thermostatSetPoint: 20, thermostatMode: 'HEAT' }
  );

  const directive = (d, namespace, name, payload) => ({
    body: {
      directive: {
        header: {
          namespace,
          name,
          payloadVersion: '3',
          messageId: 'm-' + name,
          correlationToken: 'c',
        },
        endpoint: {
          scope: { type: 'BearerToken', token: 't' },
          endpointId: d.endpointId,
          cookie: {},
        },
        payload,
      },
    },
    user: { username: 'spec' },
  });
  const answer = async (d, namespace, name, payload) => {
    const response = await alexa.buildCommandResponseAsync(
      d,
      directive(d, namespace, name, payload)
    );
    assert.ok(response, namespace + '.' + name + ' is answered');
    assert.deepEqual(
      alexaSchema.validate(response),
      [],
      namespace + '.' + name
    );
    return response.context.properties;
  };
  const values = (properties) =>
    properties.map((p) => [p.namespace, p.instance, p.name, p.value]);

  const RELATIVE = [
    [
      light,
      'Alexa.BrightnessController',
      'AdjustBrightness',
      { brightnessDelta: 10 },
    ],
    [
      light,
      'Alexa.BrightnessController',
      'AdjustBrightness',
      { brightnessDelta: -25 },
    ],
    [light, 'Alexa.ColorTemperatureController', 'IncreaseColorTemperature', {}],
    [light, 'Alexa.ColorTemperatureController', 'DecreaseColorTemperature', {}],
    [
      lightNoState,
      'Alexa.ColorTemperatureController',
      'IncreaseColorTemperature',
      {},
    ],
    [
      lightNoState,
      'Alexa.ColorTemperatureController',
      'DecreaseColorTemperature',
      {},
    ],
    [
      lightNoRange,
      'Alexa.ColorTemperatureController',
      'IncreaseColorTemperature',
      {},
    ],
    [
      lightNoRange,
      'Alexa.ColorTemperatureController',
      'DecreaseColorTemperature',
      {},
    ],
    [
      percent,
      'Alexa.PercentageController',
      'AdjustPercentage',
      { percentageDelta: -10 },
    ],
    [
      percent,
      'Alexa.PercentageController',
      'AdjustPercentage',
      { percentageDelta: 20 },
    ],
    [
      blind,
      'Alexa.RangeController',
      'AdjustRangeValue',
      { rangeValueDelta: 10, rangeValueDeltaDefault: false },
    ],
    [
      blind,
      'Alexa.RangeController',
      'AdjustRangeValue',
      { rangeValueDelta: -80, rangeValueDeltaDefault: false },
    ],
    [
      fan,
      'Alexa.RangeController',
      'AdjustRangeValue',
      { rangeValueDelta: 20, rangeValueDeltaDefault: false },
    ],
    [
      fan,
      'Alexa.RangeController',
      'AdjustRangeValue',
      { rangeValueDelta: -1, rangeValueDeltaDefault: false },
    ],
    // Already answered so before
    [
      speaker,
      'Alexa.Speaker',
      'AdjustVolume',
      { volume: 10, volumeDefault: false },
    ],
    [
      stepSpeaker,
      'Alexa.StepSpeaker',
      'AdjustVolume',
      { volumeSteps: 2, volumeStepsDefault: false },
    ],
  ];

  await t.test(
    'Alexa: a relative directive is answered with no value for what changed',
    async () => {
      const wrong = [];
      for (const [d, namespace, name, payload] of RELATIVE) {
        const label =
          namespace +
          '.' +
          name +
          ' ' +
          JSON.stringify(payload) +
          ' on ' +
          d.displayCategories[0];
        const response = await alexa.buildCommandResponseAsync(
          d,
          directive(d, namespace, name, payload)
        );
        if (!response) wrong.push(label + ': no answer');
        else if (alexaSchema.validate(response).length)
          wrong.push(
            label +
              ': fails the schema, ' +
              JSON.stringify(values(response.context.properties))
          );
        else if (response.context.properties.length)
          wrong.push(
            label + ': ' + JSON.stringify(values(response.context.properties))
          );
      }
      assert.deepEqual(wrong, []);
    }
  );

  await t.test(
    'Alexa: a relative temperature change leaves out the setpoint, and keeps the stored mode',
    async () => {
      for (const delta of [
        { value: 1, scale: 'CELSIUS' },
        { value: -2, scale: 'FAHRENHEIT' },
      ]) {
        const properties = await answer(
          thermostat,
          'Alexa.ThermostatController',
          'AdjustTargetTemperature',
          { targetSetpointDelta: delta }
        );
        assert.deepEqual(values(properties), [
          ['Alexa.ThermostatController', undefined, 'thermostatMode', 'HEAT'],
          ['Alexa.EndpointHealth', undefined, 'connectivity', { value: 'OK' }],
        ]);
      }
    }
  );

  await t.test('Alexa: absolute directives answer as before', async () => {
    const cases = [
      [
        light,
        'Alexa.BrightnessController',
        'SetBrightness',
        { brightness: 70 },
        [['Alexa.BrightnessController', undefined, 'brightness', 70]],
      ],
      [
        light,
        'Alexa.ColorTemperatureController',
        'SetColorTemperature',
        { colorTemperatureInKelvin: 2700 },
        [
          [
            'Alexa.ColorTemperatureController',
            undefined,
            'colorTemperatureInKelvin',
            2700,
          ],
        ],
      ],
      [
        percent,
        'Alexa.PercentageController',
        'SetPercentage',
        { percentage: 30 },
        [['Alexa.PercentageController', undefined, 'percentage', 30]],
      ],
      [
        blind,
        'Alexa.RangeController',
        'SetRangeValue',
        { rangeValue: 60 },
        [['Alexa.RangeController', 'Blind.Lift', 'rangeValue', 60]],
      ],
      [
        fan,
        'Alexa.RangeController',
        'SetRangeValue',
        { rangeValue: 4 },
        [['Alexa.RangeController', 'NodeRed.Fan.Speed', 'rangeValue', 4]],
      ],
      [
        speaker,
        'Alexa.Speaker',
        'SetVolume',
        { volume: 35 },
        [['Alexa.Speaker', undefined, 'volume', 35]],
      ],
      [
        thermostat,
        'Alexa.ThermostatController',
        'SetTargetTemperature',
        { targetSetpoint: { value: 21, scale: 'CELSIUS' } },
        [
          [
            'Alexa.ThermostatController',
            undefined,
            'targetSetpoint',
            { value: 21, scale: 'CELSIUS' },
          ],
          ['Alexa.ThermostatController', undefined, 'thermostatMode', 'HEAT'],
          ['Alexa.EndpointHealth', undefined, 'connectivity', { value: 'OK' }],
        ],
      ],
    ];
    for (const [d, namespace, name, payload, expected] of cases) {
      assert.deepEqual(
        values(await answer(d, namespace, name, payload)),
        expected,
        namespace + '.' + name
      );
    }
  });

  const gLight = device(
    ['PowerController', 'BrightnessController'],
    'LIGHT',
    {},
    { power: 'ON', brightness: 40 }
  );
  const gBlind = device(
    ['RangeController'],
    'INTERIOR_BLIND',
    {},
    { rangeValue: 40 }
  );
  const gSpeaker = device(
    ['Speaker'],
    'SPEAKER',
    {},
    { volume: 20, mute: false }
  );
  const gThermostat = device(
    ['ThermostatController'],
    'THERMOSTAT',
    { temperatureScale: 'CELSIUS', thermostatModes: ['HEAT', 'OFF'] },
    { thermostatSetPoint: 20, thermostatMode: 'HEAT' }
  );
  const gFan = device(
    ['PowerController', 'RangeController'],
    'FAN',
    {},
    { rangeValue: 3 }
  );
  const states = async (d, command, params) =>
    ghome.statesAfterCommand(
      { command: 'action.devices.commands.' + command, params },
      await ghome.buildSyncDeviceAsync(d),
      d
    );

  await t.test(
    'Google: a relative command gives no state for what changed',
    async () => {
      const cases = [
        [gLight, 'BrightnessRelative', { brightnessRelativePercent: 10 }],
        [gLight, 'BrightnessRelative', { brightnessRelativeWeight: -2 }],
        [gBlind, 'OpenCloseRelative', { openRelativePercent: 5 }],
        [gBlind, 'OpenCloseRelative', { openRelativePercent: -100 }],
        [gSpeaker, 'volumeRelative', { relativeSteps: 2 }],
        [gSpeaker, 'volumeRelative', { relativeSteps: -3 }],
        [
          gThermostat,
          'TemperatureRelative',
          { thermostatTemperatureRelativeDegree: 2 },
        ],
        [
          gThermostat,
          'TemperatureRelative',
          { thermostatTemperatureRelativeWeight: -1 },
        ],
        [gFan, 'SetFanSpeedRelative', { fanSpeedRelativeWeight: 1 }],
        [gFan, 'SetFanSpeedRelative', { fanSpeedRelativePercent: -20 }],
      ];
      const wrong = [];
      for (const [d, command, params] of cases) {
        const given = await states(d, command, params);
        if (Object.keys(given).length)
          wrong.push(
            command +
              ' ' +
              JSON.stringify(params) +
              ': ' +
              JSON.stringify(given)
          );
      }
      assert.deepEqual(wrong, []);
    }
  );

  await t.test('Google: absolute commands answer as before', async () => {
    assert.deepEqual(await states(gLight, 'OnOff', { on: false }), {
      on: false,
    });
    assert.deepEqual(
      await states(gLight, 'BrightnessAbsolute', { brightness: 70 }),
      { brightness: 70 }
    );
    assert.deepEqual(await states(gBlind, 'OpenClose', { openPercent: 60 }), {
      openPercent: 60,
    });
    assert.deepEqual(await states(gSpeaker, 'setVolume', { volumeLevel: 35 }), {
      currentVolume: 35,
    });
    assert.deepEqual(await states(gSpeaker, 'mute', { mute: true }), {
      isMuted: true,
    });
    assert.deepEqual(
      await states(gThermostat, 'ThermostatTemperatureSetpoint', {
        thermostatTemperatureSetpoint: 21,
      }),
      { thermostatTemperatureSetpoint: 21 }
    );
  });

  await t.test(
    'Google EXECUTE: a relative change with an absolute one keeps online and the absolute value',
    async () => {
      const user = await fixtures.createUser();
      const token = await fixtures.bearerToken(user);
      const blindStored = await fixtures.createDevice(user, {
        friendlyName: 'Lounge Blind',
        capabilities: ['RangeController'],
        displayCategories: ['INTERIOR_BLIND'],
        reportState: true,
        state: { rangeValue: 40, time: new Date().toISOString() },
      });
      const lightStored = await fixtures.createDevice(user, {
        friendlyName: 'Lounge Lamp',
        capabilities: ['PowerController', 'BrightnessController'],
        displayCategories: ['LIGHT'],
        reportState: true,
        state: { power: 'OFF', brightness: 40, time: new Date().toISOString() },
      });
      // Sends one EXECUTE and acknowledges every message Node-RED gets for it
      // (one per execution)
      const run = async (stored, requestId, execution) => {
        const topic = 'command/' + user.username + '/' + stored.endpointId;
        const from = broker.published.length;
        const pending = request(app)
          .post('/api/ghome/action')
          .set('Authorization', 'Bearer ' + token)
          .send({
            requestId,
            inputs: [
              {
                intent: 'action.devices.EXECUTE',
                payload: {
                  commands: [
                    { devices: [{ id: String(stored.endpointId) }], execution },
                  ],
                },
              },
            ],
          })
          .then((r) => r);
        let published = [];
        for (let i = 0; i < 100 && published.length < execution.length; i++) {
          published = broker.published
            .slice(from)
            .filter((p) => p.topic === topic);
          if (published.length < execution.length)
            await new Promise((r) => setTimeout(r, 20));
        }
        assert.equal(published.length, execution.length, 'sent to Node-RED');
        for (const p of published) {
          broker.emit(
            'message',
            'response/' + user.username + '/' + stored.endpointId,
            Buffer.from(
              JSON.stringify({
                messageId: JSON.parse(p.message).requestId,
                success: true,
              })
            )
          );
        }
        const res = await pending;
        assert.equal(res.status, 200);
        return res.body.payload.commands;
      };
      const relative = {
        command: 'action.devices.commands.OpenCloseRelative',
        params: { openRelativePercent: 5 },
      };
      assert.deepEqual(await run(blindStored, 'relative-only', [relative]), [
        {
          ids: [String(blindStored.endpointId)],
          status: 'SUCCESS',
          states: { online: true },
        },
      ]);
      const onAndBrighter = [
        { command: 'action.devices.commands.OnOff', params: { on: true } },
        {
          command: 'action.devices.commands.BrightnessRelative',
          params: { brightnessRelativePercent: 20 },
        },
      ];
      assert.deepEqual(
        await run(lightStored, 'on-and-brighter', onAndBrighter),
        [
          {
            ids: [String(lightStored.endpointId)],
            status: 'SUCCESS',
            states: { online: true, on: true },
          },
        ]
      );
      // A relative change after an absolute one to the same value: the
      // result is not known, so the earlier value is not reported
      const setThenBrighter = [
        {
          command: 'action.devices.commands.BrightnessAbsolute',
          params: { brightness: 70 },
        },
        {
          command: 'action.devices.commands.BrightnessRelative',
          params: { brightnessRelativePercent: 20 },
        },
      ];
      assert.deepEqual(
        await run(lightStored, 'set-then-brighter', setThenBrighter),
        [
          {
            ids: [String(lightStored.endpointId)],
            status: 'SUCCESS',
            states: { online: true },
          },
        ]
      );
      // The other way round, the absolute value is the result
      assert.deepEqual(
        await run(lightStored, 'brighter-then-set', [
          setThenBrighter[1],
          setThenBrighter[0],
        ]),
        [
          {
            ids: [String(lightStored.endpointId)],
            status: 'SUCCESS',
            states: { online: true, brightness: 70 },
          },
        ]
      );
    }
  );
};
