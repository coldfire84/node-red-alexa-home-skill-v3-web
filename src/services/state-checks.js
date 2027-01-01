'use strict';
///////////////////////////////////////////////////////////////////////////
// The checks for state values that Node-RED's bridge may be given back
///////////////////////////////////////////////////////////////////////////
// A reported value is stored only when it passes its check (state.js), and
// a stored value is given back to the bridge only when it still passes
// (bridge-details.js): values saved before the checks existed, or by the
// old device form, are left out rather than restored.

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const between = (min, max) => (value) =>
  isNumber(value) && value >= min && value <= max;

const PERCENT = between(0, 100);
// Kelvin, as Alexa.ColorTemperatureController accepts
const COLOR_TEMPERATURE_KELVIN = between(0, 10000);

const STATE_CHECKS = Object.freeze({
  brightness: PERCENT,
  percentage: PERCENT,
  rangeValue: isNumber,
  colorTemperature: COLOR_TEMPERATURE_KELVIN,
  thermostatSetPoint: isNumber,
  volume: isNumber,
});

/** Whether a value passes the check for its state property. */
const isValidState = (property, value) =>
  Object.hasOwn(STATE_CHECKS, property) && STATE_CHECKS[property](value);

module.exports = { STATE_CHECKS, isValidState };
