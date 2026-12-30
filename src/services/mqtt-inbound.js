'use strict';
///////////////////////////////////////////////////////////////////////////
// Inbound MQTT messages, checked once
///////////////////////////////////////////////////////////////////////////
// Every listener on the web app's MQTT client reads messages through
// parse(): the command and state handler (loaders/mqtt.js), Node-RED
// availability, last-seen and the statistics counters. Topic shape, payload
// size and JSON are checked here, and the result is kept per message
// Buffer (a WeakMap, so it goes with the Buffer), so the several listeners
// of one 'message' event parse it once. Listeners share the returned
// payload object and must not change it.
//
// Accepted (anything else returns null):
//   response/<username>/<endpointId>  a JSON object, at most MAX_BYTES
//   state/<username>/<endpointId>     a JSON object, at most MAX_BYTES
//   availability/<username>/<clientId>    a JSON object, at most
//                                     MAX_AVAILABILITY_BYTES, or empty (the
//                                     client went offline: payload null)
// An empty state or response message (what clearing a retained message
// sends) is ignored without being parsed. Other topics, topic levels over
// MAX_LEVEL_LENGTH (MAX_CLIENT_ID_LENGTH for availability client IDs), payloads
// over their limit and payloads that are not a JSON object are dropped
// with one debug log line, without the username, as is availability whose
// client ID names another account than its topic (counted in
// stats.otherAccount).
///////////////////////////////////////////////////////////////////////////
const logger = require('../loaders/logger');

const KINDS = ['response', 'state', 'availability'];
const MAX_BYTES = 64 * 1024;
// The availability format's limit (a device list of up to 1,000 IDs)
const MAX_AVAILABILITY_BYTES = require('./presence-format').MAX_PAYLOAD_BYTES;
const MAX_LEVEL_LENGTH = 256;
const MAX_CLIENT_ID_LENGTH = 128;

const availabilityFormat = require('./presence-format');

// The service's own availability message: read by
// services/platform-availability.js only, never counted as dropped
const PLATFORM_AVAILABILITY = require('./mqtt-topics').PLATFORM_AVAILABILITY;
// The broker's uptime: read by services/fast-answers.js only
const BROKER_UPTIME = require('./mqtt-topics').BROKER_UPTIME;

const checked = new WeakMap(); // message Buffer -> { topic, result }
// otherAccount: availability whose client ID names another account (dropped)
const stats = { dropped: 0, otherAccount: 0 };

function drop(kind, reason) {
  stats.dropped += 1;
  logger.log(
    'debug',
    '[MQTT] Ignored ' + (kind || 'unexpected') + ' message: ' + reason
  );
  return null;
}

function sizeOf(message) {
  if (message === undefined || message === null) return 0;
  if (Buffer.isBuffer(message)) return message.length;
  return Buffer.byteLength(String(message));
}

function check(topic, message) {
  if (typeof topic !== 'string') return drop(null, 'topic');
  if (topic === PLATFORM_AVAILABILITY || topic === BROKER_UPTIME) return null;
  const levels = topic.split('/');
  const kind = levels[0];
  if (!KINDS.includes(kind)) return drop(null, 'topic');
  if (levels.length !== 3 || !levels[1] || !levels[2]) {
    return drop(kind, 'topic shape');
  }
  const maxId =
    kind === 'availability' ? MAX_CLIENT_ID_LENGTH : MAX_LEVEL_LENGTH;
  if (levels[1].length > MAX_LEVEL_LENGTH || levels[2].length > maxId) {
    return drop(kind, 'topic level too long');
  }
  // <username>-nrash-<installId> must name the account it came from
  if (
    kind === 'availability' &&
    availabilityFormat.namesOtherAccount(levels[2], levels[1])
  ) {
    stats.otherAccount += 1;
    return drop(kind, 'client ID of another account');
  }
  const bytes = sizeOf(message);
  const limit = kind === 'availability' ? MAX_AVAILABILITY_BYTES : MAX_BYTES;
  if (bytes > limit) return drop(kind, 'payload over ' + limit + ' bytes');
  const result = { kind, user: levels[1], bytes, payload: null };
  if (kind === 'availability') result.clientId = levels[2];
  else result.endpointId = levels[2];
  if (bytes === 0) return kind === 'availability' ? result : null;
  let payload;
  try {
    payload = JSON.parse(String(message));
  } catch (e) {
    return drop(kind, 'not JSON');
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return drop(kind, 'not a JSON object');
  }
  result.payload = payload;
  return result;
}

/**
 * One MQTT message (the arguments of the client's 'message' event): null,
 * or { kind, user, endpointId | clientId, payload, retained, bytes }.
 * Never throws.
 */
function parse(topic, message, packet) {
  let result;
  try {
    const memo =
      message !== null && typeof message === 'object'
        ? checked.get(message)
        : undefined;
    if (memo && memo.topic === topic) {
      result = memo.result;
    } else {
      result = check(topic, message);
      if (message !== null && typeof message === 'object') {
        checked.set(message, { topic, result });
      }
    }
  } catch (e) {
    return null;
  }
  if (!result) return null;
  return Object.assign({}, result, {
    retained: Boolean(packet && packet.retain),
  });
}

module.exports = {
  parse,
  stats,
  MAX_BYTES,
  MAX_AVAILABILITY_BYTES,
  MAX_LEVEL_LENGTH,
  MAX_CLIENT_ID_LENGTH,
};
