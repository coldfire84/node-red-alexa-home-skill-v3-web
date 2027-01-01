'use strict';
///////////////////////////////////////////////////////////////////////////
// Rules for stored devices, from Amazon's and Google's published specs.
// Used when a device is saved (problems(): the portal and the devices API
// refuse a device that breaks one) and when endpoints are built for Alexa
// (sendable(): a device that would make Amazon's schema reject the whole
// message is left out of it). The portal's device form runs this same file
// in the browser (served by src/server/create-app.js), so it must not use
// Node.js modules or globals.
//
// Sources:
// - Amazon's Alexa Smart Home message schema (alexa/alexa-smarthome,
//   validation_schemas/alexa_smart_home_message_schema.json, commit
//   d592bcfa, vendored for the tests in test/specs/vendor/alexa-smarthome):
//   friendlyName and description 1 to 128 characters, displayCategories
//   from its list (at least one, no repeats), cookie values are strings,
//   colorTemperatureInKelvin an integer from 1000 to 10000.
// - "Alexa.Discovery objects" (developer.amazon.com/en-US/docs/alexa/
//   device-apis/alexa-discovery-objects.html): friendlyName "alphanumeric
//   characters and spaces. Don't include special characters or
//   punctuation", with one exception here: apostrophes (see
//   NAME_CHARACTERS); the cookie "can't exceed 5000 bytes".
// - "Alexa.Discovery" (developer.amazon.com/en-US/docs/alexa/device-apis/
//   alexa-discovery.html): at most 300 endpoints per customer.
// - "Alexa.ThermostatController" (developer.amazon.com/en-US/docs/alexa/
//   device-apis/alexa-thermostatcontroller.html): supportedModes "must
//   include at least one of HEAT or COOL".
// - "Alexa.HumiditySensor" (developer.amazon.com/en-US/docs/alexa/
//   device-apis/alexa-humiditysensor.html): the Humidity interface, whose
//   range and checks are in services/humidity.js (server only).
// - Google TemperatureSetting (developers.home.google.com/cloud-to-cloud/
//   traits/temperaturesetting): thermostatTemperatureUnit C or F is
//   required; ColorSetting (.../traits/colorsetting): temperatureMinK and
//   temperatureMaxK are integers.
///////////////////////////////////////////////////////////////////////////

/** The capabilities the portal offers (device-modal.ejs). */
const CAPABILITIES = [
  'BrightnessController',
  'ChannelController',
  'ColorController',
  'ColorTemperatureController',
  'ContactSensor',
  'HumiditySensor',
  'InputController',
  'LockController',
  'MotionSensor',
  'PercentageController',
  'PlaybackController',
  'PowerController',
  'RangeController',
  'SceneController',
  'Speaker',
  'StepSpeaker',
  'TemperatureSensor',
  'ThermostatController',
];

/** displayCategories Amazon's schema accepts. */
const DISPLAY_CATEGORIES = [
  'ACTIVITY_TRIGGER',
  'CAMERA',
  'COMPUTER',
  'CONTACT_SENSOR',
  'DOOR',
  'DOORBELL',
  'EXTERIOR_BLIND',
  'FAN',
  'GAME_CONSOLE',
  'GARAGE_DOOR',
  'INTERIOR_BLIND',
  'LAPTOP',
  'LIGHT',
  'MICROWAVE',
  'MOBILE_PHONE',
  'MOTION_SENSOR',
  'MUSIC_SYSTEM',
  'NETWORK_HARDWARE',
  'OTHER',
  'OVEN',
  'PHONE',
  'SCENE_TRIGGER',
  'SCREEN',
  'SECURITY_PANEL',
  'SMARTLOCK',
  'SMARTPLUG',
  'SPEAKER',
  'STREAMING_DEVICE',
  'SWITCH',
  'TABLET',
  'TEMPERATURE_SENSOR',
  'THERMOSTAT',
  'TV',
  'WEARABLE',
];

