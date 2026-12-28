'use strict';
///////////////////////////////////////////////////////////////////////////
// The pattern ACLs created at start-up (app.js), one per topic kind
// (services/mqtt-topics.js USER_PATTERNS)
///////////////////////////////////////////////////////////////////////////
// The command, state, response and message patterns are required: if one
// cannot be written the app stops, as before, because commands and state
// cannot work without them. The presence pattern is not: add-ins before
// 0.5 never use it, and commands, responses and state do not depend on
// it. If it cannot be written, this is logged and shown on the Admin
// statistics page, and the app carries on. It is written after the
// required ones, and the app subscribes only once this has finished.
///////////////////////////////////////////////////////////////////////////
const logger = require('../loaders/logger');
const mqttTopics = require('./mqtt-topics');

// 'created' or 'failed' once start-up has tried; null before
let presence = null;

/**
 * Writes the pattern ACLs with createACL(pattern) (resolves the ACL, or
 * undefined when it could not be written). Resolves { required, presence }:
 * required false when a required pattern failed; presence 'created' or
 * 'failed'. Never rejects for the presence pattern.
 */
async function setupAsync({ createACL }) {
  let required = true;
  for (const pattern of mqttTopics.USER_PATTERNS) {
    if (pattern === mqttTopics.PRESENCE_PATTERN) continue;
    if ((await createACL(pattern)) == undefined) required = false;
  }
  let made;
  try {
    made = await createACL(mqttTopics.PRESENCE_PATTERN);
  } catch (e) {
    made = undefined;
  }
  presence = made == undefined ? 'failed' : 'created';
  if (presence === 'failed')
    logger.log(
      'error',
      '[MQTT] The presence ACL could not be written. Add-in presence is not ' +
        'counted; commands, responses and state are not affected.'
    );
  return { required, presence };
}

/** 'created', 'failed', or null before start-up tried. */
const presenceState = () => presence;

module.exports = { setupAsync, presenceState };
