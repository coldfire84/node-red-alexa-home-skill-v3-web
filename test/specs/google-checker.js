'use strict';
// A checker for the messages this service sends to Google, written from
// Google's reference pages (Google publishes no single schema). Each rule
// cites its page; trait pages are developers.home.google.com/cloud-to-cloud/
// traits/<trait>, read on 2026-12-22.
//
// - SYNC: developers.home.google.com/cloud-to-cloud/intents/sync
// - QUERY: developers.home.google.com/cloud-to-cloud/intents/query
// - EXECUTE: developers.home.google.com/cloud-to-cloud/intents/execute
// - Report State: developers.home.google.com/reference/home-graph/rest/v1/
//   devices/reportStateAndNotification and .../integration/report-state
// - Secondary user verification (PIN): developers.home.google.com/
//   cloud-to-cloud/enhancements/secondary-user-verification
// - Supported languages: developers.home.google.com/cloud-to-cloud/
//   traits#supported-languages ("Attributes with suffixes _values and
//   _synonyms that include a lang parameter must include an English (en)
//   configuration")

const bool = (v) => typeof v === 'boolean';
const int = (v) => Number.isInteger(v);
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const str = (v) => typeof v === 'string';
const nonEmpty = (v) => typeof v === 'string' && v.length > 0;
const obj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const LANGS = [
  'da',
  'nl',
  'en',
  'fr',
  'de',
  'hi',
  'id',
  'it',
  'ja',
  'ko',
  'no',
  'pt-BR',
  'es',
  'sv',
  'th',
  'zh-TW',
];
const THERMOSTAT_MODES = [
  'off',
  'heat',
  'cool',
  'on',
  'heatcool',
  'auto',
  'fan-only',
  'purifier',
  'eco',
  'dry',
];

