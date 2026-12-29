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
// presence); otherwise an account keeps its old document until it is
// verified again or its topics are reset.
///////////////////////////////////////////////////////////////////////////
const TOPICS = [
  // kind, and whether Node-RED publishes it (the web app subscribes); the
  // levels below <username> an account may use: "#" (any) unless given
  { kind: 'command', fromNodeRed: false },
  { kind: 'state', fromNodeRed: true },
  { kind: 'response', fromNodeRed: true },
  { kind: 'message', fromNodeRed: false },
  // presence/<username>/<installId>: one retained message per install of
  // add-in 0.5 and later (services/presence-format.js). One level only
  // (+), so an account cannot keep retained messages deeper in the tree.
  // The add-in clears its retained message when it disconnects (an empty
  // retained message on a clean close, its Last Will when the connection
  // drops), so the broker keeps one per install while it is connected.
  // The web app reads at most 16 KB of one (services/mqtt-inbound.js).
  // QoS 1: the empty message that says an install went is not replayed
  // later, so one lost on the way would leave it counted as connected
  {
    kind: 'presence',
    fromNodeRed: true,
    levels: '+',
    subscription: 'presence/+/+',
    qos: 1,
  },
];

const levelsOf = (t) => t.levels || '#';
const USER_PATTERNS = TOPICS.map((t) => t.kind + '/%u/' + levelsOf(t));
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
  PRESENCE_PATTERN,
  SUBSCRIPTIONS,
  PRESENCE_SUBSCRIPTION,
  qosOf,
  userTopics,
  commandTopic,
  messageTopic,
};
