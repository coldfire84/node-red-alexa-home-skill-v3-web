'use strict';
const config = require('../config/settings');
///////////////////////////////////////////////////////////////////////////
// Depends
///////////////////////////////////////////////////////////////////////////
var Account = require('../models/account');
var Devices = require('../models/devices');
// Random (version 4) UUIDs from Node.js itself
const { randomUUID: uuidv4 } = require('crypto');
const util = require('util');
const logger = require('../loaders/logger');
///////////////////////////////////////////////////////////////////////////
// Functions
///////////////////////////////////////////////////////////////////////////
const gHomeFunc = require('./func-ghome');
const alexaFunc = require('./func-alexa');
const buildChangeReport = alexaFunc.buildChangeReport;
const splitChanged = alexaFunc.splitChanged;
const motionGap = require('./motion-report-gap');
const homegraph = require('./homegraph');
const humidity = require('./humidity');
const readings = require('./readings');
const { isValidState } = require('./state-checks');
const { propertyOwners } = require('./default-state');
const gHomeSendState = gHomeFunc.sendStateAsync;
const gHomeQueryDeviceState = gHomeFunc.queryDeviceStateAsync;
const alexaSendState = alexaFunc.sendStateAsync;
const alexaQueryDeviceState = alexaFunc.queryDeviceStateAsync;
///////////////////////////////////////////////////////////////////////////
// Variables
///////////////////////////////////////////////////////////////////////////
// Alexa State Reporting
var alexaReportState = false;
if (!config.get().ALEXA_CLIENTID && !config.get().ALEXA_CLIENTSECRET) {
  logger.log(
    'warn',
    '[AlexaAuth API] ALEXA_CLIENTID and ALEXA_CLIENTSECRET environment variables undefined, state reporting disabled!'
  );
} else {
  alexaReportState = true;
}
///////////////////////////////////////////////////////////////////////////
// Main
///////////////////////////////////////////////////////////////////////////
// The Home Graph token is fetched when needed (homegraph.js)

///////////////////////////////////////////////////////////////////////////
// Functions
///////////////////////////////////////////////////////////////////////////
// State update handler. Resolves (never rejects) with { outcome, alerts }:
//   updated        stored, and reported to Alexa and Google as enabled
//   unchanged      the same as the stored state: nothing stored or sent
//   invalid        refused by the checks; alerts holds the messages for
//                  the account's Node-RED
//   unknownDevice  the account has no such device
//   error          the update failed (logged here)
//   merged         added to an update already waiting (see below)
//   busy           not read: too many updates waiting (see below)
// Updates for one device are handled one at a time, in the order they
// arrived: each reads the stored state after the previous one has saved
// and started its reports, so 10, 60, 10 ends at 10 and is reported in
// that order. The queue for a device is dropped once it is idle.
// While the database is slow, at most MAX_PENDING updates wait for one
// device, on every path. A further update is merged into the last one
// waiting that has a state object: its fields are added in order (a later
// value wins), so nothing is dropped and the order holds. A merged update
// is answered at once with the outcome 'merged' (one shared answer, so
// nothing is kept for each message). A message without a state object is
// refused by the checks anyway: past the limit it is answered as invalid
// without being read, and a waiting one is answered so when a state
// update needs its place.
// Before any database read, the updates waiting (and the one being
// applied) are also capped for each account (perAccount: one for each of
// the 300 devices an account may have) and for the whole app (total). An
// update past a cap is merged into one waiting for its device, if there
// is one, and otherwise answered 'busy' at once without being read. A
// device with a write running and nothing waiting is not held to the caps:
// it always gets one place waiting, so its latest state is never dropped
// (the counts can then pass a cap by at most the writes running).
// Merging takes only the state fields this module reads (STATE_FIELDS),
// and a merged update over mergedBytes (as JSON) is not made: the later
// update is answered 'busy' instead. Endpoint ids are read as device ids
// first (services/endpoint-id.js), so one device has one queue whatever
// spelling of its id the topic used; an id that is not one is answered
// as invalid without being read.
const MAX_PENDING = 20;
const LIMITS = { perAccount: 300, total: 10000, mergedBytes: 64 * 1024 };
const STATE_FIELDS = [
  'brightness',
  'channel',
  'colorBrightness',
  'colorHue',
  'colorSaturation',
  'colorTemperature',
  'contact',
  'humidity',
  'input',
  'lock',
  'mode',
  'motion',
  'mute',
  'percentage',
  'percentageDelta',
  'playback',
  'power',
  'rangeValue',
  'rangeValueDelta',
  'targetSetpointDelta',
  'temperature',
  'thermostatMode',
  'thermostatSetPoint',
  'volume',
  'volumeDelta',
];
const queues = new Map();
// Updates waiting or being applied: all, and for each account
let pendingCount = 0;
const pendingByAccount = new Map();
function admit(username) {
  pendingCount += 1;
  pendingByAccount.set(username, (pendingByAccount.get(username) || 0) + 1);
}
function release(username) {
  pendingCount -= 1;
  const left = (pendingByAccount.get(username) || 0) - 1;
  if (left > 0) pendingByAccount.set(username, left);
  else pendingByAccount.delete(username);
}
const { canonicalEndpointId } = require('./endpoint-id');
// Devices whose last Alexa or Google report failed: their next state is
// stored and reported even if it equals the stored state, so the
// assistants catch up. reportSeq: the id of the latest report started per
// device (unique for the process), so an older report finishing late does
// not decide it. Both are kept in memory only: after a restart a device
// whose last report failed is treated as reported, and an unchanged state
// is not sent again until it changes (accepted).
const MAX_FAILED_REPORTS = 10000;
const reportFailed = new Set();
const reportSeq = new Map();
let lastReportId = 0;
// Topic levels hold no "/", so this key is one device
const deviceKey = (username, endpointId) => username + '/' + endpointId;

