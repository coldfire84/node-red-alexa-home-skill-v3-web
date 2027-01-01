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
};
