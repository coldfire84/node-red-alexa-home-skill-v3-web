'use strict';
///////////////////////////////////////////////////////////////////////////
// Default state for new devices and newly added interfaces
///////////////////////////////////////////////////////////////////////////
// A device gets a starting state when it is created, and an interface
// ticked on an edit gets one for its properties, so Alexa and Google have
// something to show before Node-RED first reports. The Node-RED bridge
// also starts from it until the device reports (it reads the stored state
// from its device list). The service makes it; whatever state a form or
// an API client sends is ignored.
//
// An edit never replaces the stored state: one update pipeline
// (editStages) keeps every stored property, adds the defaults of newly
// ticked interfaces only where nothing is stored, and removes the
// properties of unticked interfaces. It runs on the document as it is at
// the moment of the write, so a reading Node-RED reports while the form is
// open is kept.
const {
  CELSIUS,
  FAHRENHEIT,
  temperatureScaleOf,
} = require('./temperature-scale');
const humidity = require('./humidity');
const { READINGS } = require('./readings');

// The properties each interface owns in the stored state
const CAPABILITY_PROPERTIES = Object.freeze({
  BrightnessController: ['brightness'],
  ChannelController: ['channel'],
  ColorController: ['colorHue', 'colorSaturation', 'colorBrightness'],
  ColorTemperatureController: ['colorTemperature'],
  ContactSensor: ['contact'],
  // Reported by Node-RED only: never given a default
  [humidity.CAPABILITY]: [humidity.FIELD, humidity.TIME_FIELD],
  InputController: ['input'],
  LockController: ['lock'],
  // The time of the flow's last reading (readings.js)
  MotionSensor: ['motion', READINGS.motion.timeField],
  PercentageController: ['percentage'],
  PlaybackController: ['playback'],
  PowerController: ['power'],
  RangeController: ['rangeValue'],
  Speaker: ['volume', 'mute'],
  TemperatureSensor: ['temperature', READINGS.temperature.timeField],
  // A thermostat reports its room temperature too
  ThermostatController: ['thermostatSetPoint', 'thermostatMode', 'temperature'],
});

/** The interfaces that own a state property; none for a shared one (time). */
function propertyOwners(property) {
  return Object.keys(CAPABILITY_PROPERTIES).filter((capability) =>
    CAPABILITY_PROPERTIES[capability].includes(property)
  );
}

// The starting values, as the device form has always given them
const DEFAULT_STATE = Object.freeze({
  BrightnessController: { brightness: 75 },
  // Green
  ColorController: { colorHue: 120, colorSaturation: 1, colorBrightness: 1 },
  // Warm white
  ColorTemperatureController: { colorTemperature: 2200 },
  ContactSensor: { contact: 'DETECTED' },
  LockController: { lock: 'UNLOCKED' },
  MotionSensor: { motion: 'NOT_DETECTED' },
  PercentageController: { percentage: 100 },
  PowerController: { power: 'OFF' },
  RangeController: { rangeValue: 5 },
  Speaker: { volume: 50 },
});
// A thermostat's setpoint by its scale, and its mode when it has it
const DEFAULT_SETPOINT = Object.freeze({ [CELSIUS]: 22, [FAHRENHEIT]: 74 });
// A temperature sensor's room temperature by its scale
const DEFAULT_TEMPERATURE = Object.freeze({ [CELSIUS]: 22, [FAHRENHEIT]: 72 });
const DEFAULT_THERMOSTAT_MODE = 'HEAT';

const asNumber = (value) =>
  typeof value === 'number' || (typeof value === 'string' && value.trim())
    ? Number(value)
    : NaN;

// value within the configured range min to max; as it is when the range is
// not a usable pair of numbers
function clamp(value, min, max) {
  const low = asNumber(min);
  const high = asNumber(max);
  if (!Number.isFinite(low) || !Number.isFinite(high) || low > high)
    return value;
  return Math.min(high, Math.max(low, value));
}

