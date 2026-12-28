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
 * The pace of one run. limits: { perHour, windowStart, windowEnd (minutes
 * of the UTC day), maxEmails (at most this many; the day's budget when
 * lower) }; clock: the time; sleep(ms, signal): waits (tests move a fake
 * clock instead). The window is the one of the day the run started.
 */
function createPace(
  limits,
  { clock = () => new Date(), sleep = sleepAsync } = {}
) {
  const gap = HOUR_MS / limits.perHour;
  const budget = Math.min(
    dayBudget(limits),
    Number.isFinite(limits.maxEmails) ? limits.maxEmails : Infinity
  );
  const day = Math.floor(clock().getTime() / DAY_MS) * DAY_MS;
  const open = day + limits.windowStart * 60 * 1000;
  const close = day + limits.windowEnd * 60 * 1000;
  let last = null;
  let used = 0;

  /**
   * Waits for the next slot. Resolves true when an email may be sent now;
   * false when the budget is used up, the window has closed (or will
   * before the next slot), or signal was aborted.
   */
  async function slotAsync(signal) {
    if (used >= budget || (signal && signal.aborted)) return false;
    const now = clock().getTime();
    const at = Math.max(now, open, last === null ? 0 : last + gap);
    if (at >= close) return false;
    if (at > now) {
      await sleep(at - now, signal);
      if (signal && signal.aborted) return false;
    }
    last = Math.max(at, clock().getTime());
    used += 1;
    return true;
  }

  /** A slot taken but not used for an email: back to the budget. */
  function giveBack() {
    if (used > 0) used -= 1;
  }

  return {
    slotAsync,
    giveBack,
    budget,
    get used() {
      return used;
    },
    get left() {
      return budget - used;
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
  PaceSettingError,
};
