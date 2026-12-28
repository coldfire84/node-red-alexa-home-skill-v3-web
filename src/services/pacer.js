'use strict';
///////////////////////////////////////////////////////////////////////////
// Long passes over many items (the Statistics and Unused accounts counts)
// let the app answer other requests: the pass calls due() once per item,
// and awaits pause() when it is true. pause() gives the event loop a turn
// (setImmediate). When signal is aborted (the app is stopping), pause()
// throws, so the pass stops at its next pause.
//
// The sizes in STEPS keep each stretch of work between pauses short. They
// come from a local run on made-up data (15,000 accounts, 50,000 devices,
// test/bench/count-pauses.js): a device costs about 10 microseconds, a
// grouped row or an account about 4, so a stretch is about 1 ms there.
// The longest pauses left in that run (3 to 5 ms) were garbage
// collection. A server several times slower stays under about 20 ms.
///////////////////////////////////////////////////////////////////////////
const { setImmediate: nextTurn } = require('node:timers/promises');

// Items between pauses, by pass
const STEPS = {
  // Devices read from the cursor, with the rules run on each
  devices: 100,
  // Accounts in the device counts' per-account pass
  deviceAccounts: 200,
  // Rows of a grouping, added to a Set or Map
  rows: 200,
  // Accounts read in the Unused accounts count
  accounts: 200,
};
// Documents a cursor reads at a time: each batch is decoded in one go
const BATCH_SIZE = 200;

class CountStopped extends Error {
  constructor(reason) {
    super('count stopped');
    this.name = 'CountStopped';
    this.reason = reason;
  }
}

function stopIfAborted(signal) {
  if (signal && signal.aborted) throw new CountStopped(signal.reason);
}

/** A pacer: due() once per item, then await pause() when it is true. */
function createPacer({ signal, every = STEPS.rows } = {}) {
  let n = 0;
  return {
    due() {
      n += 1;
      return n % every === 0;
    },
    async pause() {
      stopIfAborted(signal);
      await nextTurn();
      stopIfAborted(signal);
    },
  };
}

/** Each item of an async iterable (a cursor), with a pause every few. */
async function forEachAsync(iterable, fn, pacer) {
  for await (const item of iterable) {
    fn(item);
    if (pacer.due()) await pacer.pause();
  }
}

module.exports = {
  createPacer,
  forEachAsync,
  stopIfAborted,
  CountStopped,
  STEPS,
  BATCH_SIZE,
};
