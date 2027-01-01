'use strict';
// Stored devices for the spec tests: every device type and capability
// combination the portal form allows (devices.ejs checkType and saveDevice,
// device-modal.ejs), each with state reporting on and off, plus stored data
// the form or the devices API could save before the server checked it.

const ALL = [
  'BrightnessController',
  'ChannelController',
  'ColorController',
  'ColorTemperatureController',
  'ContactSensor',
  'HumiditySensor',
  'InputController',
  'LockController',
  'MotionSensor',
  'PercentageController',
  'PlaybackController',
  'PowerController',
  'RangeController',
  'SceneController',
  'Speaker',
  'StepSpeaker',
  'TemperatureSensor',
  'ThermostatController',
];

/**
 * The state the service stores for new devices (services/default-state.js),
 * plus a humidity reading: humidity has no default, so a device with the
 * interface is given one as Node-RED would report it.
 */
function stateFor(capabilities, scale) {
  const state = { time: '2026-12-22T10:00:00.000Z' };
  for (const c of capabilities) {
    if (c === 'BrightnessController') state.brightness = 75;
    if (c === 'ColorController')
      Object.assign(state, {
        colorHue: 120,
        colorSaturation: 1,
        colorBrightness: 1,
      });
    if (c === 'ColorTemperatureController') state.colorTemperature = 2200;
    if (c === 'ContactSensor') state.contact = 'DETECTED';
    if (c === 'MotionSensor') state.motion = 'NOT_DETECTED';
    if (c === 'LockController') state.lock = 'UNLOCKED';
    if (c === 'PercentageController') state.percentage = 100;
    if (c === 'PowerController') state.power = 'OFF';
    if (c === 'RangeController') state.rangeValue = 5;
    if (c === 'Speaker') Object.assign(state, { volume: 50, mute: false });
    if (c === 'TemperatureSensor') state.temperature = 22;
    if (c === 'ThermostatController')
      Object.assign(state, {
        thermostatSetPoint: scale === 'FAHRENHEIT' ? 74 : 22,
        thermostatMode: 'HEAT',
        temperature: 21,
      });
    if (c === 'InputController') state.input = 'HDMI1';
    if (c === 'HumiditySensor') state.humidity = 45;
  }
  return state;
}

/** A device as the portal saves it. */
function device(type, capabilities, extra = {}) {
  const attributes = {};
  if (extra.roomHint !== undefined) attributes.roomHint = extra.roomHint;
  if (extra.googleDeviceType !== undefined)
    attributes.googleDeviceType = extra.googleDeviceType;
  const scale = extra.scale !== undefined ? extra.scale : 'CELSIUS';
  if (capabilities.includes('ThermostatController')) {
    attributes.temperatureRange = {
      temperatureMin: '10',
      temperatureMax: '30',
    };
    attributes.temperatureScale = scale;
    attributes.thermostatModes = extra.modes || ['AUTO', 'COOL', 'HEAT'];
  }
  if (capabilities.includes('TemperatureSensor'))
    attributes.temperatureScale = scale;
  if (capabilities.includes('ColorController'))
    attributes.commandOnlyColorSetting = false;
  if (capabilities.includes('ColorTemperatureController')) {
    attributes.colorTemperatureRange = {
      temperatureMinK: extra.minK !== undefined ? extra.minK : '2200',
      temperatureMaxK: extra.maxK !== undefined ? extra.maxK : '6500',
    };
    attributes.commandOnlyColorSetting = false;
  }
  if (capabilities.includes('SceneController'))
    attributes.sceneReversible = false;
  if (capabilities.includes('LockController'))
    Object.assign(
      attributes,
      extra.pin
        ? { require2FA: true, pin: '4821', type2FA: 'pin' }
        : { require2FA: false }
    );
  if (extra.noScale) delete attributes.temperatureScale;
  return {
    friendlyName: extra.name || 'Device',
    description:
      extra.description !== undefined ? extra.description : 'Node-RED device',
    capabilities,
    displayCategories: Array.isArray(type) ? type : [type],
    reportState: 'reportState' in extra ? extra.reportState : true,
    attributes,
    state: stateFor(capabilities, scale),
  };
}

