'use strict';
///////////////////////////////////////////////////////////////////////////
// Known readings: whether a stored reading came from a flow
///////////////////////////////////////////////////////////////////////////
// A new temperature or motion sensor gets a starting value
// (default-state.js), so Alexa and the Node-RED bridge have something to
// start from. That value is not a reading, so it is not passed on where a
// reading is expected (Google's sensors, func-ghome.js). A reading counts
// as known once a flow has reported one: the service then stores the time
// of that report next to it (like humidityTime). Humidity has no default,
// so every stored humidity is a reading (humidity.js).

// Readings that get a default (default-state.js) and count as known only
// once a flow has reported one; each gets a time the service writes
const READINGS = Object.freeze({
  temperature: Object.freeze({
    capability: 'TemperatureSensor',
    timeField: 'temperatureTime',
  }),
  motion: Object.freeze({
    capability: 'MotionSensor',
    timeField: 'motionTime',
  }),
});

const hasCapability = (device, capability) =>
  Boolean(device) &&
  Array.isArray(device.capabilities) &&
  device.capabilities.includes(capability);

/**
 * Marks the readings a valid report carries on device.state (the state
 * after the report): the time field is set to now when the value differs
 * from the stored one, or when no time is stored yet. Only for a device
 * with the reading's interface. carried: the field names of the report;
 * stored: the stored state before the report; now: ISO text.
 */
function stamp(device, carried, stored, now) {
  const before = stored || {};
  for (const [field, reading] of Object.entries(READINGS)) {
    if (!carried.includes(field)) continue;
    if (!hasCapability(device, reading.capability)) continue;
    if (
      device.state[field] !== before[field] ||
      before[reading.timeField] === undefined
    )
      device.state[reading.timeField] = now;
  }
}

/**
 * Whether the stored value of field (a key of READINGS) is a reading: true
 * for a device without the reading's interface (it gets no default), or
 * when the time field is stored.
 */
function isKnown(device, field) {
  const reading = READINGS[field];
  if (!hasCapability(device, reading.capability)) return true;
  const state = (device && device.state) || {};
  return state[reading.timeField] !== undefined;
}

module.exports = { READINGS, stamp, isKnown };
