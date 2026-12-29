'use strict';
///////////////////////////////////////////////////////////////////////////
// The unused-account job (services/inactive-accounts.js) as a scheduled
// task: daily at 03:00 UTC by default, off until an admin switches it on.
// Until the privacy notice that states the one-year period takes effect
// (NOTICE_LIVE), a real run only finishes deletions already started.
// Its caps come from the environment at each run, because they depend on
// the mail provider's limits:
//   INACTIVE_SEND_WINDOW    the UTC hours it sends in (03:00-07:00)
//   INACTIVE_SEND_PER_HOUR  emails an hour, evenly spaced (30; at most
//                           MAIL_OPERATIONAL_PER_HOUR, the operational
//                           lane's share of the hourly mail ceiling)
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
  INACTIVE_SEND_PER_HOUR: '30',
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
  const lines = job.NOTICE_LIVE ? [] : [NOT_LIVE];
  lines.push(
    'Sends the warning email ' +
      s.warnDays +
      ' days before deletion and the reminder email ' +
      s.remindDays +
      ' days before.',
    'Account use is recorded from ' + dayText(s.trackingStart) + '.'
  );
  if (limits)
    lines.push(
      'Sends email between ' +
        pace.clockText(limits.windowStart) +
        ' and ' +
        pace.clockText(limits.windowEnd) +
        ' UTC, up to ' +
        limits.perHour +
        ' an hour and ' +
        limits.maxEmails +
        ' a run.',
      'Deletes up to ' + limits.maxDeletions + ' accounts a run.',
      'The operations guide lists the settings.'
    );
  return lines;
}

/** Warnings for the page: a run time outside the sending window sends nothing. */
function warnings({ limits, hourUtc }) {
  if (!limits || pace.hourInWindow(hourUtc, limits)) return [];
  return [
    'The run time is outside the sending window of ' +
      pace.clockText(limits.windowStart) +
      ' to ' +
      pace.clockText(limits.windowEnd) +
      ' UTC. A run at this hour sends no email.',
  ];
}

// Until the privacy notice that states the one-year period takes effect
// (NOTICE_LIVE in services/inactive-accounts.js), a real run only finishes
// deletions already started, such as those their owners asked for: no
// warnings and no new deletions of unused accounts
const NOT_LIVE =
  'Until the privacy notice about deleting unused accounts after 1 year takes effect, a run only finishes deletions that have already started, including accounts whose owners asked for deletion. Warning emails and new deletions of unused accounts start with a later release, on or after that date.';

// The job's settings with the run hour saved for the task, so deletion
// days are rounded up to the hour the task really runs at
function settingsFor(ctx) {
  return Number.isInteger(ctx.hourUtc)
    ? Object.freeze(
        Object.assign({}, job.SETTINGS, { runHourUtc: ctx.hourUtc })
      )
    : job.SETTINGS;
}

const task = {
  name: 'inactive-accounts',
  title: 'Delete unused accounts',
  description:
    'Deletes accounts not used for 1 year, after a warning email and a reminder email.',
  hourUtc: 3,
  needs: ['mail'],
  confirm: job.NOTICE_LIVE
    ? 'A run sends warning emails and deletes accounts.'
    : 'A run finishes deletions that have already started and sends their confirmation emails.',
  reasons: ['mail limit', 'mail unavailable'],
  limits: () => limitsFrom(),
  facts,
  warnings,
  async run(ctx) {
    const Mailer = require('../sendemail');
    return job.runAsync({
      settings: settingsFor(ctx),
      apply: ctx.apply,
      clock: ctx.clock,
      limits: ctx.limits,
      signal: ctx.signal,
      progress: ctx.progress,
      paceStore: ctx.paceStore,
      live: ctx.live,
      newDeletions: job.NOTICE_LIVE,
      mailer: ctx.apply ? new Mailer() : undefined,
    });
  },
  async forecast(ctx) {
    return job.forecastAsync({
      clock: ctx.clock,
      limits: ctx.limits,
      signal: ctx.signal,
      settings: settingsFor(ctx),
    });
  },
};

module.exports = {
  task,
  limitsFrom,
  facts,
  warnings,
  settingsFor,
  DEFAULTS,
  NOT_LIVE,
};