function subsets(list) {
  const out = [[]];
  for (const x of list) for (const s of out.slice()) out.push([...s, x]);
  return out;
}

/** [label, device] for every combination the portal allows. */
function portalDevices() {
  const out = [];
  const add = (label, d) => out.push([label, d]);
  for (const rs of [true, false]) {
    const o = { reportState: rs };
    add('scene', device('ACTIVITY_TRIGGER', ['SceneController'], o));
    add('contact sensor', device('CONTACT_SENSOR', ['ContactSensor'], o));
    add('exterior blind', device('EXTERIOR_BLIND', ['RangeController'], o));
    add('interior blind', device('INTERIOR_BLIND', ['RangeController'], o));
    add(
      'curtain',
      device(
        'INTERIOR_BLIND',
        ['RangeController'],
        Object.assign({ googleDeviceType: 'CURTAIN' }, o)
      )
    );
    for (const s of subsets(['PowerController', 'RangeController']).filter(
      (x) => x.length
    ))
      add('fan ' + s.join('+'), device('FAN', s, o));
    for (const s of subsets([
      'BrightnessController',
      'ColorController',
      'ColorTemperatureController',
    ]))
      add(
        'light ' + ['PowerController', ...s].join('+'),
        device('LIGHT', ['PowerController', ...s], o)
      );
    add('motion sensor', device('MOTION_SENSOR', ['MotionSensor'], o));
    add('lock', device('SMARTLOCK', ['LockController'], o));
    add(
      'lock with PIN',
      device('SMARTLOCK', ['LockController'], Object.assign({ pin: true }, o))
    );
    add('plug', device('SMARTPLUG', ['PowerController'], o));
    add('switch', device('SWITCH', ['PowerController'], o));
    add('speaker', device('SPEAKER', ['Speaker'], o));
    add('step speaker', device('SPEAKER', ['StepSpeaker'], o));
    add(
      'temperature sensor',
      device('TEMPERATURE_SENSOR', ['TemperatureSensor'], o)
    );
    add(
      'temperature sensor with humidity',
      device('TEMPERATURE_SENSOR', ['TemperatureSensor', 'HumiditySensor'], o)
    );
    add(
      'temperature sensor in Fahrenheit',
      device(
        'TEMPERATURE_SENSOR',
        ['TemperatureSensor'],
        Object.assign({ scale: 'FAHRENHEIT' }, o)
      )
    );
    for (const s of subsets([
      'TemperatureSensor',
      'HumiditySensor',
      'PowerController',
      'PercentageController',
      'RangeController',
    ]).filter(
      (x) =>
        !(x.includes('PercentageController') && x.includes('RangeController'))
    )) {
      add(
        'thermostat ' + ['ThermostatController', ...s].join('+'),
        device(
          s.includes('TemperatureSensor')
            ? ['TEMPERATURE_SENSOR', 'THERMOSTAT']
            : 'THERMOSTAT',
          ['ThermostatController', ...s],
          o
        )
      );
    }
    for (const sp of [[], ['Speaker'], ['StepSpeaker']]) {
      for (const s of subsets([
        'ChannelController',
        'InputController',
        'PowerController',
      ]))
        add(
          'TV ' + ['PlaybackController', ...s, ...sp].join('+'),
          device('TV', ['PlaybackController', ...s, ...sp], o)
        );
    }
  }
  add(
    'thermostat with every mode',
    device('THERMOSTAT', ['ThermostatController'], {
      modes: ['AUTO', 'COOL', 'HEAT', 'ECO', 'ON', 'OFF'],
    })
  );
  add(
    'thermostat heat only',
    device('THERMOSTAT', ['ThermostatController'], { modes: ['HEAT'] })
  );
  add(
    'thermostat cool and off',
    device('THERMOSTAT', ['ThermostatController'], { modes: ['COOL', 'OFF'] })
  );
  add(
    'thermostat in Fahrenheit',
    device('THERMOSTAT', ['ThermostatController'], { scale: 'FAHRENHEIT' })
  );
  add(
    'light with a room',
    device('LIGHT', ['PowerController'], { roomHint: 'Kitchen' })
  );
  for (const c of ALL) add('other ' + c, device('OTHER', [c]));
  add('other with every capability', device('OTHER', ALL));
  return out;
}