// Per trait: SYNC attributes (check returns an error string or nothing),
// which are required, and the state fields with their checks.
const TRAITS = {
  OnOff: {
    attributes: { commandOnlyOnOff: bool, queryOnlyOnOff: bool },
    states: { on: bool },
  },
  Brightness: {
    attributes: { commandOnlyBrightness: bool },
    states: { brightness: (v) => int(v) && v >= 0 && v <= 100 },
  },
  ColorSetting: {
    // "Contains any of the following items": colorModel and/or
    // colorTemperatureRange; temperatureMinK and temperatureMaxK "Integer |
    // Required"
    attributes: {
      colorModel: (v) => ['rgb', 'hsv'].includes(v),
      colorTemperatureRange: (v) =>
        obj(v) &&
        int(v.temperatureMinK) &&
        int(v.temperatureMaxK) &&
        v.temperatureMinK < v.temperatureMaxK &&
        Object.keys(v).length === 2,
      commandOnlyColorSetting: bool,
    },
    check: (a) =>
      a.colorModel === undefined && a.colorTemperatureRange === undefined
        ? 'ColorSetting needs colorModel or colorTemperatureRange'
        : undefined,
    states: {
      color: (v) =>
        obj(v) &&
        Object.keys(v).length > 0 &&
        Object.entries(v).every(([k, x]) =>
          k === 'temperatureK'
            ? int(x)
            : k === 'spectrumRgb'
            ? int(x)
            : k === 'spectrumHsv'
            ? obj(x) &&
              num(x.hue) &&
              num(x.saturation) &&
              x.saturation >= 0 &&
              x.saturation <= 1 &&
              num(x.value) &&
              x.value >= 0 &&
              x.value <= 1
            : false
        ),
    },
  },
  TemperatureSetting: {
    // availableThermostatModes "Required"; the string form is "Deprecated";
    // thermostatTemperatureUnit "Required ... C F"
    attributes: {
      availableThermostatModes: (v) =>
        Array.isArray(v) &&
        v.length > 0 &&
        v.every((m) => THERMOSTAT_MODES.includes(m)) &&
        new Set(v).size === v.length,
      thermostatTemperatureUnit: (v) => ['C', 'F'].includes(v),
      // "two float values that indicate the supported temperature range"
      thermostatTemperatureRange: (v) =>
        obj(v) &&
        num(v.minThresholdCelsius) &&
        num(v.maxThresholdCelsius) &&
        v.minThresholdCelsius < v.maxThresholdCelsius,
      bufferRangeCelsius: num,
      commandOnlyTemperatureSetting: bool,
      queryOnlyTemperatureSetting: bool,
    },
    required: ['availableThermostatModes', 'thermostatTemperatureUnit'],
    states: {
      activeThermostatMode: (v) => [...THERMOSTAT_MODES, 'none'].includes(v),
      thermostatMode: (v) => THERMOSTAT_MODES.includes(v),
      thermostatTemperatureAmbient: num,
      thermostatTemperatureSetpoint: num,
      thermostatTemperatureSetpointHigh: num,
      thermostatTemperatureSetpointLow: num,
      thermostatHumidityAmbient: num,
      targetTempReachedEstimateUnixTimestampSec: int,
    },
  },
  TemperatureControl: {
    // temperatureRange and temperatureUnitForUX "Required";
    // temperatureAmbientCelsius within the range (checkStates)
    attributes: {
      temperatureRange: (v) =>
        obj(v) &&
        num(v.minThresholdCelsius) &&
        num(v.maxThresholdCelsius) &&
        v.minThresholdCelsius < v.maxThresholdCelsius &&
        Object.keys(v).length === 2,
      temperatureStepCelsius: num,
      temperatureUnitForUX: (v) => ['C', 'F'].includes(v),
      commandOnlyTemperatureControl: bool,
      queryOnlyTemperatureControl: bool,
    },
    required: ['temperatureRange', 'temperatureUnitForUX'],
    states: { temperatureSetpointCelsius: num, temperatureAmbientCelsius: num },
  },
  HumiditySetting: {
    // humidityAmbientPercent: "Value must be between 1 and 100" (integer)
    attributes: {
      humiditySetpointRange: (v) =>
        obj(v) &&
        int(v.minPercent) &&
        int(v.maxPercent) &&
        v.minPercent >= 0 &&
        v.maxPercent <= 100 &&
        v.minPercent < v.maxPercent,
      commandOnlyHumiditySetting: bool,
      queryOnlyHumiditySetting: bool,
    },
    states: {
      humiditySetpointPercent: (v) => int(v) && v >= 0 && v <= 100,
      humidityAmbientPercent: (v) => int(v) && v >= 1 && v <= 100,
    },
  },
  OccupancySensing: {
    // occupancySensorConfiguration: a list of { occupancySensorType
    // (Required): PIR, ULTRASONIC or PHYSICAL_CONTACT, and optional delays
    // and threshold }; no commands
    attributes: {
      occupancySensorConfiguration: (v) =>
        Array.isArray(v) &&
        v.every(
          (c) =>
            obj(c) &&
            ['PIR', 'ULTRASONIC', 'PHYSICAL_CONTACT'].includes(
              c.occupancySensorType
            ) &&
            Object.entries(c).every(([k, x]) =>
              k === 'occupancySensorType'
                ? true
                : [
                    'occupiedToUnoccupiedDelaySec',
                    'unoccupiedToOccupiedDelaySec',
                    'unoccupiedToOccupiedEventThreshold',
                  ].includes(k) && int(x)
            )
        ),
    },
    states: {
      occupancy: (v) =>
        ['OCCUPIED', 'UNOCCUPIED', 'UNKNOWN_OCCUPANCY_STATE'].includes(v),
    },
  },
  FanSpeed: {
    // availableFanSpeeds { speeds: [{ speed_name, speed_values: [{
    // speed_synonym, lang }] }], ordered }, or supportsFanSpeedPercent;
    // reversible is a root attribute. "At least one item with a lang value
    // of en is required."
    attributes: {
      availableFanSpeeds: (v) =>
        obj(v) &&
        bool(v.ordered) &&
        Object.keys(v).every((k) => ['speeds', 'ordered'].includes(k)) &&
        Array.isArray(v.speeds) &&
        v.speeds.length > 0 &&
        v.speeds.every(
          (s) =>
            nonEmpty(s.speed_name) &&
            Array.isArray(s.speed_values) &&
            s.speed_values.every(
              (x) =>
                LANGS.includes(x.lang) &&
                Array.isArray(x.speed_synonym) &&
                x.speed_synonym.length > 0 &&
                x.speed_synonym.every(nonEmpty)
            ) &&
            s.speed_values.some((x) => x.lang === 'en')
        ),
      reversible: bool,
      commandOnlyFanSpeed: bool,
      supportsFanSpeedPercent: bool,
    },
    check: (a) =>
      a.availableFanSpeeds === undefined && a.supportsFanSpeedPercent !== true
        ? 'FanSpeed needs availableFanSpeeds or supportsFanSpeedPercent'
        : undefined,
    states: {
      currentFanSpeedSetting: nonEmpty,
      currentFanSpeedPercent: (v) => int(v) && v >= 0 && v <= 100,
    },
  },
  Volume: {
    // volumeMaxLevel and volumeCanMuteAndUnmute "Required"
    attributes: {
      volumeMaxLevel: (v) => int(v) && v > 0,
      volumeCanMuteAndUnmute: bool,
      volumeDefaultPercentage: (v) => int(v) && v >= 0 && v <= 100,
      levelStepSize: int,
      commandOnlyVolume: bool,
    },
    required: ['volumeMaxLevel', 'volumeCanMuteAndUnmute'],
    states: { currentVolume: int, isMuted: bool },
  },
  InputSelector: {
    // availableInputs [{ key, names: [{ lang, name_synonym }] }] "Required"
    attributes: {
      availableInputs: (v) =>
        Array.isArray(v) &&
        v.length > 0 &&
        new Set(v.map((i) => i.key)).size === v.length &&
        v.every(
          (i) =>
            nonEmpty(i.key) &&
            Array.isArray(i.names) &&
            i.names.every(
              (n) =>
                LANGS.includes(n.lang) &&
                Array.isArray(n.name_synonym) &&
                n.name_synonym.length > 0 &&
                n.name_synonym.every(nonEmpty)
            ) &&
            i.names.some((n) => n.lang === 'en')
        ),
      commandOnlyInputSelector: bool,
      orderedInputs: bool,
    },
    required: ['availableInputs'],
    states: { currentInput: nonEmpty },
  },
  Channel: {
    // availableChannels [{ key, names: [string], number? }] "Required"
    attributes: {
      availableChannels: (v) =>
        Array.isArray(v) &&
        v.every(
          (c) =>
            nonEmpty(c.key) &&
            Array.isArray(c.names) &&
            c.names.every(nonEmpty) &&
            (c.number === undefined || str(c.number))
        ),
      commandOnlyChannels: bool,
    },
    required: ['availableChannels'],
    states: {},
  },
  LockUnlock: { attributes: {}, states: { isLocked: bool, isJammed: bool } },
  OpenClose: {
    attributes: {
      discreteOnlyOpenClose: bool,
      openDirection: (v) =>
        Array.isArray(v) &&
        v.every((d) =>
          ['UP', 'DOWN', 'LEFT', 'RIGHT', 'IN', 'OUT'].includes(d)
        ),
      queryOnlyOpenClose: bool,
      commandOnlyOpenClose: bool,
    },
    states: {
      openPercent: (v) => num(v) && v >= 0 && v <= 100,
      targetOpenPercent: (v) => num(v) && v >= 0 && v <= 100,
      openState: Array.isArray,
    },
  },
  Scene: { attributes: { sceneReversible: bool }, states: {} },
  TransportControl: {
    // transportControlSupportedCommands "Required"; the trait has no states
    // ("it should do so using the MediaState trait")
    attributes: {
      transportControlSupportedCommands: (v) =>
        Array.isArray(v) &&
        v.length > 0 &&
        new Set(v).size === v.length &&
        v.every((c) =>
          [
            'CAPTION_CONTROL',
            'NEXT',
            'PAUSE',
            'PREVIOUS',
            'RESUME',
            'SEEK_RELATIVE',
            'SEEK_TO_POSITION',
            'SET_REPEAT',
            'SHUFFLE',
            'STOP',
          ].includes(c)
        ),
    },
    required: ['transportControlSupportedCommands'],
    states: {},
  },
  MediaState: {
    attributes: { supportActivityState: bool, supportPlaybackState: bool },
    states: {
      activityState: (v) => ['INACTIVE', 'STANDBY', 'ACTIVE'].includes(v),
      playbackState: (v) =>
        [
          'PAUSED',
          'PLAYING',
          'FAST_FORWARDING',
          'REWINDING',
          'BUFFERING',
          'STOPPED',
        ].includes(v),
    },
  },
};
// Device type pages under developers.home.google.com/cloud-to-cloud/guides
const TYPES = [
  'SCENE',
  'SENSOR',
  'AWNING',
  'FAN',
  'BLINDS',
  'CURTAIN',
  'LIGHT',
  'SPEAKER',
  'LOCK',
  'OUTLET',
  'SWITCH',
  'THERMOSTAT',
  'TV',
  'AC_UNIT',
].map((t) => 'action.devices.types.' + t);
const traitName = (t) => String(t).replace(/^action\.devices\.traits\./, '');
const DEVICE_KEYS = [
  'id',
  'type',
  'traits',
  'name',
  'willReportState',
  'notificationSupportedByAgent',
  'roomHint',
  'deviceInfo',
  'attributes',
  'customData',
  'otherDeviceIds',
];

