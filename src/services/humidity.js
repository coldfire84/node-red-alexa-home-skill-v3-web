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

/** The sample time of the stored humidity. */
const sampleTime = (state) =>
  state ? state[TIME_FIELD] || state.time : undefined;

module.exports = {
  HUMIDITY_PERCENT,
  CAPABILITY,
  FIELD,
  TIME_FIELD,
  isHumidity,
  hasHumidity,
  sampleTime,
};
