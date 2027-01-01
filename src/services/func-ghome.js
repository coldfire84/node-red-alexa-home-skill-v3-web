///////////////////////////////////////////////////////////////////////////
// Depends
///////////////////////////////////////////////////////////////////////////
const axios = require('axios');
var logger = require('../loaders/logger');
const { INPUTS, inputKey } = require('./device-rules');
const { removeGoogleIfSameLinkAsync } = require('./func-services');
const {
  CELSIUS,
  setpointForDevice,
  temperatureScaleOf,
  toCelsius,
} = require('./temperature-scale');
const humidity = require('./humidity');
// PREVIEW_MODE=1: no state reports (services/preview.js)
const preview = require('./preview');
///////////////////////////////////////////////////////////////////////////
// Exports
///////////////////////////////////////////////////////////////////////////
// The Home Graph token and Request Sync are in homegraph.js

// googleLink: the account's Google link generation (Account.googleLink),
// read before the report is sent; a 404 removes Google only while it is
// unchanged
// Resolves false when the report failed, else true
const sendStateAsync = async (token, response, username, googleLink) => {
  if (preview.enabled()) {
    preview.counts.notificationsSkipped += 1;
    return true;
  }
  try {
    if (token != undefined) {
      // POST state report to Home Graph API
      var response = await axios({
        method: 'post',
        url: 'https://homegraph.googleapis.com/v1/devices:reportStateAndNotification',
        data: response,
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + token,
          'X-GFE-SSL': 'yes',
        },
      });
      if (response.status == 200) {
        logger.log(
          'verbose',
          '[Google Report State] Successfully sent GHome HomeGraph state report for user: ' +
            username
        );
        // A state report sent, for the account's history
        try {
          require('./activity').stateReport({ username }, 'google');
        } catch (e) {
          // Counting never fails the report
        }
      }
      return true;
    }
    return false;
  } catch (e) {
    // User has likely disabled Google Home link with service
    if (e.response && e.response.data && e.response.status) {
      logger.log(
        'warn',
        '[Google Send State] Failed to send change report for user: ' +
          username +
          ', error response: ' +
          JSON.stringify(e.response.data)
      );
      // Not linked with Google (any more): remove 'Google' from the
      // account's active services, unless it was linked again since
      if (e.response.status == 404)
        await removeGoogleIfSameLinkAsync({ username }, googleLink).catch(
          (error) =>
            logger.log(
              'error',
              '[Google Report State] Removing Google failed, error: ' +
                error.message
            )
        );
    } else {
      logger.log(
        'error',
        '[Google Report State] Failed to report state for user: ' +
          username +
          ', error: ' +
          e.stack
      );
    }
    return false;
  }
};

