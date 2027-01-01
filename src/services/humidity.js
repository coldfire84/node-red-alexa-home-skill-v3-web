'use strict';
///////////////////////////////////////////////////////////////////////////
// Humidity: the rules in one place
///////////////////////////////////////////////////////////////////////////
// Temperature sensors and thermostats may tick the Humidity interface
// (HumiditySensor). A flow then sends `humidity`, the relative humidity in
// percent, to the state node. Alexa gets it as Alexa.HumiditySensor
// relativeHumidity, "a number (double) between 0 and 100, inclusive"
// (developer.amazon.com/en-US/docs/alexa/device-apis/
// alexa-humiditysensor.html); Google gets it as a thermostat's
// thermostatHumidityAmbient, "Value must be between 0 and 100"
// (developers.home.google.com/cloud-to-cloud/traits/temperaturesetting).
// Every reader checks the stored value with isHumidity, so a bad stored
// value is never sent or shown, and no value is made up before the first
// reading.

const HUMIDITY_PERCENT = Object.freeze({ min: 0, max: 100 });
const CAPABILITY = 'HumiditySensor';
const FIELD = 'humidity';
// When the stored humidity last changed. Written by the service only, so
// Alexa's timeOfSample for humidity is its own, not the time of a later
// temperature reading
const TIME_FIELD = 'humidityTime';
// Google's humidityAmbientPercent: "Value must be between 1 and 100"
// (developers.home.google.com/cloud-to-cloud/traits/humiditysetting), an
// integer
const HUMIDITY_GOOGLE_MIN = 1;

/** A relative humidity this service accepts and sends. */
const isHumidity = (value) =>
  typeof value === 'number' &&
  Number.isFinite(value) &&
  value >= HUMIDITY_PERCENT.min &&
  value <= HUMIDITY_PERCENT.max;

/** Whether the device has the Humidity interface ticked. */
const hasHumidity = (device) =>
  Boolean(device) &&
  Array.isArray(device.capabilities) &&
  device.capabilities.includes(CAPABILITY);

/**
 * A stored humidity as Google's humidityAmbientPercent: rounded to a whole
 * percent, or undefined for none (below HUMIDITY_GOOGLE_MIN, or not a
 * valid reading).
 */
function googleAmbientPercent(value) {
  if (!isHumidity(value)) return undefined;
  const percent = Math.round(value);
  return percent >= HUMIDITY_GOOGLE_MIN ? percent : undefined;
}

/** The sample time of the stored humidity. */
const sampleTime = (state) =>
  state ? state[TIME_FIELD] || state.time : undefined;

module.exports = {
  HUMIDITY_PERCENT,
  CAPABILITY,
  FIELD,
  TIME_FIELD,
  HUMIDITY_GOOGLE_MIN,
  isHumidity,
  googleAmbientPercent,
  hasHumidity,
  sampleTime,
};
