'use strict';
const config = require('../config/settings');
///////////////////////////////////////////////////////////////////////////
// The pattern ACLs created at start-up (app.js), one per topic kind and
// access value (services/mqtt-topics.js PATTERN_ACLS), the check of the
// notification pattern, and the check that accounts have no more than the
// narrow access
///////////////////////////////////////////////////////////////////////////
// The command, state, response and message patterns are required: if one
// cannot be written the app stops, as before, because commands and state
// cannot work without them. The availability documents are not (the
// availability/%u/+ pattern and availability/platform for every account):
// add-ins before 0.5 never use them, and
// commands, responses and state do not depend on them. If one cannot be written, this
// is logged and shown on the Admin statistics page, and the app carries
// on. They are written after the required ones, and the app subscribes
// only once this has finished.
//
// Start-up writes only the narrow documents (read only on command/ and
// message/, write only on state/, response/ and availability/). It never
// deletes: older read-and-write (acc 3) documents stay until
// scripts/narrow-broker-acls.js removes them, and the retired presence/
// documents stay until scripts/remove-presence-topic.js removes them, so
// deploying changes nothing for accounts, and rolling the image back
// works. Refresh analytics checks the access again (recheckAccessAsync), so
// the figure is current once a script has run. accessState():
//   'narrow'   nothing gives accounts more than the narrow table
//   'retired'  narrow, but a presence/ document is still in "acls": no
//              longer written or read, so it gives accounts nothing.
//              Logged once at start-up and shown on the Admin statistics
//              page, as a step left to do rather than an error
//   'wide'     a document in "acls", or an account's own list, still lets
//              accounts publish on command/ or message/, read state/,
//              response/ or availability/, or publish on
//              availability/platform or another account's availability/
//              topic (mqtt-topics.js isWideAcl()): logged
//              once at start-up and shown on the Admin statistics page
//   'failed'   the check could not read the ACLs
// superuserCount(): accounts with the superuser flag and an MQTT password,
// other than the service account. The website's admin flag is the
// broker's superuser flag, so these have unrestricted broker access.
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
const {
  createPacer,
  createReads,
  CountStopped,
  stopIfAborted,
  STEPS,
  BATCH_SIZE,
  MAX_TIME_MS,
} = require('./pacer');

// The optional patterns: 'created' or 'failed' once start-up has tried;
// null before
let availability = null;
// See above; null before start-up checked
let notification = null;
let access = null;
let superusers = null;

// Written after the required ones, and never stopping start-up
const OPTIONAL = [mqttTopics.AVAILABILITY_PATTERN];
const isOptional = (pattern) =>
  OPTIONAL.includes(pattern) || pattern === mqttTopics.NOTIFICATION_PATTERN;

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

// Whether accounts have more than the narrow access (see above). log
// false: the result only, no log lines (a check again)
async function checkAccessAsync(
  Acls,
  accounts,
  { log = true, signal } = {}
) {
  const reads = createReads({ signal });
  try {
    // Every write entry, judged by topic filter matching (mqtt-topics.js
    // isWideAcl()); there are few of them
    const documents = (
      await reads.read(() =>
        Acls.find(mqttTopics.WRITE_ACL(), { _id: 0, topic: 1, acc: 1 })
          .lean()
          .exec()
      )
    ).filter((acl) => mqttTopics.isWideAcl(acl)).length;
    // The accounts with write entries of their own: read in batches, with
    // a pause every few, and stopped when signal is aborted (pacer.js)
    let own = 0;
    const pass = createPacer({ signal, every: STEPS.accounts });
    const cursor = accounts.find(mqttTopics.ACCOUNTS_WITH_WRITE_ACL(), {
      projection: { username: 1, acls: 1 },
      batchSize: BATCH_SIZE,
      maxTimeMS: MAX_TIME_MS,
    });
    for await (const account of reads.each(cursor)) {
      if (mqttTopics.accountHasWideAcl(account)) own += 1;
      if (pass.due()) await pass.pause();
    }
    if (documents === 0 && own === 0) {
      const retired = await reads.read(() =>
        Acls.countDocuments({
          topic: mqttTopics.RETIRED_PRESENCE_PATTERN,
        })
      );
      if (retired === 0) return 'narrow';
      if (log)
        logger.log(
          'info',
          '[MQTT] The retired presence/ ACL is still in acls. Nothing reads ' +
            'it; scripts/remove-presence-topic.js --apply deletes it.',
          { documents: retired }
        );
      return 'retired';
    }
    if (log)
      logger.log(
        'info',
        '[MQTT] Accounts can still publish on command/ or message/, read ' +
          'state/, response/ or availability/, or publish on ' +
          "availability/platform or another account's availability/ topic. " +
          'See docs/operations/broker-acls-0.60.md ' +
          '(scripts/narrow-broker-acls.js).',
        { documents, accounts: own }
      );
    return 'wide';
  } catch (e) {
    // Stopped (the task's stop signal): not a failed check
    if (e instanceof CountStopped) throw e;
    logger.log('error', '[MQTT] The broker access could not be checked.', {
      error: e.name,
    });
    return 'failed';
  } finally {
    await reads.settledAsync();
  }
}

