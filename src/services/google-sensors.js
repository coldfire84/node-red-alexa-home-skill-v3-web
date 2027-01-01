'use strict';
///////////////////////////////////////////////////////////////////////////
// Google sensors: the rules for every device Google gets as a SENSOR
///////////////////////////////////////////////////////////////////////////
// Google's sensor guide (developers.home.google.com/cloud-to-cloud/guides/
// sensor): "Sensors that report data covered by another trait should use
// that trait with the queryOnly* attribute for that trait set to true".
// Each sensor interface gives one trait, with its attributes and its
// states. A trait's state is given only when it is complete and known
// (readings.js), so Home Graph (which "overwrites all data for that
// trait") is never sent half a trait or a starting value. Sensors take no
// commands (func-ghome.js refuses them). See
// docs/decisions/0009-google-sensors-and-known-readings.md.
const humidity = require('./humidity');
const readings = require('./readings');
const {
  FAHRENHEIT,
  temperatureScaleOf,
  toCelsius,
} = require('./temperature-scale');

const TRAIT = 'action.devices.traits.';
// The trait for temperature sensors: TemperatureSetting ("Use for climate
// temperatures (ambient air)"), or the recorded fallback,
// TemperatureControl, should Google read the first badly
const SENSOR_TEMPERATURE_TRAIT = 'TemperatureSetting';
// The fallback's fixed range, wide enough for rooms and outdoors
const SENSOR_RANGE_CELSIUS = Object.freeze({ min: -50, max: 60 });
// Google has no sensor type for these categories of its own: they are
// shown only while the google-sensors flag allows (config/features.js)
const FLAGGED_CATEGORIES = Object.freeze([
  'MOTION_SENSOR',
  'TEMPERATURE_SENSOR',
]);

// A contact sensor: Alexa's DETECTED is open ("the two pieces of the
// sensor aren't in contact"), NOT_DETECTED closed
const CONTACT_TO_OPEN_PERCENT = Object.freeze({
  DETECTED: 100,
  NOT_DETECTED: 0,
});
// occupancy: "OCCUPIED: The device detects occupancy", "UNOCCUPIED: The
// device does not detect occupancy"
const MOTION_TO_OCCUPANCY = Object.freeze({
  DETECTED: 'OCCUPIED',
  NOT_DETECTED: 'UNOCCUPIED',
});

const stateOf = (device) => (device && device.state) || {};

/** Google's unit letter for the device's temperature scale. */
const temperatureUnit = (device) =>
  temperatureScaleOf(device) === FAHRENHEIT ? 'F' : 'C';

/** The stored temperature in Celsius when it is a known reading. */
function ambientCelsius(device) {
  const temperature = stateOf(device).temperature;
  if (!Number.isFinite(temperature)) return undefined;
  if (!readings.isKnown(device, 'temperature')) return undefined;
  return toCelsius(temperature, device);
}

const withinSensorRange = (celsius) =>
  celsius >= SENSOR_RANGE_CELSIUS.min && celsius <= SENSOR_RANGE_CELSIUS.max;

// The temperature trait, by name
const TEMPERATURE_RULES = Object.freeze({
  // queryOnlyTemperatureSetting: "the device can only be queried for state
  // information, and cannot be controlled"; the unit is required. No modes
  // and no range: nothing can be set
  TemperatureSetting: Object.freeze({
    trait: TRAIT + 'TemperatureSetting',
    attributes: (device) => ({
      queryOnlyTemperatureSetting: true,
      thermostatTemperatureUnit: temperatureUnit(device),
    }),
    states: (device) => {
      const celsius = ambientCelsius(device);
      return celsius === undefined
        ? undefined
        : { thermostatTemperatureAmbient: celsius };
    },
    required: true,
  }),
  // temperatureRange and temperatureUnitForUX are required; a reading
  // outside the range is not given
  TemperatureControl: Object.freeze({
    trait: TRAIT + 'TemperatureControl',
    attributes: (device) => ({
      queryOnlyTemperatureControl: true,
      temperatureUnitForUX: temperatureUnit(device),
      temperatureRange: {
        minThresholdCelsius: SENSOR_RANGE_CELSIUS.min,
        maxThresholdCelsius: SENSOR_RANGE_CELSIUS.max,
      },
    }),
    states: (device) => {
      const celsius = ambientCelsius(device);
      return celsius === undefined || !withinSensorRange(celsius)
        ? undefined
        : { temperatureAmbientCelsius: celsius };
    },
    required: true,
  }),
});