const mergeable = (payload) => Boolean(payload) && isPlainObject(payload.state);

/** The state fields this module reads, of state. */
function knownFields(state) {
  const known = {};
  for (const field of STATE_FIELDS)
    if (Object.hasOwn(state, field)) known[field] = state[field];
  return known;
}

/** The earlier payload with the later one's known state fields (later wins). */
function mergePayloads(earlier, later) {
  return Object.assign({}, earlier, {
    state: Object.assign({}, earlier.state, knownFields(later.state)),
  });
}

const MERGED = Promise.resolve(Object.freeze({ outcome: 'merged' }));
const BUSY = Promise.resolve(Object.freeze({ outcome: 'busy' }));
const UNREAD = Object.freeze({ outcome: 'invalid', alerts: [] });

/**
 * Merges payload into the last update waiting in waiting that has a
 * state object: MERGED, BUSY when the result would be over the size
 * limit, or null when none of them has one.
 */
function mergeInto(waiting, payload) {
  const into = waiting.findLast((item) => mergeable(item.payload));
  if (!into) return null;
  const merged = mergePayloads(into.payload, payload);
  if (Buffer.byteLength(JSON.stringify(merged)) > LIMITS.mergedBytes)
    return BUSY;
  into.payload = merged;
  return MERGED;
}

const updateDeviceState = (username, rawEndpointId, payload) => {
  const endpointId = canonicalEndpointId(rawEndpointId);
  if (endpointId === null) return Promise.resolve(UNREAD);
  const key = deviceKey(username, endpointId);
  let queue = queues.get(key);
  const waiting = queue ? queue.waiting : [];
  // A device with a write running always has one place waiting behind it
  // (later updates merge into it), so the caps apply only to devices with
  // nothing in flight: after a reconnect every device ends on its latest
  // state, however many write at once
  const inFlight = Boolean(queue && queue.running);
  const overCap =
    !(inFlight && waiting.length === 0) &&
    (pendingCount >= LIMITS.total ||
      (pendingByAccount.get(username) || 0) >= LIMITS.perAccount);
  if (waiting.length >= MAX_PENDING) {
    if (!mergeable(payload)) return Promise.resolve(UNREAD);
    const merged = mergeInto(waiting, payload);
    if (merged) return merged;
    // Every waiting one lacks a state object: the last gives its place
    const last = waiting.pop();
    release(username);
    last.resolve(UNREAD);
  } else if (overCap) {
    if (!mergeable(payload)) return Promise.resolve(UNREAD);
    return mergeInto(waiting, payload) || BUSY;
  }
  if (!queue) {
    queue = { waiting, running: false };
    queues.set(key, queue);
  }
  admit(username);
  return new Promise((resolve) => {
    waiting.push({ payload, resolve });
    if (!queue.running) drainAsync(key, queue, username, endpointId);
  });
};

/** Applies the waiting updates of one device in order; never rejects. */
async function drainAsync(key, queue, username, endpointId) {
  queue.running = true;
  while (queue.waiting.length) {
    const item = queue.waiting.shift();
    let result;
    try {
      result = await applyDeviceState(username, endpointId, item.payload, key);
    } catch (e) {
      result = { outcome: 'error' };
    }
    release(username);
    item.resolve(result);
  }
  queue.running = false;
  if (queues.get(key) === queue) queues.delete(key);
}

/** Updates waiting for one device (tests). */
const pendingFor = (username, endpointId) => {
  const queue = queues.get(deviceKey(username, canonicalEndpointId(endpointId)));
  return queue ? queue.waiting.length : 0;
};
/** Copies of the payloads waiting for one device (tests). */
const waitingPayloads = (username, endpointId) => {
  const queue = queues.get(deviceKey(username, canonicalEndpointId(endpointId)));
  return queue ? queue.waiting.map((item) => structuredClone(item.payload)) : [];
};
/** Updates waiting or being applied, for the account and in all (tests). */
const pendingForAccount = (username) => pendingByAccount.get(username) || 0;
const pendingTotal = () => pendingCount;

/**
 * Starts the enabled reports for a stored change and notes how they end.
 * previous: the state stored before the change (Alexa reports only what
 * changed), or undefined to report every property as changed.
 */
function startReports(key, user, device, previous) {
  const seq = ++lastReportId;
  reportSeq.set(key, seq);
  const reports = [];
  // A reporter that throws counts as a failed report
  const start = (report) => {
    try {
      return report(user, device, previous);
    } catch (e) {
      return Promise.reject(e);
    }
  };
  if (user.activeServices && user.activeServices.indexOf('Google') > -1) {
    reports.push(start(reporters.google));
  }
  if (user.activeServices && user.activeServices.indexOf('Amazon') > -1) {
    reports.push(start(reporters.alexa));
  }
  // Every report settles here, a rejection counting as a failed report
  Promise.allSettled(reports).then((results) => {
    if (reportSeq.get(key) !== seq) return;
    reportSeq.delete(key);
    if (results.every((r) => r.status === 'fulfilled' && r.value !== false))
      reportFailed.delete(key);
    else if (reportFailed.size < MAX_FAILED_REPORTS) reportFailed.add(key);
  });
}