// Call this from QUERY intent or reportstate API endpoint
const queryDeviceStateAsync = async (device) => {
  try {
    var dev = {};
    // Create initial JSON object for device
    dev.online = true;
    // States only for the traits SYNC declares: Google rejects a state
    // "outside of these traits" (reportStateAndNotification)
    var synced = await buildSyncDeviceAsync(device);
    if (!synced) return undefined;
    for (let trait of synced.traits) {
      // Limit supported traits, add new ones here once SYNC and gHomeReplaceCapability function updated
      if (trait == 'action.devices.traits.Brightness') {
        dev.brightness = device.state.brightness;
      }
      if (trait == 'action.devices.traits.ColorSetting') {
        if (!dev.hasOwnProperty('on')) {
          dev.on = device.state.power.toLowerCase();
        }
        if (device.capabilities.indexOf('ColorController') > -1) {
          dev.color = {
            spectrumHsv: {
              hue: device.state.colorHue,
              saturation: device.state.colorSaturation,
              value: device.state.colorBrightness,
            },
          };
        }
        if (device.capabilities.indexOf('ColorTemperatureController') > -1) {
          var hasColorElement = getSafe(() => dev.color);
          if (hasColorElement != undefined) {
            dev.color.temperatureK = device.state.colorTemperature;
          } else {
            dev.color = {
              temperatureK: device.state.colorTemperature,
            };
          }
        }
      }
      if (trait == 'action.devices.traits.FanSpeed') {
        dev.currentFanSpeedSetting = 'S' + device.state.rangeValue.toString();
      }
      if (trait == 'action.devices.traits.LockUnlock') {
        if (device.state.lock.toLowerCase() == 'locked') {
          dev.isLocked = true;
        } else {
          dev.isLocked = false;
        }
      }
      if (trait == 'action.devices.traits.OnOff') {
        if (device.state.power.toLowerCase() == 'on') {
          dev.on = true;
        } else {
          dev.on = false;
        }
      }
      if (trait == 'action.devices.traits.OpenClose') {
        if (synced.type == 'action.devices.types.SENSOR') {
          // A contact sensor: Alexa's DETECTED is open ("the two pieces of
          // the sensor aren't in contact"), NOT_DETECTED closed
          var contact = (device.state || {}).contact;
          if (contact == 'DETECTED') dev.openPercent = 100;
          else if (contact == 'NOT_DETECTED') dev.openPercent = 0;
        } else {
          var position = openPercentOf((device.state || {}).rangeValue);
          if (position !== undefined) dev.openPercent = position;
        }
      }
      // if (trait == "action.devices.traits.Scene") {} // Only requires 'online' which is set above
      // Only complete: Home Graph "overwrites all data for that trait"
      // with each report, so an incomplete trait is left out
      if (trait == 'action.devices.traits.TemperatureSetting') {
        Object.assign(dev, temperatureSettingStates(device, synced));
      }
      // Volume: currentVolume and isMuted together (isMuted is required as
      // volumeCanMuteAndUnmute is true), and only with a stored volume:
      // Home Graph "overwrites all data for that trait" with each report
      if (
        trait == 'action.devices.traits.Volume' &&
        Number.isInteger(device.state.volume)
      ) {
        dev.currentVolume = device.state.volume;
        dev.isMuted = device.state.mute === true;
      }
      if (
        trait == 'action.devices.traits.InputSelector' &&
        device.state.input !== undefined
      ) {
        // The input's key, as declared in SYNC (availableInputs)
        dev.currentInput = inputKey(device.state.input);
      }
    }
    // Return device state
    return dev;
  } catch (e) {
    logger.log('warn', '[GHome Query API] queryDeviceState error: ' + e.stack);
    return undefined;
  }
};

// TemperatureSetting states, in Celsius (services/temperature-scale.js), or
// undefined while they are incomplete: a stored mode that is one of the
// SYNC modes and a stored setpoint are needed. The room temperature is
// added when it is stored. Google lists it in the trait's states too, but
// thermostats without one have always reported without it, so that stays
// (a recorded exception); humidity is added only to a trait that also has
// the room temperature, so it never widens that exception
function temperatureSettingStates(device, synced) {
  var state = device.state || {};
  var modes = getSafe(() => synced.attributes.availableThermostatModes) || [];
  var mode = THERMOSTAT_MODES[String(state.thermostatMode).toUpperCase()];
  if (!modes.includes(mode) || !Number.isFinite(state.thermostatSetPoint))
    return undefined;
  var states = {
    thermostatMode: mode,
    thermostatTemperatureSetpoint: toCelsius(state.thermostatSetPoint, device),
  };
  if (Number.isFinite(state.temperature)) {
    states.thermostatTemperatureAmbient = toCelsius(state.temperature, device);
    if (humidity.hasHumidity(device) && humidity.isHumidity(state.humidity))
      states.thermostatHumidityAmbient = state.humidity;
  }
  return states;
}

