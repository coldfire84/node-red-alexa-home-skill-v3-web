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
//                   kinds Node-RED publishes
// and the topic builders for what the web app publishes.
//
// Adding a kind is one line in TOPICS. Topics documents are found by their
// whole list (in this order), so an account saved before the new kind keeps
// its old document until it is verified again or its topics are reset.
///////////////////////////////////////////////////////////////////////////
const TOPICS = [
  // kind, and whether Node-RED publishes it (the web app subscribes)
  { kind: 'command', fromNodeRed: false },
  { kind: 'state', fromNodeRed: true },
  { kind: 'response', fromNodeRed: true },
  { kind: 'message', fromNodeRed: false },
];

const USER_PATTERNS = TOPICS.map((t) => t.kind + '/%u/#');
const SUBSCRIPTIONS = TOPICS.filter((t) => t.fromNodeRed).map(
  (t) => t.subscription || t.kind + '/#'
);

// The topics document for one account
function userTopics(username) {
  return TOPICS.map((t) => t.kind + '/' + username + '/#');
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
  SUBSCRIPTIONS,
  userTopics,
  commandTopic,
  messageTopic,
};