const applyDeviceState = async (username, endpointId, payload, key) => {
  try {
    logger.log(
      'debug',
      '[State API] SetState payload:' + JSON.stringify(payload)
    );
    // Find matching device
    var dev = await Devices.findOne({
      username: username,
      endpointId: endpointId,
    });
    // If no matching device found, stop further action (likely user has deleted device)
    if (!dev) return { outcome: 'unknownDevice' };
    // payload.state must be an object (a message without it is refused,
    // with an alert, rather than failing on the first field)
    if (!payload || !isPlainObject(payload.state)) {
      return {
        outcome: 'invalid',
        alerts: [
          '[' +
            dev.friendlyName +
            '] ' +
            'Invalid state, expecting payload.state (object)',
        ],
      };
    }
    // Numbers must be finite (JSON can carry 1e999, read as Infinity)
    if (
      Object.values(payload.state).some(
        (value) => typeof value === 'number' && !Number.isFinite(value)
      )
    ) {
      return {
        outcome: 'invalid',
        alerts: [
          '[' +
            dev.friendlyName +
            '] ' +
            'Invalid state, numbers must be finite',
        ],
      };
    }
    // Build state update
    var dt = new Date().toISOString();
    var deviceJSON = JSON.parse(JSON.stringify(dev));
    var alerts = [];
    // The stored state as it was (a copy that keeps each value's type),
    // without its time, to compare the result with: a message that
    // changes nothing is a no-op for every field
    var storedState = stateWithoutTime(structuredClone(dev.toObject().state));
    // Start with existing state, if any
    dev.state = dev.state || {};
    dev.state.time = dt;
    // Based on payload contents build revised state, keeping elements which have not changed
    if (Object.hasOwn(payload.state, 'brightness')) {
      // Brightness, with validation
      if (isValidState('brightness', payload.state.brightness)) {
        dev.state.brightness = payload.state.brightness;
      } else {
        alerts.push(
          '[' +
            dev.friendlyName +
            '] ' +
            'Invalid brightness state, expecting payload.state.brightness (number, 0-100)'
        );
      }
    }
    if (Object.hasOwn(payload.state, 'channel')) {
      // Channel, with basic validation - can be either string or number
      if (
        typeof payload.state.channel == 'string' ||
        typeof payload.state.channel == 'number'
      ) {
        dev.state.channel = payload.state.channel;
      } else {
        alerts.push(
          '[' +
            dev.friendlyName +
            '] ' +
            'Invalid channel state, expecting payload.state.channel (either string or number)'
        );
      }
    }
    if (
      Object.hasOwn(payload.state, 'colorBrightness') &&
      Object.hasOwn(payload.state, 'colorHue') &&
      Object.hasOwn(payload.state, 'colorSaturation')
    ) {
      // Color, with validation
      if (
        typeof payload.state.colorHue == 'number' &&
        typeof payload.state.colorSaturation == 'number' &&
        typeof payload.state.colorBrightness == 'number' &&
        payload.state.colorHue >= 0 &&
        payload.state.colorHue <= 360 &&
        payload.state.colorSaturation >= 0 &&
        payload.state.colorSaturation <= 1 &&
        payload.state.colorBrightness >= 0 &&
        payload.state.colorBrightness <= 1
      ) {
        dev.state.colorBrightness = payload.state.colorBrightness;
        dev.state.colorHue = payload.state.colorHue;
        dev.state.colorSaturation = payload.state.colorSaturation;
        delete dev.state.colorTemperature;
      } else {
        alerts.push(
          '[' +
            dev.friendlyName +
            '] ' +
            'Invalid color state, expecting payload.state.colorHue (number, 0-360), payload.state.colorSaturation (number, 0-1) and payload.state.colorBrightness (number, 0-1)'
        );
      }
    }
    if (Object.hasOwn(payload.state, 'colorTemperature')) {
      // ColorTemperature, with validation
      if (isValidState('colorTemperature', payload.state.colorTemperature)) {
        dev.state.colorTemperature = payload.state.colorTemperature;
        delete dev.state.colorBrightness;
        delete dev.state.colorHue;
        delete dev.state.colorSaturation;
      } else {
        alerts.push(
          '[' +
            dev.friendlyName +
            '] ' +
            'Invalid colorTemperature state, expecting payload.state.colorTemperature (number, 0-10000)'
        );
      }
    }
    if (Object.hasOwn(payload.state, 'contact')) {
      // Contact, with validation
      if (
        typeof payload.state.contact == 'string' &&
        (payload.state.contact == 'DETECTED' ||
          payload.state.contact == 'NOT_DETECTED')
      ) {
        dev.state.contact = payload.state.contact;
      } else {
        alerts.push(
          '[' +
            dev.friendlyName +
            '] ' +
            'Invalid contact state, expecting payload.state.contact (string, DETECTED or NOT_DETECTED)'
        );
      }
    }
    if (Object.hasOwn(payload.state, 'input')) {
      // Input, with basic validation
      if (typeof payload.state.input == 'string') {
        dev.state.input = payload.state.input;
      } else {
        alerts.push(
          '[' +
            dev.friendlyName +
            '] ' +
            'Invalid input state, expecting payload.state.input (string)'
        );
      }
    }
    if (Object.hasOwn(payload.state, 'lock')) {
      // Lock, with validation
      if (
        typeof payload.state.lock == 'string' &&
        (payload.state.lock == 'LOCKED' || payload.state.lock == 'UNLOCKED')
      ) {
        dev.state.lock = payload.state.lock;
      } else {
        alerts.push(
          '[' +
            dev.friendlyName +
            '] ' +
            'Invalid lock state, expecting payload.state.lock (string, LOCKED or UNLOCKED)'
        );
      }
    }
    if (Object.hasOwn(payload.state, 'mode')) {
      // Mode, with basic validation
      if (typeof payload.state.mode == 'string') {
        dev.state.mode = payload.state.mode;
      } else {
        alerts.push(
          '[' +
            dev.friendlyName +
            '] ' +
            'Invalid mode state, expecting payload.state.mode (string)'
        );
      }
    }
    if (Object.hasOwn(payload.state, 'motion')) {
      // Motion, with validation
      if (
        typeof payload.state.motion == 'string' &&
        (payload.state.motion == 'DETECTED' ||
          payload.state.motion == 'NOT_DETECTED')
      ) {
        dev.state.motion = payload.state.motion;
      } else {
        alerts.push(
          '[' +
            dev.friendlyName +
            '] ' +
            'Invalid motion state, expecting payload.state.motion (string, DETECTED or NOT_DETECTED)'
        );
      }
    }
    if (Object.hasOwn(payload.state, 'mute')) {
      // Mute, with validation
      if (
        typeof payload.state.mute == 'boolean' &&
        (payload.state.mute == true || payload.state.mute == false)
      ) {
        dev.state.mute = payload.state.mute;
      } else {
        alerts.push(
          '[' +
            dev.friendlyName +
            '] ' +
            'Invalid mute state, expecting payload.state.mute (boolean)'
        );
      }
    }
    if (Object.hasOwn(payload.state, 'percentage')) {
      // Percentage, with validation
      if (isValidState('percentage', payload.state.percentage)) {
        dev.state.percentage = payload.state.percentage;
      } else {
        alerts.push(
          '[' +
            dev.friendlyName +
            '] ' +
            'Invalid percentage state, expecting payload.state.percentage (number, 0-100)'
        );
      }
    }
    if (Object.hasOwn(payload.state, 'percentageDelta')) {
      // Percentage Delta, with validation
      if (
        typeof payload.state.percentageDelta == 'number' &&
        payload.state.percentageDelta >= -100 &&
        payload.state.percentageDelta <= 100
      ) {
        if (dev.state.hasOwnProperty('percentage')) {
          var newPercentage =
            dev.state.percentage + payload.state.percentageDelta;
          if (newPercentage > 100) {
            newPercentage = 100;
          } else if (newPercentage < 0) {
            newPercentage = 0;
          }
          dev.state.percentage = newPercentage;
        }
      } else {
        alerts.push(
          '[' +
            dev.friendlyName +
            '] ' +
            'Invalid percentageDelta state, expecting payload.state.percentageDelta (number, -100-100)'
        );
      }
    }
    if (Object.hasOwn(payload.state, 'playback')) {
      // Playback, with basic validation
      if (typeof payload.state.playback == 'string') {
        dev.state.playback = payload.state.playback;
      } else {
        alerts.push(
          '[' +
            dev.friendlyName +
            '] ' +
            'Invalid playback state, expecting payload.state.playback (string)'
        );
      }
    }
    if (Object.hasOwn(payload.state, 'power')) {
      // Power, with validation
      if (
        typeof payload.state.power == 'string' &&
        (payload.state.power == 'ON' || payload.state.power == 'OFF')
      ) {
        dev.state.power = payload.state.power;
      } else {
        alerts.push(
          '[' +
            dev.friendlyName +
            '] ' +
            'Invalid power state, expecting payload.state.power (string, ON or OFF)'
        );
      }
    }
    if (Object.hasOwn(payload.state, 'rangeValue')) {
      // Range Value, with basic validation
      if (isValidState('rangeValue', payload.state.rangeValue)) {
        dev.state.rangeValue = payload.state.rangeValue;
      } else {
        alerts.push(
          '[' +
            dev.friendlyName +
            '] ' +
            'Invalid rangeValue state, expecting payload.state.rangeValue (number)'
        );
      }
    }
    if (Object.hasOwn(payload.state, 'rangeValueDelta')) {
      // Range Value Delta, with basic validation
      if (typeof payload.state.rangeValueDelta == 'number') {
        if (dev.state.hasOwnProperty('rangeValue')) {
          var newRangeValue =
            dev.state.rangeValue + payload.state.rangeValueDelta;
          dev.state.rangeValue = newRangeValue;
        }
      } else {
        alerts.push(
          '[' +
            dev.friendlyName +
            '] ' +
            'Invalid rangeValueDelta state, expecting payload.state.rangeValueDelta (number)'
        );
      }
    }
    // Handle targetSetpointDelta, thermostatSetPoint and thermostatMode state updates
    if (
      Object.hasOwn(payload.state, 'targetSetpointDelta') ||
      Object.hasOwn(payload.state, 'thermostatSetPoint') ||
      Object.hasOwn(payload.state, 'thermostatMode')
    ) {
      var newTemp = undefined;
      var newMode = undefined;
      if (
        dev.state.hasOwnProperty('thermostatSetPoint') &&
        Object.hasOwn(payload.state, 'targetSetpointDelta')
      ) {
        if (typeof payload.state.targetSetpointDelta == 'number') {
          // Thermostat Set Point Delta, with basic validation
          newTemp =
            dev.state.thermostatSetPoint + payload.state.targetSetpointDelta;
        } else {
          alerts.push(
            '[' +
              dev.friendlyName +
              '] ' +
              'Invalid targetSetpointDelta state, expecting payload.state.targetSetpointDelta (number)'
          );
        }
      } else if (Object.hasOwn(payload.state, 'thermostatSetPoint')) {
        // Stored even when none was stored before (a device saved without
        // one could otherwise never get a setpoint)
        if (
          isValidState('thermostatSetPoint', payload.state.thermostatSetPoint)
        ) {
          // Thermostat Set Point, with basic validation
          newTemp = payload.state.thermostatSetPoint;
        } else {
          alerts.push(
            '[' +
              dev.friendlyName +
              '] ' +
              'Invalid thermostatSetPoint state, expecting payload.state.thermostatSetPoint (number)'
          );
        }
      }
      // Use included thermostatMode if exists
      if (Object.hasOwn(payload.state, 'thermostatMode')) {
        // Thermostat Mode, with basic validation
        if (typeof payload.state.thermostatMode == 'string') {
          newMode = payload.state.thermostatMode;
        } else {
          alerts.push(
            '[' +
              dev.friendlyName +
              '] ' +
              'Invalid thermostatMode state, expecting payload.state.thermostatMode (string)'
          );
        }
      }
      // Use existing thermostatMode if possible
      else if (
        !Object.hasOwn(payload.state, 'thermostatMode') &&
        deviceJSON.attributes.hasOwnProperty('thermostatModes')
      ) {
        newMode = dev.state.thermostatMode;
      }
      // Use fall-back thermostatMode if necessary
      else if (!Object.hasOwn(payload.state, 'thermostatMode')) {
        newMode = 'HEAT';
      }
      if (newTemp != undefined) {
        dev.state.thermostatSetPoint = newTemp;
      }
      if (newMode != undefined) {
        dev.state.thermostatMode = newMode;
      }
      // Check within supported range of device
      // if (deviceJSON.hasOwnProperty('attributes')) {
      // 	if (deviceJSON.attributes.hasOwnProperty('temperatureRange')) {
      // 		if (deviceJSON.attributes.temperatureRange.hasOwnProperty('temperatureMin') && deviceJSON.attributes.temperatureRange.hasOwnProperty('temperatureMax')) {
      // 			if (!(newTemp < deviceJSON.attributes.temperatureRange.temperatureMin) || !(newTemp > deviceJSON.attributes.temperatureRange.temperatureMax)) {
      // 				dev.state.thermostatSetPoint = newTemp;
      // 				dev.state.thermostatMode = newMode;
      // 			}
      // 		}
      // 	}
      // }
    }
    if (Object.hasOwn(payload.state, 'temperature')) {
      // Temperature, with basic validation
      if (typeof payload.state.temperature == 'number') {
        dev.state.temperature = payload.state.temperature;
      } else {
        alerts.push(
          '[' +
            dev.friendlyName +
            '] ' +
            'Invalid temperature state, expecting payload.state.temperature (number)'
        );
      }
    }
    if (Object.hasOwn(payload.state, humidity.FIELD)) {
      // Humidity, with validation (services/humidity.js). Stored only for a
      // device with the Humidity interface; for one without it (a raw MQTT
      // message, an older flow, or an update queued before the interface
      // was unticked) it is dropped without an alert, so the message's
      // other values still apply. An unchanged reading keeps its sample
      // time
      var reading = payload.state[humidity.FIELD];
      if (!humidity.isHumidity(reading)) {
        alerts.push(
          '[' +
            dev.friendlyName +
            '] ' +
            'Invalid humidity state, expecting payload.state.humidity (number, ' +
            humidity.HUMIDITY_PERCENT.min +
            '-' +
            humidity.HUMIDITY_PERCENT.max +
            ')'
        );
      } else if (!humidity.hasHumidity(dev)) {
        logger.log(
          'debug',
          '[State] Humidity dropped, the device has no Humidity interface: ' +
            endpointId
        );
      } else if (reading !== dev.state[humidity.FIELD]) {
        dev.state[humidity.FIELD] = reading;
        dev.state[humidity.TIME_FIELD] = dt;
      }
    }
    if (Object.hasOwn(payload.state, 'volume')) {
      // Volume, with basic validation
      if (isValidState('volume', payload.state.volume)) {
        dev.state.volume = payload.state.volume;
      } else {
        alerts.push(
          '[' +
            dev.friendlyName +
            '] ' +
            'Invalid volume state, expecting payload.state.volume (number)'
        );
      }
    }
    if (Object.hasOwn(payload.state, 'volumeDelta')) {
      // Volume Delta, with basic validation
      if (dev.state.hasOwnProperty('volume')) {
        if (typeof payload.state.volumeDelta == 'number') {
          var newVolume = dev.state.volume + payload.state.volumeDelta;
          dev.state.volume = newVolume;
        } else {
          alerts.push(
            '[' +
              dev.friendlyName +
              '] ' +
              'Invalid volumeDelta state, expecting payload.state.volumeDelta (number)'
          );
        }
      }
    }
    // A valid report marks the readings it carries as known (readings.js),
    // before the comparison, so the first one counts as a change
    if (alerts.length === 0)
      readings.stamp(dev, Object.keys(payload.state), storedState, dt);
    // Catch validation errors
    if (alerts.length > 0) {
      // Debug only: the account's Node-RED gets the alerts, and the hourly
      // state counts include them (services/state-messages.js)
      logger.log(
        'debug',
        '[State] State update failed due to validation failure, device: ' +
          endpointId +
          ', alerts: ' +
          alerts
      );
      // Return Array of Validation Error Messages
      return { outcome: 'invalid', alerts };
    }
    // State unchanged (every field as stored), no need to update DB/ send
    // to Alexa/ Google
    else if (
      !reportFailed.has(key) &&
      util.isDeepStrictEqual(stateWithoutTime(dev.state), storedState)
    ) {
      logger.log(
        'verbose',
        '[State] Dropped superfluous state update for user: ' +
          username +
          ', ' +
          'endpointId: ' +
          endpointId
      );
      return { outcome: 'unchanged' };
    }
    // No validation errors, update device state element
    else {
      // Update device state element
      // The motion times go in the same write (motionFields)
      var motionWrite = motionFields(dev, storedState);
      var write = stateWrite(
        deviceJSON.capabilities,
        Object.keys(payload.state),
        storedState,
        plainState(dev.state),
        dt
      );
      Object.assign(write[write.length - 1].$set, motionWrite.set);
      if (motionWrite.due)
        write[write.length - 1].$set.alexaMotionDue = motionWrite.due;
      if (motionWrite.unset)
        write.push({ $unset: Object.keys(motionWrite.unset) });
      await Devices.updateOne(
        { username: username, endpointId: endpointId },
        write,
        { updatePipeline: true }
      );
      // Get up-to-date device
      var device = await Devices.findOne({
        username: username,
        endpointId: endpointId,
      });
      // Get device associated user: the whole account, read before any
      // report is sent, so Report State has its Google link generation
      // (googleLink) as it was then (func-ghome.js sendStateAsync)
      var user = await Account.findOne({ username: username });
      // Send Google Home and Alexa state updates, as enabled (not
      // waited for; a failure is noted for the next message)
      // After a failed report Alexa is told everything again
      startReports(
        key,
        user,
        device,
        reportFailed.has(key) ? undefined : storedState
      );
      // Return Success
      return { outcome: 'updated' };
    }
  } catch (e) {
    // Catch and log error stack
    logger.log(
      'error',
      '[State] Unable to update state for device: ' +
        endpointId +
        ', error: ' +
        e.stack
    );
    // Return Failure
    return { outcome: 'error' };
  }
};

