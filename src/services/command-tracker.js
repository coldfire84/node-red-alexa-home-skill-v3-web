'use strict';
///////////////////////////////////////////////////////////////////////////
// Commands sent to Node-RED and waiting for its acknowledgement: a message
// on response/<username>/<endpointId> with { messageId, success }. Alexa
// commands are added by routes/alexa.js, Google ones by
// services/google-execute.js; loaders/mqtt.js matches acknowledgements and
// runs the time limit.
//
// An entry is found only by the exact combination of platform, account
// username, the message id the command carried and its endpoint, so an
// acknowledgement counts only on the topic of the account and device the
// command went to, and Alexa and Google entries never meet. Add-ins echo the
// id they received unchanged, so Google commands carry an id made here for
// each execution, and two requests (even retries of one Google requestId)
// never share an entry. Alexa commands carry the directive's own messageId;
// a retry with the same messageId waits beside the first, and an
// acknowledgement answers both.
///////////////////////////////////////////////////////////////////////////
const crypto = require('crypto');

const keyOf = (platform, username, messageId, endpointId) =>
  JSON.stringify([platform, username, messageId, endpointId]);

function createCommandTracker() {
  const byKey = new Map();
  return {
    /**
     * Track entry ({ platform: 'alexa' or 'google', user: username,
     * messageId, endpointId, timestamp, ... }); returns it.
     */
    add(entry) {
      const key = keyOf(
        entry.platform,
        String(entry.user),
        String(entry.messageId),
        String(entry.endpointId)
      );
      let same = byKey.get(key);
      if (!same) byKey.set(key, (same = new Set()));
      same.add(entry);
      entry.trackerKey = key;
      return entry;
    },
    /** The entries an acknowledgement on this topic answers (a list). */
    find(platform, username, messageId, endpointId) {
      if (typeof messageId !== 'string') return [];
      const same = byKey.get(
        keyOf(platform, String(username), messageId, String(endpointId))
      );
      return same ? Array.from(same) : [];
    },
    /** Stop tracking entry; true if it was tracked. */
    remove(entry) {
      const same = entry && byKey.get(entry.trackerKey);
      if (!same || !same.delete(entry)) return false;
      if (same.size === 0) byKey.delete(entry.trackerKey);
      return true;
    },
    has(entry) {
      const same = entry && byKey.get(entry.trackerKey);
      return Boolean(same && same.has(entry));
    },
    /** Every tracked entry (a copy: entries may be removed meanwhile). */
    values() {
      const all = [];
      for (const same of byKey.values()) all.push(...same);
      return all;
    },
    get size() {
      let n = 0;
      for (const same of byKey.values()) n += same.size;
      return n;
    },
  };
}

/** A new message id for one command sent to Node-RED. */
const newMessageId = () => 'c-' + crypto.randomBytes(12).toString('hex');

module.exports = { createCommandTracker, newMessageId };
