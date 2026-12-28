'use strict';
///////////////////////////////////////////////////////////////////////////
// Node-RED clients, counted for the admin statistics page
///////////////////////////////////////////////////////////////////////////
// Add-in 0.5 and later keep a retained presence message on
// presence/<username>/<installId> while connected, replaced by an empty
// payload when the install goes (services/presence-format.js). The web app
// subscribes to presence/+/+ (services/mqtt-topics.js). presenceAvailable
// is true when that subscription is in this build, so the page shows
// connected clients; without it the page says they are not counted. The
// clients inventory (services/clients.js) keeps what each install last
// reported in MongoDB; these counters are this process's live view.
//
// Versions are what each client says about itself: they are only counted,
// grouped into a few fixed shapes ("0.5.0", "0.5.0-pre", "unknown"; see
// presence-format.js countedVersion()), so no reported text is ever shown.
//
// Older add-ins send no presence. Accounts whose Node-RED answered a
// command or reported state in the last 24 hours, without any presence
// message, are counted as running an add-in without a version. Accounts
// whose Node-RED answered a command (a response message) in the last 24
// hours are counted on their own too, for the health check on the
// statistics page: a state report alone does not count there, and only
// accounts that have sent presence in the last 24 hours (add-in 0.5 and
// later) can make it fail, as older add-ins are never counted as connected.
//
// Everything is in memory and only counts leave this module: usernames and
// client IDs are used as keys, never shown or stored. Messages are read
// through services/mqtt-inbound.js (topic shape, payload size, client ID
// length and JSON checked once); malformed ones are not counted.
const parseInbound = require('./mqtt-inbound').parse;
const { countedVersion } = require('./presence-format');
const mqttTopics = require('./mqtt-topics');
const TRAFFIC_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_ACCOUNTS = 100000;
// Any user may publish presence/<own username>/<anything>: at most this
// many clients are kept per account, the oldest dropped (as presence.js)
const MAX_CLIENTS = 20;

function createNodeRedClients(options = {}) {
  const now = options.now || Date.now;
  const maxAccounts = options.maxAccounts || MAX_ACCOUNTS;
  // Whether the web app subscribes to presence messages
  const presenceAvailable =
    options.presenceAvailable ||
    (() => mqttTopics.SUBSCRIPTIONS.includes(mqttTopics.PRESENCE_SUBSCRIPTION));
  // The broker's answer to that subscription (attach() sets it)
  let subscriptionState = options.subscriptionState || (() => null);
  // username -> Map of clientId -> version
  let online = new Map();
  // usernames that sent any presence message since the last connect
  let withPresence = new Set();
  // username -> last response or state message (ms)
  const traffic = new Map();
  // username -> last response message, a command answered (ms)
  const answers = new Map();
  // username -> last presence message of any kind (ms); not cleared on
  // connect, unlike withPresence
  const presenceSeen = new Map();

  // message: the parsed payload, or null for an empty one (offline)
  function handlePresence(username, clientId, message) {
    withPresence.add(username);
    presenceSeen.set(username, now());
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
      if (message.kind === 'presence') {
        if (!withPresence.has(username) && withPresence.size >= maxAccounts) {
          return;
        }
        if (!presenceSeen.has(username) && presenceSeen.size >= maxAccounts) {
          prune();
          if (presenceSeen.size >= maxAccounts) return;
        }
        handlePresence(username, message.clientId, message.payload);
      } else {
        // An account already counted is always refreshed; a new one only
        // while there is room (after dropping the ones gone quiet)
        const known = traffic.has(username);
        if (!known && traffic.size >= maxAccounts) prune();
        if (known || traffic.size < maxAccounts) traffic.set(username, now());
        if (message.kind === 'response') {
          const answered = answers.has(username);
          if (!answered && answers.size >= maxAccounts) prune();
          if (answered || answers.size < maxAccounts) answers.set(username, now());
        }
      }
    } catch (e) {
      // Statistics never get in the way of messages
    }
  }

  function prune() {
    const since = now() - TRAFFIC_WINDOW_MS;
    for (const map of [traffic, answers, presenceSeen]) {
      for (const [username, at] of map) {
        if (at < since) map.delete(username);
      }
    }
  }

  /** Retained presence messages arrive again after each connect. */
  function reset() {
    online = new Map();
    withPresence = new Set();
  }

  /**
   * Listen to the web app's MQTT client. subscriptions: its
   * broker-subscriptions.js, whose presence grant summary() reports.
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
    let withoutPresence = 0;
    for (const username of traffic.keys()) {
      if (!withPresence.has(username)) withoutPresence += 1;
    }
    let answeredWithPresence = 0;
    for (const username of answers.keys()) {
      if (presenceSeen.has(username)) answeredWithPresence += 1;
    }
    const states = subscriptionState();
    const presence = states && states[mqttTopics.PRESENCE_SUBSCRIPTION];
    return {
      presenceAvailable: presenceAvailable(),
      accountsOnline: online.size,
      clientsOnline: clients,
      versions: [...versions]
        .map(([version, count]) => ({ version, clients: count }))
        .sort(
          (a, b) =>
            b.clients - a.clients ||
            (a.version === 'unknown') - (b.version === 'unknown') ||
            compareVersions(b.version, a.version)
        ),
      activeAccounts24h: traffic.size,
      answeredAccounts24h: answers.size,
      answeredWithPresence24h: answeredWithPresence,
      withoutPresence24h: withoutPresence,
      // pending, granted, refused, failed or disconnected; null when not
      // known (no broker connection yet, or not attached)
      presenceSubscription: presence ? presence.state : null,
    };
  }

  return { handle, attach, reset, summary };
}

function compareVersions(a, b) {
  const pa = String(a).split(/[.+-]/);
  const pb = String(b).split(/[.+-]/);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const na = Number(pa[i]);
    const nb = Number(pb[i]);
    if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
    if ((pa[i] || '') !== (pb[i] || ''))
      return (pa[i] || '') < (pb[i] || '') ? -1 : 1;
  }
  return 0;
}

module.exports = Object.assign(createNodeRedClients(), {
  createNodeRedClients,
  MAX_CLIENTS,
});
