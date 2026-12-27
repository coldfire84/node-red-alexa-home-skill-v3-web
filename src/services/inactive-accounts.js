'use strict';
///////////////////////////////////////////////////////////////////////////
// Unused accounts: an account not used for two years is deleted, after
// email warnings (docs/operations/inactive-accounts.md). Run daily by
// scripts/inactive-accounts.js; a dry run unless apply is set.
//
// Last use: the latest of account.lastSeen (services/last-seen.js),
// tracking start (lastSeen was added in 0.55, deployed 2026-12-24) and the
// day the account was created, whichever is latest. Nothing older is
// inferred, so no account is deleted before tracking start plus two years.
//
// Timeline, for an account whose last use was day D:
//   D + 24 months - 30 days   first warning; inactivity.deleteOn is set to
//                             D + 24 months, or 30 days after the warning
//                             if that is later (a job that did not run
//                             for a while never shortens the notice)
//   deleteOn - 7 days         reminder
//   deleteOn                  deleted (only with a warning sent at least
//                             30 days earlier), then a short confirmation
// Any use after the warning (a lastSeen day on or after the warning's day)
// clears the warning: nothing is needed on the request paths.
//
// Never: superuser accounts; accounts without an email address (they
// cannot be warned, so they are counted and kept).
//
// Deletion is the same as a person deleting their own account
// (services/account-deletion.js). Output and logs are counts only.
///////////////////////////////////////////////////////////////////////////
const Account = require('../models/account');
const logger = require('../loaders/logger');
const i18n = require('./i18n');
const lastSeen = require('./last-seen');
const preview = require('./preview');
const templates = require('./email-templates');
const { deleteAccountAsync } = require('./account-deletion');

const DAY = 24 * 60 * 60 * 1000;

const options = {
  // The day lastSeen tracking started (UTC); INACTIVE_TRACKING_START
  // (YYYY-MM-DD) changes it
  trackingStart: new Date(
    (process.env.INACTIVE_TRACKING_START || '2026-12-24') + 'T00:00:00Z'
  ),
  months: 24,
  warnDays: 30,
  remindDays: 7,
};

const time = (d) => new Date(d).getTime();
const validDate = (d) => d !== undefined && d !== null && !isNaN(time(d));

/** UTC midnight months after day (a day that month lacks moves on). */
function addMonths(day, months) {
  const d = new Date(day);
  return new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, d.getUTCDate())
  );
}

/** The first UTC midnight at or after date. */
function ceilDay(date) {
  const day = lastSeen.dayOf(new Date(date));
  return day.getTime() < time(date) ? new Date(day.getTime() + DAY) : day;
}

/** The day the account was last used, as described above. */
function lastUseOf(account) {
  const dates = [
    lastSeen.latestOf(account.lastSeen),
    options.trackingStart,
    account.created,
  ].filter(validDate);
  return lastSeen.dayOf(new Date(Math.max(...dates.map(time))));
}

/**
 * What is due for account at now: { action, deleteOn }, action one of
 * 'none', 'clear' (used since the warning), 'warn', 'remind', 'delete',
 * 'excluded' (superuser) or 'noAddress' (due a warning, no email address).
 */
