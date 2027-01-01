///////////////////////////////////////////////////////////////////////////
// Depends
///////////////////////////////////////////////////////////////////////////
var logger = require('../loaders/logger');
// Random (version 4) UUIDs from Node.js itself
const { randomUUID: uuidv4 } = require('crypto');
const gateway = require('./alexa-gateway');
const stateReports = require('./state-report-queue');
const {
  ALEXA_THERMOSTAT_MODES,
  INPUTS,
  alexaInputName,
  hasHeatOrCool,
} = require('./device-rules');
const { alexaInventory } = require('./alexa-inventory');
const { userRef } = require('./platform-http');
const { redactValue } = require('./log-redact');
const {
  temperatureScaleOf,
  scaleName,
  setpointForDevice,
  changeForDevice,
  withinRange,
} = require('./temperature-scale');
const humidity = require('./humidity');
const scenes = require('./scenes');
const bridgeSupport = require('./bridge-support');
const { bridgeDetails } = require('./bridge-details');
// PREVIEW_MODE=1: no state reports (services/preview.js)
const preview = require('./preview');
// Per-account history (only with RECORD_TRAFFIC=1), loaded when used
const activity = () => require('./activity');
///////////////////////////////////////////////////////////////////////////
// Exports
///////////////////////////////////////////////////////////////////////////

// Valid Login with Amazon access token document for the user, or undefined
// (see alexa-gateway.js)
const requestAccessTokenAsync = (user) => gateway.getAccessTokenAsync(user);