/** Errors in one SYNC device object. */
function checkSyncDevice(d) {
  const errors = [];
  const at = (msg) => errors.push((d && d.id) + ': ' + msg);
  if (!obj(d)) return ['device is not an object'];
  for (const key of Object.keys(d))
    if (!DEVICE_KEYS.includes(key)) at('unknown field ' + key);
  if (!nonEmpty(d.id)) at('id must be a non-empty string');
  if (!TYPES.includes(d.type)) at('unknown type ' + d.type);
  if (!Array.isArray(d.traits) || d.traits.length === 0)
    at('traits must be a non-empty array');
  if (!obj(d.name) || !nonEmpty(d.name.name)) at('name.name is required');
  if (!bool(d.willReportState)) at('willReportState must be a boolean');
  if (d.roomHint !== undefined && !nonEmpty(d.roomHint))
    at('roomHint must be a non-empty string');
  if (
    d.deviceInfo !== undefined &&
    !(obj(d.deviceInfo) && Object.values(d.deviceInfo).every(str))
  )
    at('deviceInfo fields are strings');
  if (
    d.customData !== undefined &&
    Buffer.byteLength(JSON.stringify(d.customData)) > 512
  )
    at('customData over 512 bytes');
  const traits = (d.traits || []).map(traitName);
  for (const t of traits) if (!TRAITS[t]) at('unknown trait ' + t);
  if (new Set(traits).size !== traits.length) at('repeated trait');
  const attributes = d.attributes === undefined ? {} : d.attributes;
  if (!obj(attributes)) at('attributes must be an object');
  const defined = {};
  for (const t of traits) Object.assign(defined, (TRAITS[t] || {}).attributes);
  for (const [key, value] of Object.entries(attributes || {})) {
    if (!defined[key]) at('attribute ' + key + ' is not defined by its traits');
    else if (!defined[key](value))
      at(
        'attribute ' +
          key +
          ' is not valid: ' +
          JSON.stringify(value).slice(0, 120)
      );
  }
  for (const t of traits) {
    const spec = TRAITS[t];
    if (!spec) continue;
    for (const key of spec.required || [])
      if (attributes[key] === undefined) at(t + ' requires attribute ' + key);
    const problem = spec.check && spec.check(attributes);
    if (problem) at(problem);
  }
  return errors;
}

