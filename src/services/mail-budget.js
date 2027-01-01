'use strict';
const config = require('../config/settings');
///////////////////////////////////////////////////////////////////////////
// An hourly ceiling on all mail this process sends, in two lanes
///////////////////////////////////////////////////////////////////////////
// The outbound mail provider limits mail per rolling hour (its lowest
// limit is about 50) and does not allow bursts. Every email goes through
// the mail queue's sender (services/mail/sender.js), which takes a place
// here first. Once the hour's places are taken an account email waits in
// the queue, and a job's email is reported as 'limit', so a paced job
// stops its run.
//
// Each email is in one of two lanes:
//   account      what a person asked for: sign-up, verification, password
//                reset, "you already have an account", address changes.
//                The default.
//   operational  mail the service sends on its own: the unused-account job
//                (paced by services/mail-pace.js inside this), the
//                duplicate-install notices, and any later service mail.
//                Sent with { lane: 'operational' }.
//
// MAIL_HOURLY_LIMIT sets the total for both lanes (45 by default).
// MAIL_OPERATIONAL_PER_HOUR is the most the operational lane may use of it
// (30 by default); it must be below the total, or it is lowered to one
// below it and a warning is logged once. Account mail may use every place
// the operational lane has not used, so it always has at least the total
// less the share (15 at the defaults), and all 45 when nothing else is
// sending. The total is never exceeded. The unused-account job's default
// pace (30 an hour) fits in the operational share.
// MAIL_ACCOUNT_RESERVE (before 0.60) is no longer read; when it is set, a
// warning says so once.
///////////////////////////////////////////////////////////////////////////
const HOUR_MS = 60 * 60 * 1000;
const DEFAULT_PER_HOUR = 45;
const DEFAULT_OPERATIONAL_PER_HOUR = 30;
const LANES = ['account', 'operational'];

function whole(value) {
  const n = Number(value);
  return value !== undefined &&
    String(value).trim() !== '' &&
    Number.isInteger(n) &&
    n >= 0
    ? n
    : undefined;
}

function logWarn(message) {
  require('../loaders/logger').log('warn', '[Mail Limit] ' + message);
}

/** The operational share, below perHour; warn() when it had to be lowered. */
function clampShare(perHour, operationalPerHour, warn) {
  const most = Math.max(0, perHour - 1);
  if (operationalPerHour <= most) return operationalPerHour;
  warn(
    'MAIL_OPERATIONAL_PER_HOUR (' +
      operationalPerHour +
      ') must be below MAIL_HOURLY_LIMIT (' +
      perHour +
      '): using ' +
      most
  );
  return most;
}

/**
 * The lane settings from env: { perHour, operationalPerHour }. warn(text)
 * is called for a share that had to be lowered and for a
 * MAIL_ACCOUNT_RESERVE that is set (it is ignored).
 */
function settingsFrom(env = config.get(), warn = logWarn) {
  const total = whole(env.MAIL_HOURLY_LIMIT);
  const perHour = total > 0 ? total : DEFAULT_PER_HOUR;
  const share = whole(env.MAIL_OPERATIONAL_PER_HOUR);
  const operationalPerHour = clampShare(
    perHour,
    share === undefined ? DEFAULT_OPERATIONAL_PER_HOUR : share,
    warn
  );
  if (env.MAIL_ACCOUNT_RESERVE !== undefined)
    warn(
      'MAIL_ACCOUNT_RESERVE is ignored: account mail may use whatever ' +
        'MAIL_OPERATIONAL_PER_HOUR leaves of MAIL_HOURLY_LIMIT'
    );
  return { perHour, operationalPerHour };
}

/**
 * A ceiling of perHour emails in any rolling hour, of which the
 * operational lane may use at most operationalPerHour (lowered below
 * perHour, with one warning, when it is not). take(now, { lane }) is true
 * and counts one when the lane has room, false otherwise; lane is
 * 'account' (the default) or 'operational'. stats: { sent, refused,
 * lanes: { account: { sent, refused }, operational: { sent, refused } } }
 * since it was made.
 */
function create({
  perHour = DEFAULT_PER_HOUR,
  // Without a share, the default one, kept below a smaller total
  operationalPerHour = Math.min(
    DEFAULT_OPERATIONAL_PER_HOUR,
    Math.max(0, perHour - 1)
  ),
  warn = logWarn,
} = {}) {
  const times = { account: [], operational: [] };
  const lanes = {};
  for (const lane of LANES) lanes[lane] = { sent: 0, refused: 0 };
  const budget = {
    perHour,
    operationalPerHour: clampShare(perHour, operationalPerHour, warn),
    stats: { sent: 0, refused: 0, lanes },
    /** True when the lane has room now; counts nothing. */
    room(now = Date.now(), { lane = 'account' } = {}) {
      if (!LANES.includes(lane))
        throw new TypeError('unknown mail lane: ' + lane);
      for (const name of LANES) {
        const list = times[name];
        while (list.length && list[0] <= now - HOUR_MS) list.shift();
      }
      const used = times.account.length + times.operational.length;
      return !(
        used >= budget.perHour ||
        (lane === 'operational' &&
          times.operational.length >= budget.operationalPerHour)
      );
    },
    /** The places used in the hour to now, by lane. */
    used(now = Date.now()) {
      budget.room(now);
      return {
        account: times.account.length,
        operational: times.operational.length,
      };
    },
    /** Counts one send made at the time at, such as one made before a restart. */
    seed(at, { lane = 'account' } = {}) {
      if (!LANES.includes(lane))
        throw new TypeError('unknown mail lane: ' + lane);
      times[lane].push(at);
      times[lane].sort((a, b) => a - b);
    },
    take(now = Date.now(), { lane = 'account' } = {}) {
      const full = !budget.room(now, { lane });
      if (full) {
        budget.stats.refused += 1;
        lanes[lane].refused += 1;
        return false;
      }
      times[lane].push(now);
      budget.stats.sent += 1;
      lanes[lane].sent += 1;
      return true;
    },
  };
  return budget;
}

let process_;
/** The one ceiling of this process, from env (any warning logged once). */
function shared() {
  if (!process_) {
    const settings = settingsFrom(config.get());
    // Already checked, so create() has nothing to warn about again
    process_ = create(Object.assign({ warn: () => {} }, settings));
  }
  return process_;
}

/** The ceiling from MAIL_HOURLY_LIMIT, or the default. */
function defaultPerHour() {
  return settingsFrom(config.get(), () => {}).perHour;
}

/** The operational share from MAIL_OPERATIONAL_PER_HOUR, or the default. */
function defaultOperationalPerHour() {
  return settingsFrom(config.get(), () => {}).operationalPerHour;
}

module.exports = {
  create,
  shared,
  settingsFrom,
  defaultPerHour,
  defaultOperationalPerHour,
  LANES,
  DEFAULT_PER_HOUR,
  DEFAULT_OPERATIONAL_PER_HOUR,
};
