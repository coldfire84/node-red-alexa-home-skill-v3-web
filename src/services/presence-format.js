'use strict';
///////////////////////////////////////////////////////////////////////////
// The presence message format, read strictly
///////////////////////////////////////////////////////////////////////////
// Add-in 0.5 and later keep one retained message per install on
// presence/<username>/<installId> while connected:
//   {"status":"online","schema":1,"type":"node-red","version":"0.5.0",
//    "devices":["<endpointId>", ...]}
// and clear it with an empty retained message when the install closes, or
// through its MQTT Last Will when its connection drops.
//   installId  a random UUID in lower case, one per account node of a
//              Node-RED install, kept across restarts and upgrades. Its
//              MQTT client ID is nrash-<installId>, with no version in it;
//              older add-ins use other client IDs. installIdOf() is the one
//              place a topic level is read as an install ID
//   schema     the format number; a reader handles the numbers it knows
//   type       optional; a message without one is from the Node-RED add-in
//   version    1 to 32 letters, digits, dots and hyphens
//   devices    optional: the endpoint IDs the install has a deployed command
//              node for, sorted and without repeats; left out when the list
//              would not fit the limits below
//   runId      optional: a random UUID in lower case (the install ID's
//              format) made when the Node-RED process starts, not kept
//              across restarts; a malformed one makes the message unreadable. Two runIds taking turns on one
//              install mean two copies share its connection
//              (duplicate-installs.js); it is kept in memory only, never
//              stored or shown
// Everything in a presence message is what the client says about itself:
// none of it is trusted. The version is read from the message only, never
// from a topic level or client ID, and is never stored or shown as sent:
// versionBucket() maps it to one of BUCKETS, a short fixed list.
///////////////////////////////////////////////////////////////////////////

const SCHEMA = 1;
const NODE_RED = 'node-red';
const MAX_DEVICES = 1000;
const DEVICE_ID_MAX_LENGTH = 256;
const MAX_PAYLOAD_BYTES = 16 * 1024;
const KEYS = ['status', 'schema', 'type', 'version', 'devices', 'runId'];

// The add-in release lines this app knows, oldest first. A release of a
// line counts as "<line>.x"; a release after the newest line as "later",
// until its line is added here.
const RELEASE_LINES = ['0.5'];
const BUCKETS = RELEASE_LINES.map((line) => line + '.x').concat([
  'later',
  'pre-release',
  'unknown',
]);

const INSTALL_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CLIENT_ID_PREFIX = 'nrash-';
const CLIENT_TYPE = /^[a-z][a-z0-9-]{0,31}$/;
const VERSION = /^[0-9A-Za-z.-]{1,32}$/;
// major.minor.patch, at most four digits each, and an optional pre-release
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
  if (typeof level === 'string' && level.startsWith(CLIENT_ID_PREFIX)) {
    const id = level.slice(CLIENT_ID_PREFIX.length);
    if (isInstallId(id)) return id;
  }
  return null;
}

/**
 * A client's key for counting: its install ID when the level names one
 * (in either form), else the level itself, so one install is one client.
 */
const clientKey = (level) => installIdOf(level) || level;

/** A version as one of BUCKETS. */
function versionBucket(version) {
  if (typeof version !== 'string' || !VERSION.test(version)) return 'unknown';
  const parts = VERSION_PARTS.exec(version);
  if (!parts) return 'unknown';
  const major = Number(parts[1]);
  const minor = Number(parts[2]);
  const line = major + '.' + minor;
  const known = RELEASE_LINES.indexOf(line);
  const newest = RELEASE_LINES[RELEASE_LINES.length - 1].split('.').map(Number);
  const isLater =
    known === -1 &&
    (major > newest[0] || (major === newest[0] && minor > newest[1]));
  if (known === -1 && !isLater) return 'unknown';
  if (parts[4]) return 'pre-release';
  return isLater ? 'later' : line + '.x';
}

/**
 * An "online" presence payload (a parsed JSON object) checked against the
 * format: { type, version, schema, inventory, devices, runId }, inventory
 * "valid" (devices is the whole list) or "omitted" (no list sent), runId
 * null when not sent; null when it cannot be read: not online, another
 * schema, unknown fields, a bad type, version, runId or device list.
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
  if (payload.runId !== undefined && !isInstallId(payload.runId)) {
    return null;
  }
  const read = {
    type,
    version: payload.version,
    schema: SCHEMA,
    inventory: 'omitted',
    devices: [],
    runId: payload.runId === undefined ? null : payload.runId,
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
 * payload), as one of BUCKETS: "unknown" for another client type, another
 * schema number, no version, or a version that does not read as one.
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
  RELEASE_LINES,
  BUCKETS,
  isInstallId,
  installIdOf,
  clientKey,
  versionBucket,
  readOnline,
  countedVersion,
};
