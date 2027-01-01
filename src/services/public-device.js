'use strict';
///////////////////////////////////////////////////////////////////////////
// A stored device as a browser or an API answer gets it (My Devices, the
// create and edit answers): listed fields only, so a field added to the
// model later is not sent until it is added here. The lock PIN is never
// sent: pinSet says one is stored, and the device form leaves the PIN
// empty to keep it.
///////////////////////////////////////////////////////////////////////////
const FIELDS = [
  '_id',
  'username',
  'endpointId',
  'friendlyName',
  'description',
  'capabilities',
  'displayCategories',
  'reportState',
  'state',
  'validRange',
];
// The attributes the device form shows and sends (pages/devices.ejs)
const ATTRIBUTES = [
  'roomHint',
  'require2FA',
  'type2FA',
  'temperatureScale',
  'thermostatModes',
  'temperatureRange',
  'colorModel',
  'colorTemperatureRange',
  'commandOnlyColorSetting',
  'sceneReversible',
  'googleDeviceType',
];

const plain = (device) =>
  device && typeof device.toJSON === 'function' ? device.toJSON() : device;
const attributesOf = (device) =>
  device && device.attributes && typeof device.attributes === 'object'
    ? device.attributes
    : {};
const hasPin = (attributes) =>
  attributes.pin !== undefined &&
  attributes.pin !== null &&
  attributes.pin !== '';

/** The device without its PIN or any field not listed above. */
function publicDevice(device) {
  const stored = plain(device) || {};
  const attributes = attributesOf(stored);
  const out = { attributes: {} };
  for (const field of FIELDS)
    if (stored[field] !== undefined) out[field] = stored[field];
  for (const key of ATTRIBUTES)
    if (attributes[key] !== undefined) out.attributes[key] = attributes[key];
  if (hasPin(attributes)) out.attributes.pinSet = true;
  return out;
}

/**
 * The attributes of a device save, as they are stored: pinSet (which only
 * the pages use) removed, and an empty PIN of a device that still asks
 * for one replaced by the stored one.
 * Changes attributes in place.
 */
function keepStoredPin(attributes, storedAttributes) {
  if (!attributes || typeof attributes !== 'object') return;
  delete attributes.pinSet;
  const stored = storedAttributes || {};
  if (attributes.require2FA === true && !hasPin(attributes) && hasPin(stored))
    attributes.pin = stored.pin;
}

module.exports = { publicDevice, keepStoredPin, FIELDS, ATTRIBUTES };