// QUERY: true for a device whose TemperatureSetting states are incomplete
// (no valid mode or setpoint stored). Google's answer for it is
// deviceNotReady ("<device(s)> <is/are>n't ready",
// developers.home.google.com/cloud-to-cloud/intents/errors-exceptions)
const notReadyAsync = async (device) => {
  var synced = await buildSyncDeviceAsync(device);
  return Boolean(
    synced &&
    synced.traits.includes('action.devices.traits.TemperatureSetting') &&
    temperatureSettingStates(device, synced) === undefined
  );
};

const validateCommandAsync = async (command, commandDevice, dbDevice, req) => {
  try {
    // Get command parameters
    var params = command.execution[0].params;
    // Handle Thermostat valueOutOfRange
    if (
      command.execution[0].command ==
      'action.devices.commands.ThermostatTemperatureSetpoint'
    ) {
      var hasTemperatureMax = getSafe(
        () => dbDevice.attributes.temperatureRange.temperatureMax
      );
      var hasTemperatureMin = getSafe(
        () => dbDevice.attributes.temperatureRange.temperatureMin
      );
      if (hasTemperatureMin != undefined && hasTemperatureMax != undefined) {
        var temperatureMin =
          dbDevice.attributes.temperatureRange.temperatureMin;
        var temperatureMax =
          dbDevice.attributes.temperatureRange.temperatureMax;
        // Google's Celsius in the device's scale, before rounding: the
        // range is stored in that scale
        var setpoint = setpointForDevice(
          params.thermostatTemperatureSetpoint,
          CELSIUS,
          dbDevice
        ).exact;
        logger.log(
          'debug',
          '[GHome Validation] Checking requested setpoint: ' +
            setpoint +
            ' , against temperatureRange, temperatureMin:' +
            temperatureMin +
            ', temperatureMax:' +
            temperatureMax
        );
        if (setpoint > temperatureMax || setpoint < temperatureMin) {
          // Build valueOutOfRange error response
          logger.log(
            'warn',
            '[GHome Validation] Temperature valueOutOfRange error for endpointId:' +
              commandDevice.id
          );
          // Global error response
          var errResponse = {
            requestId: req.body.requestId,
            payload: {
              errorCode: 'valueOutOfRange',
            },
          };
          logger.log(
            'debug',
            '[GHome Validation] valueOutOfRange error response:' +
              JSON.stringify(errResponse)
          );
          return { status: false, response: errResponse };
        }
      }
    }
    // Handle Color Temperature valueOutOfRange
    if (
      command.execution[0].command == 'action.devices.commands.ColorAbsolute'
    ) {
      var hasTemperatureMaxK = getSafe(
        () => dbDevice.attributes.colorTemperatureRange.temperatureMaxK
      );
      var hasTemperatureMinK = getSafe(
        () => dbDevice.attributes.colorTemperatureRange.temperatureMinK
      );
      if (hasTemperatureMinK != undefined && hasTemperatureMaxK != undefined) {
        var temperatureMinK =
          dbDevice.attributes.colorTemperatureRange.temperatureMinK;
        var temperatureMaxK =
          dbDevice.attributes.colorTemperatureRange.temperatureMaxK;
        logger.log(
          'debug',
          '[GHome Validation] Checking requested setpoint: ' +
            params.color.temperature +
            ' , against temperatureRange, temperatureMin:' +
            temperatureMinK +
            ', temperatureMax:' +
            temperatureMaxK
        );
        if (
          params.color.temperature > temperatureMaxK ||
          params.color.temperature < temperatureMinK
        ) {
          // Build valueOutOfRange error response
          logger.log(
            'warn',
            '[GHome Validation] valueOutOfRange error for endpointId:' +
              commandDevice.id
          );
          // Global error response
          var errResponse = {
            requestId: req.body.requestId,
            payload: {
              errorCode: 'valueOutOfRange',
            },
          };
          logger.log(
            'debug',
            '[GHome Validation] Color Temperature valueOutOfRange error response:' +
              JSON.stringify(errResponse)
          );
          return { status: false, response: errResponse };
        }
      }
    }
    // A contact sensor takes no commands (its OpenClose is query-only):
    // "functionNotSupported" ("the device doesn't have the requested
    // capability")
    if (
      Array.isArray(dbDevice.displayCategories) &&
      dbDevice.displayCategories.indexOf('CONTACT_SENSOR') > -1
    ) {
      return {
        status: false,
        response: {
          requestId: req.body.requestId,
          payload: { errorCode: 'functionNotSupported' },
        },
      };
    }
    // Handle 2FA requirement
    var hasRequire2FA = getSafe(() => dbDevice.attributes.require2FA);
    if (hasRequire2FA == true) {
      var hasChallengeType = getSafe(() => dbDevice.attributes.type2FA); // check device for 2FA challenge type
      var hasChallengePin = getSafe(() => command.execution[0].challenge.pin); // check request itself for pin
      // PIN Required, NO pin supplied
      if (hasChallengeType == 'pin' && hasChallengePin == undefined) {
        logger.log(
          'warn',
          '[GHome Validation] pinNeeded but not supplied for command against endpointId:' +
            commandDevice.id
        );
        var errResponse = {
          requestId: req.body.requestId,
          payload: {
            commands: [
              {
                ids: [commandDevice.id.toString()],
                status: 'ERROR',
                errorCode: 'challengeNeeded',
                challengeNeeded: {
                  type: 'pinNeeded',
                },
              },
            ],
          },
        };
        logger.log(
          'debug',
          '[GHome Validation] Color Temperature valueOutOfRange error response:' +
            JSON.stringify(errResponse)
        );
        return { status: false, response: errResponse };
      }
      // PIN required, wrong PIN
      else if (
        hasChallengeType == 'pin' &&
        hasChallengePin != dbDevice.attributes.pin
      ) {
        logger.log(
          'warn',
          '[GHome Validation] wrong pin supplied for command against endpointId:' +
            commandDevice.id
        );
        var errResponse = {
          requestId: req.body.requestId,
          payload: {
            commands: [
              {
                ids: [commandDevice.id.toString()],
                status: 'ERROR',
                errorCode: 'challengeNeeded',
                challengeNeeded: {
                  type: 'challengeFailedPinNeeded',
                },
              },
            ],
          },
        };
        logger.log(
          'debug',
          '[GHome Validation] Color Temperature valueOutOfRange error response:' +
            JSON.stringify(errResponse)
        );
        return { status: false, response: errResponse };
      }
    }
    // No matches against defined validation rules, return true
    return { status: true };
  } catch (e) {
    logger.log(
      'error',
      '[Google Command] Validation of command failed, error: ' + e.stack
    );
    return { status: false, response: undefined };
  }
};

