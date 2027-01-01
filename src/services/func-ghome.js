///////////////////////////////////////////////////////////////////////////
// Depends
///////////////////////////////////////////////////////////////////////////
const axios = require('axios');
var logger = require('../loaders/logger');
const { INPUTS, inputKey } = require('./device-rules');
const { removeGoogleIfSameLinkAsync } = require('./func-services');
const {
  CELSIUS,
  celsiusRange,
  noSetpoint,
  setpointForDevice,
  temperatureScaleOf,
  toCelsius,
  withinRange,
} = require('./temperature-scale');
const humidity = require('./humidity');
const { googleTypeOf, isSensor, SENSOR, CURTAIN } = require('./google-types');
const sensors = require('./google-sensors');
const features = require('../config/features');
const bridgeSupport = require('./bridge-support');
const scenes = require('./scenes');
// PREVIEW_MODE=1: no state reports (services/preview.js)
const preview = require('./preview');
// Rule 7: the account's Node-RED is not answering
const fastAnswers = require('./fast-answers');
const lockPin = require('./lock-pin');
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

// What the account is offered in Google (offersAsync), for SYNC and for
// the QUERY, EXECUTE and Report State that follow it: sensors, its
// temperature and motion sensors while the flag allows
// (config/features.js); newCommands, the commands that need add-in 0.5.0
// (services/bridge-support.js), read only when one of devices uses them.
// Without it, none of these is offered.
const offersAsync = async (account, devices = []) => ({
  sensors: features.googleSensors.gate(account),
  newCommands:
    devices.some(usesNewCommands) &&
    (await bridgeSupport.supportsNewCommandsAsync(account)),
});

// A basic speaker: volume up and down and mute, with no volume level
// (StepSpeaker without Speaker; the form never ticks both)
const isStepOnly = (device) =>
  Array.isArray(device.capabilities) &&
  device.capabilities.includes('StepSpeaker') &&
  !device.capabilities.includes('Speaker');
// A device whose commands need add-in 0.5.0
const usesNewCommands = (device) =>
  isStepOnly(device) || scenes.canTurnOff(device);