// The thermostat's default mode: HEAT when it is one of the configured
// modes, else the first configured mode, else none
function thermostatMode(attributes) {
  const modes = Array.isArray(attributes.thermostatModes)
    ? attributes.thermostatModes
    : [];
  if (modes.includes(DEFAULT_THERMOSTAT_MODE)) return DEFAULT_THERMOSTAT_MODE;
  return modes.length > 0 ? modes[0] : undefined;
}

/**
 * The default state of the given interfaces (no time), within the device's
 * configured ranges and modes.
 */
function defaultState(capabilities, attributes) {
  const configured =
    attributes && typeof attributes === 'object' ? attributes : {};
  const state = {};
  for (const capability of new Set(capabilities || [])) {
    Object.assign(state, DEFAULT_STATE[capability]);
    if (capability === 'TemperatureSensor')
      state.temperature =
        DEFAULT_TEMPERATURE[temperatureScaleOf({ attributes: configured })];
    if (capability === 'ThermostatController') {
      const range = configured.temperatureRange || {};
      const scale = temperatureScaleOf({ attributes: configured });
      state.thermostatSetPoint = clamp(
        DEFAULT_SETPOINT[scale],
        range.temperatureMin,
        range.temperatureMax
      );
      const mode = thermostatMode(configured);
      if (mode !== undefined) state.thermostatMode = mode;
    }
  }
  if (state.colorTemperature !== undefined) {
    const range = configured.colorTemperatureRange || {};
    state.colorTemperature = clamp(
      state.colorTemperature,
      range.temperatureMinK,
      range.temperatureMaxK
    );
  }
  return state;
}

/** The state of a new device: its defaults, at time now (ISO text). */
function createState(device, now) {
  return Object.assign(
    { time: now },
    defaultState(device.capabilities, device.attributes)
  );
}

/**
 * The update pipeline stages for the state of an edited device, in order:
 * (1) a thermostat's or temperature sensor's setpoint and temperature (and
 * the time of that reading) are removed when its scale changes, as they
 * were in the old scale; (2) the
 * defaults of newly ticked interfaces are merged under the stored state, so
 * every stored property (0 and false too) wins; (3) the properties of
 * unticked interfaces are removed. previous: the stored device as read;
 * next: its capabilities and attributes as saved; now: ISO text, the time
 * for a device that had no state.
 */
function editStages(previous, next, now) {
  const stages = [];
  if (temperatureScaleOf(previous) !== temperatureScaleOf(next))
    stages.push({
      $unset: [
        'state.thermostatSetPoint',
        'state.temperature',
        'state.' + READINGS.temperature.timeField,
      ],
    });
  const before = new Set(previous.capabilities || []);
  const added = (next.capabilities || []).filter((c) => !before.has(c));
  stages.push({
    $set: {
      state: {
        $mergeObjects: [
          {
            $literal: createState(
              { capabilities: added, attributes: next.attributes },
              now
            ),
          },
          { $ifNull: ['$state', {}] },
        ],
      },
    },
  });
  // A property goes only when no interface still ticked owns it
  const kept = new Set(next.capabilities || []);
  const removed = [
    ...new Set(
      Object.keys(CAPABILITY_PROPERTIES)
        .filter((capability) => !kept.has(capability))
        .flatMap((capability) => CAPABILITY_PROPERTIES[capability])
    ),
  ]
    .filter((property) => !propertyOwners(property).some((c) => kept.has(c)))
    .map((property) => 'state.' + property);
  if (removed.length > 0) stages.push({ $unset: removed });
  return stages;
}

module.exports = {
  CAPABILITY_PROPERTIES,
  propertyOwners,
  DEFAULT_STATE,
  DEFAULT_SETPOINT,
  DEFAULT_TEMPERATURE,
  DEFAULT_THERMOSTAT_MODE,
  defaultState,
  createState,
  editStages,
};
