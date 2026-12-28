'use strict';
///////////////////////////////////////////////////////////////////////////
// The counts behind Statistics and Unused accounts, which read whole
// collections and take a while.
//
// The live app: the scheduled tasks Count statistics and Count unused
// accounts (services/tasks/counts.js) count them and keep the last result
// here, one document per count in MongoDB (models/count-result.js), so a
// restart keeps the figures. The pages show the stored result. A result
// never replaces a newer one, so an older run that ends late changes
// nothing.
//
// Preview mode writes nothing and runs no tasks: createOnRequestCount
// counts when the page is opened, one count at a time (a request joins
// the count in progress), and keeps the result in memory for cacheMs.
// Once stopped (shutdown) it starts no count: a request gets the last
// result, or unavailable when there is none, so nothing reads the
// database after the shutdown hook has waited for the count in progress.
///////////////////////////////////////////////////////////////////////////
const CACHE_MS = 10 * 60 * 1000;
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
 * A count worked out when asked (preview mode, tests). countAsync: works
 * out the value. clock(): a Date. cacheMs: a number, or a function giving
 * one. log: the app logger (loaders/logger.js).
 */
function createOnRequestCount({
  name,
  countAsync,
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
      inflight = Promise.resolve()
        .then(countAsync)
        .then(
          (value) => {
            last = { time, value };
            return value;
          },
          (e) => {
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
    if (stopped) {
      if (last) return { value: last.value, fresh: false };
      return { value: null, fresh: false, unavailable: true };
    }
    if (!refresh && last && clock().getTime() - last.time < maxAge())
      return { value: last.value, fresh: false };
    return { value: await countNow(), fresh: true };
  }

  /** Waits for a count in progress. No count starts after this. */
  async function stopAsync() {
    stopped = true;
    if (inflight) await inflight.catch(() => {});
  }

  return {
    getAsync,
    stopAsync,
    clear: () => {
      last = null;
    },
  };
}

module.exports = { createCountStore, createOnRequestCount, CACHE_MS };