// Call this from QUERY intent or reportstate API endpoint; offers as
// offersAsync
const queryDeviceStateAsync = async (device, offers) => {
  try {
    var dev = {};
    // Create initial JSON object for device: offline while early answers
    // say the account's Node-RED is not answering (rule 7)
    dev.online = !fastAnswers.notAnswering(device.username);
    // States only for the traits SYNC declares: Google rejects a state
    // "outside of these traits" (reportStateAndNotification)
    var synced = await buildSyncDeviceAsync(device, offers);
    if (!synced) return undefined;
    // A sensor's states are its readings (google-sensors.js)
    if (synced.type == SENSOR)
      return Object.assign(dev, sensors.sensorStates(synced.traits, device));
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
        var position = openPercentOf((device.state || {}).rangeValue);
        if (position !== undefined) dev.openPercent = position;
      }
      // if (trait == "action.devices.traits.Scene") {} // Only requires 'online' which is set above
      // Only complete: Home Graph "overwrites all data for that trait"
      // with each report, so an incomplete trait is left out
      if (trait == 'action.devices.traits.TemperatureSetting') {
        Object.assign(dev, temperatureSettingStates(device, synced));
      }
      // Volume: currentVolume and isMuted together (isMuted is required as
      // volumeCanMuteAndUnmute is true), and only with a stored volume:
      // Home Graph "overwrites all data for that trait" with each report.
      // None for a one-way Volume: "States are only relevant if the
      // attribute commandOnlyVolume is false"
      if (
        trait == 'action.devices.traits.Volume' &&
        !synced.attributes.commandOnlyVolume &&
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
// (no valid mode or setpoint stored), or a sensor with a trait that has
// no known reading yet (google-sensors.js). Google's answer for it is
// deviceNotReady ("<device(s)> <is/are>n't ready",
// developers.home.google.com/cloud-to-cloud/intents/errors-exceptions)
const notReadyAsync = async (device, offers) => {
  var synced = await buildSyncDeviceAsync(device, offers);
  if (synced && synced.type == SENSOR)
    return sensors.notReady(synced.traits, device);
  return Boolean(
    synced &&
    synced.traits.includes('action.devices.traits.TemperatureSetting') &&
    temperatureSettingStates(device, synced) === undefined
  );
};

// Whether the device cannot take the execution: a sensor takes no
// commands (its traits are query-only); a basic speaker has no volume
// level to set, and takes volume changes and mute only from bridges that
// support them (offers.newCommands); a scene is turned off only when it
// can be and the bridges support it
function unsupportedCommand(execution, device, offers) {
  if (isSensor(device)) return true;
  var name = execution && execution.command;
  if (
    name == 'action.devices.commands.ActivateScene' &&
    execution.params &&
    execution.params.deactivate === true
  )
    return !(scenes.canTurnOff(device) && offers.newCommands);
  if (isStepOnly(device)) {
    if (name == 'action.devices.commands.setVolume') return true;
    if (STEP_SPEAKER_COMMANDS.includes(name) && !offers.newCommands)
      return true;
  }
  return false;
}
const STEP_SPEAKER_COMMANDS = [
  'action.devices.commands.volumeRelative',
  'action.devices.commands.mute',
];

// Google's answer for each PIN check that does not let a command through
// (secondary user verification; errors and exceptions). pinIncorrect is
// not used: Google would not ask again.
const PIN_ANSWERS = {
  [lockPin.OUTCOMES.PIN_NEEDED]: {
    errorCode: 'challengeNeeded',
    challengeNeeded: { type: 'pinNeeded' },
  },
  [lockPin.OUTCOMES.WRONG]: {
    errorCode: 'challengeNeeded',
    challengeNeeded: { type: 'challengeFailedPinNeeded' },
  },
  [lockPin.OUTCOMES.LOCKED]: { errorCode: 'tooManyFailedAttempts' },
  [lockPin.OUTCOMES.BUSY]: { errorCode: 'transientError' },
  [lockPin.OUTCOMES.UNUSABLE]: { errorCode: 'securityRestriction' },
};

// offers: as offersAsync
const validateCommandAsync = async (
  command,
  commandDevice,
  dbDevice,
  req,
  offers = {}
) => {
  try {
    // Get command parameters
    var params = command.execution[0].params;
    // A setpoint must be a finite number, converted from Google's Celsius
    // to the device's scale and within attributes.temperatureRange, both at
    // full precision and as Node-RED would be sent it
    // (services/temperature-scale.js); otherwise valueOutOfRange
    if (
      command.execution[0].command ==
      'action.devices.commands.ThermostatTemperatureSetpoint'
    ) {
      var setpoint =
        params !== null &&
        typeof params === 'object' &&
        Object.hasOwn(params, 'thermostatTemperatureSetpoint') &&
        Number.isFinite(params.thermostatTemperatureSetpoint)
          ? setpointForDevice(
              params.thermostatTemperatureSetpoint,
              CELSIUS,
              dbDevice
            )
          : undefined;
      if (
        setpoint === undefined ||
        noSetpoint(dbDevice) ||
        !withinRange([setpoint.exact, setpoint.value], dbDevice)
      ) {
        logger.log(
          'warn',
          '[GHome Validation] Temperature valueOutOfRange error for endpointId:' +
            commandDevice.id
        );
        return {
          status: false,
          response: {
            requestId: req.body.requestId,
            payload: { errorCode: 'valueOutOfRange' },
          },
        };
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
    // A command the device cannot take: "functionNotSupported" ("the
    // device doesn't have the requested capability")
    if (unsupportedCommand(command.execution[0], dbDevice, offers)) {
      return {
        status: false,
        response: {
          requestId: req.body.requestId,
          payload: { errorCode: 'functionNotSupported' },
        },
      };
    }
    // A PIN device (Google secondary user verification): the PIN Google
    // sent is checked with its attempt limits (services/lock-pin.js).
    // command holds one execution (google-execute.js planAsync), so each
    // execution is checked with its own challenge
    if (lockPin.requiresPin(dbDevice)) {
      var outcome = await lockPin.checkAsync({
        accountId: req.user._id,
        endpointId: dbDevice.endpointId,
        stored: dbDevice.attributes.pin,
        pinGeneration: dbDevice.pinGeneration,
        challenge: getSafe(() => command.execution[0].challenge),
      });
      if (outcome !== lockPin.OUTCOMES.OK) {
        logger.log(
          'warn',
          '[GHome Validation] PIN check (' +
            outcome +
            ') for command against endpointId:' +
            commandDevice.id
        );
        return {
          status: false,
          response: {
            requestId: req.body.requestId,
            payload: {
              commands: [
                Object.assign(
                  { ids: [commandDevice.id.toString()], status: 'ERROR' },
                  PIN_ANSWERS[outcome]
                ),
              ],
            },
          },
        };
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
// from storage, so nothing Google does not define (the lock PIN) is sent;
// the thermostat's temperature range is sent in Google's form, in Celsius
// (thermostatTemperatureRange). Throws only on a bug; callers skip that
// device.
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
const VOLUME_MAX_LEVEL = 100;
// Google's default step for "volume up", stated
const VOLUME_STEP_SIZE = 1;
const THERMOSTAT_MODES = {
  AUTO: 'auto',
  COOL: 'cool',
  HEAT: 'heat',
  ECO: 'eco',
  ON: 'on',
  OFF: 'off',
};
// TemperatureSetting's attributes: availableThermostatModes (array; the
// string form is deprecated) and thermostatTemperatureUnit, both required,
// and the configured range, so Google offers no setpoint the service then
// refuses (the service still checks each one, withinRange)
function temperatureSettingAttributes(deviceJSON) {
  const stored = deviceJSON.attributes || {};
  const modes = Array.isArray(stored.thermostatModes)
    ? stored.thermostatModes
        .map((m) => THERMOSTAT_MODES[String(m).toUpperCase()])
        .filter((m, i, all) => m && all.indexOf(m) === i)
    : [];
  const attributes = {
    availableThermostatModes: modes.length ? modes : ['heat'],
    thermostatTemperatureUnit: sensors.temperatureUnit(deviceJSON),
  };
  const range = celsiusRange(deviceJSON);
  if (range) attributes.thermostatTemperatureRange = range;
  return attributes;
}

// Volume's attributes: volumeMaxLevel and volumeCanMuteAndUnmute are
// required. A basic speaker's is one-way (commandOnlyVolume: "Indicates if
// the device operates using one-way (true) or two-way (false)
// communication"), and a volume up or down is one step of levelStepSize
function volumeAttributes(deviceJSON) {
  const attributes = {
    volumeMaxLevel: VOLUME_MAX_LEVEL,
    volumeCanMuteAndUnmute: true,
  };
  if (isStepOnly(deviceJSON)) {
    attributes.commandOnlyVolume = true;
    attributes.levelStepSize = VOLUME_STEP_SIZE;
  }
  return attributes;
}

const buildSyncDeviceAsync = async (device, offers = {}) => {
  var deviceJSON = JSON.parse(JSON.stringify(device));
  var stored = deviceJSON.attributes || {};
  var capabilities = Array.isArray(deviceJSON.capabilities)
    ? deviceJSON.capabilities
    : [];
  var type = await gHomeReplaceType(deviceJSON.displayCategories || []);
  if (type == 'NA') return undefined;
  if (type == SENSOR && sensors.behindFlag(deviceJSON) && !offers.sensors)
    return undefined;
  // An interior blind its owner chose to show as a curtain (Google's
  // CURTAIN type, OpenClose like BLINDS; Alexa has no curtain type and
  // still gets INTERIOR_BLIND)
  if (
    type == 'action.devices.types.BLINDS' &&
    stored.googleDeviceType === 'CURTAIN'
  ) {
    type = CURTAIN;
  }
  var traits = [];
  for (let capability of capabilities) {
    var trait = await gHomeReplaceCapability(capability, type, offers);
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
  // A sensor's attributes (google-sensors.js)
  if (type == SENSOR)
    Object.assign(attributes, sensors.sensorAttributes(traits, deviceJSON));
  // TemperatureSetting: availableThermostatModes (array; the string form is
  // deprecated) and thermostatTemperatureUnit, both required
  if (
    type != SENSOR &&
    traits.indexOf('action.devices.traits.TemperatureSetting') > -1
  )
    Object.assign(attributes, temperatureSettingAttributes(deviceJSON));
  if (traits.indexOf('action.devices.traits.Volume') > -1)
    Object.assign(attributes, volumeAttributes(deviceJSON));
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
  // sceneReversible: "Indicates that this scene can be cancelled"
  if (traits.indexOf('action.devices.traits.Scene') > -1) {
    attributes.sceneReversible = Boolean(
      scenes.canTurnOff(deviceJSON) && offers.newCommands
    );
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
// The traits with states to report: all but a one-way Volume
function statefulTraits(traits, syncDevice) {
  const oneWay = Boolean(
    syncDevice &&
    syncDevice.attributes &&
    syncDevice.attributes.commandOnlyVolume
  );
  return traits.filter((t) => !(oneWay && t == 'action.devices.traits.Volume'));
}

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
  var allowed = [].concat(
    ...statefulTraits(traits, syncDevice).map((t) => byTrait[t] || [])
  );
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
// offers: as offersAsync (a basic speaker's Volume needs newCommands)
const gHomeReplaceCapability = async (capability, type, offers = {}) => {
  // A sensor gets only its sensor traits (google-sensors.js)
  if (type == SENSOR) return sensors.sensorTrait(capability) || 'Not Supported';
  if (capability == 'StepSpeaker')
    return offers.newCommands
      ? 'action.devices.traits.Volume'
      : 'Not Supported';
  return legacyTraitOf(capability, type);
};
// The other capabilities' traits
const legacyTraitOf = (capability, type) => {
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
// Convert Alexa Device Types to Google Home-compatible: 'NA' for a device
// Google gets none of (google-types.js)
const gHomeReplaceType = async (type) => googleTypeOf(type) || 'NA';
// Nested attribute/ element tester
function getSafe(fn) {
  try {
    return fn();
  } catch (e) {
    return undefined;
  }
}

module.exports = {
  offersAsync,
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