/** Errors in a SYNC response. */
function checkSync(response, { agentUserId } = {}) {
  const errors = [];
  if (!obj(response) || !nonEmpty(response.requestId))
    errors.push('requestId is required');
  const payload = (response && response.payload) || {};
  if (!nonEmpty(payload.agentUserId))
    errors.push('payload.agentUserId must be a non-empty string');
  if (agentUserId !== undefined && payload.agentUserId !== agentUserId)
    errors.push(
      'agentUserId differs from the one Request Sync and Report State use'
    );
  if (!Array.isArray(payload.devices))
    errors.push('payload.devices must be an array');
  for (const d of payload.devices || []) errors.push(...checkSyncDevice(d));
  const ids = (payload.devices || []).map((d) => d.id);
  if (new Set(ids).size !== ids.length) errors.push('device ids repeat');
  return errors;
}

function checkStates(id, states, syncDevice, { allowed = [] } = {}) {
  const errors = [];
  const fields = {};
  for (const t of syncDevice.traits.map(traitName))
    Object.assign(fields, (TRAITS[t] || {}).states);
  for (const [key, value] of Object.entries(states)) {
    if (allowed.includes(key)) continue;
    if (!fields[key])
      errors.push(id + ': state ' + key + ' is not a state of its traits');
    else if (!fields[key](value))
      errors.push(
        id + ': state ' + key + ' is not valid: ' + JSON.stringify(value)
      );
  }
  const traits = syncDevice.traits.map(traitName);
  const attributes = syncDevice.attributes || {};
  // Volume: "States are only relevant if the attribute commandOnlyVolume
  // is false"
  if (
    traits.includes('Volume') &&
    attributes.commandOnlyVolume === true &&
    (states.currentVolume !== undefined || states.isMuted !== undefined)
  )
    errors.push(id + ': a command-only Volume has no states');
  if (
    traits.includes('TemperatureControl') &&
    states.temperatureAmbientCelsius !== undefined &&
    attributes.temperatureRange &&
    !(
      states.temperatureAmbientCelsius >=
        attributes.temperatureRange.minThresholdCelsius &&
      states.temperatureAmbientCelsius <=
        attributes.temperatureRange.maxThresholdCelsius
    )
  )
    errors.push(id + ': temperatureAmbientCelsius is outside temperatureRange');
  if (traits.includes('InputSelector') && states.currentInput !== undefined) {
    const keys = syncDevice.attributes.availableInputs.map((i) => i.key);
    if (!keys.includes(states.currentInput))
      errors.push(
        id +
          ': currentInput ' +
          states.currentInput +
          ' is not one of availableInputs'
      );
  }
  if (
    traits.includes('FanSpeed') &&
    states.currentFanSpeedSetting !== undefined
  ) {
    const names = syncDevice.attributes.availableFanSpeeds.speeds.map(
      (s) => s.speed_name
    );
    if (!names.includes(states.currentFanSpeedSetting))
      errors.push(id + ': currentFanSpeedSetting is not one of the speeds');
  }
  return errors;
}

