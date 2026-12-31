'use strict';
///////////////////////////////////////////////////////////////////////////
// The counts behind Statistics and Unused accounts, which read whole
// collections and take a while.
//
// The live app: the scheduled tasks Refresh analytics and Find unused
// accounts (services/tasks/counts.js) count them and keep the last result
// here, one document per count in MongoDB (models/count-result.js), so a
// restart keeps the figures. The pages show the stored result. A result
// never replaces a newer one, so an older run that ends late changes
// nothing.
//
// Preview mode writes nothing and runs no tasks: createOnRequestCount
// counts when the page is opened (a request joins the count in progress),
// and keeps the result in memory for cacheMs. The two pages' counts share
// one gate (previewGate), so only one of them reads the database at a
// time; the other waits its turn. Once stopped (shutdown) the gate aborts
// the count in progress (its reads stop waiting, pacer.js) and starts no
// other, the queued ones included: a request gets the last result, or
// unavailable when there is none, so nothing reads the database after
// the shutdown hook has waited for the count in progress.
///////////////////////////////////////////////////////////////////////////
const { CountStopped } = require('./pacer');

const CACHE_MS = 10 * 60 * 1000;
const STOPPED = 'app stopped';
const noop = () => {};
const isDuplicate = (e) => e && e.code === 11000;

/** The stored result of the count named id. */
function createCountStore({
  id,
  model = () => require('../models/count-result'),
}) {
  return {
    /**
     * Keeps value, counted at at, unless a result counted at that time or
     * later is stored. Resolves true when stored.
     */
    async saveAsync({ at, value, runId }) {
      const { collection } = model();
      try {
        await collection.replaceOne(
          { _id: id, at: { $lt: at } },
          { at, runId: runId || null, value },
          { upsert: true, ignoreUndefined: true }
        );
        return true;
      } catch (e) {
        // A newer result is stored: the filter missed, the insert clashed
        if (isDuplicate(e)) return false;
        throw e;
      }
    },
    /** { at, value }, or null when nothing is stored. */
    async readAsync() {
      const doc = await model().collection.findOne({ _id: id });
      return doc && doc.value ? { at: doc.at, value: doc.value } : null;
    },
    /** For tests. */
    async clearAsync() {
      await model().collection.deleteOne({ _id: id });
    },
  };
}

/**
 * One count at a time: runAsync(fn) runs fn(signal) after the counts
 * before it. stopAsync aborts the signal, refuses the counts still
 * waiting and later ones (CountStopped), and waits for the one running.
 */
function createCountGate() {
  const controller = new AbortController();
  let tail = Promise.resolve();
  let stopped = false;
  function runAsync(fn) {
    if (stopped) return Promise.reject(new CountStopped(STOPPED));
    const turn = tail.then(() => {
      if (stopped) throw new CountStopped(STOPPED);
      return fn(controller.signal);
    });
    tail = turn.then(noop, noop);
    return turn;
  }
  async function stopAsync() {
    stopped = true;
    controller.abort(STOPPED);
    await tail;
  }
  return { runAsync, stopAsync, stopped: () => stopped };
}

// The gate of the Statistics and Unused accounts pages in preview mode
const previewGate = createCountGate();

/**
 * A count worked out when asked (preview mode, tests). countAsync({
 * signal }): works out the value, and stops when signal is aborted.
 * clock(): a Date. cacheMs: a number, or a function giving one. log: the
 * app logger (loaders/logger.js). gate: shared with other counts so only
 * one runs at a time (createCountGate; its own by default).
 */
function createOnRequestCount({
  name,
  countAsync,
  gate = createCountGate(),
  clock = () => new Date(),
  cacheMs = CACHE_MS,
  log = () => require('../loaders/logger'),
}) {
  let last = null; // { time, value }
  let inflight = null;
  let stopped = false;
  const maxAge = () => (typeof cacheMs === 'function' ? cacheMs() : cacheMs);

  function countNow() {
    if (!inflight) {
      const time = clock().getTime();
      inflight = gate
        .runAsync((signal) => countAsync({ signal }))
        .then(
          (value) => {
            last = { time, value };
            return value;
          },
          (e) => {
            if (!(e instanceof CountStopped))
              log().log('warn', '[' + name + '] Count failed', {
                error: e && e.message,
              });
            throw e;
          }
        )
        .finally(() => {
          inflight = null;
        });
    }
    return inflight;
  }

  /**
   * { value, fresh }: fresh when counted for this request. Stopped with
   * nothing counted: { value: null, fresh: false, unavailable: true }.
   */
  async function getAsync({ refresh = false } = {}) {
    const kept = () =>
      last
        ? { value: last.value, fresh: false }
        : { value: null, fresh: false, unavailable: true };
    if (stopped || gate.stopped()) return kept();
    if (!refresh && last && clock().getTime() - last.time < maxAge())
      return { value: last.value, fresh: false };
    try {
      return { value: await countNow(), fresh: true };
    } catch (e) {
      // Stopped while counting or waiting its turn
      if (e instanceof CountStopped) return kept();
      throw e;
    }
  }

  /**
   * Stops the gate (the count running there stops, the waiting ones do
   * not start) and waits for this count. No count starts after this.
   */
  async function stopAsync() {
    stopped = true;
    await gate.stopAsync();
    if (inflight) await inflight.catch(noop);
  }

  return {
    getAsync,
    stopAsync,
    clear: () => {
      last = null;
    },
  };
}

module.exports = {
  createCountStore,
  createCountGate,
  createOnRequestCount,
  previewGate,
  CACHE_MS,
};