function planFor(account, now) {
  if (account.superuser === true) return { action: 'excluded' };
  const state = account.inactivity || {};
  const warnedAt = validDate(state.warnedAt) ? new Date(state.warnedAt) : null;
  const seen = lastSeen.latestOf(account.lastSeen);
  if (warnedAt && seen && seen >= lastSeen.dayOf(warnedAt))
    return { action: 'clear' };
  if (!warnedAt) {
    const due = addMonths(lastUseOf(account), options.months);
    if (time(now) < due.getTime() - options.warnDays * DAY)
      return { action: 'none' };
    if (typeof account.email !== 'string' || account.email.trim() === '')
      return { action: 'noAddress' };
    const notice = time(now) + options.warnDays * DAY;
    return {
      action: 'warn',
      deleteOn: ceilDay(Math.max(due.getTime(), notice)),
    };
  }
  // The notice period is counted from the warning in every case
  const earliest = ceilDay(warnedAt.getTime() + options.warnDays * DAY);
  const deleteOn = new Date(
    Math.max(
      earliest.getTime(),
      validDate(state.deleteOn) ? time(state.deleteOn) : 0
    )
  );
  if (time(now) >= deleteOn.getTime()) return { action: 'delete', deleteOn };
  if (
    !validDate(state.remindedAt) &&
    time(now) >= deleteOn.getTime() - options.remindDays * DAY
  )
    return { action: 'remind', deleteOn };
  return { action: 'none', deleteOn };
}

/**
 * Accounts that may have something due at now: every account with a
 * warning outstanding, and those whose dates are all before the cutoff
 * (the exact check is planFor's). Superusers are left out.
 */
function candidatesQuery(now) {
  const warned = { 'inactivity.warnedAt': { $exists: true } };
  // Last use on or after this day cannot be due a warning yet (a day's
  // margin for the month arithmetic; planFor decides)
  const cutoff = new Date(
    addMonths(
      lastSeen.dayOf(new Date(time(now) + options.warnDays * DAY)),
      -options.months
    ).getTime() + DAY
  );
  const notAfter = (field) => ({ [field]: { $not: { $gte: cutoff } } });
  const branches = [warned];
  if (options.trackingStart < cutoff) {
    branches.push({
      $and: lastSeen.SOURCES.map((s) => notAfter('lastSeen.' + s)).concat(
        notAfter('created')
      ),
    });
  }
  return { superuser: { $ne: true }, $or: branches };
}

/** The email for kind ('warning', 'reminder' or 'deleted'): { subject, text, html }. */
function buildEmail(kind, account, deleteOn) {
  const words = i18n.translator(account.language || i18n.FALLBACK);
  const brand = process.env.BRAND;
  const date = deleteOn ? words.formatDate(deleteOn) : '';
  const subjectKey = {
    warning: 'email.inactive.warnSubject',
    reminder: 'email.inactive.remindSubject',
    deleted: 'email.inactive.deletedSubject',
  }[kind];
  const subject = words.t(subjectKey, { brand, date });
  const body = templates.render(
    'inactiveAccount',
    {
      kind,
      subject,
      date,
      brand,
      username: account.username,
      fqdn: process.env.WEB_HOSTNAME,
    },
    words
  );
  return { subject, text: body.text, html: body.html };
}

/** Sends one email; resolves true when the mailer accepted it. */
function sendAsync(mailer, account, email) {
  return new Promise((resolve) => {
    try {
      mailer.send(
        account.email,
        process.env.MAIL_USER,
        email.subject,
        email.text,
        email.html,
        (ok) => resolve(ok === true),
        { hideAddress: true }
      );
    } catch (e) {
      resolve(false);
    }
  });
}

class PreviewRefused extends Error {
  constructor() {
    super('refused in preview mode (PREVIEW_MODE=1): run it in the live app');
    this.operatorMessage = true;
  }
}

const newCounts = () => ({
  checked: 0,
  warnings: 0,
  reminders: 0,
  deletions: 0,
  confirmations: 0,
  cleared: 0,
  noAddress: 0,
  // Due, but over this run's limits: done on a later run
  deferredWarnings: 0,
  deferredDeletions: 0,
  failedWarnings: 0,
  failedReminders: 0,
  failedDeletions: 0,
  failedConfirmations: 0,
});

/**
 * One run. apply: act (otherwise count what would be done, change
 * nothing, send nothing); limit: deletions at most; maxEmails: warnings
 * and reminders at most (reminders first); now: the clock; mailer: a
 * services/sendemail.js Mailer; scope: a further account filter (tests).
 * Resolves the counts. Refuses in preview mode.
 */