// Google SYNC: one device object, or undefined for a device Google gets
// none of (a type or capabilities with no Google equivalent). Attributes
// are built per trait from Google's trait reference
// (developers.home.google.com/cloud-to-cloud/traits/<trait>), never copied
// from storage, so nothing Google does not define (the lock PIN, the
// thermostat's temperature range) is sent. Throws only on a bug; callers
// skip that device.
const SPEEDS = [
  ['low', 'speed 1'],
  ['speed 2'],
  ['speed 3'],
  ['speed 4'],
  ['medium', 'speed 5'],
  ['speed 6'],
  ['speed 7'],
  ['speed 8'],
  ['speed 9'],
  ['high', 'maximum', 'speed 10'],
];
// TransportControl commands (developers.home.google.com/cloud-to-cloud/
// traits/transportcontrol): mediaPause PAUSE, mediaResume RESUME, mediaStop
// STOP, mediaNext NEXT, mediaPrevious PREVIOUS
const TRANSPORT_COMMANDS = ['NEXT', 'PREVIOUS', 'PAUSE', 'STOP', 'RESUME'];
const THERMOSTAT_MODES = {
  AUTO: 'auto',
  COOL: 'cool',
  HEAT: 'heat',
  ECO: 'eco',
  ON: 'on',
  OFF: 'off',
};
const buildSyncDeviceAsync = async (device) => {
  var deviceJSON = JSON.parse(JSON.stringify(device));
  var stored = deviceJSON.attributes || {};
  var capabilities = Array.isArray(deviceJSON.capabilities)
    ? deviceJSON.capabilities
    : [];
  var type = await gHomeReplaceType(deviceJSON.displayCategories || []);
  if (type == 'NA') return undefined;
  // An interior blind its owner chose to show as a curtain (Google's
  // CURTAIN type, OpenClose like BLINDS; Alexa has no curtain type and
  // still gets INTERIOR_BLIND)
  if (
    type == 'action.devices.types.BLINDS' &&
    stored.googleDeviceType === 'CURTAIN'
  ) {
    type = 'action.devices.types.CURTAIN';
  }
  var traits = [];
  for (let capability of capabilities) {
    var trait = await gHomeReplaceCapability(capability, type);
    if (trait != 'Not Supported' && traits.indexOf(trait) == -1) {
      traits.push(trait);
    }
    // Playback: MediaState has no commands; Google sends pause, resume,
    // stop, next and previous to TransportControl
    if (
      capability == 'PlaybackController' &&
      traits.indexOf('action.devices.traits.TransportControl') == -1
    ) {
      traits.push('action.devices.traits.TransportControl');
    }
  }
  var attributes = {};
  // ColorSetting: colorModel and/or colorTemperatureRange (integers)
  if (traits.indexOf('action.devices.traits.ColorSetting') > -1) {
    if (capabilities.indexOf('ColorController') > -1) {
      attributes.colorModel = 'hsv';
    }
    if (capabilities.indexOf('ColorTemperatureController') > -1) {
      var range = stored.colorTemperatureRange || {};
      var minK = Number(range.temperatureMinK);
      var maxK = Number(range.temperatureMaxK);
      if (Number.isInteger(minK) && Number.isInteger(maxK) && minK < maxK) {
        attributes.colorTemperatureRange = {
          temperatureMinK: minK,
          temperatureMaxK: maxK,
        };
      }
    }
    // Neither a colour model nor a usable range: the trait has nothing
    if (!attributes.colorModel && !attributes.colorTemperatureRange) {
      traits.splice(traits.indexOf('action.devices.traits.ColorSetting'), 1);
    }
  }
  // FanSpeed: availableFanSpeeds { speeds, ordered }; reversible at the root.
  // "At least one item with a lang value of en is required."
  if (traits.indexOf('action.devices.traits.FanSpeed') > -1) {
    attributes.availableFanSpeeds = {
      speeds: SPEEDS.map((synonyms, i) => ({
        speed_name: 'S' + (i + 1),
        speed_values: [{ speed_synonym: synonyms, lang: 'en' }],
      })),
      ordered: true,
    };
    attributes.reversible = false;
  }
  // TemperatureSetting: availableThermostatModes (array; the string form is
  // deprecated) and thermostatTemperatureUnit, both required
  if (traits.indexOf('action.devices.traits.TemperatureSetting') > -1) {
    var modes = Array.isArray(stored.thermostatModes)
      ? stored.thermostatModes
          .map((m) => THERMOSTAT_MODES[String(m).toUpperCase()])
          .filter((m, i, all) => m && all.indexOf(m) === i)
      : [];
    attributes.availableThermostatModes = modes.length ? modes : ['heat'];
    attributes.thermostatTemperatureUnit =
      String(stored.temperatureScale || '').toUpperCase() === 'FAHRENHEIT'
        ? 'F'
        : 'C';
  }
  // Volume: volumeMaxLevel and volumeCanMuteAndUnmute are required
  if (traits.indexOf('action.devices.traits.Volume') > -1) {
    attributes.volumeMaxLevel = 100;
    attributes.volumeCanMuteAndUnmute = true;
  }
  // InputSelector: availableInputs, keyed by the names Node-RED knows
  if (traits.indexOf('action.devices.traits.InputSelector') > -1) {
    attributes.availableInputs = INPUTS.map((input) => ({
      key: input.key,
      names: [{ lang: 'en', name_synonym: input.names }],
    }));
  }
  // Channel: availableChannels is required. The portal stores no channel
  // list, so it is empty and channels are changed by number
  if (traits.indexOf('action.devices.traits.Channel') > -1) {
    attributes.availableChannels = [];
  }
  if (traits.indexOf('action.devices.traits.Scene') > -1) {
    attributes.sceneReversible = false;
  }
  // OpenClose for a contact sensor: open or closed only, and read only
  // (queryOnlyOpenClose: "can only be queried for state information and
  // cannot be controlled")
  if (
    type == 'action.devices.types.SENSOR' &&
    traits.indexOf('action.devices.traits.OpenClose') > -1
  ) {
    attributes.discreteOnlyOpenClose = true;
    attributes.queryOnlyOpenClose = true;
  }
  // TransportControl: transportControlSupportedCommands is required. The
  // commands Node-RED receives as Alexa's Pause, Play, Stop, Next and
  // Previous (the set in Google's sample)
  if (traits.indexOf('action.devices.traits.TransportControl') > -1) {
    attributes.transportControlSupportedCommands = TRANSPORT_COMMANDS.slice();
  }
  // MediaState: the service stores no playback or activity state Google
  // reads, so neither is reported (both default to false)
  if (traits.indexOf('action.devices.traits.MediaState') > -1) {
    attributes.supportActivityState = false;
    attributes.supportPlaybackState = false;
  }
  if (traits.length == 0) return undefined;
  var dev = {
    id: '' + deviceJSON.endpointId,
    type: type,
    traits: traits,
    name: { name: deviceJSON.friendlyName },
    willReportState: deviceJSON.reportState === true,
    attributes: attributes,
    deviceInfo: {
      manufacturer: 'Node-RED',
      model: 'Node-RED',
      hwVersion: '0.1',
      swVersion: '0.1',
    },
  };
  if (typeof stored.roomHint === 'string' && stored.roomHint.trim() != '') {
    dev.roomHint = stored.roomHint;
  }
  return dev;
};

