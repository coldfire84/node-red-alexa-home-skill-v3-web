'use strict';
///////////////////////////////////////////////////////////////////////////
// The web app's subscriptions, and whether the broker granted them
///////////////////////////////////////////////////////////////////////////
// subscribe(client) is called on every connect (loaders/mqtt.js). Each
// subscription's state is then "pending" until the broker answers (SUBACK),
// and "granted", "refused" (a return code of 128: the broker's ACL said no)
// or "failed" after it; "disconnected" once the connection closes, as a
// grant does not outlive its connection. An answer for an earlier
// connection is ignored. Each answer is logged (an error when the broker
// did not grant it: without state/# or response/# commands and state do not
// work). The admin statistics page shows the states and its connected
// clients figure uses the availability grant.
//
// gated: nothing is subscribed until allow() is called (app.js calls it
// once the pattern ACLs are set up); a connect before then subscribes at
// allow(). A subscription that is refused or fails is tried again on the
// same connection after retry.firstMs, doubling up to retry.maxMs (5
// seconds to 5 minutes), until it is granted or the connection closes; a
// new connection starts again from the first delay.
//
// onChange() is called after every change of state (an answer, the
// connection closing), so services/platform-availability.js can tell when
// every required subscription is granted on the current connection.
///////////////////////////////////////////////////////////////////////////
const logger = require('../loaders/logger');

const RETRY = { firstMs: 5000, maxMs: 5 * 60 * 1000 };

/** subscriptions: the topic filters; qosOf(filter): the QoS to ask for. */
function createSubscriptions(
  subscriptions,
  qosOf = () => 0,
  { gated = false, retry = RETRY, onChange = () => {} } = {}
) {
  // filter -> { state, qos }; null before the first connect
  let states = null;
  let attempt = 0;
  let allowed = !gated;
  // A connect that came before allow()
  let waiting = null;
  const timers = new Set();

  function changed() {
    try {
      onChange();
    } catch (e) {
      logger.log('error', '[MQTT] Subscription change handler failed', {
        error: e.message,
      });
    }
  }

  function clearRetries() {
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
  }

  function subscribeOne(client, filter, current, delay) {
    const settle = (state, qos = null) => {
      if (current !== attempt) return;
      states[filter] = { state, qos };
      logger.log(
        state === 'granted' ? 'info' : 'error',
        '[MQTT] Subscription to ' +
          filter +
          ': ' +
          state +
          (state === 'granted' ? ' at QoS ' + qos : '')
      );
      if (state !== 'granted') retryLater(client, filter, current, delay);
      changed();
    };
    try {
      client.subscribe(filter, { qos: qosOf(filter) }, (error, granted) => {
        const grant = Array.isArray(granted)
          ? granted.find((g) => g && g.topic === filter)
          : undefined;
        if (error || !grant) settle('failed');
        else if ([0, 1, 2].includes(grant.qos)) settle('granted', grant.qos);
        else settle('refused');
      });
    } catch (e) {
      settle('failed');
    }
  }

  function retryLater(client, filter, current, delay) {
    const timer = setTimeout(() => {
      timers.delete(timer);
      if (current !== attempt) return;
      states[filter] = { state: 'pending', qos: null };
      subscribeOne(client, filter, current, Math.min(delay * 2, retry.maxMs));
    }, delay);
    if (timer.unref) timer.unref();
    timers.add(timer);
  }

  function subscribe(client) {
    attempt += 1;
    clearRetries();
    const current = attempt;
    states = {};
    for (const filter of subscriptions)
      states[filter] = { state: 'pending', qos: null };
    if (!allowed) {
      waiting = client;
      return;
    }
    for (const filter of subscriptions)
      subscribeOne(client, filter, current, retry.firstMs);
  }

  /** Subscribing may start (gated): the pattern ACLs are set up. */
  function allow() {
    if (allowed) return;
    allowed = true;
    const client = waiting;
    waiting = null;
    if (client) subscribe(client);
  }

  function disconnected() {
    attempt += 1;
    waiting = null;
    clearRetries();
    if (!states) return;
    for (const filter of Object.keys(states)) {
      states[filter] = { state: 'disconnected', qos: null };
    }
    changed();
  }

  /** filter -> { state, qos }, or null before the first connect. */
  const state = () =>
    states
      ? Object.fromEntries(
          Object.entries(states).map(([f, s]) => [f, Object.assign({}, s)])
        )
      : null;

  return { subscribe, allow, disconnected, state };
}

module.exports = { createSubscriptions, RETRY };