// Provide Alexa-formatted State Properties
const queryDeviceStateAsync = async (device) => {
  try {
    // Convert "model" object class to JSON object so that properties are query-able
    var deviceJSON = JSON.parse(JSON.stringify(device));
    // Check device is set to report state, Only respond if device element 'reportState' is set to true
    if (
      deviceJSON &&
      deviceJSON.hasOwnProperty('reportState') &&
      deviceJSON.reportState == true
    ) {
      // Check device has 'state' element, in order to generate properties
      if (deviceJSON.hasOwnProperty('state')) {
        // Inspect state element and build response based upon device type /state contents
        var properties = [];
        // Each capability once (a property may appear only once)
        [...new Set(deviceJSON.capabilities)].forEach(function (capability) {
          switch (capability) {
            case 'BrightnessController':
              // Return brightness percentage
              if (
                deviceJSON.state.hasOwnProperty('brightness') &&
                deviceJSON.state.hasOwnProperty('time')
              ) {
                properties.push({
                  namespace: 'Alexa.BrightnessController',
                  name: 'brightness',
                  value: deviceJSON.state.brightness,
                  timeOfSample: deviceJSON.state.time,
                  uncertaintyInMilliseconds: 1000,
                });
              }
              break;
            case 'ChannelController':
              // Return Channel State - no reportable state as of December 2018
              break;
            case 'ColorController':
              // Return color
              if (
                deviceJSON.state.hasOwnProperty('colorHue') &&
                deviceJSON.state.hasOwnProperty('colorSaturation') &&
                deviceJSON.state.hasOwnProperty('colorBrightness') &&
                deviceJSON.state.hasOwnProperty('time')
              ) {
                properties.push({
                  namespace: 'Alexa.ColorController',
                  name: 'color',
                  value: {
                    hue: deviceJSON.state.colorHue,
                    saturation: deviceJSON.state.colorSaturation,
                    brightness: deviceJSON.state.colorBrightness,
                  },
                  timeOfSample: deviceJSON.state.time,
                  uncertaintyInMilliseconds: 1000,
                });
              }
              break;
            case 'ContactSensor':
              // Return detectionState
              if (
                deviceJSON.state.hasOwnProperty('contact') &&
                deviceJSON.state.hasOwnProperty('time')
              ) {
                properties.push({
                  namespace: 'Alexa.ContactSensor',
                  name: 'detectionState',
                  value: deviceJSON.state.contact,
                  timeOfSample: deviceJSON.state.time,
                  uncertaintyInMilliseconds: 1000,
                });
              }
              break;
            case 'ColorTemperatureController':
              // Return color temperature
              if (
                deviceJSON.state.hasOwnProperty('colorTemperature') &&
                deviceJSON.state.hasOwnProperty('time')
              ) {
                properties.push({
                  namespace: 'Alexa.ColorTemperatureController',
                  name: 'colorTemperatureInKelvin',
                  value: deviceJSON.state.colorTemperature,
                  timeOfSample: deviceJSON.state.time,
                  uncertaintyInMilliseconds: 1000,
                });
              }
              break;
            case 'InputController':
              // Return Input
              // Node-RED reports the input by its key (HDMI1); Alexa knows
              // it by Amazon's name (HDMI 1)
              if (
                alexaInputName(deviceJSON.state.input) &&
                deviceJSON.state.hasOwnProperty('time')
              ) {
                properties.push({
                  namespace: 'Alexa.InputController',
                  name: 'input',
                  value: alexaInputName(deviceJSON.state.input),
                  timeOfSample: deviceJSON.state.time,
                  uncertaintyInMilliseconds: 1000,
                });
              }
              break;
            case 'LockController':
              // Return Lock State
              if (
                deviceJSON.state.hasOwnProperty('lock') &&
                deviceJSON.state.hasOwnProperty('time')
              ) {
                properties.push({
                  namespace: 'Alexa.LockController',
                  name: 'lockState',
                  value: deviceJSON.state.lock,
                  timeOfSample: deviceJSON.state.time,
                  uncertaintyInMilliseconds: 1000,
                });
              }
              break;
            //case "ModeController":
            // Return Mode State
            //break;
            case 'MotionSensor':
              // Return detectionState
              if (
                deviceJSON.state.hasOwnProperty('motion') &&
                deviceJSON.state.hasOwnProperty('time')
              ) {
                properties.push({
                  namespace: 'Alexa.MotionSensor',
                  name: 'detectionState',
                  value: deviceJSON.state.motion,
                  timeOfSample: deviceJSON.state.time,
                  uncertaintyInMilliseconds: 1000,
                });
              }
              break;
            case 'PlaybackController':
              // Return Playback State - no reportable state as of November 2018
              break;
            case 'PercentageController':
              // Return Power State
              if (
                deviceJSON.state.hasOwnProperty('percentage') &&
                deviceJSON.state.hasOwnProperty('time')
              ) {
                properties.push({
                  namespace: 'Alexa.PercentageController',
                  name: 'percentage',
                  value: deviceJSON.state.percentage,
                  timeOfSample: deviceJSON.state.time,
                  uncertaintyInMilliseconds: 1000,
                });
              }
              break;
            case 'PowerController':
              // Return Power State
              if (
                deviceJSON.state.hasOwnProperty('power') &&
                deviceJSON.state.hasOwnProperty('time')
              ) {
                properties.push({
                  namespace: 'Alexa.PowerController',
                  name: 'powerState',
                  value: deviceJSON.state.power,
                  timeOfSample: deviceJSON.state.time,
                  uncertaintyInMilliseconds: 1000,
                });
              }
              break;
            case 'RangeController':
              // Interior and Exterior Blinds
              if (
                deviceJSON.state.hasOwnProperty('rangeValue') &&
                deviceJSON.state.hasOwnProperty('time') &&
                (deviceJSON.displayCategories.indexOf('INTERIOR_BLIND') > -1 ||
                  deviceJSON.displayCategories.indexOf('EXTERIOR_BLIND') > -1)
              ) {
                properties.push({
                  namespace: 'Alexa.RangeController',
                  instance: 'Blind.Lift',
                  name: 'rangeValue',
                  value: deviceJSON.state.rangeValue,
                  timeOfSample: deviceJSON.state.time,
                  uncertaintyInMilliseconds: 1000,
                });
              }
              // General/ fall-back return rangeValue
              else if (
                deviceJSON.state.hasOwnProperty('rangeValue') &&
                deviceJSON.state.hasOwnProperty('time')
              ) {
                properties.push({
                  namespace: 'Alexa.RangeController',
                  instance: 'NodeRed.Fan.Speed',
                  name: 'rangeValue',
                  value: deviceJSON.state.rangeValue,
                  timeOfSample: deviceJSON.state.time,
                  uncertaintyInMilliseconds: 1000,
                });
              }
              break;
            // case "Speaker":
            //     if (deviceJSON.state.hasOwnProperty('volume') && deviceJSON.state.hasOwnProperty('time')) {
            //         properties.push({
            //                     "namespace": "Alexa.Speaker",
            //                     "name": "volume ",
            //                     "value": deviceJSON.state.volume,
            //                     "timeOfSample": deviceJSON.state.time,
            //                     "uncertaintyInMilliseconds": 1000
            //             });
            //     }
            //     if (deviceJSON.state.hasOwnProperty('mute') && deviceJSON.state.hasOwnProperty('time')) {
            //         properties.push({
            //                     "namespace": "Alexa.Speaker",
            //                     "name": "muted ",
            //                     "value": deviceJSON.state.mute,
            //                     "timeOfSample": deviceJSON.state.time,
            //                     "uncertaintyInMilliseconds": 1000
            //             });
            //     }
            //     break;
            case 'TemperatureSensor':
              // Return temperature
              if (
                deviceJSON.state.hasOwnProperty('temperature') &&
                deviceJSON.state.hasOwnProperty('time')
              ) {
                properties.push({
                  namespace: 'Alexa.TemperatureSensor',
                  name: 'temperature',
                  value: {
                    value: deviceJSON.state.temperature,
                    scale: temperatureScaleOf(deviceJSON),
                  },
                  timeOfSample: deviceJSON.state.time,
                  uncertaintyInMilliseconds: 1000,
                });
              }
              break;
            case 'HumiditySensor':
              // Only a valid stored reading, with its own sample time:
              // until the first one, humidity is left out rather than made up
              if (humidity.isHumidity(deviceJSON.state.humidity)) {
                properties.push({
                  namespace: 'Alexa.HumiditySensor',
                  name: 'relativeHumidity',
                  value: deviceJSON.state.humidity,
                  timeOfSample: humidity.sampleTime(deviceJSON.state),
                  uncertaintyInMilliseconds: 1000,
                });
              }
              break;
            case 'ThermostatController': {
              // Each property on its own, only when known: "All the
              // properties are optional" (Alexa.ThermostatController); the
              // mode only when it is one of the device's Alexa modes
              if (!deviceJSON.state.hasOwnProperty('time')) break;
              if (typeof deviceJSON.state.thermostatSetPoint === 'number') {
                properties.push({
                  namespace: 'Alexa.ThermostatController',
                  name: 'targetSetpoint',
                  value: {
                    value: deviceJSON.state.thermostatSetPoint,
                    scale: temperatureScaleOf(deviceJSON),
                  },
                  timeOfSample: deviceJSON.state.time,
                  uncertaintyInMilliseconds: 1000,
                });
              }
              const mode = storedThermostatMode(deviceJSON);
              if (mode) {
                properties.push({
                  namespace: 'Alexa.ThermostatController',
                  name: 'thermostatMode',
                  value: mode,
                  timeOfSample: deviceJSON.state.time,
                  uncertaintyInMilliseconds: 1000,
                });
              }
              break;
            }
          }
        });
        // Add required connectivity 'OK' property namespace
        properties.push({
          namespace: 'Alexa.EndpointHealth',
          name: 'connectivity',
          value: {
            value: 'OK',
          },
          timeOfSample: deviceJSON.state.time,
          uncertaintyInMilliseconds: 1000,
        });
        // Return properties
        logger.log(
          'debug',
          '[Alexa State] State response properties: ' +
            JSON.stringify(properties)
        );
        return properties;
      } else {
        // Device has no state, return undefined
        logger.log(
          'warn',
          '[Alexa State] No state found for endpointId:' + deviceJSON.endpointId
        );
        return undefined;
      }
    } else if (
      deviceJSON &&
      deviceJSON.hasOwnProperty('reportState') &&
      deviceJSON.reportState == false
    ) {
      logger.log(
        'debug',
        '[Alexa State] State requested for device: ' +
          deviceJSON.endpointId +
          ' but device state reporting disabled'
      );
      var properties = [];
      // Add only connectivity 'OK' property namespace
      properties.push({
        namespace: 'Alexa.EndpointHealth',
        name: 'connectivity',
        value: {
          value: 'OK',
        },
        timeOfSample: deviceJSON.state.time,
        uncertaintyInMilliseconds: 1000,
      });
      // Return properties
      return properties;
    } else {
      logger.log(
        'warn',
        '[Alexa State] Device: ' +
          deviceJSON.endpointId +
          ' has no reportState attribute, check MongoDB schema'
      );
      return undefined;
    }
  } catch (e) {
    logger.log(
      'error',
      '[Alexa State] Device: has no reportState attribute, check MongoDB schema, device: ' +
        // Redacted as a value before it is text (a lock's PIN)
        JSON.stringify(redactValue(device))
    );
    return undefined;
  }
};