// What is reported, for every device type. Google: the states of a device
// Google has (in SYNC) whose traits have state. SYNC declares
// willReportState for it, and Google says "Report State is required"
// (developers.home.google.com/cloud-to-cloud/integration/report-state).
// queryDeviceStateAsync answers undefined for a device SYNC leaves out, and
// only "online" for one whose traits have no state (a scene): neither is
// reported. Alexa: the properties of a device that reports state
// (discovery then declares them proactivelyReported, and Amazon expects a
// ChangeReport when one changes) with a property besides its connectivity.
// A device with reportState off, or whose interfaces have no reportable
// state (a scene, a basic speaker), has connectivity only: not reported.
const reportable = {
  /**
   * The states for Report State, without "online"; undefined for none.
   * offers: what the account is offered (func-ghome.js offersAsync).
   */
  async google(device, offers) {
    const states = await gHomeQueryDeviceState(device, offers);
    if (!states) return undefined;
    const copy = Object.assign({}, states);
    delete copy.online;
    return Object.keys(copy).length > 0 ? copy : undefined;
  },
  /** The properties for a ChangeReport; undefined for none. */
  async alexa(device) {
    if (!device || device.reportState !== true) return undefined;
    const properties = await alexaQueryDeviceState(device);
    return Array.isArray(properties) &&
      properties.some((p) => p.namespace !== 'Alexa.EndpointHealth')
      ? properties
      : undefined;
  },
};

