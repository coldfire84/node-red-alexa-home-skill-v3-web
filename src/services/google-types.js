'use strict';
///////////////////////////////////////////////////////////////////////////
// Google device types for the portal's display categories
///////////////////////////////////////////////////////////////////////////
// Device type pages: developers.home.google.com/cloud-to-cloud/guides.
// A device with one category gets that category's Google type. A device
// with several gets THERMOSTAT when one of them is THERMOSTAT (a thermostat
// that also has Temperature sensor stays a thermostat), and no Google type
// otherwise, so Google gets none of it.

const GOOGLE_TYPES = Object.freeze({
  ACTIVITY_TRIGGER: 'action.devices.types.SCENE',
  CONTACT_SENSOR: 'action.devices.types.SENSOR',
  EXTERIOR_BLIND: 'action.devices.types.AWNING',
  FAN: 'action.devices.types.FAN',
  INTERIOR_BLIND: 'action.devices.types.BLINDS',
  LIGHT: 'action.devices.types.LIGHT',
  // Sensors with the trait that covers their reading (google-sensors.js)
  MOTION_SENSOR: 'action.devices.types.SENSOR',
  SMARTLOCK: 'action.devices.types.LOCK',
  SMARTPLUG: 'action.devices.types.OUTLET',
  SPEAKER: 'action.devices.types.SPEAKER',
  SWITCH: 'action.devices.types.SWITCH',
  TEMPERATURE_SENSOR: 'action.devices.types.SENSOR',
  THERMOSTAT: 'action.devices.types.THERMOSTAT',
  TV: 'action.devices.types.TV',
});
const SENSOR = 'action.devices.types.SENSOR';
const THERMOSTAT_CATEGORY = 'THERMOSTAT';
// An interior blind its owner chose to show as a curtain
// (attributes.googleDeviceType CURTAIN, func-ghome.js SYNC)
const CURTAIN = 'action.devices.types.CURTAIN';
// Every Google type SYNC can give, as log lines name them; any other is
// OTHER_TYPE
const ALL_TYPES = Object.freeze(
  [...new Set([...Object.values(GOOGLE_TYPES), CURTAIN])].sort()
);
const OTHER_TYPE = 'other';

/** The Google type for the display categories, or undefined for none. */
function googleTypeOf(categories) {
  const list = Array.isArray(categories) ? categories : [];
  if (list.includes(THERMOSTAT_CATEGORY))
    return GOOGLE_TYPES[THERMOSTAT_CATEGORY];
  if (list.length !== 1 || !Object.hasOwn(GOOGLE_TYPES, list[0]))
    return undefined;
  return GOOGLE_TYPES[list[0]];
}

/** Whether Google gets the device as a sensor (query only). */
const isSensor = (device) =>
  Boolean(device) && googleTypeOf(device.displayCategories) === SENSOR;

/** A Google type as log lines give it: one of ALL_TYPES, or OTHER_TYPE. */
const typeForLog = (type) => (ALL_TYPES.includes(type) ? type : OTHER_TYPE);

module.exports = {
  GOOGLE_TYPES,
  SENSOR,
  CURTAIN,
  ALL_TYPES,
  OTHER_TYPE,
  googleTypeOf,
  isSensor,
  typeForLog,
};
