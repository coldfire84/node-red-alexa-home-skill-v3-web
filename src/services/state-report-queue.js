'use strict';
///////////////////////////////////////////////////////////////////////////
// Alexa state reports (ChangeReport) on their way to the event gateway.
//
// - At most options.concurrency are sent at once, so a burst of state
//   changes, or a slow or throttling gateway, does not turn into as many
//   requests, retry timers and token lookups at the same time.
// - At most one waits per endpoint: the latest. A newer report for an
//   endpoint replaces the one waiting (which resolves { ok: false, outcome:
//   'superseded' }); one already being sent is not affected.
// - Throttling is shared by all events in alexa-gateway.js (throttle).
///////////////////////////////////////////////////////////////////////////
const options = {
  concurrency: 8,
};

const waiting = new Map(); // key -> { send, resolve }, oldest first
let sending = 0;

/**
 * Send the latest report for key (account and endpoint) when there is
 * room: send() is called then, and its result resolves the promise.
 */
function enqueue(key, send) {
  return new Promise((resolve) => {
    const previous = waiting.get(key);
    if (previous) previous.resolve({ ok: false, outcome: 'superseded' });
    // Map.set keeps an existing key's place in the queue
    waiting.set(key, { send, resolve });
    drain();
  });
}

function drain() {
  while (sending < options.concurrency && waiting.size > 0) {
    const [key, item] = waiting.entries().next().value;
    waiting.delete(key);
    sending += 1;
    Promise.resolve()
      .then(item.send)
      .then(item.resolve, () => item.resolve({ ok: false, outcome: 'error' }))
      .finally(() => {
        sending -= 1;
        drain();
      });
  }
}

/** For tests and logs: { sending, waiting }. */
const pending = () => ({ sending, waiting: waiting.size });

module.exports = { options, enqueue, pending };