// Report State to Google's Home Graph
const sendGoogleHomeState = async (user, device) => {
  try {
    if (!homegraph.isConfigured()) {
      logger.log('debug', '[State API] GHome state reporting DISABLED');
      return true;
    }
    const states = await reportable.google(
      device,
      await gHomeFunc.offersAsync(user, [device])
    );
    if (states === undefined) return true;
    const stateReport = {
      requestId: uuidv4(),
      agentUserId: user._id,
      payload: { devices: { states: { [device.endpointId]: states } } },
    };
    logger.log(
      'debug',
      '[State API] Generated GHome state report for user: ' +
        user.username +
        ', report: ' +
        JSON.stringify(stateReport)
    );
    const gToken = await homegraph.getTokenAsync();
    if (gToken == undefined) {
      logger.log(
        'verbose',
        '[State API] Unable to call GHome Send State, no gToken'
      );
      return false;
    }
    return (
      (await gHomeSendState(
        gToken,
        stateReport,
        user.username,
        user.googleLink
      )) !== false
    );
  } catch (e) {
    logger.log('debug', '[State API] GHome gHomeSendState error: ' + e.stack);
    return false;
  }
};

// Alexa ChangeReport
// Changed properties of reports not yet delivered, per account and
// endpoint (key: property keys). The queue keeps only the latest report
// per endpoint, and a waiting no motion report can be replaced, so a
// replaced or dropped report's changes go into the next one, until one
// that holds them is delivered (Alexa.ChangeReport: a change must be in
// the payload, not only in context, or routines miss it).
// Each owed property has the version of the newest report that holds it,
// so an older report delivered late clears only what no newer report
// changed since.
const undelivered = new Map(); // key -> Map(property key -> version)
const MAX_UNDELIVERED = 10000;
let lastVersion = 0;
const propertyKey = (p) => p.namespace + '/' + (p.instance || '') + '/' + p.name;