/**
 * [label, device, expected] for stored data saved before the server checked
 * it. expected.alexa: 'skipped' (left out of messages to Alexa) or
 * 'repaired' (sent, corrected); expected.google: 'sent' or 'left out'.
 */
function storedProblems() {
  const base = () => device('SWITCH', ['PowerController']);
  return [
    [
      'empty description',
      Object.assign(base(), { description: '' }),
      { alexa: 'repaired' },
    ],
    [
      'blank description',
      Object.assign(base(), { description: '   ' }),
      { alexa: 'repaired' },
    ],
    [
      'description over 128 characters',
      Object.assign(base(), { description: 'Lamp in the hall '.repeat(10) }),
      { alexa: 'repaired' },
    ],
    [
      'name over 128 characters',
      Object.assign(base(), { friendlyName: 'N'.repeat(129) }),
      { alexa: 'skipped' },
    ],
    [
      'no type',
      Object.assign(base(), { displayCategories: [] }),
      { alexa: 'repaired' },
    ],
    [
      'unknown type',
      Object.assign(base(), { displayCategories: ['SPACESHIP'] }),
      { alexa: 'repaired' },
    ],
    [
      'no reportState',
      (() => {
        const d = base();
        delete d.reportState;
        return d;
      })(),
      { alexa: 'repaired' },
    ],
    [
      'reportState null',
      Object.assign(base(), { reportState: null }),
      { alexa: 'repaired' },
    ],
    [
      'unknown capability',
      Object.assign(device('OTHER', ['PowerController', 'ModeController']), {}),
      { alexa: 'repaired' },
    ],
    [
      'repeated capability',
      device('LIGHT', ['PowerController', 'PowerController']),
      { alexa: 'repaired' },
    ],
    [
      'thermostat form default (AUTO only)',
      device('THERMOSTAT', ['ThermostatController'], { modes: ['AUTO'] }),
      { alexa: 'repaired' },
    ],
    [
      'thermostat with no modes',
      device('THERMOSTAT', ['ThermostatController'], { modes: [] }),
      { alexa: 'repaired' },
    ],
    [
      'thermostat with only ON',
      device('THERMOSTAT', ['ThermostatController'], { modes: ['ON'] }),
      { alexa: 'repaired' },
    ],
    [
      'thermostat with no scale',
      device('THERMOSTAT', ['ThermostatController'], { noScale: true }),
      { alexa: 'repaired' },
    ],
    [
      'thermostat with no attributes',
      Object.assign(device('THERMOSTAT', ['ThermostatController']), {
        attributes: undefined,
      }),
      { alexa: 'repaired' },
    ],
    [
      'colour temperature range left empty',
      device('LIGHT', ['PowerController', 'ColorTemperatureController'], {
        minK: '',
        maxK: '',
      }),
      { alexa: 'repaired' },
    ],
    [
      "state input with Amazon's name",
      Object.assign(device('TV', ['InputController']), {
        state: { input: 'HDMI 2', time: '2026-12-22T10:00:00.000Z' },
      }),
      { alexa: 'repaired' },
    ],
    [
      'empty cookie',
      Object.assign(base(), { cookie: {} }),
      { alexa: 'repaired' },
    ],
  ];
}

module.exports = { ALL, device, portalDevices, storedProblems, stateFor };