// Alexa endpoint objects for devices, as used by discovery
// (Discover.Response) and by AddOrUpdateReport. Every endpoint declares the
// base Alexa interface and Alexa.EndpointHealth (connectivity), as Amazon
// requires. The devices sent are the account's Alexa inventory
// (alexa-inventory.js): in endpointId order, stored data Amazon's schema
// would reject repaired where a safe default exists (the stored device is
// not changed), devices still unsendable (no usable name) left out, and at
// most 300 (Amazon's limit per customer). The counts are logged with an
// account reference (options.user). { all: true } builds every device as
// stored, in the order given, for the Node-RED add-in's device list,
// each with its `bridge` details (bridge-details.js) when it has any.
const buildEndpointsAsync = async (devices, options = {}) => {
  var endpoints = [];
  // Whether the account's bridges take Deactivate, read only when a scene
  // could be turned off (options.user is then the account)
  var offers = {
    newCommands:
      devices.some(scenes.canTurnOff) &&
      (await bridgeSupport.supportsNewCommandsAsync(options.user)),
  };
  if (options.all) {
    for (let device of devices) {
      var endpoint = await buildEndpointAsync(device, undefined, offers);
      var bridge = bridgeDetails(device);
      if (bridge) endpoint.bridge = bridge;
      endpoints.push(endpoint);
    }
    return endpoints;
  }
  const { sent, invalid, overLimit } = alexaInventory(devices);
  var repaired = 0;
  for (let entry of sent) {
    if (entry.fixes.repaired.length > 0) repaired += 1;
    endpoints.push(await buildEndpointAsync(entry.device, entry.fixes, offers));
  }
  if (invalid.length > 0 || overLimit.length > 0 || repaired > 0) {
    var leftOut = invalid.length > 0 || overLimit.length > 0;
    logger.log(
      leftOut ? 'warn' : 'info',
      leftOut
        ? '[Alexa Discovery] Devices left out'
        : '[Alexa Discovery] Devices sent with defaults',
      {
        user: options.user ? userRef(options.user) : undefined,
        invalid: invalid.length,
        overLimit: overLimit.length,
        repaired,
        sent: endpoints.length,
      }
    );
  }
  return endpoints;
};

// fixes: alexaDefaults(device), or undefined to build the device as stored;
// offers: { newCommands }, whether the account's bridges take Deactivate
const buildEndpointAsync = async (device, fixes, offers = {}) => {
  var reportState = device.reportState === true;
  var stored = fixes ? fixes.displayCategories : device.displayCategories;
  var categories = Array.isArray(stored) ? [...stored] : [];
  var attributes = device.attributes || null;
  var capabilities = [];
  var seen = new Set();
  for (let capability of device.capabilities || []) {
    if (seen.has(capability)) continue;
    seen.add(capability);
    var alexaInterface = await replaceCapabilityAsync(
      capability,
      reportState,
      attributes,
      categories,
      offers
    );
    if (alexaInterface) capabilities.push(alexaInterface);
  }
  capabilities.push(
    {
      type: 'AlexaInterface',
      interface: 'Alexa',
      version: '3',
    },
    {
      type: 'AlexaInterface',
      interface: 'Alexa.EndpointHealth',
      version: '3',
      properties: {
        supported: [{ name: 'connectivity' }],
        proactivelyReported: true,
        retrievable: true,
      },
    }
  );
  var endpoint = {
    endpointId: '' + device.endpointId,
    manufacturerName: 'Node-RED',
    friendlyName: device.friendlyName,
    description: fixes ? fixes.description : device.description,
    displayCategories: categories,
    capabilities: capabilities,
    // Works with Alexa: "You must include manufacturer and model in the
    // additionalAttributes object"
    additionalAttributes: { manufacturer: 'Node-RED', model: 'Node-RED' },
  };
  var storedCookie = fixes ? fixes.cookie : device.cookie;
  var cookie = storedCookie && JSON.parse(JSON.stringify(storedCookie));
  if (cookie && typeof cookie === 'object' && !Array.isArray(cookie)) {
    endpoint.cookie = cookie;
  }
  return endpoint;
};

// Interfaces whose properties are sensor readings: their changes are
// reported as PHYSICAL_INTERACTION, as in Amazon's MotionSensor,
// ContactSensor and TemperatureSensor examples; humidity is read by the
// same sensors, so it is reported the same way. Other changes keep
// APP_INTERACTION ("Customer interaction with a device app",
// Alexa.ChangeReport): the service cannot tell what changed them.
const SENSOR_INTERFACES = [
  'Alexa.MotionSensor',
  'Alexa.ContactSensor',
  'Alexa.TemperatureSensor',
  'Alexa.HumiditySensor',
];

// A ChangeReport for a device (queryDeviceStateAsync properties): "You
// include only property values that changed in the Payload object", and
// "Report the state of all other reportable properties" in context
// (Alexa.ChangeReport). changed must hold at least one property.
const buildChangeReport = (device, changed, unchanged = []) => ({
  context: { properties: unchanged },
  event: {
    header: {
      namespace: 'Alexa',
      name: 'ChangeReport',
      payloadVersion: '3',
      messageId: uuidv4(),
    },
    endpoint: {
      scope: {
        type: 'BearerToken',
        token: 'placeholder',
      },
      endpointId: String(device.endpointId),
    },
    payload: {
      change: {
        cause: {
          type: changed.some((p) => SENSOR_INTERFACES.includes(p.namespace))
            ? 'PHYSICAL_INTERACTION'
            : 'APP_INTERACTION',
        },
        properties: changed,
      },
    },
  },
});