// EXECUTE: an execution as Node-RED is sent it. A setpoint is in Celsius
// from Google and goes to Node-RED in the device's own scale, rounded to
// the device's step, with params.temperatureScale naming that scale; other
// executions are sent as Google sent them
const executionForDevice = (execution, device) => {
  var params = (execution && execution.params) || {};
  if (
    !execution ||
    execution.command !=
      'action.devices.commands.ThermostatTemperatureSetpoint' ||
    typeof params.thermostatTemperatureSetpoint != 'number'
  )
    return execution;
  var setpoint = setpointForDevice(
    params.thermostatTemperatureSetpoint,
    CELSIUS,
    device
  );
  return Object.assign({}, execution, {
    params: Object.assign({}, params, {
      thermostatTemperatureSetpoint: setpoint.value,
      temperatureScale: temperatureScaleOf(device),
    }),
  });
};

// EXECUTE: the states a command's parameters set, for the response's
// "states" ("the states after execution, if available"), limited to state
// fields of the device's traits. Parameters with no state are left out, so
// a relative command (BrightnessRelative, OpenCloseRelative and the like)
// gives no state for what it changes: Node-RED carries it out and the
// result is not known here; it follows in Report State. execution is as
// Node-RED was sent it (executionForDevice), so a setpoint is in the
// device's scale and is answered in Celsius, as QUERY will then give it
const statesAfterCommand = (execution, syncDevice, device) => {
  var params = (execution && execution.params) || {};
  var states = {};
  if (typeof params.on == 'boolean') states.on = params.on;
  if (Number.isInteger(params.brightness))
    states.brightness = params.brightness;
  if (typeof params.lock == 'boolean') states.isLocked = params.lock;
  if (openPercentOf(params.openPercent) !== undefined)
    states.openPercent = openPercentOf(params.openPercent);
  if (typeof params.fanSpeed == 'string')
    states.currentFanSpeedSetting = params.fanSpeed;
  if (typeof params.thermostatTemperatureSetpoint == 'number')
    states.thermostatTemperatureSetpoint = toCelsius(
      params.thermostatTemperatureSetpoint,
      device
    );
  // "on" asks to "restore the previous mode of the device", which the
  // service does not know: no mode is given
  if (typeof params.thermostatMode == 'string' && params.thermostatMode != 'on')
    states.thermostatMode = params.thermostatMode;
  if (Number.isInteger(params.volumeLevel))
    states.currentVolume = params.volumeLevel;
  if (typeof params.mute == 'boolean') states.isMuted = params.mute;
  if (typeof params.newInput == 'string') states.currentInput = params.newInput;
  if (params.color && typeof params.color == 'object') {
    if (Number.isInteger(params.color.temperature)) {
      states.color = { temperatureK: params.color.temperature };
    } else if (params.color.spectrumHSV) {
      states.color = { spectrumHsv: params.color.spectrumHSV };
    } else if (Number.isInteger(params.color.spectrumRGB)) {
      states.color = { spectrumRgb: params.color.spectrumRGB };
    }
  }
  var traits = (syncDevice && syncDevice.traits) || [];
  var byTrait = {
    'action.devices.traits.OnOff': ['on'],
    'action.devices.traits.Brightness': ['brightness'],
    'action.devices.traits.LockUnlock': ['isLocked'],
    'action.devices.traits.OpenClose': ['openPercent'],
    'action.devices.traits.FanSpeed': ['currentFanSpeedSetting'],
    'action.devices.traits.TemperatureSetting': [
      'thermostatTemperatureSetpoint',
      'thermostatMode',
    ],
    'action.devices.traits.Volume': ['currentVolume', 'isMuted'],
    'action.devices.traits.InputSelector': ['currentInput'],
    'action.devices.traits.ColorSetting': ['color'],
  };
  var allowed = [].concat(...traits.map((t) => byTrait[t] || []));
  for (let key of Object.keys(states)) {
    if (allowed.indexOf(key) == -1) delete states[key];
  }
  return states;
};

