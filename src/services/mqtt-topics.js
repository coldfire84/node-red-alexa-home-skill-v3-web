'use strict';
///////////////////////////////////////////////////////////////////////////
// MQTT topics for each account, in one place
///////////////////////////////////////////////////////////////////////////
// Every topic an account's Node-RED uses is <kind>/<username>/<...>. This
// table is the single list of kinds, used for:
//   USER_PATTERNS   the pattern ACLs created at start-up (app.js), which the
//                   broker's auth plugin expands with the username (%u)
//   userTopics()    the per-account topics document saved at verification,
//                   for the service account and by the admin topic reset
//   SUBSCRIPTIONS   what the web app subscribes to (loaders/mqtt.js): the
//                   kinds Node-RED publishes, each at its QoS (qosOf()),
//                   and the service's own availability message
// and the topic builders for what the web app publishes.
//
// Adding a kind is one line in TOPICS. Topics documents are found by their
// whole list (in this order), so a new kind goes at the end, and existing
// documents gain it through a migration (scripts/add-notification-topic.js
// for notification, scripts/add-availability-topic.js for availability);
// otherwise an account keeps its old document until it is verified again
// or its topics are reset. Removing a kind works the same way round:
// presence/ was retired, and scripts/remove-presence-topic.js takes its
// entry out of existing documents, so they match the list again.
//
// Each kind states what accounts may do on it (access). The broker's auth
// plugin (mosquitto-go-auth with its MongoDB backend) grants a check when a
// pattern has the access value asked for, or 3: 1 read (each message
// delivered, retained ones included), 2 write (publish), 3 read and write
// (and subscribe), 4 subscribe. So a read-only pattern is two documents,
// acc 1 and acc 4, a write-only pattern is acc 2, and neither is ever 3
// (PATTERN_ACLS). Accounts only read what the service sends them (command,
// message, notification) and only write what they send it (state,
// response, availability). Older installs have acc 3 documents for the
// first four kinds (WIDE_PATTERN_ACLS): start-up writes the narrow ones
// beside them, and scripts/narrow-broker-acls.js removes the acc 3 ones
// (docs/operations/broker-acls-0.60.md). availability never had one.
//
// %u in a pattern is replaced with the username as it is, so a username
// with "/" in it would reach another account's levels, and "+" or "#"
// would be read as wildcards. isSafeLevel() is the check, and the builders
// for the notification topics refuse a username that fails it.
///////////////////////////////////////////////////////////////////////////
const TOPICS = [
  // kind, and whether Node-RED publishes it (the web app subscribes); the
  // levels below <username> an account may use: "#" (any) unless given
  { kind: 'command', fromNodeRed: false, access: 'read' },
  { kind: 'state', fromNodeRed: true, access: 'write' },
  { kind: 'response', fromNodeRed: true, access: 'write' },
  { kind: 'message', fromNodeRed: false, access: 'read' },
  // presence/<username>/+ stood here: the add-in's availability topic
  // before 0.60, renamed availability/ below. No published add-in used it,
  // and it is no longer in the table (RETIRED_PRESENCE_PATTERN)
  // notification/<username>/user/<endpointId|account>: alerts for the
  // person (as on message/), and notification/<username>/system/<name>:
  // messages to the add-in, such as the device-list revision on
  // system/devices (services/bridge-notifications.js). Only the service
  // account publishes here; accounts may read and subscribe, nothing else.
  // Add-in 0.4 never subscribes to it (docs/decisions/
  // 0003-notification-topic.md). Not written at start-up: the migration
  // writes it once it has checked every username
  // (scripts/add-notification-topic.js).
  { kind: 'notification', fromNodeRed: false, access: 'read' },
  // availability/<username>/<installId>: one retained message per install
  // of add-in 0.5 and later (services/presence-format.js). One level only
  // (+), so an account cannot keep retained messages deeper in the tree.
  // The add-in clears its retained message when it disconnects (an empty
  // retained message on a clean close, its Last Will when the connection
  // drops), so the broker keeps one per install while it is connected.
  // The web app reads at most 16 KB of one (services/mqtt-inbound.js).
  // The add-in publishes at QoS 1; the web app subscribes at QoS 0. Mosquitto
  // 1.6 holds at most 120 QoS 1 messages for one client (20 in flight, 100
  // queued) and drops the rest, retained replays included, so at QoS 1 the
  // replay after each connect was cut past 120 installs (found by the
  // broker suite, test/broker/availability.js). QoS 0 messages are sent at
  // once, not queued. A QoS 0 message is lost only when the connection
  // drops, and every connect replays the retained messages again, so an
  // empty message lost that way cannot leave an install counted as
  // connected. Write only: the add-in never reads its own (acc 2 covers its retained
  // messages and its Last Will), and never acc 3
  {
    kind: 'availability',
    fromNodeRed: true,
    access: 'write',
    levels: '+',
    subscription: 'availability/+/+',
  },
];