const MAX_DEVICES = 300;
const NAME_MAX = 128;
const DESCRIPTION_MAX = 128;
const COOKIE_MAX_BYTES = 5000;
// Modes the portal offers. ON is a Google mode; Alexa gets the others.
const THERMOSTAT_MODES = ['AUTO', 'COOL', 'HEAT', 'ECO', 'ON', 'OFF'];
const ALEXA_THERMOSTAT_MODES = [
  'AUTO',
  'COOL',
  'ECO',
  'EM_HEAT',
  'HEAT',
  'OFF',
];
const TEMPERATURE_SCALES = ['CELSIUS', 'FAHRENHEIT'];
// A lock's PIN for Google: 4 to 8 digits, kept as text so leading zeros
// stay (services/lock-pin.js compares it)
const PIN_FORMAT = /^[0-9]{4,8}$/;
/** Whether a PIN meets the rule for a new or changed PIN. */
const isPin = (pin) => typeof pin === 'string' && PIN_FORMAT.test(pin);
const KELVIN_MIN = 1000;
const KELVIN_MAX = 10000;
// Letters and numbers in any script, spaces and apostrophes.
//
// Amazon's "Alexa.Discovery objects" page says of friendlyName: "Up to 256
// alphanumeric characters and spaces. Don't include special characters or
// punctuation." Apostrophes are the one exception allowed here, by
// decision: possessive names ("Kid's Room") have been saved and used
// with Alexa through this service for years, people rely on them, and
// Amazon's message schema (which sets the 128-character limit above) does
// not restrict the characters. Both the typewriter apostrophe (U+0027) and
// the typographic one (U+2019, which phones type) are allowed. Every other
// punctuation mark is still refused for a new or renamed device. Google's
// SYNC intent page (developers.home.google.com/cloud-to-cloud/intents/sync)
// sets no character rules for name.name, only that names over 60 Unicode
// code points are truncated. Names are sent to Alexa and Google as stored.
const NAME_CHARACTERS = /^[\p{L}\p{M}\p{N} '\u2019]+$/u;

const length = (value) => [...value].length;
// Bytes of a string in UTF-8 (what Amazon's cookie limit counts)
const utf8Bytes = (value) =>
  [...value].reduce((total, c) => {
    const code = c.codePointAt(0);
    return (
      total + (code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4)
    );
  }, 0);
const isText = (value) => typeof value === 'string' && value.trim() !== '';
const asNumber = (value) =>
  typeof value === 'number' || (typeof value === 'string' && value.trim())
    ? Number(value)
    : NaN;
const attributesOf = (device) =>
  device.attributes && typeof device.attributes === 'object'
    ? device.attributes
    : {};
const has = (device, capability) =>
  Array.isArray(device.capabilities) &&
  device.capabilities.includes(capability);

// The portal's TV inputs. key is the name Node-RED flows have always seen
// (stored state and commands use it); alexa is the name from Amazon's list
// in "Alexa.InputController" (developer.amazon.com/en-US/docs/alexa/
// device-apis/alexa-inputcontroller.html); names are Google's synonyms
// (InputSelector, developers.home.google.com/cloud-to-cloud/traits/
// inputselector).
const INPUTS = [
  { key: 'HDMI1', alexa: 'HDMI 1', names: ['HDMI 1', 'HDMI one'] },
  { key: 'HDMI2', alexa: 'HDMI 2', names: ['HDMI 2', 'HDMI two'] },
  { key: 'HDMI3', alexa: 'HDMI 3', names: ['HDMI 3', 'HDMI three'] },
  { key: 'HDMI4', alexa: 'HDMI 4', names: ['HDMI 4', 'HDMI four'] },
  { key: 'phono', alexa: 'PHONO', names: ['phono', 'record player'] },
  { key: 'audio1', alexa: 'AUX 1', names: ['aux 1', 'audio 1'] },
  { key: 'audio2', alexa: 'AUX 2', names: ['aux 2', 'audio 2'] },
  {
    key: 'chromecast',
    alexa: 'MEDIA PLAYER',
    names: ['Chromecast', 'media player'],
  },
];
const normalise = (name) =>
  typeof name === 'string' ? name.replace(/\s+/g, '').toUpperCase() : '';

/** Amazon's name for an input (given its key or Amazon's name), or undefined. */
function alexaInputName(name) {
  const n = normalise(name);
  const input = INPUTS.find(
    (i) => normalise(i.key) === n || normalise(i.alexa) === n
  );
  return input && input.alexa;
}

/** The key Node-RED knows for an input (given Amazon's name or the key). */
function inputKey(name) {
  const n = normalise(name);
  const input = INPUTS.find(
    (i) => normalise(i.key) === n || normalise(i.alexa) === n
  );
  return input ? input.key : name;
}

// Humidity is offered for these device types only (device-modal.ejs)
const HUMIDITY_CATEGORIES = ['TEMPERATURE_SENSOR', 'THERMOSTAT'];
const isClimateDevice = (device) =>
  Array.isArray(device.displayCategories) &&
  device.displayCategories.some((c) => HUMIDITY_CATEGORIES.includes(c));

/** Whether the thermostat modes include one Alexa requires (HEAT or COOL). */
const hasHeatOrCool = (modes) =>
  Array.isArray(modes) && (modes.includes('HEAT') || modes.includes('COOL'));

/**
 * What is wrong with a device, as a list of { field, code, message } with
 * messages for the person who saved it. Empty when the device is fine.
 */
// A device that asks for a PIN: a PIN of the right form, or (from the
// device form, pinSet) the stored one kept. true when none is asked for
function pinAcceptable(attributes) {
  if (attributes.require2FA !== true || attributes.type2FA !== 'pin')
    return true;
  const kept = attributes.pin === undefined && attributes.pinSet === true;
  return kept || isPin(attributes.pin);
}

function problems(device) {
  const out = [];
  const add = (field, code, message) => out.push({ field, code, message });
  const d = device || {};

  if (!isText(d.friendlyName)) {
    add('friendlyName', 'friendlyName.required', 'Enter a name.');
  } else {
    if (length(d.friendlyName) > NAME_MAX)
      add(
        'friendlyName',
        'friendlyName.length',
        'The name can have at most ' + NAME_MAX + ' characters.'
      );
    if (!NAME_CHARACTERS.test(d.friendlyName))
      add(
        'friendlyName',
        'friendlyName.characters',
        'Alexa names can only contain letters, numbers, spaces and apostrophes.'
      );
  }
  if (!isText(d.description)) {
    add('description', 'description.required', 'Enter a description.');
  } else if (length(d.description) > DESCRIPTION_MAX) {
    add(
      'description',
      'description.length',
      'The description can have at most ' + DESCRIPTION_MAX + ' characters.'
    );
  }

  const categories = d.displayCategories;
  if (!Array.isArray(categories) || categories.length === 0) {
    add('displayCategories', 'displayCategories.required', 'Choose a type.');
  } else if (
    categories.some((c) => !DISPLAY_CATEGORIES.includes(c)) ||
    new Set(categories).size !== categories.length
  ) {
    add(
      'displayCategories',
      'displayCategories.unknown',
      'Choose a type from the list.'
    );
  }

  const capabilities = d.capabilities;
  if (!Array.isArray(capabilities) || capabilities.length === 0) {
    add('capabilities', 'capabilities.required', 'Choose at least one action.');
  } else if (
    capabilities.some((c) => !CAPABILITIES.includes(c)) ||
    new Set(capabilities).size !== capabilities.length ||
    (capabilities.includes('HumiditySensor') && !isClimateDevice(d))
  ) {
    add(
      'capabilities',
      'capabilities.unknown',
      'Choose actions from the list.'
    );
  }

  if (d.reportState !== undefined && typeof d.reportState !== 'boolean') {
    add('reportState', 'reportState.type', 'State reporting is on or off.');
  }

  const attributes = attributesOf(d);
  if (has(d, 'ThermostatController') || has(d, 'TemperatureSensor')) {
    if (!TEMPERATURE_SCALES.includes(attributes.temperatureScale)) {
      add(
        'temperatureScale',
        'temperatureScale.required',
        'Choose Celsius or Fahrenheit.'
      );
    }
  }
  if (has(d, 'ThermostatController')) {
    const modes = attributes.thermostatModes;
    if (
      !Array.isArray(modes) ||
      modes.some((m) => !THERMOSTAT_MODES.includes(m)) ||
      !hasHeatOrCool(modes)
    ) {
      add(
        'thermostatModes',
        'thermostatModes.heatOrCool',
        'A thermostat needs the HEAT or COOL mode (Alexa requires one).'
      );
    }
    const range = attributes.temperatureRange;
    if (range !== undefined && range !== null) {
      const min = asNumber(range.temperatureMin);
      const max = asNumber(range.temperatureMax);
      if (!Number.isFinite(min) || !Number.isFinite(max) || min >= max) {
        add(
          'temperatureRange',
          'temperatureRange.invalid',
          'Enter a minimum temperature below the maximum.'
        );
      }
    }
  }
  if (has(d, 'ColorTemperatureController')) {
    const range = attributes.colorTemperatureRange || {};
    const min = asNumber(range.temperatureMinK);
    const max = asNumber(range.temperatureMaxK);
    if (
      !Number.isInteger(min) ||
      !Number.isInteger(max) ||
      min < KELVIN_MIN ||
      max > KELVIN_MAX ||
      min >= max
    ) {
      add(
        'colorTemperatureRange',
        'colorTemperatureRange.invalid',
        'Enter a colour temperature range in whole kelvin, from ' +
          KELVIN_MIN +
          ' to ' +
          KELVIN_MAX +
          ', minimum below maximum.'
      );
    }
  }

  if (!pinAcceptable(attributes))
    add('pin', 'pin.format', 'Enter a PIN of 4 to 8 digits.');

  if (d.cookie !== undefined && d.cookie !== null) {
    const cookie = d.cookie;
    if (
      typeof cookie !== 'object' ||
      Array.isArray(cookie) ||
      Object.values(cookie).some(
        (v) => v !== undefined && typeof v !== 'string'
      ) ||
      utf8Bytes(JSON.stringify(cookie)) > COOKIE_MAX_BYTES
    ) {
      add('cookie', 'cookie.invalid', 'The cookie is not valid.');
    }
  }
  return out;
}

// Each problem's field as the portal's device form names it
const FIELD_LABELS = {
  friendlyName: 'Name',
  description: 'Description',
  displayCategories: 'Device type',
  capabilities: 'Interfaces',
  reportState: 'State reporting',
  temperatureScale: 'Temperature scale',
  thermostatModes: 'Thermostat modes',
  temperatureRange: 'Temperature range',
  colorTemperatureRange: 'Colour temperature range',
  pin: 'PIN',
  cookie: 'Cookie',
};

// The stored values each problem's field depends on
const FIELD_VALUES = {
  friendlyName: (d) => d.friendlyName,
  description: (d) => d.description,
  displayCategories: (d) => d.displayCategories,
  capabilities: (d) => d.capabilities,
  reportState: (d) => d.reportState,
  temperatureScale: (d) => attributesOf(d).temperatureScale,
  thermostatModes: (d) => attributesOf(d).thermostatModes,
  temperatureRange: (d) => attributesOf(d).temperatureRange,
  colorTemperatureRange: (d) => attributesOf(d).colorTemperatureRange,
  pin: (d) => attributesOf(d).pin,
  cookie: (d) => d.cookie,
};

// A value written so that what the portal's form sends back for an
// unchanged field compares equal to what is stored: numbers as text (form
// inputs are text), array order and object key order ignored, and an
// empty value ('', null or missing) the same as any other empty value. An
// object's empty values count as missing, so a range the form reads back
// from empty inputs ({ temperatureMinK: '', temperatureMaxK: '' }) equals
// no range stored, and one with every value empty is itself empty.
function comparable(value) {
  if (value === undefined || value === null || value === '') return '-';
  if (typeof value === 'number') return 's' + JSON.stringify(String(value));
  if (typeof value === 'string') return 's' + JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(comparable).sort() + ']';
  if (typeof value === 'object') {
    const entries = Object.keys(value)
      .sort()
      .map((k) => [k, comparable(value[k])])
      .filter(([, v]) => v !== '-');
    if (entries.length === 0) return '-';
    return (
      '{' + entries.map(([k, v]) => JSON.stringify(k) + ':' + v).join(',') + '}'
    );
  }
  return String(value);
}

/** Whether a problem's field has the same value in both devices. */
const unchanged = (field, device, previous) => {
  const value = FIELD_VALUES[field];
  return (
    value !== undefined &&
    comparable(value(device)) === comparable(value(previous))
  );
};

/**
 * The problems a save may not introduce. On create, all of them. On update,
 * a problem the stored device already had is allowed only while the field
 * it is about keeps its stored value, so a device saved before these rules
 * can still be edited, but a field that is changed must meet the rules (an
 * over-long name may not be replaced by another over-long name).
 */
function newProblems(device, previous) {
  const found = problems(device);
  if (!previous) return found;
  const before = new Set(problems(previous).map((p) => p.code));
  return found.filter(
    (p) => !(before.has(p.code) && unchanged(p.field, device, previous))
  );
}

/**
 * Whether a request body has a field name MongoDB or Mongoose would read as
 * an instruction rather than data: one starting with $ (an update operator
 * such as $unset) or containing a dot (a path such as
 * "attributes.temperatureScale"), at any depth. Such a body could store
 * something other than what problems() checked, so it is refused.
 */
function hasUnsafeFieldNames(value) {
  if (!value || typeof value !== 'object') return false;
  return Object.keys(value).some(
    (key) =>
      key.charAt(0) === '$' ||
      key.indexOf('.') > -1 ||
      hasUnsafeFieldNames(value[key])
  );
}

// More about a problem a stored device already has, shown after its
// message when the device is edited and next to it in the device list.
// Problems not listed here are shown with their message only.
const HINTS = {
  'friendlyName.characters':
    'If Alexa has trouble with it, rename it, then use the new name with Alexa and update any routines.',
  'thermostatModes.heatOrCool':
    'Until then Alexa is told this thermostat has Heat.',
  'temperatureScale.required': 'Until then Alexa and Google are told Celsius.',
  'colorTemperatureRange.invalid':
    "Alexa's shades of white run from 2200 (warm white) to 7000 (cool white).",
  'temperatureRange.invalid':
    'Alexa and Google use this range to refuse settings outside it.',
};

/** The suggestion for a problem's code, or undefined. */
const hint = (code) => HINTS[code];

// The values in each problem's message, for translations of it
// (locales/*.json rules)
const MESSAGE_VALUES = {
  'friendlyName.length': { max: NAME_MAX },
  'description.length': { max: DESCRIPTION_MAX },
  'colorTemperatureRange.invalid': { min: KELVIN_MIN, max: KELVIN_MAX },
};
/** The values a problem's message names (empty when none). */
const messageValues = (code) => Object.assign({}, MESSAGE_VALUES[code]);

// Problems that make Amazon's schema reject a message with this endpoint.
// The builder repairs the rest (unknown capabilities are left out, a
// missing reportState is false, thermostat modes get HEAT).
const UNSENDABLE = new Set([
  'friendlyName.required',
  'friendlyName.length',
  'description.required',
  'description.length',
  'displayCategories.required',
  'displayCategories.unknown',
  'cookie.invalid',
]);

/** The problems that keep a stored device out of messages to Alexa. */
const unsendable = (device) =>
  problems(device).filter((p) => UNSENDABLE.has(p.code));

// Safe defaults for stored data Alexa would reject. None of them changes
// how a person addresses the device: Alexa does not speak the description,
// and OTHER is Amazon's display category for "an endpoint that doesn't
// belong to one of the other categories". The name has no safe default, so
// a device without a usable name is still left out.
const DEFAULT_DESCRIPTION = 'Device controlled by Node-RED';
const DEFAULT_CATEGORY = 'OTHER';

/**
 * A description of at most DESCRIPTION_MAX characters, cut at the last
 * space within the limit (or at the limit if there is none).
 */
function trimDescription(text) {
  const chars = [...String(text).trim()];
  if (chars.length <= DESCRIPTION_MAX) return chars.join('');
  const cut = chars.slice(0, DESCRIPTION_MAX + 1);
  const space = cut.lastIndexOf(' ');
  const end = space > 0 ? space : DESCRIPTION_MAX;
  return cut.slice(0, end).join('').trimEnd();
}

/**
 * The description, display categories and cookie Alexa accepts for a
 * stored device: { description, displayCategories, cookie, repaired } with
 * the problem codes repaired. The stored device is not changed. An invalid
 * cookie is left out of the endpoint (Amazon's schema rejects it).
 */
function alexaDefaults(device) {
  const d = device || {};
  const repaired = [];
  let description = d.description;
  if (!isText(description)) {
    description = DEFAULT_DESCRIPTION;
    repaired.push('description.required');
  } else if (length(description) > DESCRIPTION_MAX) {
    description = trimDescription(description);
    repaired.push('description.length');
  }
  let categories = Array.isArray(d.displayCategories)
    ? d.displayCategories
    : [];
  const known = [
    ...new Set(categories.filter((c) => DISPLAY_CATEGORIES.includes(c))),
  ];
  if (categories.length === 0) repaired.push('displayCategories.required');
  else if (known.length !== categories.length)
    repaired.push('displayCategories.unknown');
  categories = known.length > 0 ? known : [DEFAULT_CATEGORY];
  let cookie = d.cookie;
  if (problems({ cookie }).some((p) => p.code === 'cookie.invalid')) {
    cookie = undefined;
    repaired.push('cookie.invalid');
  }
  return { description, displayCategories: categories, cookie, repaired };
}

module.exports = {
  CAPABILITIES,
  DISPLAY_CATEGORIES,
  MAX_DEVICES,
  THERMOSTAT_MODES,
  ALEXA_THERMOSTAT_MODES,
  TEMPERATURE_SCALES,
  isPin,
  INPUTS,
  alexaInputName,
  inputKey,
  hasHeatOrCool,
  problems,
  newProblems,
  unchanged,
  unsendable,
  alexaDefaults,
  trimDescription,
  DEFAULT_DESCRIPTION,
  DEFAULT_CATEGORY,
  DESCRIPTION_MAX,
  hasUnsafeFieldNames,
  hint,
  messageValues,
  FIELD_LABELS,
};