// Properties (queryDeviceStateAsync) split into those whose value differs
// from before (or that are new) and the rest. With nothing known of
// before (previous not an array), every property is changed.
const splitChanged = (properties, previous) => {
  if (!Array.isArray(previous)) return { changed: properties, unchanged: [] };
  const key = (p) => p.namespace + '/' + (p.instance || '') + '/' + p.name;
  const before = new Map(
    previous.map((p) => [key(p), JSON.stringify(p.value)])
  );
  const changed = [];
  const unchanged = [];
  for (const p of properties) {
    if (before.get(key(p)) === JSON.stringify(p.value)) unchanged.push(p);
    else changed.push(p);
  }
  return { changed, unchanged };
};

// Send an out-of-band state report (ChangeReport) to Alexa: queued, a few
// at a time, the latest per endpoint (state-report-queue.js)
const sendStateAsync = (user, state) => {
  if (preview.enabled()) {
    preview.counts.notificationsSkipped += 1;
    return Promise.resolve({ ok: false, outcome: 'preview' });
  }
  return stateReports.enqueue(
    String(user && user._id !== undefined ? user._id : user) +
      '/' +
      state.event.endpoint.endpointId,
    () =>
      gateway
        .sendEventAsync(
          user,
          (token) => {
            state.event.endpoint.scope.token = token;
            return state;
          },
          { kind: 'ChangeReport' }
        )
        .then((result) => {
          // A state report sent, for the account's history
          if (result && result.ok === true)
            activity().stateReport(
              { id: user && user._id !== undefined ? user._id : user },
              'alexa'
            );
          return result;
        })
        .catch((e) => {
          // Callers do not wait for this; nothing may reject unhandled
          logger.log(
            'error',
            '[Alexa Send State] Unable to send: ' + e.message
          );
          return { ok: false, outcome: 'error' };
        })
  );
};

