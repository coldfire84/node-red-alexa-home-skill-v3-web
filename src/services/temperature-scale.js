'use strict';
///////////////////////////////////////////////////////////////////////////
// Thermostat and sensor temperatures, in the device's own scale
///////////////////////////////////////////////////////////////////////////
// Every temperature is kept in the scale the device was saved with: the
// flows, the Node-RED bridge and the stored state all use it. Only the
// edges of this service convert, and this module is the one place that
// does:
// - Google: "Temperatures can be set in Fahrenheit by the user, but all
//   temperature values in commands and states are in Celsius"
//   (developers.home.google.com/cloud-to-cloud/traits/temperaturesetting).
//   Setpoints from Google are converted to the device's scale before they
//   are checked and sent to Node-RED, and stored values are converted to
//   Celsius for QUERY, Report State and EXECUTE answers.
// - Alexa: a setpoint or a change may come in either scale
//   (Alexa.ThermostatController), so it is converted to the device's scale
//   before the range check and before it is sent to Node-RED.
// A value is converted at full precision, checked against the device's
// range by the caller, and only then rounded to the device's step. Values
// that need no conversion are passed on exactly as they came.

const CELSIUS = 'CELSIUS';
const FAHRENHEIT = 'FAHRENHEIT';
const FAHRENHEIT_OFFSET = 32;
const FAHRENHEIT_PER_CELSIUS = 9 / 5;
// Google's setpoint "Supports up to one decimal place"
const TEMPERATURE_DECIMALS = 1;
// Google's range is given to the same precision, rounded inwards
const RANGE_DECIMALS = TEMPERATURE_DECIMALS;
// A conversion that should land on a tenth can land a hair past it (86 F
// is 30.000000000000004 C): values are first rounded to this many decimals
const CONVERSION_DECIMALS = 9;
// What a converted value is rounded to: half a degree Celsius, or a whole
// degree Fahrenheit, the steps thermostats commonly offer
const TEMPERATURE_STEP = Object.freeze({ [CELSIUS]: 0.5, [FAHRENHEIT]: 1 });

/** The device's temperature scale; Celsius when none is stored. */
function temperatureScaleOf(device) {
  const attributes = (device && device.attributes) || {};
  return scaleName(attributes.temperatureScale) === FAHRENHEIT
    ? FAHRENHEIT
    : CELSIUS;
}

/** CELSIUS or FAHRENHEIT for a scale named in any case, else undefined. */
function scaleName(scale) {
  const name = String(scale || '').toUpperCase();
  return name === CELSIUS || name === FAHRENHEIT ? name : undefined;
}

// A temperature from one scale to the other, at full precision
function convert(value, from, to) {
  if (from === to) return value;
  return to === FAHRENHEIT
    ? value * FAHRENHEIT_PER_CELSIUS + FAHRENHEIT_OFFSET
    : (value - FAHRENHEIT_OFFSET) / FAHRENHEIT_PER_CELSIUS;
}

// A change of temperature: the same as a temperature, without the offset
function convertChange(change, from, to) {
  if (from === to) return change;
  return to === FAHRENHEIT
    ? change * FAHRENHEIT_PER_CELSIUS
    : change / FAHRENHEIT_PER_CELSIUS;
}

const roundToStep = (value, scale) =>
  Math.round(value / TEMPERATURE_STEP[scale]) * TEMPERATURE_STEP[scale];

/**
 * A setpoint given in fromScale, for the device: { exact, value, scale }.
 * exact is the full-precision value in the device's scale, for the range
 * check; value is what Node-RED is sent, rounded to the device's step when
 * it was converted. A scale other than Celsius or Fahrenheit is left as it
 * came, as before.
 */
function setpointForDevice(value, fromScale, device) {
  const scale = temperatureScaleOf(device);
  const from = scaleName(fromScale);
  if (from === undefined || from === scale)
    return {
      exact: value,
      value,
      scale: from === undefined ? fromScale : scale,
    };
  const exact = convert(value, from, scale);
  return { exact, value: roundToStep(exact, scale), scale };
}

/**
 * A change of setpoint given in fromScale, for the device, as
 * setpointForDevice. A change that was asked for is never rounded away: it
 * becomes at least one step, in the same direction.
 */