/** Owes the properties to Alexa; resolves the versions this report holds. */
function owe(key, properties) {
  const owed = undelivered.get(key) || new Map();
  const version = ++lastVersion;
  const held = new Map();
  for (const p of properties) {
    owed.set(propertyKey(p), version);
    held.set(propertyKey(p), version);
  }
  undelivered.delete(key);
  undelivered.set(key, owed);
  // Map order is oldest first; past the bound the oldest is forgotten
  for (const k of undelivered.keys()) {
    if (undelivered.size <= MAX_UNDELIVERED) break;
    undelivered.delete(k);
  }
  return held;
}

/** A report was delivered: what it held, unless a newer report holds it. */
function delivered(key, held) {
  const owed = undelivered.get(key);
  if (!owed) return;
  for (const [k, version] of held) if (owed.get(k) === version) owed.delete(k);
  if (!owed.size) undelivered.delete(key);
}

// Alexa reports of one account and endpoint are prepared one at a time,
// in the order they were started, up to the moment they are handed to the
// motion gap (motion-report-gap.js): a no motion report checks the saved
// state just before, and a restarted timer cannot interleave with a newer
// motion report
const reportLocks = new Map();
function inOrder(key, fn) {
  const before = reportLocks.get(key) || Promise.resolve();
  const run = before.then(fn, fn);
  const tail = run.then(
    () => {},
    () => {}
  );
  reportLocks.set(key, tail);
  tail.then(() => {
    if (reportLocks.get(key) === tail) reportLocks.delete(key);
  });
  return run;
}