// Validate command where limits are in-place, i.e. min/ max thermostat temperature or bulb colour temperature
const validateCommandAsync = async (device, req) => {
  try {
    var deviceJSON = JSON.parse(JSON.stringify(device));
    var name = req.body.directive.header.name;
    var namespace = req.body.directive.header.namespace;
    // Check attributes.colorTemperatureRange, send 417 to Lambda (VALUE_OUT_OF_RANGE) response if values are out of range
    if (
      namespace == 'Alexa.ColorTemperatureController' &&
      name == 'SetColorTemperature'
    ) {
      var compare = req.body.directive.payload.colorTemperatureInKelvin;
      // Handle Out of Range
      var hasColorTemperatureRange = getSafe(
        () => deviceJSON.attributes.colorTemperatureRange
      );
      if (hasColorTemperatureRange != undefined) {
        if (
          compare <
            deviceJSON.attributes.colorTemperatureRange.temperatureMinK ||
          compare > deviceJSON.attributes.colorTemperatureRange.temperatureMaxK
        ) {
          logger.log(
            'warn',
            '[Alexa Command] User: ' +
              req.user.username +
              ', requested color temperature: ' +
              compare +
              ', on device: ' +
              req.body.directive.endpoint.endpointId +
              ', which is out of range: ' +
              JSON.stringify(deviceJSON.attributes.colorTemperatureRange)
          );
          // Send 417 HTTP code back to Lambda, Lambda will send correct error message to Alexa
          return { status: false, response: 417 };
        } else {
          return { status: true };
        }
      } else {
        logger.log(
          'debug',
          '[Alexa Command] Device: ' +
            req.body.directive.endpoint.endpointId +
            ' does not have attributes.colorTemperatureRange defined'
        );
        return { status: true };
      }
    }
    // A thermostat command: a malformed temperature is refused with 418
    // (INVALID_DIRECTIVE) and one outside attributes.temperatureRange with
    // 416 (TEMPERATURE_VALUE_OUT_OF_RANGE). The setpoint asked for, or the
    // stored setpoint plus the change when both are known, is compared in
    // the device's scale, both at full precision and as Node-RED would be
    // sent it (services/temperature-scale.js)
    else if (
      req.body.directive.header.namespace == 'Alexa.ThermostatController' &&
      (req.body.directive.header.name == 'SetTargetTemperature' ||
        req.body.directive.header.name == 'AdjustTargetTemperature')
    ) {
      if (thermostatInput(req.body.directive) === undefined) {
        logger.log(
          'warn',
          '[Alexa Command] Malformed temperature in a thermostat command for user: ' +
            userRef(req.user)
        );
        return { status: false, response: 418 };
      }
      if (
        !withinRange(
          thermostatTargets(deviceJSON, req.body.directive),
          deviceJSON
        )
      ) {
        logger.log(
          'warn',
          '[Alexa Command] Thermostat setpoint out of range for user: ' +
            userRef(req.user) +
            ', on device: ' +
            req.body.directive.endpoint.endpointId
        );
        // Lambda answers 416 with TEMPERATURE_VALUE_OUT_OF_RANGE
        return { status: false, response: 416 };
      }
      return { status: true };
    }
    // A Deactivate for a scene that cannot be turned off, or that the
    // account's bridges would mishandle, is refused with 418
    // (INVALID_DIRECTIVE)
    else if (
      namespace == 'Alexa.SceneController' &&
      name == scenes.DEACTIVATE
    ) {
      if (
        scenes.canTurnOff(deviceJSON) &&
        (await bridgeSupport.supportsNewCommandsAsync(req.user))
      )
        return { status: true };
      logger.log(
        'warn',
        '[Alexa Command] Deactivate refused for a scene that cannot be turned off, user: ' +
          userRef(req.user)
      );
      return { status: false, response: 418 };
    }
    // Generate 418 error, INVALID_DIRECTIVE on ModeController AdjustMode
    // if (req.body.directive.header.namespace == "Alexa.ModeController" && req.body.directive.header.name == "AdjustMode" && (deviceJSON.displayCategories.indexOf('INTERIOR_BLIND') > -1 || deviceJSON.displayCategories.indexOf('EXTERIOR_BLIND') > -1)) {
    // 	logger.log('warn', "[Alexa API] User: " + req.user.username + ", requested AdjustMode directive which is unsupported on the device type." );
    // 	res.status(418).send();
    // 	validationStatus = false;
    // }
    else {
      return { status: true };
    }
  } catch (e) {
    logger.log(
      'error',
      '[Alexa Command] Validation of command failed, error: ' + e.stack
    );
    return { status: false, response: undefined };
  }
};
const buildCommandResponseAsync = async (device, req) => {
  try {
    // Convert "model" object class to JSON object
    var deviceJSON = JSON.parse(JSON.stringify(device));
    var endpointId = req.body.directive.endpoint.endpointId;
    var messageId = req.body.directive.header.messageId;
    var oauth_id = req.body.directive.endpoint.scope.token;
    var correlationToken = req.body.directive.header.correlationToken;
    var dt = new Date();
    var name = req.body.directive.header.name;
    var namespace = req.body.directive.header.namespace;

    // Build Response Header
    var header = {
      namespace: 'Alexa',
      name: 'Response',
      payloadVersion: '3',
      messageId: messageId + '-R',
      correlationToken: correlationToken,
    };
    // Build Default Endpoint Response
    var endpoint = {
      scope: {
        type: 'BearerToken',
        token: oauth_id,
      },
      endpointId: endpointId,
    };
    // Build command/ device-specific response information
    // A relative directive (Adjust, Increase, Decrease) is answered with no
    // property for the value it changes: Node-RED carries it out, so the
    // result is not known here. Amazon allows this when "the result cannot
    // be determined"; the real value follows in the change report once
    // Node-RED reports the device's state
    // Build Brightness Controller Response Context
    if (
      namespace == 'Alexa.BrightnessController' &&
      (name == 'AdjustBrightness' || name == 'SetBrightness')
    ) {
      if (name == 'AdjustBrightness') {
        var contextResult = { properties: [] };
      }
      if (name == 'SetBrightness') {
        // Return Percentage
        var contextResult = {
          properties: [
            {
              namespace: 'Alexa.BrightnessController',
              name: 'brightness',
              value: req.body.directive.payload.brightness,
              timeOfSample: dt.toISOString(),
              uncertaintyInMilliseconds: 50,
            },
          ],
        };
      }
    }
    // Build Channel Controller Response Context
    else if (namespace == 'Alexa.ChannelController') {
      if (name == 'ChangeChannel') {
        if (req.body.directive.payload.channel.hasOwnProperty('number')) {
          var contextResult = {
            properties: [
              {
                namespace: 'Alexa.ChannelController',
                name: 'channel',
                value: {
                  number: req.body.directive.payload.channel.number,
                },
                timeOfSample: dt.toISOString(),
                uncertaintyInMilliseconds: 50,
              },
            ],
          };
        } else if (
          req.body.directive.payload.channel.hasOwnProperty('callSign')
        ) {
          var contextResult = {
            properties: [
              {
                namespace: 'Alexa.ChannelController',
                name: 'channel',
                value: {
                  callSign: req.body.directive.payload.channel.callSign,
                },
                timeOfSample: dt.toISOString(),
                uncertaintyInMilliseconds: 50,
              },
            ],
          };
        }
      }
    }
    // ColorController
    else if (namespace == 'Alexa.ColorController') {
      var contextResult = {
        properties: [
          {
            namespace: 'Alexa.ColorController',
            name: 'color',
            value: {
              hue: req.body.directive.payload.color.hue,
              saturation: req.body.directive.payload.color.saturation,
              brightness: req.body.directive.payload.color.brightness,
            },
            timeOfSample: dt.toISOString(),
            uncertaintyInMilliseconds: 50,
          },
        ],
      };
    }
    // Build ColorTemperatureController Response Context
    else if (namespace == 'Alexa.ColorTemperatureController') {
      var strPayload = req.body.directive.payload.colorTemperatureInKelvin;
      // Create placeholder variables
      var colorTemp;
      // Set Color Temperature
      if (name == 'SetColorTemperature') {
        if (typeof strPayload != 'number') {
          if (strPayload == 'warm' || strPayload == 'warm white') {
            colorTemp = 2200;
          }
          if (strPayload == 'incandescent' || strPayload == 'soft white') {
            colorTemp = 2700;
          }
          if (strPayload == 'white') {
            colorTemp = 4000;
          }
          if (strPayload == 'daylight' || strPayload == 'daylight white') {
            colorTemp = 5500;
          }
          if (strPayload == 'cool' || strPayload == 'cool white') {
            colorTemp = 7000;
          }
        } else {
          colorTemp = req.body.directive.payload.colorTemperatureInKelvin;
        }
      }

      // Increase/ decrease command: no property (see above)
      var relative =
        name === 'IncreaseColorTemperature' ||
        name === 'DecreaseColorTemperature';
      var contextResult = {
        properties: relative
          ? []
          : [
              {
                namespace: 'Alexa.ColorTemperatureController',
                name: 'colorTemperatureInKelvin',
                value: colorTemp,
                timeOfSample: dt.toISOString(),
                uncertaintyInMilliseconds: 50,
              },
            ],
      };
    }
    // Build Input Controller Response Context
    else if (namespace == 'Alexa.InputController') {
      var contextResult = {
        properties: [
          {
            namespace: 'Alexa.InputController',
            name: 'input',
            value: req.body.directive.payload.input,
            timeOfSample: dt.toISOString(),
            uncertaintyInMilliseconds: 50,
          },
        ],
      };
      endpoint = {
        endpointId: endpointId,
      };
    }
    // Build Lock Controller Response Context - SetThermostatMode
    else if (namespace == 'Alexa.LockController') {
      var lockState;
      if (name == 'Lock') {
        lockState = 'LOCKED';
      }
      if (name == 'Unlock') {
        lockState = 'UNLOCKED';
      }
      var contextResult = {
        properties: [
          {
            namespace: 'Alexa.LockController',
            name: 'lockState',
            value: lockState,
            timeOfSample: dt.toISOString(),
            uncertaintyInMilliseconds: 500,
          },
        ],
      };
    }
    // Build Mode Controller Response Context - Interior and Exterior Blinds
    // if (namespace == "Alexa.ModeController" && (deviceJSON.displayCategories.indexOf('INTERIOR_BLIND') > -1 || deviceJSON.displayCategories.indexOf('EXTERIOR_BLIND') > -1)) {
    // 	if (name == "SetMode") {
    // 		var contextResult = {
    // 			"properties": [{
    // 				"namespace": "Alexa.ModeController",
    // 				"instance" : "Blinds.Position",
    // 				"name": "mode",
    // 				"value": req.body.directive.payload.percentage,
    // 				"timeOfSample": dt.toISOString(),
    // 				"uncertaintyInMilliseconds": 500
    // 			}]
    // 		};
    // 	}
    // 	if (name == "AdjustMode ") {
    // 		// Unsupported for Interior/ Exterior Blinds
    // 		// Send INVALID_DIRECTIVE : https://developer.amazon.com/docs/device-apis/alexa-errorresponse.html#error-types
    // 	}
    // }
    // Build PercentageController Response Context
    else if (namespace == 'Alexa.PercentageController') {
      if (name == 'SetPercentage') {
        var contextResult = {
          properties: [
            {
              namespace: 'Alexa.PercentageController',
              name: 'percentage',
              value: req.body.directive.payload.percentage,
              timeOfSample: dt.toISOString(),
              uncertaintyInMilliseconds: 500,
            },
          ],
        };
      }
      if (name == 'AdjustPercentage') {
        var contextResult = { properties: [] };
      }
    }
    // Build PlaybackController Response Context
    else if (namespace == 'Alexa.PlaybackController') {
      var contextResult = {
        properties: [],
      };
    }
    // Build PowerController Response Context
    else if (namespace == 'Alexa.PowerController') {
      if (name == 'TurnOn') {
        var newState = 'ON';
      }
      if (name == 'TurnOff') {
        var newState = 'OFF';
      }
      var contextResult = {
        properties: [
          {
            namespace: 'Alexa.PowerController',
            name: 'powerState',
            value: newState,
            timeOfSample: dt.toISOString(),
            uncertaintyInMilliseconds: 50,
          },
        ],
      };
    }
    // Build RangeController Interior/ Exterior Blind Response Context
    else if (
      namespace == 'Alexa.RangeController' &&
      (deviceJSON.displayCategories.indexOf('INTERIOR_BLIND') > -1 ||
        deviceJSON.displayCategories.indexOf('EXTERIOR_BLIND') > -1)
    ) {
      if (name == 'SetRangeValue') {
        var contextResult = {
          properties: [
            {
              namespace: 'Alexa.RangeController',
              instance: 'Blind.Lift',
              name: 'rangeValue',
              value: req.body.directive.payload.rangeValue,
              timeOfSample: dt.toISOString(),
              uncertaintyInMilliseconds: 50,
            },
          ],
        };
      } else if (name == 'AdjustRangeValue') {
        var contextResult = { properties: [] };
      }
    }
    // Build Generic RangeController Response Context
    else if (namespace == 'Alexa.RangeController') {
      if (name == 'SetRangeValue') {
        var contextResult = {
          properties: [
            {
              namespace: 'Alexa.RangeController',
              instance: 'NodeRed.Fan.Speed',
              name: 'rangeValue',
              value: req.body.directive.payload.rangeValue,
              timeOfSample: dt.toISOString(),
              uncertaintyInMilliseconds: 50,
            },
          ],
        };
      } else if (name == 'AdjustRangeValue') {
        var contextResult = { properties: [] };
      }
    }
    // Build Scene Controller Activation Started Event
    else if (namespace == 'Alexa.SceneController') {
      header.namespace = 'Alexa.SceneController';
      // DeactivationStarted for Deactivate
      header.name = scenes.alexaEventName(name);
      var contextResult = {};
      var payload = {
        cause: {
          type: 'VOICE_INTERACTION',
        },
        timestamp: dt.toISOString(),
      };
    }
    // Build Speaker Response Context
    else if (namespace == 'Alexa.Speaker') {
      if (name == 'SetVolume') {
        var contextResult = {
          properties: [
            {
              namespace: 'Alexa.Speaker',
              name: 'volume',
              value: req.body.directive.payload.volume,
              timeOfSample: dt.toISOString(),
              uncertaintyInMilliseconds: 50,
            },
          ],
        };
      } else if (name == 'SetMute') {
        var contextResult = {
          properties: [
            {
              namespace: 'Alexa.Speaker',
              name: 'muted',
              value: req.body.directive.payload.mute,
              timeOfSample: dt.toISOString(),
              uncertaintyInMilliseconds: 50,
            },
          ],
        };
      } else {
        var contextResult = {
          properties: [],
        };
      }
    }
    // Build StepSpeaker Response Context
    else if (namespace == 'Alexa.StepSpeaker') {
      var contextResult = {
        properties: [],
      };
    }
    // Build Thermostat Controller Response Context. Properties Alexa
    // cannot be told truly are left out ("All the properties are
    // optional", Alexa.ThermostatController): never a property without a
    // value, a mode the device does not have, or a made-up setpoint. After
    // AdjustTargetTemperature the setpoint is not known (see above)
    else if (namespace == 'Alexa.ThermostatController') {
      var thermostatPayload = req.body.directive.payload || {};
      var thermostatProperties = [];
      var setpoint;
      if (name == 'SetTargetTemperature') {
        setpoint = getSafe(() => thermostatPayload.targetSetpoint);
      } else if (
        name != 'AdjustTargetTemperature' &&
        typeof getSafe(() => deviceJSON.state.thermostatSetPoint) === 'number'
      ) {
        setpoint = {
          value: deviceJSON.state.thermostatSetPoint,
          scale: temperatureScaleOf(deviceJSON),
        };
      }
      if (setpoint && typeof setpoint.value === 'number') {
        thermostatProperties.push({
          namespace: 'Alexa.ThermostatController',
          name: 'targetSetpoint',
          value: { value: setpoint.value, scale: setpoint.scale },
          timeOfSample: dt.toISOString(),
          uncertaintyInMilliseconds: 50,
        });
      }
      // The mode asked for, or else the stored one when it is valid
      var mode =
        name == 'SetThermostatMode'
          ? getSafe(() => thermostatPayload.thermostatMode.value)
          : storedThermostatMode(deviceJSON);
      if (mode) {
        thermostatProperties.push({
          namespace: 'Alexa.ThermostatController',
          name: 'thermostatMode',
          value: mode,
          timeOfSample: dt.toISOString(),
          uncertaintyInMilliseconds: 50,
        });
      }
      thermostatProperties.push({
        namespace: 'Alexa.EndpointHealth',
        name: 'connectivity',
        value: {
          value: 'OK',
        },
        timeOfSample: dt.toISOString(),
        uncertaintyInMilliseconds: 50,
      });
      var contextResult = { properties: thermostatProperties };
    }
    /////////////////////////////
    // Form Final Response, use default format (payload is empty)
    /////////////////////////////
    if (namespace != 'Alexa.SceneController') {
      // Compile Final Response Message
      var response = {
        context: contextResult,
        event: {
          header: header,
          endpoint: endpoint,
          payload: {},
        },
      };
    }
    // Form Final Response, SceneController Specific Event
    else {
      var response = {
        context: contextResult,
        event: {
          header: header,
          endpoint: endpoint,
          payload: payload,
        },
      };
    }
    // Return response object
    return response;
  } catch (e) {
    logger.log(
      'error',
      '[Alexa Command] Response generation failed, error: ' + e.stack
    );
    return undefined;
  }
};

