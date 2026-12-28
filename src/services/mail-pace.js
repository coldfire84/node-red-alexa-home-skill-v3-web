'use strict';
///////////////////////////////////////////////////////////////////////////
// Sending at a steady pace, for jobs that email many accounts (the
// unused-account job). The outbound mail provider limits mail per rolling
// hour and does not allow bursts, and the site's own verification and
// password reset emails share that allowance, so a job sends only within
// a window of UTC hours, one email every 3600 / perHour seconds, and at
// most perHour times the window's hours in a run (the day's budget).
//
// Waiting for a slot is a timer that the run's abort signal cancels, so
// the event loop stays free and a shutdown is prompt.
///////////////////////////////////////////////////////////////////////////
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const WINDOW = /^([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-3]):([0-5]\d)$/;
const WHOLE = /^[1-9]\d{0,5}$/;

class PaceSettingError extends Error {}

/** 'HH:MM-HH:MM' (UTC, start before end, within one day) as minutes of the day. */
function parseWindow(value) {
  const m = WINDOW.exec(String(value));
  if (!m) throw new PaceSettingError('the sending window must be HH:MM-HH:MM');
  const startMin = Number(m[1]) * 60 + Number(m[2]);
  const endMin = Number(m[3]) * 60 + Number(m[4]);
  if (startMin >= endMin)
    throw new PaceSettingError('the sending window must start before it ends');
  return { startMin, endMin };
}

/** A whole number from 1 upwards, or a PaceSettingError naming what. */
function parseWhole(value, what) {
  if (!WHOLE.test(String(value)))
    throw new PaceSettingError(what + ' must be a whole number from 1 upwards');
  return Number(value);
}

/** Emails a run may send: perHour times the window's hours. */
const dayBudget = ({ perHour, windowStart, windowEnd }) =>
  Math.floor((perHour * (windowEnd - windowStart)) / 60);

/** HH:MM for minutes of the day. */
const clockText = (minutes) =>
  String(Math.floor(minutes / 60)).padStart(2, '0') +
  ':' +
  String(minutes % 60).padStart(2, '0');

/** True when a run starting at hourUtc:00 is inside the window. */
const hourInWindow = (hourUtc, { windowStart, windowEnd }) =>
  hourUtc * 60 >= windowStart && hourUtc * 60 < windowEnd;

/** Waits ms, or less when signal is aborted. Never rejects. */
function sleepAsync(ms, signal) {
  return new Promise((resolve) => {
    if (signal && signal.aborted) return resolve();
    let timer;
    const done = () => {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', done);
      resolve();
    };
    timer = setTimeout(done, ms);
    if (signal) signal.addEventListener('abort', done, { once: true });
  });
}

/**
 * The send state of a single process (tests, and runs without a shared
 * one): { lastAt, day, used }, changed only when lastAt is as read.
 */
function memoryStore() {
  let state = {};
  const ms = (d) => (d ? new Date(d).getTime() : null);
  return {
    async readAsync() {
      return state;
    },
    async takeAsync(expectedLastAt, next) {
      if (ms(state.lastAt) !== ms(expectedLastAt)) return false;
      state = next;
      return true;
    },
    async touchAsync(at) {
      if (ms(at) > ms(state.lastAt))
        state = Object.assign({}, state, { lastAt: at });
    },
  };
}

/**
 * The pace of one run. limits: { perHour, windowStart, windowEnd (minutes
 * of the UTC day), maxEmails (at most this many in this run) }; clock: the
 * time; sleep(ms, signal): waits (tests move a fake clock instead); store:
 * where the send state lives ({ lastAt, day, used }: the last send, and
 * the emails of that UTC day), shared by every run of the job (the task's
 * document), so a restart, a take-over or a run from the script keeps the
 * gap and the day's budget. The window is the one of the day the run
 * started. A slot is taken just before each email is handed to the mail
 * server: the gap and the closing time are checked then.
 */
function createPace(
  limits,
  { clock = () => new Date(), sleep = sleepAsync, store = memoryStore() } = {}
) {
  const gap = HOUR_MS / limits.perHour;
  const dayCap = dayBudget(limits);
  const runCap = Number.isFinite(limits.maxEmails)
    ? Math.min(limits.maxEmails, dayCap)
    : dayCap;
  const day = Math.floor(clock().getTime() / DAY_MS) * DAY_MS;
  const open = day + limits.windowStart * 60 * 1000;
  const close = day + limits.windowEnd * 60 * 1000;
  let used = 0;
  const usedToday = (state) =>
    state.day && new Date(state.day).getTime() === day ? state.used || 0 : 0;

  /**
   * Waits for the next slot and takes it. Resolves true when an email may
   * be sent now; false when this run's or the day's budget is used up,
   * the window has closed (or will before the next slot), or signal was
   * aborted. Call handoffAsync just before the email goes to the server.
   */
  async function slotAsync(signal) {
    for (;;) {
      if (signal && signal.aborted) return false;
      if (used >= runCap) return false;
      const state = (await store.readAsync()) || {};
      const today = usedToday(state);
      if (today >= dayCap) return false;
      const now = clock().getTime();
      const last = state.lastAt ? new Date(state.lastAt).getTime() : null;
      const at = Math.max(now, open, last === null ? 0 : last + gap);
      if (at >= close) return false;
      if (at > now) {
        await sleep(at - now, signal);
        continue;
      }
      const taken = await store.takeAsync(state.lastAt || null, {
        lastAt: new Date(now),
        day: new Date(day),
        used: today + 1,
      });
      if (taken) {
        used += 1;
        return true;
      }
      // Another sender took it first: read again
    }
  }

  /**
   * At the hand-off to the mail server, after the slot: false when the
   * window has closed meanwhile (a slow database, a slow check). Else the
   * last send becomes now, so the next slot counts from the hand-off.
   */
  async function handoffAsync() {
    const now = clock();
    if (now.getTime() >= close) return false;
    await store.touchAsync(now);
    return true;
  }

  /** Whether an email could still go out in this run (no wait, no slot taken). */
  async function roomAsync() {
    if (used >= runCap) return false;
    const state = (await store.readAsync()) || {};
    if (usedToday(state) >= dayCap) return false;
    const last = state.lastAt ? new Date(state.lastAt).getTime() : null;
    const at = Math.max(
      clock().getTime(),
      open,
      last === null ? 0 : last + gap
    );
    return at < close;
  }

  return {
    slotAsync,
    handoffAsync,
    roomAsync,
    budget: runCap,
    get used() {
      return used;
    },
    get left() {
      return runCap - used;
    },
  };
}

module.exports = {
  parseWindow,
  parseWhole,
  dayBudget,
  clockText,
  hourInWindow,
  sleepAsync,
  createPace,
  memoryStore,
  PaceSettingError,
};