// Per sensor interface: its trait, the trait's attributes and states, and
// whether QUERY needs its state (required) before the device is ready
const OTHER_RULES = Object.freeze({
  // "window sensors should use the OpenClose trait with the
  // queryOnlyOpenClose attribute set to true"; open or closed only. A
  // contact sensor with no reading yet has always been answered without
  // openPercent, so it is not required
  ContactSensor: Object.freeze({
    trait: TRAIT + 'OpenClose',
    attributes: () => ({
      discreteOnlyOpenClose: true,
      queryOnlyOpenClose: true,
    }),
    states: (device) => {
      const contact = stateOf(device).contact;
      return Object.hasOwn(CONTACT_TO_OPEN_PERCENT, contact)
        ? { openPercent: CONTACT_TO_OPEN_PERCENT[contact] }
        : undefined;
    },
    required: false,
  }),
  // queryOnlyHumiditySetting; no setpoint range, as nothing can be set.
  // Humidity has no starting value, so every stored one is a reading
  [humidity.CAPABILITY]: Object.freeze({
    trait: TRAIT + 'HumiditySetting',
    attributes: () => ({ queryOnlyHumiditySetting: true }),
    states: (device) => {
      const percent = humidity.googleAmbientPercent(
        stateOf(device)[humidity.FIELD]
      );
      return percent === undefined
        ? undefined
        : { humidityAmbientPercent: percent };
    },
    required: true,
  }),
  // No occupancySensorConfiguration: the service does not know how the
  // sensor detects motion (as Home Assistant sends it). No commands
  MotionSensor: Object.freeze({
    trait: TRAIT + 'OccupancySensing',
    attributes: () => ({}),
    states: (device) => {
      const motion = stateOf(device).motion;
      if (!readings.isKnown(device, 'motion')) return undefined;
      return Object.hasOwn(MOTION_TO_OCCUPANCY, motion)
        ? { occupancy: MOTION_TO_OCCUPANCY[motion] }
        : undefined;
    },
    required: true,
  }),
});

/**
 * The sensor rules with temperatureTrait (a key of TEMPERATURE_RULES) for
 * temperature sensors. The module's own functions use
 * SENSOR_TEMPERATURE_TRAIT.
 */
function createSensorRules(temperatureTrait) {
  const rules = Object.assign(
    {
      [readings.READINGS.temperature.capability]:
        TEMPERATURE_RULES[temperatureTrait],
    },
    OTHER_RULES
  );
  const rulesOfTraits = (traits) =>
    Object.values(rules).filter((rule) => traits.includes(rule.trait));
  return {
    /** The Google trait for a sensor interface, or undefined for none. */
    sensorTrait: (capability) =>
      Object.hasOwn(rules, capability) ? rules[capability].trait : undefined,
    /** The SYNC attributes of a sensor with these traits. */
    sensorAttributes: (traits, device) =>
      Object.assign(
        {},
        ...rulesOfTraits(traits).map((rule) => rule.attributes(device))
      ),
    /** The states of the traits whose state is complete and known. */
    sensorStates: (traits, device) =>
      Object.assign(
        {},
        ...rulesOfTraits(traits).map((rule) => rule.states(device) || {})
      ),
    /** Whether a trait QUERY needs has no complete state yet. */
    notReady: (traits, device) =>
      rulesOfTraits(traits).some(
        (rule) => rule.required && rule.states(device) === undefined
      ),
  };
}

/** Whether the sensor is shown only while the flag allows. */
const behindFlag = (device) =>
  Array.isArray(device.displayCategories) &&
  device.displayCategories.some((c) => FLAGGED_CATEGORIES.includes(c));

module.exports = Object.assign(createSensorRules(SENSOR_TEMPERATURE_TRAIT), {
  SENSOR_TEMPERATURE_TRAIT,
  SENSOR_RANGE_CELSIUS,
  FLAGGED_CATEGORIES,
  MOTION_TO_OCCUPANCY,
  createSensorRules,
  temperatureUnit,
  behindFlag,
});