// The Alexa interface for a stored capability name (the "placeholders" in
// device.capabilities), or undefined for a name the portal does not offer.
// reportState is a boolean: true sets retrievable and proactivelyReported
// on the properties this service reports. Shapes follow Amazon's interface
// pages and its Smart Home message schema (see device-rules.js).
const replaceCapabilityAsync = async (
  capability,
  reportState,
  attributes,
  type,
  offers = {}
) => {
  const reported = reportState === true;
  const categories = Array.isArray(type) ? type : [];
  const withProperties = (name, supported, flags) => ({
    type: 'AlexaInterface',
    interface: 'Alexa.' + name,
    version: '3',
    properties: Object.assign(
      { supported: supported.map((p) => ({ name: p })) },
      flags || { proactivelyReported: reported, retrievable: reported }
    ),
  });
  switch (capability) {
    case 'BrightnessController':
      return withProperties('BrightnessController', ['brightness']);
    case 'ChannelController':
      return {
        type: 'AlexaInterface',
        interface: 'Alexa.ChannelController',
        version: '3',
      };
    case 'ColorController':
      return withProperties('ColorController', ['color']);
    case 'ContactSensor':
      return withProperties('ContactSensor', ['detectionState']);
    case 'ColorTemperatureController':
      return withProperties('ColorTemperatureController', [
        'colorTemperatureInKelvin',
      ]);
    case 'HumiditySensor':
      // Declared as soon as the interface is ticked; state leaves humidity
      // out until Node-RED reports a reading (queryDeviceStateAsync)
      return withProperties('HumiditySensor', ['relativeHumidity']);
    case 'InputController':
      // Input names from Amazon's list; commands and state are translated
      // to and from the names Node-RED flows use (device-rules.js INPUTS)
      return {
        type: 'AlexaInterface',
        interface: 'Alexa.InputController',
        version: '3',
        inputs: INPUTS.map((input) => ({ name: input.alexa })),
      };
    case 'LockController':
      return withProperties('LockController', ['lockState']);
    case 'MotionSensor':
      return withProperties('MotionSensor', ['detectionState']);
    case 'PercentageController':
      return withProperties('PercentageController', ['percentage']);
    case 'PlaybackController':
      return {
        type: 'AlexaInterface',
        interface: 'Alexa.PlaybackController',
        version: '3',
        supportedOperations: [
          'Play',
          'Pause',
          'Stop',
          'FastForward',
          'StartOver',
          'Previous',
          'Rewind',
          'Next',
        ],
      };
    case 'PowerController':
      return withProperties('PowerController', ['powerState']);
    case 'RangeController':
      if (
        categories.indexOf('INTERIOR_BLIND') > -1 ||
        categories.indexOf('EXTERIOR_BLIND') > -1
      ) {
        return blindRange(reported);
      }
      return fanRange(reported);
    case 'Speaker':
      // This service does not report speaker state (queryDeviceStateAsync),
      // so neither flag is set ("Set retrievable to true for the properties
      // that you report", Alexa.Speaker)
      return withProperties('Speaker', ['volume', 'muted'], {
        proactivelyReported: false,
        retrievable: false,
      });
    case 'SceneController':
      return {
        type: 'AlexaInterface',
        interface: 'Alexa.SceneController',
        version: '3',
        // A scene set to "Can be turned off", while the bridges take
        // Deactivate
        supportsDeactivation: Boolean(
          scenes.canTurnOff({ capabilities: [capability], attributes }) &&
          offers.newCommands
        ),
      };
    case 'StepSpeaker':
      // "The Alexa.StepSpeaker interface doesn't define any reportable
      // properties"
      return {
        type: 'AlexaInterface',
        interface: 'Alexa.StepSpeaker',
        version: '3',
      };
    case 'TemperatureSensor':
      return withProperties('TemperatureSensor', ['temperature']);
    case 'ThermostatController': {
      // Single setpoint; modes as alexaThermostatModes (as Google gets
      // them, func-ghome.js)
      var supportedModes = alexaThermostatModes(attributes);
      return Object.assign(
        withProperties('ThermostatController', [
          'targetSetpoint',
          'thermostatMode',
        ]),
        {
          configuration: {
            supportsScheduling: false,
            supportedModes: supportedModes,
          },
        }
      );
    }
    default:
      return undefined;
  }
};