// The stored motion and saved due time, read just before a no motion
// report goes to the gap
function motionNow(device) {
  return Devices.findOne(
    { username: device.username, endpointId: device.endpointId },
    { 'state.motion': 1, alexaMotionDue: 1 }
  ).lean();
}

/**
 * Sends the change report for a stored change. onlyDue (ms): a restarted
 * no motion report, sent only if that due time is still the one saved.
 */
const sendAlexaState = async (user, device, previousState, onlyDue) => {
  try {
    if (alexaReporting.enabled == false) {
      logger.log('debug', '[State API] Alexa Report State DISABLED');
      return true;
    }
    var key =
      String(user && user._id !== undefined ? user._id : user) +
      '/' +
      device.endpointId;
    var prepared = await inOrder(key, () =>
      prepareAlexaReport(user, device, previousState, key, onlyDue)
    );
    if (prepared === true || prepared === false) return prepared;
    var { result, held, savedDue } = prepared;
    result = await result;
    var done =
      result && (result.ok === true || result.outcome === 'preview');
    if (done) {
      delivered(key, held);
      // Delivered: the saved no motion report is done, if it is still
      // the one this report sent
      if (savedDue !== undefined) await clearMotionDue(device, savedDue);
    }
    // A newer report replaced it (that one decides), or preview mode
    return !(
      result &&
      result.ok === false &&
      !['superseded', 'preview'].includes(result.outcome)
    );
  } catch (e) {
    logger.log('debug', '[State API] alexaSendState error: ' + e);
    return false;
  }
};

// In order for the key (inOrder): true or false when nothing is sent,
// else { result, held, savedDue } with the report handed to the gap
async function prepareAlexaReport(user, device, previousState, key, onlyDue) {
  // Every device type with Report state on (reportable.alexa)
  var state = await reportable.alexa(device);
  if (state === undefined) return true;
  // Changed properties in the report, the others in its context
  var before =
    previousState === undefined
      ? undefined
      : (await alexaQueryDeviceState(withState(device, previousState))) || [];
  var { changed, unchanged } = splitChanged(state, before);
  // What earlier reports changed and Alexa has not received yet stays a
  // change in this one
  var owed = undelivered.get(key);
  if (owed) {
    changed = changed.concat(unchanged.filter((p) => owed.has(propertyKey(p))));
    unchanged = unchanged.filter((p) => !owed.has(propertyKey(p)));
  }
  // While no motion waits for Alexa's 30 seconds, motion stays a
  // change in every newer report (motion-report-gap.js)
  if (motionGap.holding(key)) {
    var waiting = unchanged.filter(isMotion);
    changed = changed.concat(waiting);
    unchanged = unchanged.filter((p) => !isMotion(p));
  }
  // Nothing Alexa is told about changed (such as the volume)
  if (!changed.length) return true;
  var motion = changed.find(isMotion);
  var savedDue;
  if (motion && motion.value === 'NOT_DETECTED') {
    // The saved state now, not as it was read: newer motion stored since
    // ends this report (its own report follows), and the due time saved
    // with the state (alexaMotionDue, applyDeviceState) is the one waited
    // for
    var now = await motionNow(device);
    var due =
      now && now.alexaMotionDue
        ? new Date(now.alexaMotionDue).getTime()
        : undefined;
    if (onlyDue !== undefined && due !== onlyDue) return true;
    if (!now || !now.state || now.state.motion !== 'NOT_DETECTED') {
      owe(key, changed);
      return true;
    }
    savedDue = due;
  } else if (onlyDue !== undefined) return true;
  var held = owe(key, changed);
  var changeReport = buildChangeReport(device, changed, unchanged);
  var result = motionGap.schedule(
    key,
    motion && motion.value,
    () => alexaReporting.send(user, changeReport),
    savedDue
  );
  return { result, held, savedDue };
}

// The motion fields written with a new state (one write, waited for), so
// a restart loses neither Alexa's 30 seconds after motion nor a no motion
// report not yet delivered: motion saves when it started and ends any
// waiting no motion report; no motion saves when its report is due, kept
// until a report with it is delivered (motion-report-gap.js)
function motionFields(dev, storedState, now = Date.now()) {
  if (!dev || dev.reportState !== true || !dev.state) return {};
  const was = storedState && storedState.motion;
  const is = dev.state.motion;
  if (is === was) return {};
  if (is === 'DETECTED')
    return {
      set: { alexaMotionDetectedAt: new Date(now) },
      unset: { alexaMotionDue: 1 },
    };
  // Worked out by the server from the motion time stored then, not as it
  // was read, so motion stored meanwhile (by another process) still holds
  // the report for its 30 seconds
  if (is === 'NOT_DETECTED')
    return {
      due: {
        $max: [
          new Date(now),
          {
            $add: [
              { $ifNull: ['$alexaMotionDetectedAt', new Date(0)] },
              motionGap.options.gapMs,
            ],
          },
        ],
      },
    };
  return {};
}

