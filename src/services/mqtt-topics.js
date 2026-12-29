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
//                   kinds Node-RED publishes, each at its QoS (qosOf())
// and the topic builders for what the web app publishes.
//
// Adding a kind is one line in TOPICS. Topics documents are found by their
// whole list (in this order), so a new kind goes at the end, and existing
// documents gain it through a migration (scripts/add-presence-topic.js for
// presence, scripts/add-notification-topic.js for notification); otherwise
// an account keeps its old document until it is verified again or its
// topics are reset.
//
// Each kind states what accounts may do on it (access). The broker's auth
// plugin (mosquitto-go-auth with its MongoDB backend) grants a check when a
// pattern has the access value asked for, or 3: 1 read (each message
// delivered, retained ones included), 2 write (publish), 3 read and write
// (and subscribe), 4 subscribe. So a read-only pattern is two documents,
// acc 1 and acc 4, a write-only pattern is acc 2, and neither is ever 3
// (PATTERN_ACLS). Accounts only read what the service sends them (command,
// message, notification) and only write what they send it (state,
// response, presence). Older installs have acc 3 documents for the first
// five kinds (WIDE_PATTERN_ACLS): start-up writes the narrow ones beside
// them, and scripts/narrow-broker-acls.js removes the acc 3 ones
// (docs/operations/broker-acls-0.60.md).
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
  // presence/<username>/<installId>: one retained message per install of
  // add-in 0.5 and later (services/presence-format.js). One level only
  // (+), so an account cannot keep retained messages deeper in the tree.
  // The add-in clears its retained message when it disconnects (an empty
  // retained message on a clean close, its Last Will when the connection
  // drops), so the broker keeps one per install while it is connected.
  // The web app reads at most 16 KB of one (services/mqtt-inbound.js).
  // QoS 1: the empty message that says an install went is not replayed
  // later, so one lost on the way would leave it counted as connected.
  // Write only: the add-in never reads presence (acc 2 covers its retained
  // messages and its Last Will)
  {
    kind: 'presence',
    fromNodeRed: true,
    access: 'write',
    levels: '+',
    subscription: 'presence/+/+',
    qos: 1,
  },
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
];

// The access values (acc) a pattern is written with, by access
const ACCESS = { read: [1, 4], write: [2] };

const levelsOf = (t) => t.levels || '#';
const patternOf = (t) => t.kind + '/%u/' + levelsOf(t);
const USER_PATTERNS = TOPICS.map(patternOf);
// One { topic, acc } per document in "acls", in TOPICS order
const PATTERN_ACLS = TOPICS.flatMap((t) =>
  ACCESS[t.access].map((acc) => ({ topic: patternOf(t), acc }))
);
// The read and write (acc 3) documents older versions wrote at start-up
// for every kind but notification: removed by scripts/narrow-broker-acls.js,
// put back by its --rollback
const WIDE_PATTERN_ACLS = TOPICS.filter((t) => t.kind !== 'notification').map(
  (t) => ({ topic: patternOf(t), acc: 3 })
);
// The notification pattern: written by the migration, never at start-up
const NOTIFICATION_PATTERN = patternOf(
  TOPICS.find((t) => t.kind === 'notification')
);
// The presence pattern: optional at start-up (services/broker-acls.js)
const PRESENCE_PATTERN =
  USER_PATTERNS[TOPICS.findIndex((t) => t.kind === 'presence')];
const subscriptionOf = (t) => t.subscription || t.kind + '/#';
const SUBSCRIPTIONS = TOPICS.filter((t) => t.fromNodeRed).map(subscriptionOf);
const PRESENCE_SUBSCRIPTION = subscriptionOf(
  TOPICS.find((t) => t.kind === 'presence')
);

// The QoS the web app subscribes to a subscription at
function qosOf(subscription) {
  const entry = TOPICS.find(
    (t) => t.fromNodeRed && subscriptionOf(t) === subscription
  );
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

// The ACL entries that give accounts more than the narrow table: write or
// read and write (acc 2 or 3) on command/, message/ or a wildcard first
// level, or read and write (acc 3) on state/, response/ or presence/. For
// documents in "acls" and for an account's own list:
// accountsWithWideAcls()
const wideAcl = () => ({
  $or: [
    { topic: /^(command|message|\+|#)(\/|$)/, acc: { $in: [2, 3] } },
    { topic: /^(state|response|presence)(\/|$)/, acc: 3 },
  ],
});
const accountsWithWideAcls = () => ({ acls: { $elemMatch: wideAcl() } });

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
  PRESENCE_PATTERN,
  NOTIFICATION_PATTERN,
  SUBSCRIPTIONS,
  PRESENCE_SUBSCRIPTION,
  qosOf,
  userTopics,
  isSafeLevel,
  writableNotificationAcl,
  accountsWithWritableNotification,
  wideAcl,
  accountsWithWideAcls,
  notificationSystemTopic,
  notificationUserTopic,
  commandTopic,
  messageTopic,
};