// Interior and exterior blinds: one range, 0 (closed) to 100 (open)
function blindRange(reported) {
  return {
    type: 'AlexaInterface',
    interface: 'Alexa.RangeController',
    instance: 'Blind.Lift',
    version: '3',
    properties: {
      supported: [{ name: 'rangeValue' }],
      proactivelyReported: reported,
      retrievable: reported,
    },
    capabilityResources: {
      friendlyNames: [
        { '@type': 'asset', value: { assetId: 'Alexa.Setting.Opening' } },
      ],
    },
    configuration: {
      supportedRange: { minimumValue: 0, maximumValue: 100, precision: 1 },
      unitOfMeasure: 'Alexa.Unit.Percent',
    },
    semantics: {
      actionMappings: [
        {
          '@type': 'ActionsToDirective',
          actions: ['Alexa.Actions.Close'],
          directive: { name: 'SetRangeValue', payload: { rangeValue: 0 } },
        },
        {
          '@type': 'ActionsToDirective',
          actions: ['Alexa.Actions.Open'],
          directive: { name: 'SetRangeValue', payload: { rangeValue: 100 } },
        },
        {
          '@type': 'ActionsToDirective',
          actions: ['Alexa.Actions.Lower'],
          directive: {
            name: 'AdjustRangeValue',
            payload: { rangeValueDelta: -10, rangeValueDeltaDefault: false },
          },
        },
        {
          '@type': 'ActionsToDirective',
          actions: ['Alexa.Actions.Raise'],
          directive: {
            name: 'AdjustRangeValue',
            payload: { rangeValueDelta: 10, rangeValueDeltaDefault: false },
          },
        },
      ],
      stateMappings: [
        {
          '@type': 'StatesToValue',
          states: ['Alexa.States.Closed'],
          value: 0,
        },
        {
          '@type': 'StatesToRange',
          states: ['Alexa.States.Open'],
          range: { minimumValue: 1, maximumValue: 100 },
        },
      ],
    },
  };
}

