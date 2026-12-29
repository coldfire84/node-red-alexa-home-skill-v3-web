'use strict';
///////////////////////////////////////////////////////////////////////////
// The pattern ACLs created at start-up (app.js), one per topic kind
// (services/mqtt-topics.js PATTERN_ACLS), and the check of the
// notification pattern
///////////////////////////////////////////////////////////////////////////
// The command, state, response and message patterns are required: if one
// cannot be written the app stops, as before, because commands and state
// cannot work without them. The presence pattern is not: add-ins before
// 0.5 never use it, and commands, responses and state do not depend on
// it. If it cannot be written, this is logged and shown on the Admin
// statistics page, and the app carries on. It is written after the
// required ones, and the app subscribes only once this has finished.
//
// The notification pattern (notification/%u/#, read only) is never written
// here: scripts/add-notification-topic.js writes it, once it has checked
// that every username is one safe topic level. Start-up only looks at what
// is there (notificationState()):
//   'present'  both documents, acc 1 and acc 4
//   'missing'  not (yet) both: accounts cannot read it, so publishing there
//              is harmless and the messages are ready once it is written
//   'unsafe'   a document with acc 2 or 3 on notification/ or on a
//              wildcard first level ("#", "+/..."), in "acls" or in an
//              account's own list, which would let accounts publish there
//              (forged revisions and alerts): an error is logged and the
//              service publishes nothing on notification/ until it is
//              removed and the app restarted
//   'failed'   the check could not read the ACLs: nothing is published
//              either
///////////////////////////////////////////////////////////////////////////
const logger = require('../loaders/logger');
const mqttTopics = require('./mqtt-topics');

// 'created' or 'failed' once start-up has tried; null before
let presence = null;
// See above; null before start-up checked
let notification = null;

const isOptional = (pattern) =>
  pattern === mqttTopics.PRESENCE_PATTERN ||
  pattern === mqttTopics.NOTIFICATION_PATTERN;

// What is stored for the notification pattern (see above)
async function checkNotificationAsync(Acls, accounts) {
  try {
    const unsafe = await Acls.countDocuments(
      mqttTopics.writableNotificationAcl()
    );
    // The driver's collection: the Account schema has no acls field
    const unsafeAccounts = await accounts.countDocuments(
      mqttTopics.accountsWithWritableNotification()
    );
    if (unsafe > 0 || unsafeAccounts > 0) {
      logger.log(
        'error',
        '[MQTT] An ACL lets accounts publish on notification/ (acc 2 or 3). ' +
          'Nothing is published on notification/ until it is removed and ' +
          'the app restarted.',
        { documents: unsafe, accounts: unsafeAccounts }
      );
      return 'unsafe';
    }
    const has = (acc) =>
      Acls.exists({ topic: mqttTopics.NOTIFICATION_PATTERN, acc });
    const both = Boolean((await has(1)) && (await has(4)));
    if (!both)
      logger.log(
        'info',
        '[MQTT] The notification ACL is not written yet: add-ins cannot read ' +
          'notifications until scripts/add-notification-topic.js --apply runs.'
      );
    return both ? 'present' : 'missing';
  } catch (e) {
    logger.log(
      'error',
      '[MQTT] The notification ACL could not be checked. Nothing is ' +
        'published on notification/.',
      { error: e.name }
    );
    return 'failed';
  }
}

/**
 * Writes the pattern ACLs with createACL(pattern, acc) (resolves the ACL,
 * or undefined when it could not be written) and checks the notification
 * pattern. Resolves { required, presence, notification }: required false
 * when a required pattern failed; presence 'created' or 'failed';
 * notification as above. Never rejects for the optional patterns.
 */
async function setupAsync({
  createACL,
  Acls = require('../models/acls'),
  accounts = require('../models/account').collection,
}) {
  let required = true;
  for (const { topic, acc } of mqttTopics.PATTERN_ACLS) {
    if (isOptional(topic)) continue;
    if ((await createACL(topic, acc)) == undefined) required = false;
  }
  let made;
  try {
    made = await createACL(mqttTopics.PRESENCE_PATTERN, 3);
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
  notification = await checkNotificationAsync(Acls, accounts);
  return { required, presence, notification };
}

/** 'created', 'failed', or null before start-up tried. */
const presenceState = () => presence;
/** 'present', 'missing', 'unsafe', 'failed', or null before start-up. */
const notificationState = () => notification;

module.exports = { setupAsync, presenceState, notificationState };