// Superusers with an MQTT password other than the service account, or
// null when they could not be counted
async function countSuperusersAsync(accounts) {
  try {
    const count = await accounts.countDocuments({
      superuser: true,
      password: { $type: 'string', $ne: '' },
      username: { $ne: config.get().MQTT_USER },
    });
    if (count > 0)
      logger.log(
        'warn',
        '[MQTT] Accounts other than the service account have the superuser ' +
          'flag and an MQTT password: the broker gives them unrestricted ' +
          'access.',
        { accounts: count }
      );
    return count;
  } catch (e) {
    return null;
  }
}

/**
 * Writes the pattern ACLs with createACL(pattern, acc) (resolves the ACL,
 * or undefined when it could not be written) and checks the notification
 * pattern and the access. Resolves { required, availability,
 * notification, access, superusers }: required false when a required
 * pattern failed; availability 'created' or 'failed' (the optional
 * patterns); the others as above. Never rejects for the optional patterns.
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
  let made = true;
  const optional = mqttTopics.PATTERN_ACLS.filter((a) =>
    OPTIONAL.includes(a.topic)
  ).concat(mqttTopics.COMMON_ACLS);
  for (const { topic, acc } of optional) {
    try {
      if ((await createACL(topic, acc)) == undefined) made = false;
    } catch (e) {
      made = false;
    }
  }
  availability = made ? 'created' : 'failed';
  if (availability === 'failed')
    logger.log(
      'error',
      '[MQTT] The availability ACL could not be written. Add-in availability ' +
        'is not counted; commands, responses and state are not affected.'
    );
  notification = await checkNotificationAsync(Acls, accounts);
  access = await checkAccessAsync(Acls, accounts);
  superusers = await countSuperusersAsync(accounts);
  return { required, availability, notification, access, superusers };
}

/**
 * Checks the access again (the Refresh analytics task,
 * services/admin-stats.js), so Service analytics shows the state after
 * scripts/narrow-broker-acls.js or scripts/remove-presence-topic.js has
 * run, without a restart. Logs a line only when the state changed. Does
 * nothing before start-up has checked. Resolves the state. Stops at its
 * next pause when signal is aborted (rejects with CountStopped, and the
 * state stays as it was).
 */
async function recheckAccessAsync({
  Acls = require('../models/acls'),
  accounts = require('../models/account').collection,
  signal,
} = {}) {
  if (access === null) return null;
  const before = access;
  const now = await checkAccessAsync(Acls, accounts, { log: false, signal });
  // A stopped task leaves the state as it was, even if its last read
  // finished as it was stopped
  stopIfAborted(signal);
  access = now;
  if (access !== before)
    logger.log('info', '[MQTT] Broker access for accounts checked again', {
      before,
      now: access,
    });
  return access;
}

/** 'created', 'failed', or null before start-up tried. */
const availabilityState = () => availability;
/** 'present', 'missing', 'unsafe', 'failed', or null before start-up. */
const notificationState = () => notification;
/** 'narrow', 'retired', 'wide', 'failed', or null before start-up. */
const accessState = () => access;
/** A count, or null before start-up or when it could not be counted. */
const superuserCount = () => superusers;

module.exports = {
  setupAsync,
  availabilityState,
  notificationState,
  accessState,
  recheckAccessAsync,
  superuserCount,
};