// Fan speed, 0 to 10. The friendly name is Amazon's Alexa.Setting.FanSpeed
// asset ("Fan Speed, Airflow speed, ..."), which Alexa localises for every
// locale; a text name would only work in the locale it names
// ("Resources and Assets", developer.amazon.com/en-US/docs/alexa/
// device-apis/resources-and-assets.html).
function fanRange(reported) {
  const preset = (rangeValue, assets) => ({
    rangeValue,
    presetResources: {
      friendlyNames: assets.map((assetId) => ({
        '@type': 'asset',
        value: { assetId },
      })),
    },
  });
  return {
    type: 'AlexaInterface',
    interface: 'Alexa.RangeController',
    version: '3',
    instance: 'NodeRed.Fan.Speed',
    capabilityResources: {
      friendlyNames: [
        { '@type': 'asset', value: { assetId: 'Alexa.Setting.FanSpeed' } },
      ],
    },
    properties: {
      supported: [{ name: 'rangeValue' }],
      proactivelyReported: reported,
      retrievable: reported,
    },
    configuration: {
      supportedRange: { minimumValue: 0, maximumValue: 10, precision: 1 },
      presets: [
        preset(1, ['Alexa.Value.Low', 'Alexa.Value.Minimum']),
        preset(5, ['Alexa.Value.Medium']),
        preset(10, ['Alexa.Value.Maximum', 'Alexa.Value.High']),
      ],
    },
  };
}

// The Alexa modes of a thermostat, as discovery sends them in
// supportedModes: stored modes in any case, Alexa's modes only (ON is a
// Google mode), and HEAT when neither HEAT nor COOL is stored
// ("You must include at least one of HEAT or COOL")
function alexaThermostatModes(attributes) {
  var modes = getSafe(() => attributes.thermostatModes);
  var supportedModes = Array.isArray(modes)
    ? modes
        .map((m) => String(m).toUpperCase())
        .filter((m, i, all) => {
          return ALEXA_THERMOSTAT_MODES.includes(m) && all.indexOf(m) === i;
        })
    : ['HEAT', 'COOL', 'AUTO'];
  if (!hasHeatOrCool(supportedModes)) supportedModes.unshift('HEAT');
  return supportedModes;
}

// The temperature field of a thermostat directive, when it is well formed:
// an own object with a finite value and a Celsius or Fahrenheit scale
// (targetSetpoint of SetTargetTemperature, targetSetpointDelta of
// AdjustTargetTemperature). Undefined otherwise
function thermostatInput(directive) {
  var payload = directive.payload;
  var field =
    directive.header.name == 'SetTargetTemperature'
      ? 'targetSetpoint'
      : 'targetSetpointDelta';
  if (!isPlainObject(payload) || !Object.hasOwn(payload, field))
    return undefined;
  var given = payload[field];
  if (
    !isPlainObject(given) ||
    !Object.hasOwn(given, 'value') ||
    !Number.isFinite(given.value) ||
    !Object.hasOwn(given, 'scale') ||
    scaleName(given.scale) === undefined
  )
    return undefined;
  return given;
}

// The setpoints a well-formed thermostat directive would lead to, in the
// device's scale: at full precision and as Node-RED would be sent it. The
// setpoint asked for, or the stored setpoint plus the change; none when a
// change is asked for and no setpoint is stored
function thermostatTargets(device, directive) {
  var given = thermostatInput(directive);
  if (directive.header.name == 'SetTargetTemperature') {
    var setpoint = setpointForDevice(given.value, given.scale, device);
    return [setpoint.exact, setpoint.value];
  }
  var stored = getSafe(() => device.state.thermostatSetPoint);
  if (!Number.isFinite(stored)) return [];
  var change = changeForDevice(given.value, given.scale, device);
  return [stored + change.exact, stored + change.value];
}

// A JSON object (not null, not an array)
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// A thermostat directive with its temperature in the device's scale, as
// Node-RED flows and the stored state use it: targetSetpoint of
// SetTargetTemperature and targetSetpointDelta of AdjustTargetTemperature,
// each with the device's scale. Other directives are left as they are.
// Changes directive in place
function toDeviceScale(device, directive) {
  if (getSafe(() => directive.header.namespace) != 'Alexa.ThermostatController')
    return;
  var payload = directive.payload || {};
  var convert = (field, forDevice) => {
    var given = payload[field];
    if (!given || typeof given.value !== 'number') return;
    var converted = forDevice(given.value, given.scale, device);
    payload[field] = Object.assign({}, given, {
      value: converted.value,
      scale: converted.scale,
    });
  };
  if (directive.header.name == 'SetTargetTemperature')
    convert('targetSetpoint', setpointForDevice);
  if (directive.header.name == 'AdjustTargetTemperature')
    convert('targetSetpointDelta', changeForDevice);
}

// The stored thermostat mode for Alexa (upper case), or undefined when none
// is stored or it is not one of the device's Alexa modes
function storedThermostatMode(device) {
  var mode = getSafe(() => device.state.thermostatMode);
  if (typeof mode !== 'string') return undefined;
  mode = mode.toUpperCase();
  return alexaThermostatModes(getSafe(() => device.attributes)).includes(mode)
    ? mode
    : undefined;
}

// Nested attribute/ element tester
function getSafe(fn) {
  //logger.log('debug', "[getSafe] Checking element exists:" + fn)
  try {
    return fn();
  } catch (e) {
    //logger.log('debug', "[getSafe] Element not found:" + fn)
    return undefined;
  }
}

module.exports = {
  buildEndpointsAsync,
  buildChangeReport,
  splitChanged,
  queryDeviceStateAsync,
  requestAccessTokenAsync,
  sendStateAsync,
  replaceCapabilityAsync,
  validateCommandAsync,
  buildCommandResponseAsync,
  toDeviceScale,
};
