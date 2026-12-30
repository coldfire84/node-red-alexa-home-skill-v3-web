'use strict';
///////////////////////////////////////////////////////////////////////////
// The service's own availability message, on availability/platform
///////////////////////////////////////////////////////////////////////////
// Add-in 0.5 and later read this retained message to tell "the broker is
// up but the service is not" (docs/design/0.60-availability.md). Only this
// web app, as the service account, publishes it; accounts may only read it
// (services/mqtt-topics.js COMMON_ACLS). Retained, QoS 1:
//   {"schema":1,"status":"online","since":"<ISO time>"}
//       once every required subscription (state/# and response/#) is
//       granted on the current connection, retries included
//       (broker-subscriptions.js), and the database is connected: the
//       service can take state and send commands. since is when that
//       began.
//   {"schema":1,"status":"offline"}
//       as the connection's Last Will (WILL, fixed at CONNECT, so no
//       since), on SIGTERM before the client ends (stopAsync), when the
//       database disconnects while online, and once on a connection made
//       while the database is down. online follows again once both
//       conditions hold.
// No message, or an empty one, means unknown to the add-in, never offline:
// the broker keeps no retained messages across a restart, and 0.59 never
// publishes here (the rollback clears it).
//
// The web app also subscribes to availability/platform. Reading "offline"
// or an empty message while it is ready (a late Last Will of a process
// that went before it, or a stale or cleared record) it publishes online
// again. Its own availability messages still waiting for the broker's
// acknowledgement when the connection closes are dropped, not sent again
// on the next connection, where they could undo a newer message.
//
// record(): the message as this process last published it, for the Admin
// statistics page ({ status, since, at }), or null before the first.
///////////////////////////////////////////////////////////////////////////
const logger = require('../loaders/logger');
const mqttTopics = require('./mqtt-topics');

const TOPIC = mqttTopics.PLATFORM_AVAILABILITY;
const SCHEMA = 1;
const OFFLINE = JSON.stringify({ schema: SCHEMA, status: 'offline' });
// The Last Will, for the client's connect options
const WILL = { topic: TOPIC, payload: OFFLINE, qos: 1, retain: true };
// On SIGTERM: how long to wait for the broker to acknowledge "offline"
const SHUTDOWN_MS = 2000;
// The database connection's readyState when connected (Mongoose)
const CONNECTED = 1;

// The last message published by any instance in this process
let latest = null;

/** The status in a message on the topic: 'empty', a status, or null. */
function statusOf(payload) {
  if (!payload || payload.length === 0) return 'empty';
  try {
    const message = JSON.parse(String(payload));
    return message && typeof message.status === 'string'
      ? message.status
      : null;
  } catch (e) {
    return null;
  }
}

/**
 * subscriptions(): the web app's broker-subscriptions.js tracker; required:
 * the filters that must be granted; database: the Mongoose connection (an
 * EventEmitter with readyState), or null when there is none to wait for;
 * now(): the time; shutdownMs: the wait for the acknowledgement on
 * SIGTERM.
 */