// The access values (acc) a pattern is written with, by access
const ACCESS = { read: [1, 4], write: [2] };

// availability/platform: the service's own retained availability message
// (services/platform-availability.js). Two levels, so no account's
// availability/%u/+ pattern reaches it, a username "platform" included
// (that account gets availability/platform/<installId>). Every account
// may read and subscribe: COMMON_ACLS, one document each for acc 1 and
// acc 4 with no %u, written at start-up. No account may publish it; only
// the service account, a superuser, does. No topics document lists it
const PLATFORM_AVAILABILITY = 'availability/platform';
const COMMON_ACLS = ACCESS.read.map((acc) => ({
  topic: PLATFORM_AVAILABILITY,
  acc,
}));
// The broker's uptime in seconds, read by the service account (a
// superuser) on each connect (services/fast-answers.js)
const BROKER_UPTIME = '$SYS/broker/uptime';

const levelsOf = (t) => t.levels || '#';
const patternOf = (t) => t.kind + '/%u/' + levelsOf(t);
const USER_PATTERNS = TOPICS.map(patternOf);
// One { topic, acc } per document in "acls", in TOPICS order
const PATTERN_ACLS = TOPICS.flatMap((t) =>
  ACCESS[t.access].map((acc) => ({ topic: patternOf(t), acc }))
);
// The kinds older versions wrote a read and write (acc 3) document for at
// start-up: every kind but notification and availability, which never had
// one. presence/ had one too; scripts/remove-presence-topic.js deletes it
const WIDE_KINDS = ['command', 'state', 'response', 'message'];
// Those documents: removed by scripts/narrow-broker-acls.js, put back by
// its --rollback
const WIDE_PATTERN_ACLS = TOPICS.filter((t) => WIDE_KINDS.includes(t.kind)).map(
  (t) => ({ topic: patternOf(t), acc: 3 })
);
// The notification pattern: written by the migration, never at start-up
const NOTIFICATION_PATTERN = patternOf(
  TOPICS.find((t) => t.kind === 'notification')
);
// The retired presence pattern. Start-up no longer writes it, and the
// access check reports a document still there as retired, not as wide
// (services/broker-acls.js), until scripts/remove-presence-topic.js
// deletes it. Its --rollback writes it again, for a rollback to 0.61
const RETIRED_PRESENCE_PATTERN = 'presence/%u/+';
// The availability pattern: optional at start-up (services/broker-acls.js)
const AVAILABILITY_PATTERN =
  USER_PATTERNS[TOPICS.findIndex((t) => t.kind === 'availability')];
const subscriptionOf = (t) => t.subscription || t.kind + '/#';
// The kinds the web app reads: those Node-RED publishes
const READ_TOPICS = TOPICS.filter((t) => t.fromNodeRed);
// And availability/platform, the service's own message (it republishes
// "online" when it reads a stale one: services/platform-availability.js)
const SUBSCRIPTIONS = READ_TOPICS.map(subscriptionOf).concat(
  PLATFORM_AVAILABILITY
);
// The subscriptions commands and state need: the service announces itself
// online only while these are granted
const REQUIRED_SUBSCRIPTIONS = READ_TOPICS.filter((t) =>
  ['state', 'response'].includes(t.kind)
).map(subscriptionOf);
const AVAILABILITY_SUBSCRIPTION = subscriptionOf(
  TOPICS.find((t) => t.kind === 'availability')
);
// availability/platform is subscribed once availability/+/+ has its SUBACK,
// so its retained message marks the end of the availability replay
// (broker-subscriptions.js after, services/fast-answers.js)
const SUBSCRIBE_AFTER = {
  [PLATFORM_AVAILABILITY]: AVAILABILITY_SUBSCRIPTION,
};

