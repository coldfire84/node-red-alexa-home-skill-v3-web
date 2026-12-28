'use strict';
///////////////////////////////////////////////////////////////////////////
// The add-in version each account last reported, for the upgrade campaign
///////////////////////////////////////////////////////////////////////////
// On a readable online presence message (add-in 0.5 and later,
// services/presence-format.js), two fields of the account are set:
//   addInVersion    the version group last reported (presence-format.js
//                   BUCKETS: "0.5.x", "later", "pre-release" or "unknown"),
//                   never the version as sent
//   lastPresenceAt  when
// Accounts used recently with no lastPresenceAt, or an old group, are still
// on older add-ins. Offline (empty) and unreadable messages store nothing.
//
// One guarded updateOne per message: it writes only when the group changed
// or the last write is over WRITE_INTERVAL_MS old, so a deploy or a
// reconnect does not write again. It is not awaited: nothing on the
// command path waits for it, and an error is logged (without the username)
// and dropped. The account's deletion removes the fields with it; the
// account export includes them.
//
// Off unless RECORD_ADDIN_VERSIONS=1, so release can wait for the privacy
// notice to describe it (docs/operations/add-in-versions.md).
///////////////////////////////////////////////////////////////////////////
const logger = require('../loaders/logger');
const parseInbound = require('./mqtt-inbound').parse;
const format = require('./presence-format');

const WRITE_INTERVAL_MS = 60 * 60 * 1000;

const enabledFromEnv = () => process.env.RECORD_ADDIN_VERSIONS === '1';

/**
 * Account(): the account model; enabled(): whether to record; now(): the
 * clock, a Date.
 */
function createAddInVersions({
  Account = () => require('../models/account'),
  enabled = enabledFromEnv,
  now = () => new Date(),
} = {}) {
  const stats = { written: 0, skipped: 0, failed: 0 };

  /** The update for a readable online payload, or null. */
  function updateFor(username, payload) {
    const read = format.readOnline(payload);
    if (!read || read.type !== format.NODE_RED) return null;
    const bucket = format.versionBucket(read.version);
    const at = now();
    return {
      filter: {
        username,
        $or: [
          { addInVersion: { $ne: bucket } },
          {
            lastPresenceAt: {
              $not: { $gt: new Date(at.getTime() - WRITE_INTERVAL_MS) },
            },
          },
        ],
      },
      update: { $set: { addInVersion: bucket, lastPresenceAt: at } },
    };
  }

  /** One MQTT message (the 'message' event arguments); never throws. */
  function handle(topic, message, packet) {
    try {
      if (!enabled()) return;
      const inbound = parseInbound(topic, message, packet);
      if (!inbound || inbound.kind !== 'presence' || !inbound.payload) return;
      const write = updateFor(inbound.user, inbound.payload);
      if (!write) return;
      Account()
        .updateOne(write.filter, write.update)
        .then((result) => {
          stats[result.modifiedCount ? 'written' : 'skipped'] += 1;
        })
        .catch((e) => {
          stats.failed += 1;
          logger.log(
            'warn',
            '[Presence] Could not record the add-in version: ' +
              ((e && e.name) || 'error')
          );
        });
    } catch (e) {
      // Recording never gets in the way of messages
    }
  }

  /** Listen to the web app's MQTT client. */
  function attach(client) {
    client.on('message', handle);
  }

  const summary = () => Object.assign({ enabled: enabled() }, stats);

  return { handle, attach, updateFor, summary };
}

module.exports = Object.assign(createAddInVersions(), {
  createAddInVersions,
  WRITE_INTERVAL_MS,
});
