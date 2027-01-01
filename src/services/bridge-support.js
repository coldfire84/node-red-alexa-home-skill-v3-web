'use strict';
///////////////////////////////////////////////////////////////////////////
// Bridge support: whether an account's Node-RED bridges can take the
// commands added for add-in 0.5.0
///////////////////////////////////////////////////////////////////////////
// Add-in 0.5.0 and later take a scene's Deactivate from Alexa and Google,
// and Google's volumeRelative (as AdjustVolume with the steps) and mute
// (as SetMute). Older add-ins mishandle them: a Google deactivate runs the
// scene, the volume change reaches the flow without its steps, and mute is
// not supported. So those commands are offered (in SYNC and Alexa
// discovery) and sent only while supportsNewCommandsAsync says so, and it
// fails closed: with no bridge record, or while the account's bridges are
// not recorded (services/bridges.js, the flag notice-recording for that
// account), they are not offered.
//
// Known gap: the check reads the records, not the bridges subscribed now.
// An older bridge not seen for BRIDGE_WINDOW_MS that comes back shares the
// account's command topic, so it can get a new command before its first
// message records it; from then on the account is not offered them.
const logger = require('../loaders/logger');
const { compare } = require('../config/add-in-releases');

// Deactivate, AdjustVolume from relativeSteps, SetMute
const MIN_ADDIN_FOR_NEW_COMMANDS = '0.5.0';
// Bridges seen in the last 30 days
const BRIDGE_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const ONLINE = 'online';

const timeOf = (value) => (value ? new Date(value).getTime() : NaN);

/**
 * Whether every bridge of the account (with _id and username) seen within
 * BRIDGE_WINDOW_MS (online now, or online within the window) runs
 * MIN_ADDIN_FOR_NEW_COMMANDS or later, at least one was seen, and no older
 * add-in answered for the account within the window (the legacy record).
 * A version that is not known counts as older. False on any failure.
 */
async function supportsNewCommandsAsync(account, now = Date.now()) {
  const bridges = require('./bridges');
  try {
    if (!account || !bridges.settings.enabled(account)) return false;
    const since = now - BRIDGE_WINDOW_MS;
    const records = await bridges.forAccountAsync(account);
    const legacy = records.some(
      (r) => r.bridgeId === bridges.LEGACY && timeOf(r.lastTrafficAt) >= since
    );
    const seen = records.filter(
      (r) =>
        r.bridgeId !== bridges.LEGACY &&
        (r.status === ONLINE || timeOf(r.lastOnlineAt) >= since)
    );
    return (
      !legacy &&
      seen.length > 0 &&
      seen.every(
        (r) => (compare(r.version, MIN_ADDIN_FOR_NEW_COMMANDS) ?? -1) >= 0
      )
    );
  } catch (e) {
    logger.log('warn', '[Bridges] Could not check bridge versions', {
      error: e.message,
    });
    return false;
  }
}

module.exports = {
  MIN_ADDIN_FOR_NEW_COMMANDS,
  BRIDGE_WINDOW_MS,
  supportsNewCommandsAsync,
};
