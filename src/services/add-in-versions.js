'use strict';
///////////////////////////////////////////////////////////////////////////
// The add-in version each account last reported, for the upgrade campaign
///////////////////////////////////////////////////////////////////////////
// On a readable online availability message (add-in 0.5 and later,
// services/presence-format.js), two fields of the account are set:
//   addInVersion    the version group last reported (presence-format.js
//                   BUCKETS: "0.5.x", "later", "pre-release" or "unknown"),
//                   never the version as sent
//   lastPresenceAt  when
// Accounts used recently with no lastPresenceAt, or an old group, are still
// on older add-ins. Offline (empty) and unreadable messages store nothing.
//
// Only a message whose topic names an install (presence-format.js
// installIdOf(), the one place that reads it) counts. Writes are bounded
// by a small in-memory throttle per account: none while the same group
// was written in the last WRITE_INTERVAL_MS, and none within
// MIN_INTERVAL_MS of the last even when the group changed; at most
// MAX_THROTTLED accounts are remembered, entries older than an hour are
// dropped, and when it is still full nothing more is written until room
// frees. No queue: a write that is skipped is skipped. Each write is one
// updateOne guarded by the stored lastPresenceAt being older than this
// report (also when the group changes), so a late write never replaces a
// newer one. It is not awaited: nothing on the command path waits for it,
// and an error is logged (without the username) and dropped. The account's deletion removes the fields with it; the
// account export includes them.
//
// Off until the flag notice-recording is on, so release can wait for the
// privacy notice to describe it (docs/operations/add-in-versions.md); test
// accounts' groups are recorded from that date whatever the flag says.
///////////////////////////////////////////////////////////////////////////
const logger = require('../loaders/logger');
const parseInbound = require('./mqtt-inbound').parse;
const format = require('./presence-format');

const WRITE_INTERVAL_MS = 60 * 60 * 1000;
const MIN_INTERVAL_MS = 60 * 1000;
const MAX_THROTTLED = 100000;

// The flag notice-recording (config/features.js); never in preview mode.
// enabled(): whether any account may be recorded now (timers and shared
// work only); enabled(account or username): whether this account's data
// is recorded, asked at capture and again before each write (an
// early-access account's at once; config/features.js)
const enabledFromEnv = (...who) =>
  require('../config/features').accountOrAnyone(require('../config/features').recording, who);

/**
 * Account(): the account model; enabled(): whether to record; now(): the
 * clock, a Date.
 */
function createAddInVersions({
  Account = () => require('../models/account'),
  enabled = enabledFromEnv,
  now = () => new Date(),
  maxThrottled = MAX_THROTTLED,
} = {}) {
  const stats = { written: 0, skipped: 0, throttled: 0, failed: 0 };
  // username -> { at (ms), bucket } of the last write started
  const recent = new Map();

  function prune(time) {
    for (const [username, entry] of recent) {
      if (time - entry.at >= WRITE_INTERVAL_MS) recent.delete(username);
    }
  }

  /** Whether to write now for this account; notes the write if so. */
  function admit(username, bucket, time) {
    const last = recent.get(username);
    if (last) {
      const age = time - last.at;
      if (age < MIN_INTERVAL_MS) return false;
      if (age < WRITE_INTERVAL_MS && last.bucket === bucket) return false;
    } else if (recent.size >= maxThrottled) {
      prune(time);
      if (recent.size >= maxThrottled) return false;
    }
    // Most recent last, so pruning meets the oldest first
    recent.delete(username);
    recent.set(username, { at: time, bucket });
    return true;
  }

  /** The update for a readable online payload, or null. */
  function updateFor(username, payload) {
    const read = format.readOnline(payload);
    if (!read || read.type !== format.NODE_RED) return null;
    const bucket = format.versionBucket(read.version);
    const at = now();
    return {
      bucket,
      at,
      // Only over an older (or no) report, whatever the group
      filter: { username, lastPresenceAt: { $not: { $gte: at } } },
      update: { $set: { addInVersion: bucket, lastPresenceAt: at } },
    };
  }

  /** One MQTT message (the 'message' event arguments); never throws. */
  function handle(topic, message, packet) {
    try {
      if (!enabled()) return;
      const inbound = parseInbound(topic, message, packet);
      if (!inbound || inbound.kind !== 'availability' || !inbound.payload)
        return;
      if (!format.installIdOf(inbound.clientId, inbound.user)) return;
      if (!enabled(inbound.user)) return;
      const write = updateFor(inbound.user, inbound.payload);
      if (!write) return;
      if (!admit(inbound.user, write.bucket, write.at.getTime())) {
        stats.throttled += 1;
        return;
      }
      Account()
        .updateOne(write.filter, write.update)
        .then((result) => {
          stats[result.modifiedCount ? 'written' : 'skipped'] += 1;
        })
        .catch((e) => {
          stats.failed += 1;
          // Free to try again on the next report
          recent.delete(inbound.user);
          logger.log(
            'warn',
            '[Availability] Could not record the add-in version: ' +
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

  const summary = () =>
    Object.assign({ enabled: enabled(), remembered: recent.size }, stats);

  return { handle, attach, updateFor, summary };
}

module.exports = Object.assign(createAddInVersions(), {
  createAddInVersions,
  WRITE_INTERVAL_MS,
  MIN_INTERVAL_MS,
});