function changeForDevice(change, fromScale, device) {
  const scale = temperatureScaleOf(device);
  const from = scaleName(fromScale);
  if (from === undefined || from === scale)
    return {
      exact: change,
      value: change,
      scale: from === undefined ? fromScale : scale,
    };
  const exact = convertChange(change, from, scale);
  let rounded = roundToStep(exact, scale);
  if (rounded === 0 && exact !== 0)
    rounded = Math.sign(exact) * TEMPERATURE_STEP[scale];
  return { exact, value: rounded, scale };
}

// A configured range limit as a number (forms store text); NaN for none
const rangeLimit = (value) =>
  typeof value === 'number' || (typeof value === 'string' && value.trim())
    ? Number(value)
    : NaN;

/**
 * Whether every one of values (in the device's scale) is within the
 * device's configured temperature range; a limit that is not configured
 * does not apply, but a value that is not a finite number (a conversion of
 * 1e308) is never within it. Callers pass both the full-precision target and the one
 * Node-RED would be sent, so rounding to the step never takes a setpoint
 * past a limit.
 */
function withinRange(values, device) {
  const range =
    (device && device.attributes && device.attributes.temperatureRange) || {};
  const min = rangeLimit(range.temperatureMin);
  const max = rangeLimit(range.temperatureMax);
  return values.every(
    (value) => Number.isFinite(value) && !(value < min) && !(value > max)
  );
}

/**
 * The device's configured temperature range in Celsius, for Google:
 * { minThresholdCelsius, maxThresholdCelsius }, or undefined unless both
 * limits are numbers and min < max (the rule of device-rules.js). A
 * Fahrenheit range is converted and rounded inwards to RANGE_DECIMALS, so
 * every setpoint within it converts back within the stored range; a limit
 * that is a whole tenth of a degree Celsius is kept exactly. With one
 * setpoint left after rounding (50 to 50.1 F, only 10.0 C) the range is
 * that setpoint (min = max), and EXECUTE takes only it. With none (50.02
 * to 50.08 F) it is undefined, Google is given no range, and EXECUTE
 * refuses every setpoint (noSetpoint, valueOutOfRange). Either way nothing
 * outside the stored range is sent.
 */
function celsiusRange(device) {
  const rounded = roundedRange(device);
  return rounded && rounded.minThresholdCelsius <= rounded.maxThresholdCelsius
    ? rounded
    : undefined;
}

/**
 * Whether the device has a valid stored range with no setpoint Google can
 * give within it (none left after rounding to RANGE_DECIMALS).
 */
function noSetpoint(device) {
  const rounded = roundedRange(device);
  return Boolean(
    rounded && rounded.minThresholdCelsius > rounded.maxThresholdCelsius
  );
}

// The stored range in Celsius, rounded inwards (min may pass max), or
// undefined unless both limits are numbers and min < max
function roundedRange(device) {
  const range =
    (device && device.attributes && device.attributes.temperatureRange) || {};
  const min = rangeLimit(range.temperatureMin);
  const max = rangeLimit(range.temperatureMax);
  if (!Number.isFinite(min) || !Number.isFinite(max) || !(min < max))
    return undefined;
  if (temperatureScaleOf(device) === CELSIUS)
    return { minThresholdCelsius: min, maxThresholdCelsius: max };
  const factor = 10 ** RANGE_DECIMALS;
  const scaled = (value) =>
    Number(
      (convert(value, FAHRENHEIT, CELSIUS) * factor).toFixed(
        CONVERSION_DECIMALS
      )
    );
  const low = Math.ceil(scaled(min)) / factor;
  const high = Math.floor(scaled(max)) / factor;
  return { minThresholdCelsius: low, maxThresholdCelsius: high };
}

/**
 * A stored temperature of the device, in Celsius for Google: converted and
 * given to one decimal for a Fahrenheit device, as stored otherwise.
 */
function toCelsius(value, device) {
  if (temperatureScaleOf(device) === CELSIUS) return value;
  const factor = 10 ** TEMPERATURE_DECIMALS;
  return Math.round(convert(value, FAHRENHEIT, CELSIUS) * factor) / factor;
}

module.exports = {
  CELSIUS,
  FAHRENHEIT,
  TEMPERATURE_STEP,
  temperatureScaleOf,
  scaleName,
  setpointForDevice,
  changeForDevice,
  withinRange,
  celsiusRange,
  noSetpoint,
  toCelsius,
};
