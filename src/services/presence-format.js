'use strict';
///////////////////////////////////////////////////////////////////////////
// The presence message format, read strictly
///////////////////////////////////////////////////////////////////////////
// Add-in 0.5 and later keep one retained message per install on
// presence/<username>/<installId> while connected:
//   {"status":"online","schema":1,"type":"node-red","version":"0.5.0",
//    "devices":["<endpointId>", ...]}
// and replace it with an empty message when the install closes or its
// connection drops (its MQTT Last Will).
//   installId  a random UUID in lower case, one per account node of a
//              Node-RED install, kept across restarts and upgrades (its MQTT
//              client ID is nrash-<installId>, with no version in it; older
//              add-ins use other client IDs, never seen here)
//   schema     the format number; a reader handles the numbers it knows
//   type       optional; a message without one is from the Node-RED add-in
//   version    1 to 32 letters, digits, dots and hyphens
//   devices    optional: the endpoint IDs the install has a deployed command
//              node for, sorted and without repeats; left out when the list
//              would not fit the limits below
// Everything in a presence message is what the client says about itself:
// none of it is trusted. The version is read from the message only, never
// from a topic level or client ID. Versions are only ever shown as counts, grouped by
// versionBucket(), which has a small, fixed set of shapes.
///////////////////////////////////////////////////////////////////////////

const SCHEMA = 1;
const NODE_RED = 'node-red';
const MAX_DEVICES = 1000;
const DEVICE_ID_MAX_LENGTH = 256;
const MAX_PAYLOAD_BYTES = 16 * 1024;
const KEYS = ['status', 'schema', 'type', 'version', 'devices'];

const INSTALL_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CLIENT_TYPE = /^[a-z][a-z0-9-]{0,31}$/;
const VERSION = /^[0-9A-Za-z.-]{1,32}$/;
// A version shown in statistics: major.minor.patch (at most four digits
// each), and an optional pre-release suffix, which is not shown
const VERSION_PARTS = /^(\d{1,4})\.(\d{1,4})\.(\d{1,4})(-[0-9A-Za-z.-]+)?$/;

/** Whether value is an install ID (a lower-case UUID). */
const isInstallId = (value) =>
  typeof value === 'string' && INSTALL_ID.test(value);

/**
 * The install ID a presence topic's last level names: the install ID
 * itself, or the install's MQTT client ID (nrash-<installId>); otherwise
 * null (development builds and other clients).
 */
function installIdOf(level) {
  if (isInstallId(level)) return level;
  if (typeof level === 'string' && level.startsWith('nrash-')) {
    const id = level.slice('nrash-'.length);
    if (isInstallId(id)) return id;
  }
  return null;
}

/**
 * A version as one of a few shapes, for counting: "0.5.0", "0.5.0-pre"
 * (any pre-release) or "unknown" (anything else, missing included).
 */
function versionBucket(version) {
  if (typeof version !== 'string' || !VERSION.test(version)) return 'unknown';
  const parts = VERSION_PARTS.exec(version);
  if (!parts) return 'unknown';
  const core = [parts[1], parts[2], parts[3]].map(Number).join('.');
  return parts[4] ? core + '-pre' : core;
}

/**
 * An "online" presence payload (a parsed JSON object) checked against the
 * format: { type, version, schema, inventory, devices }, inventory "valid"
 * (devices is the whole list) or "omitted" (no list sent); null when it
 * cannot be read: not online, another schema, unknown fields, a bad type,
 * version or device list.
 */
function readOnline(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return null;
  }
  if (payload.status !== 'online' || payload.schema !== SCHEMA) return null;
  if (Object.keys(payload).some((key) => !KEYS.includes(key))) return null;
  const type = payload.type === undefined ? NODE_RED : payload.type;
  if (typeof type !== 'string' || !CLIENT_TYPE.test(type)) return null;
  if (typeof payload.version !== 'string' || !VERSION.test(payload.version)) {
    return null;
  }
  const read = {
    type,
    version: payload.version,
    schema: SCHEMA,
    inventory: 'omitted',
    devices: [],
  };
  if (payload.devices === undefined) return read;
  const devices = payload.devices;
  if (!Array.isArray(devices) || devices.length > MAX_DEVICES) return null;
  for (const id of devices) {
    if (
      typeof id !== 'string' ||
      id.length < 1 ||
      id.length > DEVICE_ID_MAX_LENGTH
    ) {
      return null;
    }
  }
  const unique = Array.from(new Set(devices)).sort();
  if (unique.length !== devices.length) return null;
  read.inventory = 'valid';
  read.devices = unique;
  return read;
}

/**
 * The add-in version to count for an online presence message (its parsed
 * payload), as a versionBucket(): "unknown" for another client type,
 * another schema number, no version, or a version that does not read as
 * one.
 */
function countedVersion(payload) {
  if (!payload || typeof payload !== 'object') return 'unknown';
  const type = payload.type === undefined ? NODE_RED : payload.type;
  const schema = payload.schema === undefined ? SCHEMA : payload.schema;
  if (type !== NODE_RED || schema !== SCHEMA) return 'unknown';
  return versionBucket(payload.version);
}

module.exports = {
  SCHEMA,
  NODE_RED,
  MAX_DEVICES,
  DEVICE_ID_MAX_LENGTH,
  MAX_PAYLOAD_BYTES,
  isInstallId,
  installIdOf,
  versionBucket,
  readOnline,
  countedVersion,
};