/** Errors in a QUERY response; syncDevices: the SYNC devices by id. */
function checkQuery(response, syncDevices) {
  const errors = [];
  if (!nonEmpty(response.requestId)) errors.push('requestId is required');
  const devices = response.payload && response.payload.devices;
  if (!obj(devices)) return errors.concat('payload.devices must be an object');
  for (const [id, state] of Object.entries(devices)) {
    // status "Required": SUCCESS, OFFLINE, EXCEPTIONS or ERROR
    if (!['SUCCESS', 'OFFLINE', 'EXCEPTIONS', 'ERROR'].includes(state.status))
      errors.push(id + ': status is required');
    if (state.status === 'ERROR') {
      if (!nonEmpty(state.errorCode))
        errors.push(id + ': ERROR needs an errorCode');
      continue;
    }
    // online "Required"
    if (!bool(state.online)) errors.push(id + ': online must be a boolean');
    const device = syncDevices[id];
    if (!device) {
      errors.push(id + ': not a SYNC device');
      continue;
    }
    errors.push(
      ...checkStates(id, state, device, {
        allowed: ['online', 'status', 'errorCode'],
      })
    );
  }
  return errors;
}

/** Errors in an EXECUTE response; syncDevices: the SYNC devices by id. */
function checkExecute(response, syncDevices) {
  const errors = [];
  if (!nonEmpty(response.requestId)) errors.push('requestId is required');
  const payload = response.payload || {};
  if (payload.errorCode !== undefined)
    return nonEmpty(payload.errorCode)
      ? errors
      : errors.concat('payload.errorCode must be a string');
  if (!Array.isArray(payload.commands))
    return errors.concat('payload.commands must be an array');
  for (const command of payload.commands) {
    for (const key of Object.keys(command))
      if (
        ![
          'ids',
          'status',
          'states',
          'errorCode',
          'debugString',
          'challengeNeeded',
        ].includes(key)
      )
        errors.push('commands: unknown field ' + key);
    if (
      !Array.isArray(command.ids) ||
      command.ids.length === 0 ||
      !command.ids.every(nonEmpty)
    )
      errors.push('commands: ids must be device id strings');
    if (
      !['SUCCESS', 'PENDING', 'OFFLINE', 'EXCEPTIONS', 'ERROR'].includes(
        command.status
      )
    )
      errors.push('commands: unknown status ' + command.status);
    if (command.status === 'ERROR' && !nonEmpty(command.errorCode))
      errors.push('commands: ERROR needs an errorCode');
    // challengeNeeded: { type: pinNeeded | challengeFailedPinNeeded | ackNeeded }
    if (
      command.challengeNeeded !== undefined &&
      !['pinNeeded', 'challengeFailedPinNeeded', 'ackNeeded'].includes(
        command.challengeNeeded.type
      )
    )
      errors.push(
        'commands: unknown challenge ' + JSON.stringify(command.challengeNeeded)
      );
    if (command.states !== undefined) {
      if (!obj(command.states))
        errors.push('commands: states must be an object');
      else
        for (const id of command.ids || [])
          if (syncDevices[id])
            errors.push(
              ...checkStates(id, command.states, syncDevices[id], {
                allowed: ['online'],
              })
            );
    }
  }
  return errors;
}

/** Errors in a Report State request body; syncDevices: SYNC devices by id. */
function checkReportState(body, syncDevices, { agentUserId } = {}) {
  const errors = [];
  if (!nonEmpty(body.agentUserId)) errors.push('agentUserId is required');
  if (agentUserId !== undefined && body.agentUserId !== agentUserId)
    errors.push('agentUserId differs from SYNC');
  const states =
    body.payload && body.payload.devices && body.payload.devices.states;
  if (!obj(states))
    return errors.concat('payload.devices.states must be an object');
  for (const [id, state] of Object.entries(states)) {
    if (!syncDevices[id]) {
      errors.push(id + ': not a SYNC device');
      continue;
    }
    // "Publishing a new state value outside of these traits will result in
    // an INVALID_ARGUMENT error response"
    errors.push(
      ...checkStates(id, state, syncDevices[id], { allowed: ['online'] })
    );
  }
  return errors;
}

module.exports = {
  TRAITS,
  TYPES,
  checkSync,
  checkSyncDevice,
  checkStates,
  checkQuery,
  checkExecute,
  checkReportState,
};
