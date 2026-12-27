'use strict';
///////////////////////////////////////////////////////////////////////////
// Node-RED clients, counted for the admin statistics page
///////////////////////////////////////////////////////////////////////////
// Add-in 0.5 and later keep a retained presence message on
// presence/<username>/<clientId>: {"status":"online","version":"0.5.0"}
// while connected, replaced by an empty payload when the client goes. They
// arrive once the web app subscribes to presence/+/+, which the presence
// change (loaders/mqtt.js, services/presence.js) does. presenceAvailable
// is true when that subscription is in this build, so the page shows
// connected clients; without it the page says they are not counted.
//
// Older add-ins send no presence. Accounts whose Node-RED answered a
// command or reported state in the last 24 hours, without any presence
// message, are counted as running an add-in without a version. Accounts
// whose Node-RED answered a command (a response message) in the last 24
// hours are counted on their own too, for the health check on the
// statistics page: a state report alone does not count there.
//
// Everything is in memory and only counts leave this module: usernames and
// client IDs are used as keys, never shown or stored. Messages are read
// through services/mqtt-inbound.js (topic shape, payload size, client ID
// length and JSON checked once); malformed ones are not counted.
const parseInbound = require('./mqtt-inbound').parse;
const TRAFFIC_WINDOW_MS = 24 * 60 * 60 * 1000;
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}(?:[-+][0-9A-Za-z.-]{1,20})?$/;
const CLIENT_ID_VERSION = /^nrash-(\d{1,4}\.\d{1,4}\.\d{1,4})(?:-|$)/;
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
    (() => Boolean(require('../loaders/mqtt').presence));
  // username -> Map of clientId -> version
  let online = new Map();
  // usernames that sent any presence message since the last connect
  let withPresence = new Set();
  // username -> last response or state message (ms)
  const traffic = new Map();
  // username -> last response message, a command answered (ms)
  const answers = new Map();

  function versionOf(clientId, message) {
    if (message && typeof message.version === 'string') {
      if (VERSION.test(message.version)) return message.version;
    }
    const match = CLIENT_ID_VERSION.exec(clientId);
    return match ? match[1] : 'unknown';
  }

  // message: the parsed payload, or null for an empty one (offline)
  function handlePresence(username, clientId, message) {
    withPresence.add(username);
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
    clients.set(clientId, versionOf(clientId, message));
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
    for (const map of [traffic, answers]) {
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

  /** Listen to the web app's MQTT client. */
  function attach(client) {
    client.on('message', handle);
    client.on('connect', reset);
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
      withoutPresence24h: withoutPresence,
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
