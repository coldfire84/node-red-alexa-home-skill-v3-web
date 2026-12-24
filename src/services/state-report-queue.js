'use strict';
///////////////////////////////////////////////////////////////////////////
// Alexa state reports (ChangeReport) on their way to the event gateway.
//
// - At most options.concurrency are sent at once, so a burst of state
//   changes, or a slow or throttling gateway, does not turn into as many
//   requests, retry timers and token lookups at the same time.
// - One at a time per endpoint (key): a report waits while one for the same
//   endpoint is being sent, so an older one (or its resends) never arrives
//   after a newer one.
// - At most one waits per endpoint: the latest. A newer report for an
//   endpoint replaces the one waiting (which resolves { ok: false, outcome:
//   'superseded' }).
// - At most options.maxWaiting wait in all (endpoints with a report
//   waiting). When a report for another endpoint would go over it, the
//   oldest waiting report is dropped (it resolves { ok: false, outcome:
//   'dropped' }), counted in stats.dropped and logged at most once a
//   minute. A state report is the endpoint's state at one time: the next
//   change for a dropped endpoint reports its state again.
// - Throttling is shared by all events in alexa-gateway.js (throttle).
///////////////////////////////////////////////////////////////////////////
const logger = require('../loaders/logger');

const options = {
  concurrency: 8,
  maxWaiting: 2000,
};

const stats = { superseded: 0, dropped: 0 };

const waiting = new Map(); // key -> { send, resolve }, oldest first
const inFlight = new Set(); // keys being sent
let lastDropLog = 0;

/**
 * Send the latest report for key (account and endpoint) when there is
 * room: send() is called then, and its result resolves the promise.
 */
function enqueue(key, send) {
  return new Promise((resolve) => {
    const previous = waiting.get(key);
    if (previous) {
      stats.superseded += 1;
      previous.resolve({ ok: false, outcome: 'superseded' });
    } else if (waiting.size >= options.maxWaiting) {
      dropOldest();
    }
    // Map.set keeps an existing key's place in the queue
    waiting.set(key, { send, resolve });
    drain();
  });
}

function dropOldest() {
  const [key, item] = waiting.entries().next().value;
  waiting.delete(key);
  stats.dropped += 1;
  item.resolve({ ok: false, outcome: 'dropped' });
  const now = Date.now();
  if (now - lastDropLog >= 60 * 1000) {
    lastDropLog = now;
    logger.log(
      'warn',
      '[Alexa State] State reports waiting over the limit: oldest dropped',
      {
        maxWaiting: options.maxWaiting,
        dropped: stats.dropped,
      }
    );
  }
}

function drain() {
  if (inFlight.size >= options.concurrency) return;
  // The oldest waiting reports whose endpoint has none being sent
  for (const [key, item] of waiting) {
    if (inFlight.size >= options.concurrency) break;
    if (inFlight.has(key)) continue;
    waiting.delete(key);
    inFlight.add(key);
    Promise.resolve()
      .then(item.send)
      .then(item.resolve, () => item.resolve({ ok: false, outcome: 'error' }))
      .finally(() => {
        inFlight.delete(key);
        drain();
      });
  }
}

/** For tests and logs: { sending, waiting }. */
const pending = () => ({ sending: inFlight.size, waiting: waiting.size });

module.exports = { options, stats, enqueue, pending };