async function runAsync({
  apply = false,
  limit = 50,
  maxEmails = 200,
  now = new Date(),
  mailer,
  scope,
} = {}) {
  if (preview.enabled()) throw new PreviewRefused();
  if (apply && !mailer) throw new Error('a mailer is needed to apply');
  const counts = newCounts();
  let emails = 0;
  const due = { warn: [], remind: [], delete: [] };
  const query = scope
    ? { $and: [candidatesQuery(now), scope] }
    : candidatesQuery(now);
  const cursor = Account.find(query)
    .select(
      'username email language created superuser lastSeen inactivity topics'
    )
    .lean()
    .cursor();
  for await (const account of cursor) {
    counts.checked += 1;
    const plan = planFor(account, now);
    if (plan.action === 'clear') {
      counts.cleared += 1;
      if (apply)
        await Account.updateOne(
          {
            _id: account._id,
            'inactivity.warnedAt': account.inactivity.warnedAt,
          },
          { $unset: { inactivity: 1 } }
        );
    } else if (plan.action === 'noAddress') counts.noAddress += 1;
    else if (due[plan.action]) due[plan.action].push([account, plan]);
  }

  // Deletions first: each was warned at least 30 days ago
  for (const [account, plan] of due.delete) {
    if (counts.deletions + counts.failedDeletions >= limit) {
      counts.deferredDeletions += 1;
      continue;
    }
    if (!apply) {
      counts.deletions += 1;
      continue;
    }
    try {
      // Read again just before: a use since the scan keeps the account
      const fresh = await Account.findById(account._id)
        .select(
          'username email language created superuser lastSeen inactivity topics'
        )
        .lean();
      if (!fresh || planFor(fresh, now).action !== 'delete') continue;
      await deleteAccountAsync(fresh);
      counts.deletions += 1;
    } catch (e) {
      counts.failedDeletions += 1;
      continue;
    }
    if (await sendAsync(mailer, account, buildEmail('deleted', account)))
      counts.confirmations += 1;
    else counts.failedConfirmations += 1;
  }

  for (const kind of ['remind', 'warn']) {
    for (const [account, plan] of due[kind]) {
      const sent = kind === 'warn' ? 'warnings' : 'reminders';
      const failed = kind === 'warn' ? 'failedWarnings' : 'failedReminders';
      if (emails >= maxEmails) {
        if (kind === 'warn') counts.deferredWarnings += 1;
        continue;
      }
      emails += 1;
      if (!apply) {
        counts[sent] += 1;
        continue;
      }
      const email = buildEmail(
        kind === 'warn' ? 'warning' : 'reminder',
        account,
        plan.deleteOn
      );
      if (!(await sendAsync(mailer, account, email))) {
        counts[failed] += 1;
        continue;
      }
      counts[sent] += 1;
      const update =
        kind === 'warn'
          ? {
              filter: {
                _id: account._id,
                'inactivity.warnedAt': { $exists: false },
              },
              change: {
                $set: {
                  inactivity: {
                    warnedAt: new Date(now),
                    deleteOn: plan.deleteOn,
                  },
                },
              },
            }
          : {
              filter: {
                _id: account._id,
                'inactivity.warnedAt': account.inactivity.warnedAt,
              },
              change: { $set: { 'inactivity.remindedAt': new Date(now) } },
            };
      try {
        await Account.updateOne(update.filter, update.change);
      } catch (e) {
        // Not recorded: the email is sent again on the next run
        counts[failed] += 1;
      }
    }
  }

  logger.log(
    'info',
    '[Inactive Accounts] ' + (apply ? 'Run' : 'Dry run'),
    counts
  );
  return counts;
}

module.exports = {
  options,
  addMonths,
  ceilDay,
  lastUseOf,
  planFor,
  candidatesQuery,
  buildEmail,
  runAsync,
  PreviewRefused,
};
