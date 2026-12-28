'use strict';
///////////////////////////////////////////////////////////////////////////
// The unused-account job (services/inactive-accounts.js) as a scheduled
// task: daily at 03:00 UTC by default, off until an admin switches it on,
// and real runs refused until the emails and the privacy notice state the
// one-year period (NOTICE_LIVE).
// Its caps come from the environment at each run, because they depend on
// the mail provider's limits:
//   INACTIVE_SEND_WINDOW    the UTC hours it sends in (03:00-07:00)
//   INACTIVE_SEND_PER_HOUR  emails an hour, evenly spaced (40)
//   INACTIVE_MAX_DELETIONS  deletions a run (50)
// A value that does not parse refuses the run (bad limit), rather than
// falling back to a value nobody chose. The pace must sit well below the
// provider's hourly allowance, so the site's own verification and password
// reset emails have room.
///////////////////////////////////////////////////////////////////////////
const job = require('../inactive-accounts');
const pace = require('../mail-pace');
const { LimitError } = require('../scheduled-tasks');
const { dayText } = require('../notifications');

const DEFAULTS = {
  INACTIVE_SEND_WINDOW: '03:00-07:00',
  INACTIVE_SEND_PER_HOUR: '40',
  INACTIVE_MAX_DELETIONS: '50',
};

/** The caps for a run, from env; a LimitError when one does not parse. */
function limitsFrom(env = process.env) {
  const value = (name) =>
    env[name] === undefined ? DEFAULTS[name] : String(env[name]).trim();
  try {
    const window = pace.parseWindow(value('INACTIVE_SEND_WINDOW'));
    const limits = {
      windowStart: window.startMin,
      windowEnd: window.endMin,
      perHour: pace.parseWhole(
        value('INACTIVE_SEND_PER_HOUR'),
        'INACTIVE_SEND_PER_HOUR'
      ),
      maxDeletions: pace.parseWhole(
        value('INACTIVE_MAX_DELETIONS'),
        'INACTIVE_MAX_DELETIONS'
      ),
    };
    limits.maxEmails = pace.dayBudget(limits);
    return limits;
  } catch (e) {
    throw new LimitError(
      e instanceof pace.PaceSettingError
        ? e.message.replace(/^the sending window/, 'INACTIVE_SEND_WINDOW')
        : 'a limit is not valid'
    );
  }
}

/** Read-only lines for the page, from the job's own values. */
function facts({ limits }) {
  const s = job.SETTINGS;
  const lines = [
    'Deletes accounts not used for ' +
      (s.months === 12 ? '1 year' : s.months + ' months') +
      '. Warning ' +
      s.warnDays +
      ' days before, reminder ' +
      s.remindDays +
      ' days before.',
    'Tracking started ' + dayText(s.trackingStart) + '.',
  ];
  if (limits)
    lines.push(
      'Emails sent ' +
        pace.clockText(limits.windowStart) +
        ' to ' +
        pace.clockText(limits.windowEnd) +
        ' UTC at ' +
        limits.perHour +
        ' an hour (INACTIVE_SEND_WINDOW, INACTIVE_SEND_PER_HOUR), at most ' +
        limits.maxEmails +
        ' a run; at most ' +
        limits.maxDeletions +
        ' deletions a run (INACTIVE_MAX_DELETIONS).'
    );
  return lines;
}

/** Warnings for the page: a run time outside the sending window sends nothing. */
function warnings({ limits, hourUtc }) {
  if (!limits || pace.hourInWindow(hourUtc, limits)) return [];
  return [
    'The run time is outside the sending window (' +
      pace.clockText(limits.windowStart) +
      ' to ' +
      pace.clockText(limits.windowEnd) +
      ' UTC): a run at this hour sends nothing.',
  ];
}

// Real runs wait for the emails and the privacy notice to state the
// one-year period (NOTICE_LIVE in services/inactive-accounts.js)
const NOT_LIVE =
  'Real runs are off until the privacy notice and the emails state the one-year period; dry runs work.';

const task = {
  name: 'inactive-accounts',
  title: 'Delete unused accounts',
  description: 'Warns, reminds, then deletes accounts not used for a year.',
  hourUtc: 3,
  needs: ['mail'],
  confirm: 'It sends emails and deletes accounts.',
  // Why a real run is not allowed now, or null
  applyBlocked: () => (job.NOTICE_LIVE ? null : NOT_LIVE),
  reasons: ['mail limit', 'mail unavailable'],
  limits: () => limitsFrom(),
  facts,
  warnings,
  async run(ctx) {
    const Mailer = require('../sendemail');
    return job.runAsync({
      apply: ctx.apply,
      clock: ctx.clock,
      limits: ctx.limits,
      signal: ctx.signal,
      progress: ctx.progress,
      paceStore: ctx.paceStore,
      live: ctx.live,
      mailer: ctx.apply ? new Mailer() : undefined,
    });
  },
  async forecast(ctx) {
    return job.forecastAsync({ clock: ctx.clock, limits: ctx.limits });
  },
};

module.exports = { task, limitsFrom, facts, warnings, DEFAULTS, NOT_LIVE };
