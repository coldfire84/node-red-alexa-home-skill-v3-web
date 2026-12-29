'use strict';
///////////////////////////////////////////////////////////////////////////
// An hourly ceiling on all mail this process sends
///////////////////////////////////////////////////////////////////////////
// The outbound mail provider limits mail per rolling hour (its lowest
// limit is about 50) and does not allow bursts. Every email goes through
// services/sendemail.js, which takes a place here first: the site's own
// emails (verification, password reset, "you already have an account"),
// the address-change notices, and the paced unused-account job
// (services/mail-pace.js keeps its own pace inside this). Once the hour's
// places are taken the mailer sends nothing and reports 'limit', so a
// paced job stops its run and the account routes log it.
//
// MAIL_HOURLY_LIMIT sets the ceiling (45 by default). Bulk mail (the
// unused-account job, sent with { bulk: true }) may use all but
// MAIL_ACCOUNT_RESERVE of it (15 by default), so the site's own emails
// always have at least 15 an hour, and all 45 when the job is not
// sending. The job's default pace (30 an hour) fits in what it may use.
///////////////////////////////////////////////////////////////////////////
const HOUR_MS = 60 * 60 * 1000;
const DEFAULT_PER_HOUR = 45;
const DEFAULT_RESERVE = 15;

/** The ceiling from MAIL_HOURLY_LIMIT, or the default. */
function defaultPerHour() {
  const value = Number(process.env.MAIL_HOURLY_LIMIT);
  return Number.isInteger(value) && value > 0 ? value : DEFAULT_PER_HOUR;
}

/** The places kept for account mail, from MAIL_ACCOUNT_RESERVE. */
function defaultReserve() {
  const value = Number(process.env.MAIL_ACCOUNT_RESERVE);
  return Number.isInteger(value) && value >= 0 ? value : DEFAULT_RESERVE;
}

/**
 * A ceiling of perHour emails in any rolling hour: take(now) is true and
 * counts one when there is room, false otherwise; take(now, { bulk: true })
 * leaves the last reserve places to other mail. stats: { sent, refused }
 * since it was made.
 */
function create({ perHour = defaultPerHour(), reserve = defaultReserve() } = {}) {
  const times = [];
  const budget = {
    perHour,
    reserve,
    stats: { sent: 0, refused: 0 },
    take(now = Date.now(), { bulk = false } = {}) {
      while (times.length && times[0] <= now - HOUR_MS) times.shift();
      const room = bulk ? budget.perHour - budget.reserve : budget.perHour;
      if (times.length >= room) {
        budget.stats.refused += 1;
        return false;
      }
      times.push(now);
      budget.stats.sent += 1;
      return true;
    },
  };
  return budget;
}

let process_;
/** The one ceiling of this process. */
function shared() {
  if (!process_) process_ = create();
  return process_;
}

module.exports = {
  create,
  shared,
  defaultPerHour,
  defaultReserve,
  DEFAULT_PER_HOUR,
  DEFAULT_RESERVE,
};
