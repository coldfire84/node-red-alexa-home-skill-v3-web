'use strict';
///////////////////////////////////////////////////////////////////////////
// Node-RED clients, counted for the admin statistics page
///////////////////////////////////////////////////////////////////////////
// Add-in 0.5 and later keep a retained availability message on
// availability/<username>/<installId> while connected, replaced by an empty
// payload when the install goes (services/presence-format.js). The web app
// subscribes to availability/+/+ (services/mqtt-topics.js). availabilityRead
// is true when that subscription is in this build, so the page shows
// connected clients; without it the page says they are not counted. These
// counters are this process's live view; services/add-in-versions.js keeps
// the last version group per account.
//
// Versions are what each client says about itself: they are only counted,
// grouped into a short fixed list ("0.5.x", "later", "pre-release",
// "unknown"; presence-format.js countedVersion()), so no reported text is
// ever shown. One install is one client, whether its topic level is its
// install ID or its MQTT client ID (presence-format.js clientKey()).
//
// Older add-ins send no availability. Accounts whose Node-RED answered a
// command or reported state in the last 24 hours, without any availability
// message, are counted as running an add-in without a version. Accounts
// whose Node-RED answered a command (a response message) in the last 24
// hours are counted on their own too, for the health check on the
// statistics page: a state report alone does not count there, and only
// accounts that have sent availability in the last 24 hours (add-in 0.5 and
// later) can make it fail, as older add-ins are never counted as connected.
//
// Everything is in memory and only counts leave this module: usernames and
// client IDs are used as keys, never shown or stored. Messages are read
// through services/mqtt-inbound.js (topic shape, payload size, client ID
// length and JSON checked once); malformed ones are not counted.
const parseInbound = require('./mqtt-inbound').parse;
const { countedVersion, clientKey, BUCKETS } = require('./presence-format');
const mqttTopics = require('./mqtt-topics');
const TRAFFIC_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_ACCOUNTS = 100000;
// Any user may publish availability/<own username>/<anything>: at most this
// many clients are kept per account, the oldest dropped
const MAX_CLIENTS = 20;

