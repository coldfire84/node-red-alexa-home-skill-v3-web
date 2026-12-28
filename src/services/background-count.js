'use strict';
///////////////////////////////////////////////////////////////////////////
// A count that is slow to work out (the Statistics page, the Unused
// accounts report), kept ready so its page opens at once.
//
// Started (the live app, services start in app.js): counted every
// intervalMs, the first time firstDelayMs after start. One count runs at a
// time: the timer waits for the count before it, and a request joins the
// count in progress. A failed count is logged and the last result is kept.
// The page gets the last result at once. A refresh starts a count in the
// background and waits for it at most waitMs. Before the first result
// exists, a request counts and waits, as when not started.
//
// Not started (preview mode, tests): counted when asked, and the result is
// kept for cacheMs.
//
// Stopped (shutdown): no count starts again. A request gets the last
// result, or unavailable when there is none, so nothing reads the database
// after the shutdown hook has waited for the count in progress.
///////////////////////////////////////////////////////////////////////////
const INTERVAL_MS = 10 * 60 * 1000;
const FIRST_DELAY_MS = 60 * 1000;
const WAIT_MS = 3000;

/**
 * countAsync: works out the value. clock(): a Date. cacheMs: a number, or a
 * function giving one. log: the app logger (loaders/logger.js).
 */
function createBackgroundCount({
  name,
  countAsync,
  clock = () => new Date(),
  cacheMs = INTERVAL_MS,
  intervalMs = INTERVAL_MS,
  firstDelayMs = FIRST_DELAY_MS,
  waitMs = WAIT_MS,
  log = () => require('../loaders/logger'),
}) {
  let last = null; // { time, value }
  let inflight = null;
  let timer = null;
  let started = false;
  let stopped = false;
  const maxAge = () => (typeof cacheMs === 'function' ? cacheMs() : cacheMs);

  /** The count in progress, or a new one. Rejects when it fails (logged). */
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
            log().log(
              'warn',
              '[' + name + '] Count failed, the last result is kept',
              {
                error: e && e.message,
              }
            );
            throw e;
          }
        )
        .finally(() => {
          inflight = null;
        });
    }
    return inflight;
  }

  function schedule(ms) {
    timer = setTimeout(tick, ms);
    if (timer.unref) timer.unref();
  }
  function tick() {
    timer = null;
    if (stopped) return;
    countNow()
      .catch(() => {})
      .finally(() => {
        if (started) schedule(intervalMs);
      });
  }

  /** Counts on the timer from now on. */
  function start() {
    if (started) return;
    started = true;
    stopped = false;
    schedule(firstDelayMs);
  }

  /**
   * Stops the timer and waits for a count in progress. No count starts
   * after this, also for a request.
   */
  async function stopAsync() {
    started = false;
    stopped = true;
    if (timer) clearTimeout(timer);
    timer = null;
    if (inflight) await inflight.catch(() => {});
  }

  /**
   * { value, fresh, counting }: fresh when counted for this request,
   * counting when a count is still in progress (started only). Stopped and
   * nothing counted: { value: null, unavailable: true }.
   */
  async function getAsync({ refresh = false } = {}) {
    if (stopped) {
      if (last) return { value: last.value, fresh: false, counting: false };
      return { value: null, fresh: false, counting: false, unavailable: true };
    }
    if (started && last) {
      let fresh = false;
      if (refresh) {
        const count = countNow();
        let wait;
        fresh = await Promise.race([
          count.then(
            () => true,
            () => false
          ),
          new Promise((resolve) => {
            wait = setTimeout(resolve, waitMs, false);
          }),
        ]);
        clearTimeout(wait);
      }
      return { value: last.value, fresh, counting: Boolean(inflight) };
    }
    if (
      !refresh &&
      last &&
      (started || clock().getTime() - last.time < maxAge())
    ) {
      return { value: last.value, fresh: false, counting: false };
    }
    const value = await countNow();
    return { value, fresh: true, counting: false };
  }

  function clear() {
    last = null;
  }

  return {
    getAsync,
    start,
    stopAsync,
    clear,
    started: () => started,
  };
}

module.exports = {
  createBackgroundCount,
  INTERVAL_MS,
  FIRST_DELAY_MS,
  WAIT_MS,
};
