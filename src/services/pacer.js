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
//
// A pause only helps while the data keeps coming. A count's database
// reads go through createReads: each read stops waiting when the signal
// is aborted, and an open cursor is closed. The server gives a read at
// most MAX_TIME_MS (maxTimeMS), so none runs on for long, and settledAsync
// waits a short while for the reads still going before the count ends,
// so shutdown can close the database connection within its budget.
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
// The server time one read of a count may take (maxTimeMS); a whole count
// takes seconds, so this only ends a read that is stuck
const MAX_TIME_MS = 2 * 60 * 1000;
// After a stop: how long a count waits for its reads still going
const SETTLE_MS = 1000;
const noop = () => {};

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

/**
 * The database reads of one count. read(query): its result, or a
 * CountStopped rejection as soon as signal is aborted. each(cursor): its
 * documents, read the same way; the cursor is closed when the loop ends.
 * settledAsync(ms): waits up to ms for the reads still going; true when
 * none is left.
 */
function createReads({ signal } = {}) {
  const pending = new Set();
  // Kept until it settles; its outcome is left to the caller
  function track(work) {
    const run = Promise.resolve(work);
    const done = run.then(noop, noop);
    pending.add(done);
    done.then(() => pending.delete(done));
    return run;
  }
  // work: a promise, or a function that starts the read (so nothing starts
  // once the count is stopped)
  function read(work) {
    if (signal && signal.aborted && typeof work !== 'function') {
      // Started already: keep it tracked and its failure handled
      track(work).catch(noop);
    }
    stopIfAborted(signal);
    const run = track(typeof work === 'function' ? work() : work);
    if (!signal) return run;
    return new Promise((resolve, reject) => {
      const stop = () => reject(new CountStopped(signal.reason));
      signal.addEventListener('abort', stop, { once: true });
      const end = () => signal.removeEventListener('abort', stop);
      run.then(
        (value) => {
          end();
          resolve(value);
        },
        (e) => {
          end();
          reject(e);
        }
      );
    });
  }
  async function* each(cursor) {
    const it = cursor[Symbol.asyncIterator]();
    try {
      for (;;) {
        const { value, done } = await read(() => it.next());
        if (done) return;
        yield value;
      }
    } finally {
      const close =
        typeof cursor.close === 'function'
          ? () => cursor.close()
          : () => it.return && it.return();
      const closing = track(Promise.resolve().then(close)).catch(noop);
      // After a stop the close is not waited for here (settledAsync is)
      if (!(signal && signal.aborted)) await closing;
    }
  }
  async function settledAsync(ms = SETTLE_MS) {
    if (pending.size === 0) return true;
    let timer;
    const late = await Promise.race([
      Promise.all([...pending]).then(() => false),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(true), ms);
        if (timer.unref) timer.unref();
      }),
    ]);
    clearTimeout(timer);
    return !late;
  }
  return { read, each, settledAsync, pending: () => pending.size };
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
  createReads,
  stopIfAborted,
  CountStopped,
  STEPS,
  BATCH_SIZE,
  MAX_TIME_MS,
  SETTLE_MS,
};
