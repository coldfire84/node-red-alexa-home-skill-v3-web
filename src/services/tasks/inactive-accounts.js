'use strict';
const config = require('../../config/settings');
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
function limitsFrom(env = config.get()) {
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
  if (!job.NOTICE_LIVE && require('../../config/features').earlyAccessIds().length) lines.push(EARLY_ONLY);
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

/** The rules set in code, for the task page: { label, value, note }. */
function rules({ limits }) {
  const s = job.SETTINGS;
  const out = [
    { label: 'Unused after', value: s.months === 12 ? '1 year' : s.months + ' months', note: 'Set in code' },
    { label: 'Warnings', value: s.warnDays + ' days and ' + s.remindDays + ' days before deletion', note: 'Set in code' },
    { label: 'Use recorded from', value: dayText(s.trackingStart), note: 'Earlier use is not known' },
  ];
  if (limits)
    out.push(
      {
        label: 'Email sending',
        value: pace.clockText(limits.windowStart) + ' to ' + pace.clockText(limits.windowEnd) + ' UTC, up to ' + limits.perHour + ' an hour and ' + limits.maxEmails + ' a run',
        note: 'Unsent warnings go out on the next run',
      },
      { label: 'Deletions', value: 'Up to ' + limits.maxDeletions + ' a run', note: 'Set in the environment' }
    );
  return out;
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

// The flag unused-account-emails off, early-access accounts named
// (services/inactive-accounts.js)
const EARLY_ONLY =
  'Early-access accounts get no warning and no deletion before that date: a run logs how many would be due.';

// The job's settings with the run hour saved for the task, so deletion
// days are rounded up to the hour the task really runs at
function settingsFor(ctx) {
  return Number.isInteger(ctx.hourUtc)
    ? Object.freeze(
        Object.assign({}, job.SETTINGS, { runHourUtc: ctx.hourUtc })
      )
    : job.SETTINGS;
}

/**
 * What a real run would do now, changing nothing and sending nothing:
 * warning emails, reminder (final warning) emails and deletions, within
 * the run's limits. ctx: clock, limits, signal, hourUtc (as a run's).
 */
async function previewAsync(ctx) {
  const counts = await job.runAsync({
    settings: settingsFor(ctx),
    apply: false,
    asReal: true,
    clock: ctx.clock,
    limits: ctx.limits,
    signal: ctx.signal,
    newDeletions: await job.newWorkAsync(),
  });
  return {
    warnings: counts.warnings,
    reminders: counts.reminders,
    deletions: counts.deletions,
  };
}

const task = {
  name: 'inactive-accounts',
  title: 'Delete unused accounts',
  description:
    'Deletes accounts not used for 1 year, after a warning email and a reminder email.',
  hourUtc: 3,
  needs: ['mail'],
  // Read when asked: it changes on the privacy notice date
  get confirm() {
    return job.NOTICE_LIVE
      ? 'A run sends warning emails and deletes accounts.'
      : 'A run finishes deletions that have already started and sends their confirmation emails.';
  },
  reasons: ['mail limit', 'mail unavailable'],
  // Run now from the Admin page confirms these counts (services/
  // scheduled-tasks.js): emails and deletions, as a real run now would do
  confirmCounts: ['warnings', 'reminders', 'deletions'],
  preflight: (ctx) => previewAsync(ctx),
  limits: () => limitsFrom(),
  facts,
  rules,
  // Until the notice is in force: what a real run does, for the task page
  notice: () => (job.NOTICE_LIVE ? null : NOT_LIVE),
  warnings,
  async run(ctx) {
    const Mailer = require('../mail').mailerClass('inactive');
    return job.runAsync({
      settings: settingsFor(ctx),
      apply: ctx.apply,
      clock: ctx.clock,
      limits: ctx.limits,
      signal: ctx.signal,
      progress: ctx.progress,
      paceStore: ctx.paceStore,
      live: ctx.live,
      // Whether new work may start, and for whom, read once
      newDeletions: await job.newWorkAsync(),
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
  previewAsync,
  limitsFrom,
  facts,
  warnings,
  settingsFor,
  DEFAULTS,
  NOT_LIVE,
  EARLY_ONLY,
};