function createNodeRedClients(options = {}) {
  const now = options.now || Date.now;
  const maxAccounts = options.maxAccounts || MAX_ACCOUNTS;
  // Whether the web app subscribes to availability messages
  const availabilityRead =
    options.availabilityRead ||
    (() =>
      mqttTopics.SUBSCRIPTIONS.includes(mqttTopics.AVAILABILITY_SUBSCRIPTION));
  // The broker's answer to that subscription (attach() sets it)
  let subscriptionState = options.subscriptionState || (() => null);
  // username -> Map of clientId -> version
  let online = new Map();
  // usernames that sent any availability message since the last connect
  let withAvailability = new Set();
  // username -> last response or state message (ms)
  const traffic = new Map();
  // username -> last response message, a command answered (ms)
  const answers = new Map();
  // username -> last availability message of any kind (ms); not cleared on
  // connect, unlike withAvailability
  const availabilitySeen = new Map();
  // traffic, answers and availabilitySeen are kept oldest first (a time is
  // moved to the end when it changes), so prune() stops at the first entry
  // still inside the window instead of reading every account
  function stamp(map, username) {
    map.delete(username);
    map.set(username, now());
  }

  // message: the parsed payload, or null for an empty one (offline)
  function handleAvailability(username, clientId, message) {
    withAvailability.add(username);
    stamp(availabilitySeen, username);
    if (message === null) {
      const clients = online.get(username);
      if (clients) {
        clients.delete(clientId);
        if (clients.size === 0) online.delete(username);
      }
      return;
    }
    if (message.status !== 'online') return;
    let clients = online.get(username);
    if (!clients) {
      clients = new Map();
      online.set(username, clients);
    }
    // Most recent last; the oldest goes when the account is at the cap
    clients.delete(clientId);
    if (clients.size >= MAX_CLIENTS) {
      clients.delete(clients.keys().next().value);
    }
    clients.set(clientId, countedVersion(message));
  }

  /** Reads one MQTT message (the 'message' event arguments); never throws. */
  function handle(topic, payload, packet) {
    try {
      const message = parseInbound(topic, payload, packet);
      if (!message) return;
      const username = message.user;
      if (message.kind === 'availability') {
        if (
          !withAvailability.has(username) &&
          withAvailability.size >= maxAccounts
        ) {
          return;
        }
        if (
          !availabilitySeen.has(username) &&
          availabilitySeen.size >= maxAccounts
        ) {
          prune();
          if (availabilitySeen.size >= maxAccounts) return;
        }
        // One install is one client, whichever form its topic level takes
        handleAvailability(
          username,
          clientKey(message.clientId, username),
          message.payload
        );
      } else {
        // An account already counted is always refreshed; a new one only
        // while there is room (after dropping the ones gone quiet)
        const known = traffic.has(username);
        if (!known && traffic.size >= maxAccounts) prune();
        if (known || traffic.size < maxAccounts) stamp(traffic, username);
        if (message.kind === 'response') {
          const answered = answers.has(username);
          if (!answered && answers.size >= maxAccounts) prune();
          if (answered || answers.size < maxAccounts) stamp(answers, username);
        }
      }
    } catch (e) {
      // Statistics never get in the way of messages
    }
  }

  function prune() {
    const since = now() - TRAFFIC_WINDOW_MS;
    for (const map of [traffic, answers, availabilitySeen]) {
      for (const [username, at] of map) {
        if (at >= since) break;
        map.delete(username);
      }
    }
  }

  /** Retained availability messages arrive again after each connect. */
  function reset() {
    online = new Map();
    withAvailability = new Set();
  }

  /**
   * Listen to the web app's MQTT client. subscriptions: its
   * broker-subscriptions.js, whose availability grant summary() reports.
   */
  function attach(client, { subscriptions } = {}) {
    client.on('message', handle);
    client.on('connect', reset);
    if (subscriptions) subscriptionState = () => subscriptions.state();
  }

  /** Counts only. */
  function summary() {
    prune();
    const versions = new Map();
    let clients = 0;
    for (const byClient of online.values()) {
      for (const version of byClient.values()) {
        clients += 1;
        versions.set(version, (versions.get(version) || 0) + 1);
      }
    }
    let withoutAvailability = 0;
    for (const username of traffic.keys()) {
      if (!withAvailability.has(username)) withoutAvailability += 1;
    }
    let answeredWithAvailability = 0;
    for (const username of answers.keys()) {
      if (availabilitySeen.has(username)) answeredWithAvailability += 1;
    }
    const states = subscriptionState();
    const availability = states && states[mqttTopics.AVAILABILITY_SUBSCRIPTION];
    return {
      availabilityRead: availabilityRead(),
      accountsOnline: online.size,
      clientsOnline: clients,
      versions: [...versions]
        .map(([version, count]) => ({ version, clients: count }))
        .sort(
          (a, b) =>
            b.clients - a.clients ||
            (a.version === 'unknown') - (b.version === 'unknown') ||
            BUCKETS.indexOf(a.version) - BUCKETS.indexOf(b.version)
        ),
      activeAccounts24h: traffic.size,
      answeredAccounts24h: answers.size,
      answeredWithAvailability24h: answeredWithAvailability,
      withoutAvailability24h: withoutAvailability,
      // pending, granted, refused, failed or disconnected; null when not
      // known (no broker connection yet, or not attached)
      availabilitySubscription: availability ? availability.state : null,
      // Every subscription's state: { filter: { state, qos } }, or null
      subscriptions: states,
    };
  }

  return { handle, attach, reset, summary };
}

module.exports = Object.assign(createNodeRedClients(), {
  createNodeRedClients,
  MAX_CLIENTS,
});
