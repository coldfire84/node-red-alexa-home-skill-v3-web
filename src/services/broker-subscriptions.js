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
// work until the next connect). The admin statistics page shows the states
// and its connected clients figure uses the presence grant. No retries: the
// next connect subscribes again.
///////////////////////////////////////////////////////////////////////////
const logger = require('../loaders/logger');

/** subscriptions: the topic filters; qosOf(filter): the QoS to ask for. */
function createSubscriptions(subscriptions, qosOf = () => 0) {
  // filter -> { state, qos }; null before the first connect
  let states = null;
  let attempt = 0;

  function subscribe(client) {
    attempt += 1;
    const current = attempt;
    states = {};
    for (const filter of subscriptions) {
      states[filter] = { state: 'pending', qos: null };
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
  }

  function disconnected() {
    attempt += 1;
    if (!states) return;
    for (const filter of Object.keys(states)) {
      states[filter] = { state: 'disconnected', qos: null };
    }
  }

  /** filter -> { state, qos }, or null before the first connect. */
  const state = () =>
    states
      ? Object.fromEntries(
          Object.entries(states).map(([f, s]) => [f, Object.assign({}, s)])
        )
      : null;

  return { subscribe, disconnected, state };
}

module.exports = { createSubscriptions };