// Removes the saved due time, if it is still the one given (waited for;
// a failed write is logged)
function clearMotionDue(device, due) {
  return Devices.updateOne(
    {
      username: device.username,
      endpointId: device.endpointId,
      alexaMotionDue: new Date(due),
    },
    { $unset: { alexaMotionDue: 1 } }
  ).catch((e) => {
    logger.log('warn', '[State API] Unable to clear a motion report time', {
      error: e && e.name,
    });
  });
}

/**
 * After a restart: the no motion reports that were waiting (a saved
 * alexaMotionDue) are sent at their due time, or now when it has passed,
 * if the stored motion is still NOT_DETECTED. Resolves with the number
 * found; never rejects.
 */
const resumeMotionReportsAsync = async () => {
  try {
    const waiting = await Devices.find(
      { alexaMotionDue: { $exists: true } },
      { username: 1, endpointId: 1, alexaMotionDue: 1 }
    ).lean();
    for (const item of waiting) {
      const wait = Math.max(0, item.alexaMotionDue.getTime() - Date.now());
      const timer = setTimeout(() => {
        resumeOneAsync(item).catch(() => {});
      }, wait);
      if (timer.unref) timer.unref();
    }
    return waiting.length;
  } catch (e) {
    logger.log('warn', '[State API] Unable to read waiting motion reports', {
      error: e && e.name,
    });
    return 0;
  }
};

async function resumeOneAsync(item) {
  const due = item.alexaMotionDue.getTime();
  const user = await Account.findOne({ username: item.username });
  const device = await Devices.findOne({
    username: item.username,
    endpointId: item.endpointId,
  });
  if (
    device &&
    user &&
    (user.activeServices || []).includes('Amazon') &&
    device.state &&
    device.state.motion === 'NOT_DETECTED'
  ) {
    // Reported as a change from motion: only motion is in change. Sent
    // only if this timer's due time is still the one saved, checked in
    // order with the endpoint's other reports just before it goes
    // (sendAlexaState onlyDue): fresh motion removed it, and a newer no
    // motion report saved its own time (and has its own timer). Its saved
    // time is cleared once Alexa has it; a failed report keeps it for the
    // next start
    const before = Object.assign(stateWithoutTime(device.state), {
      motion: 'DETECTED',
    });
    await sendAlexaState(user, device, before, due);
    return;
  }
  // Nothing to tell Alexa
  await clearMotionDue(item, due);
}

// The report senders (tests replace them)
const reporters = { google: sendGoogleHomeState, alexa: sendAlexaState };
// Whether Alexa reports are sent, and the sender (tests replace them)
const alexaReporting = {
  enabled: alexaReportState,
  send: (user, report) => alexaSendState(user, report),
};

/** True for the Alexa.MotionSensor detectionState property. */
function isMotion(property) {
  return (
    property.namespace === 'Alexa.MotionSensor' &&
    property.name === 'detectionState'
  );
}

/** A plain copy of a device with another state (at the device's time). */
function withState(device, state) {
  const copy = JSON.parse(JSON.stringify(device));
  copy.state = Object.assign({}, state, {
    time: copy.state ? copy.state.time : undefined,
  });
  return copy;
}

// The update pipeline for a state report: the properties the report
// carries or changed (and the time) are written, so a value it states is
// stored even when it matches what was read (an OFF after an ON stored
// meanwhile). A property of an interface the device
// had when it was read (default-state.js) is written only while one that
// owns it is still ticked. So a report read before an edit cannot undo it:
// a default the edit added stays, and a value of an interface it unticked
// is not stored again. Properties the report removed (a colour when a
// colour temperature is set) are removed. capabilities: the device's as
// read; carried: the property names the report gives; before: its stored
// state as read, without its time; after: the state the report gives; now:
// ISO text
function stateWrite(capabilities, carried, before, after, now) {
  const had = new Set(Array.isArray(capabilities) ? capabilities : []);
  const ticked = { $ifNull: ['$capabilities', []] };
  const set = { 'state.time': { $literal: now } };
  for (const property of Object.keys(after)) {
    if (property === 'time') continue;
    if (
      !carried.includes(property) &&
      util.isDeepStrictEqual(after[property], before[property])
    )
      continue;
    const value = { $literal: after[property] };
    const owners = propertyOwners(property);
    set['state.' + property] = !owners.some((c) => had.has(c))
      ? value
      : {
          $cond: [
            { $gt: [{ $size: { $setIntersection: [owners, ticked] } }, 0] },
            value,
            '$state.' + property,
          ],
        };
  }
  for (const property of Object.keys(before)) {
    if (!Object.hasOwn(after, property)) set['state.' + property] = '$$REMOVE';
  }
  // A device stored with no state object (very old data) gets one
  return [
    {
      $set: {
        state: {
          $cond: [{ $eq: [{ $type: '$state' }, 'object'] }, '$state', {}],
        },
      },
    },
    { $set: set },
  ];
}

// A state object as stored (a plain copy, for an update pipeline)
function plainState(state) {
  return state && typeof state.toObject === 'function'
    ? state.toObject()
    : JSON.parse(JSON.stringify(state));
}

/** A copy of a stored state object without its time; {} when there is none. */
function stateWithoutTime(state) {
  if (!isPlainObject(state)) return {};
  const copy = Object.assign({}, state);
  delete copy.time;
  return copy;
}

// A JSON object (not null, not an array)
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

module.exports = {
  updateDeviceState,
  reporters,
  alexaReporting,
  sendAlexaState,
  resumeMotionReportsAsync,
  resumeOneAsync,
  reportable,
  pendingFor,
  pendingForAccount,
  pendingTotal,
  waitingPayloads,
  MAX_PENDING,
  LIMITS,
  STATE_FIELDS,
};