function createPlatformAvailability({
  subscriptions,
  required = mqttTopics.REQUIRED_SUBSCRIPTIONS,
  database = null,
  now = () => new Date(),
  shutdownMs = SHUTDOWN_MS,
} = {}) {
  let client = null;
  let connected = false;
  // What this connection last published: 'online', 'offline' or null
  let announced = null;
  // When the current online period began (ISO), while announced online
  let since = null;
  let stopping = false;
  // Message ids of this module's publishes the broker has not acknowledged
  const inFlight = new Set();

  const databaseUp = () => !database || database.readyState === CONNECTED;
  function granted() {
    const states = subscriptions().state();
    return (
      Boolean(states) &&
      required.every((f) => states[f] && states[f].state === 'granted')
    );
  }
  const ready = () => connected && !stopping && granted() && databaseUp();

  function publish(status, done) {
    const message = { schema: SCHEMA, status };
    if (status === 'online') message.since = since;
    announced = status;
    latest = {
      status,
      since: status === 'online' ? since : null,
      at: now().toISOString(),
    };
    logger.log('info', '[MQTT] Service availability published: ' + status);
    try {
      client.publish(
        TOPIC,
        JSON.stringify(message),
        { qos: 1, retain: true },
        (error) => {
          if (error)
            logger.log(
              'warn',
              '[MQTT] Service availability not acknowledged: ' + status,
              { error: error.message }
            );
          if (done) done(error);
        }
      );
    } catch (e) {
      if (done) done(e);
    }
  }

  /** Publishes online or offline when what holds has changed. */
  function update() {
    if (!client || !connected || stopping) return;
    if (ready()) {
      if (announced === 'online') return;
      since = now().toISOString();
      publish('online');
    } else if (
      announced === 'online' ||
      (announced === null && !databaseUp())
    ) {
      // Once per connection while the database is down, even before
      // anything was announced on it: a broker restart clears the record,
      // and add-ins reconnecting would read nothing (online) and send state
      // the service cannot store
      publish('offline');
    }
  }

  function onMessage(topic, payload) {
    if (topic !== TOPIC || announced !== 'online' || !ready()) return;
    const status = statusOf(payload);
    if (status === 'offline' || status === 'empty') {
      logger.log(
        'info',
        '[MQTT] Service availability read as ' + status + ': publishing again'
      );
      publish('online');
    }
  }

  // Drop this module's unacknowledged publishes: MQTT.js would send them
  // again on the next connection
  function dropInFlight() {
    for (const id of inFlight) {
      try {
        if (typeof client.removeOutgoingMessage === 'function')
          client.removeOutgoingMessage(id);
      } catch (e) {
        // Already gone
      }
    }
    inFlight.clear();
  }

  /** Listen to the web app's MQTT client and the database connection. */
  function attach(mqttClient) {
    client = mqttClient;
    connected = Boolean(client.connected);
    client.on('connect', () => {
      connected = true;
      announced = null;
      update();
    });
    client.on('close', () => {
      connected = false;
      announced = null;
      dropInFlight();
    });
    client.on('packetsend', (packet) => {
      if (packet && packet.cmd === 'publish' && packet.topic === TOPIC)
        if (packet.qos > 0) inFlight.add(packet.messageId);
    });
    client.on('packetreceive', (packet) => {
      if (packet && packet.cmd === 'puback') inFlight.delete(packet.messageId);
    });
    client.on('message', onMessage);
    if (database && typeof database.on === 'function') {
      for (const event of ['connected', 'reconnected', 'disconnected'])
        database.on(event, update);
    }
  }

  /**
   * On SIGTERM: publishes offline, waits for the broker's acknowledgement
   * for at most shutdownMs, then ends the client (forced when it did not
   * come). Nothing is published after it. Resolves true.
   */
  function stopAsync() {
    stopping = true;
    if (!client) return Promise.resolve(true);
    return new Promise((resolve) => {
      let ended = false;
      const end = (force) => {
        if (ended) return;
        ended = true;
        clearTimeout(timer);
        // A client that is already closed may not call back
        const fallback = setTimeout(() => resolve(true), 500);
        if (fallback.unref) fallback.unref();
        try {
          client.end(force, {}, () => {
            clearTimeout(fallback);
            resolve(true);
          });
        } catch (e) {
          clearTimeout(fallback);
          resolve(true);
        }
      };
      const timer = setTimeout(() => {
        logger.log(
          'warn',
          '[MQTT] Service availability "offline" not acknowledged in ' +
            shutdownMs / 1000 +
            ' s: closing the connection'
        );
        end(true);
      }, shutdownMs);
      if (timer.unref) timer.unref();
      if (!connected) return end(true);
      publish('offline', (error) => end(Boolean(error)));
    });
  }

  return { attach, update, stopAsync };
}

/** The message this process last published, or null. */
const record = () => (latest ? Object.assign({}, latest) : null);

module.exports = {
  createPlatformAvailability,
  record,
  statusOf,
  WILL,
  TOPIC,
  SHUTDOWN_MS,
};