// The QoS the web app subscribes to a subscription at: 0 for all, so no
// retained replay is cut by the broker's per-client queue (availability
// above); availability/platform the same, its retained message then marks
// the end of the availability replay (services/fast-answers.js)
function qosOf(subscription) {
  if (subscription === PLATFORM_AVAILABILITY) return 0;
  const entry = READ_TOPICS.find((t) => subscriptionOf(t) === subscription);
  return (entry && entry.qos) || 0;
}

// The topics document for one account
function userTopics(username) {
  return TOPICS.map((t) => t.kind + '/' + username + '/' + levelsOf(t));
}

// One topic level that %u (or a builder below) can hold without reaching
// another level or being read as a wildcard: a non-empty string without
// "/", "+", "#", "%" (go-auth's own placeholders), NUL or other control
// characters
function isSafeLevel(level) {
  return (
    typeof level === 'string' &&
    level !== '' &&
    !/[\/+#%\x00-\x1f\x7f]/.test(level)
  );
}

// The ACL entries that would let an account publish on notification/:
// write or read and write (acc 2 or 3) on a topic whose first level is
// notification or a wildcard ("#", "+/..."). For documents in "acls" and
// for an account's own list (accounts.acls, which go-auth reads before the
// patterns): accountsWithWritableNotification()
const writableNotificationAcl = () => ({
  topic: /^(notification|\+|#)(\/|$)/,
  acc: { $in: [2, 3] },
});
const accountsWithWritableNotification = () => ({
  acls: { $elemMatch: writableNotificationAcl() },
});

// Whether an MQTT topic filter matches a topic: "+" is one level, "#" the
// level it stands at and every level below (so a/# matches a too)
function filterMatches(filter, topic) {
  const f = String(filter).split('/');
  const t = String(topic).split('/');
  for (let i = 0; i < f.length; i += 1) {
    if (f[i] === '#') return i === f.length - 1;
    if (i >= t.length || (f[i] !== '+' && f[i] !== t[i])) return false;
  }
  return f.length === t.length;
}

// Whether a filter (placeholders already replaced) written by the account
// username can match availability/platform, or a topic under another
// account's availability/<name>/: a wildcard or another name at the
// second level with a level below it
function reachesOthersAvailability(filter, username) {
  if (filterMatches(filter, PLATFORM_AVAILABILITY)) return true;
  const f = String(filter).split('/');
  if (!['availability', '+', '#'].includes(f[0])) return false;
  if (f[0] === '#' || f[1] === '#' || f[1] === '+') return true;
  return f.length >= 3 && f[1] !== username;
}

// The names %u (the username) is tried with in a document in "acls",
// where it stands for any account: the kinds and the platform's own level,
// which a username could equal, and any other name
const PLACEHOLDER_NAMES = TOPICS.map((t) => t.kind).concat([
  'platform',
  'someone-else',
]);

// One write filter (acc 2 or 3) of the account username: wide on
// command/, message/ or a wildcard first level, read and write (acc 3) on
// state/, response/ or availability/, or reaching availability/platform or
// another account's availability/ topic. presence/ is read by nothing, so
// access there gives an account nothing more
function isWideFilter(topic, acc, username) {
  const first = topic.split('/')[0];
  if (['command', 'message', '+', '#'].includes(first)) return true;
  if (acc === 3 && ['state', 'response', 'availability'].includes(first))
    return true;
  return reachesOthersAvailability(topic, username);
}

// A pattern in "acls" whose placeholders the check does not model exactly,
// so it is reported rather than judged: %c anywhere, %u inside a level
// with other characters, or %u in any pattern on availability/ (or at the
// first level, where it could be availability) but the shipped one
function unmodelledPlaceholder(topic) {
  if (topic.includes('%c')) return true;
  if (!topic.includes('%u')) return false;
  const levels = topic.split('/');
  if (levels.some((level) => level.includes('%u') && level !== '%u'))
    return true;
  return ['availability', '%u', '+', '#'].includes(levels[0]);
}

/**
 * Whether one ACL entry gives accounts more than the narrow table (see
 * isWideFilter). username: the account an entry of its own list
 * (accounts.acls, which go-auth reads before the patterns) belongs to; its
 * topic is matched literally, as go-auth does, with no %u or %c. Left out
 * for a document in "acls", whose %u stands for every account. The shipped
 * availability/%u/+ write pattern is the one availability/ document that
 * is not wide.
 */
function isWideAcl(acl, username) {
  if (!acl || typeof acl.topic !== 'string' || ![2, 3].includes(acl.acc))
    return false;
  if (username !== undefined)
    return isWideFilter(acl.topic, acl.acc, String(username));
  if (acl.topic === AVAILABILITY_PATTERN && acl.acc === 2) return false;
  if (unmodelledPlaceholder(acl.topic)) return true;
  return PLACEHOLDER_NAMES.some((name) =>
    isWideFilter(acl.topic.split('%u').join(name), acl.acc, name)
  );
}

/** Whether an account ({ username, acls }) has a wide entry of its own. */
const accountHasWideAcl = (account) =>
  Boolean(account) &&
  Array.isArray(account.acls) &&
  account.acls.some((acl) => isWideAcl(acl, account.username));

// The queries that find every candidate (any write entry); isWideAcl() and
// accountHasWideAcl() decide
const WRITE_ACL = () => ({ acc: { $in: [2, 3] } });
const ACCOUNTS_WITH_WRITE_ACL = () => ({ 'acls.acc': { $in: [2, 3] } });

// A notification to the add-in (system/<name>), or null when the username
// or name is not one safe level
function notificationSystemTopic(username, name) {
  if (!isSafeLevel(username) || !isSafeLevel(name)) return null;
  return 'notification/' + username + '/system/' + name;
}

// An alert for the person, on a device's node (user/<endpointId>) or for
// the whole account (user/account), or null when not one safe level
function notificationUserTopic(username, endpointId) {
  const level =
    endpointId === undefined || endpointId === null
      ? 'account'
      : String(endpointId);
  if (!isSafeLevel(username) || !isSafeLevel(level)) return null;
  return 'notification/' + username + '/user/' + level;
}

// An install's availability message (availability/<username>/<level>), or
// null when either is not one safe level
function availabilityTopic(username, level) {
  if (!isSafeLevel(username) || !isSafeLevel(level)) return null;
  return 'availability/' + username + '/' + level;
}

// The account's availability messages (availability/<username>/+), or null
function availabilityFilter(username) {
  if (!isSafeLevel(username)) return null;
  return 'availability/' + username + '/+';
}

// A command for one device of the account
function commandTopic(username, endpointId) {
  return 'command/' + username + '/' + endpointId;
}

// An alert Node-RED shows on the device's node
function messageTopic(username, endpointId) {
  return 'message/' + username + '/' + endpointId;
}

module.exports = {
  TOPICS,
  USER_PATTERNS,
  PATTERN_ACLS,
  WIDE_PATTERN_ACLS,
  WIDE_KINDS,
  RETIRED_PRESENCE_PATTERN,
  AVAILABILITY_PATTERN,
  NOTIFICATION_PATTERN,
  PLATFORM_AVAILABILITY,
  BROKER_UPTIME,
  SUBSCRIBE_AFTER,
  COMMON_ACLS,
  SUBSCRIPTIONS,
  REQUIRED_SUBSCRIPTIONS,
  AVAILABILITY_SUBSCRIPTION,
  qosOf,
  userTopics,
  isSafeLevel,
  writableNotificationAcl,
  accountsWithWritableNotification,
  filterMatches,
  isWideAcl,
  accountHasWideAcl,
  WRITE_ACL,
  ACCOUNTS_WITH_WRITE_ACL,
  notificationSystemTopic,
  notificationUserTopic,
  availabilityTopic,
  availabilityFilter,
  commandTopic,
  messageTopic,
};
