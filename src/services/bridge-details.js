'use strict';
///////////////////////////////////////////////////////////////////////////
// What the Node-RED bridge is given back with its device list
///////////////////////////////////////////////////////////////////////////
// The add-in's device list (GET /api/v1/devices with Basic auth) carries,
// for each device, `bridge`: the last stored values a state node can build
// on (a relative change such as "brighter" adds to the brightness it
// knows), and the device's temperature scale. After Node-RED starts, the
// bridge uses these until the flow reports. Only values that still pass the
// state checks (state-checks.js), for interfaces the device still has, are
// given; `bridge` is left out when there is nothing to give. Alexa's list
// (bearer) never has it.
const { CAPABILITY_PROPERTIES } = require('./default-state');
const { isValidState } = require('./state-checks');
const { temperatureScaleOf } = require('./temperature-scale');

// The values a relative change builds on
const RESTORABLE_PROPERTIES = Object.freeze([
  'brightness',
  'percentage',
  'rangeValue',
  'colorTemperature',
  'thermostatSetPoint',
  'volume',
]);
// Interfaces whose values are in the device's temperature scale
const SCALED_INTERFACES = Object.freeze([
  'ThermostatController',
  'TemperatureSensor',
]);

/** The device's `bridge` details, or undefined for none. */
function bridgeDetails(device) {
  const capabilities = Array.isArray(device.capabilities)
    ? device.capabilities
    : [];
  const stored =
    device.state !== null &&
    typeof device.state === 'object' &&
    !Array.isArray(device.state)
      ? device.state
      : {};
  const covered = new Set(
    capabilities.flatMap((c) => CAPABILITY_PROPERTIES[c] || [])
  );
  const state = {};
  for (const property of RESTORABLE_PROPERTIES) {
    if (
      covered.has(property) &&
      Object.hasOwn(stored, property) &&
      isValidState(property, stored[property])
    )
      state[property] = stored[property];
  }
  const details = {};
  if (Object.keys(state).length > 0) details.state = state;
  // The scale the service uses for the device: Celsius when none is stored
  if (capabilities.some((c) => SCALED_INTERFACES.includes(c)))
    details.temperatureScale = temperatureScaleOf(device);
  return Object.keys(details).length > 0 ? details : undefined;
}

module.exports = { RESTORABLE_PROPERTIES, bridgeDetails };