// The states a relative command changes: not known after it, so an
// earlier command's value for them in the same EXECUTE is dropped
const RELATIVE_CHANGES = {
  'action.devices.commands.BrightnessRelative': ['brightness'],
  'action.devices.commands.OpenCloseRelative': ['openPercent'],
  'action.devices.commands.volumeRelative': ['currentVolume'],
  'action.devices.commands.SetFanSpeedRelative': ['currentFanSpeedSetting'],
  'action.devices.commands.TemperatureRelative': [
    'thermostatTemperatureSetpoint',
  ],
};
const statesMadeUnknown = (execution) =>
  execution &&
  Object.prototype.hasOwnProperty.call(RELATIVE_CHANGES, execution.command)
    ? RELATIVE_CHANGES[execution.command]
    : [];

// openPercent: "the percentage that a device is opened, where 0 is closed
// and 100 is fully open" (traits/openclose). A number is kept within 0 to
// 100 and rounded to a whole percent, as in Google's examples, whatever
// Node-RED reported; anything else is undefined
function openPercentOf(value) {
  if (typeof value != 'number' || !Number.isFinite(value)) return undefined;
  return Math.min(100, Math.max(0, Math.round(value)));
}

// Convert Alexa Device Capabilities to Google Home-compatible
const gHomeReplaceCapability = async (capability, type) => {
  // Generic mappings - capabilities, limited to GHome supported traits, add new ones here
  if (capability == 'PowerController') {
    return 'action.devices.traits.OnOff';
  } else if (capability == 'BrightnessController') {
    return 'action.devices.traits.Brightness';
  } else if (
    capability == 'ColorController' ||
    capability == 'ColorTemperatureController'
  ) {
    return 'action.devices.traits.ColorSetting';
  } else if (capability == 'ChannelController') {
    return 'action.devices.traits.Channel';
  } else if (capability == 'LockController') {
    return 'action.devices.traits.LockUnlock';
  } else if (capability == 'InputController') {
    return 'action.devices.traits.InputSelector';
  } else if (capability == 'PlaybackController') {
    return 'action.devices.traits.MediaState';
  } else if (
    capability == 'ContactSensor' &&
    type == 'action.devices.types.SENSOR'
  ) {
    // Google's sensor guide: "window sensors should use the OpenClose trait
    // with the queryOnlyOpenClose attribute set to true"
    return 'action.devices.traits.OpenClose';
  } else if (capability == 'SceneController') {
    return 'action.devices.traits.Scene';
  } else if (capability == 'Speaker') {
    return 'action.devices.traits.Volume';
  } else if (capability == 'ThermostatController') {
    return 'action.devices.traits.TemperatureSetting';
  }
  // Complex mappings - device-type specific capability mappings, generally RangeController/ ModeController centric
  else if (
    capability == 'RangeController' &&
    (type.indexOf('action.devices.types.AWNING') > -1 ||
      type.indexOf('action.devices.types.BLINDS') > -1 ||
      type.indexOf('action.devices.types.CURTAIN') > -1)
  ) {
    return 'action.devices.traits.OpenClose';
  } else if (
    capability == 'RangeController' &&
    (type.indexOf('action.devices.types.FAN') > -1 ||
      type.indexOf('action.devices.types.THERMOSTAT') > -1)
  ) {
    return 'action.devices.traits.FanSpeed';
  } else {
    return 'Not Supported';
  }
};
// Convert Alexa Device Types to Google Home-compatible
const gHomeReplaceType = async (type) => {
  // Limit supported device types, add new ones here
  if (type == 'ACTIVITY_TRIGGER') {
    return 'action.devices.types.SCENE';
  } else if (type == 'CONTACT_SENSOR') {
    return 'action.devices.types.SENSOR';
  } else if (type == 'EXTERIOR_BLIND') {
    return 'action.devices.types.AWNING';
  } else if (type == 'FAN') {
    return 'action.devices.types.FAN';
  } else if (type == 'INTERIOR_BLIND') {
    return 'action.devices.types.BLINDS';
  } else if (type == 'LIGHT') {
    return 'action.devices.types.LIGHT';
  } else if (type == 'SPEAKER') {
    return 'action.devices.types.SPEAKER';
  } else if (type == 'SMARTLOCK') {
    return 'action.devices.types.LOCK';
  } else if (type == 'SMARTPLUG') {
    return 'action.devices.types.OUTLET';
  } else if (type == 'SWITCH') {
    return 'action.devices.types.SWITCH';
  } else if (type.indexOf('THERMOSTAT') > -1) {
    return 'action.devices.types.THERMOSTAT';
  } else if (type == 'TV') {
    return 'action.devices.types.TV';
  } else {
    return 'NA';
  }
};
// Nested attribute/ element tester
function getSafe(fn) {
  try {
    return fn();
  } catch (e) {
    return undefined;
  }
}

module.exports = {
  buildSyncDeviceAsync,
  executionForDevice,
  statesAfterCommand,
  statesMadeUnknown,
  queryDeviceStateAsync,
  notReadyAsync,
  sendStateAsync,
  gHomeReplaceCapability,
  gHomeReplaceType,
  validateCommandAsync,
};
