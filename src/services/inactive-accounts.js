'use strict';
///////////////////////////////////////////////////////////////////////////
// Unused accounts: an account not used for two years is deleted, after
// email warnings (docs/operations/inactive-accounts.md). Run daily by
// scripts/inactive-accounts.js; a dry run unless apply is set.
//
// Last use: the latest of account.lastSeen (services/last-seen.js),
// tracking start and the moment the account was created (a created date
// in the future counts as now). Tracking start is never before
// 2026-12-24 (lastSeen was added in 0.55, deployed then);
// INACTIVE_TRACKING_START can only move it later. Nothing older is
// inferred, and nothing is rounded down.
//
// Timeline, for an account last used at L:
//   L + 24 months - 30 days   first warning; inactivity.warnedAt is the
//                             time the mail server accepted it, and
//                             inactivity.deleteOn the day stated in it:
//                             L + 24 months, or 30 days after the warning
//                             if that is later, rounded up to a midnight
//   deleteOn - 7 days         reminder
//   deleteOn                  deleted, then a short confirmation
// A deletion needs all of: now >= L + 24 months, now >= warnedAt + 30
// days, now >= deleteOn (worked out again from the first two when
// missing). Any use after the warning (a lastSeen day on or after the
// warning's day) clears the warning: nothing is needed on the request
// paths. A warnedAt of null counts as no warning.
//
// Emails: each run claims an account (inactivity.sending) before it sends,
// reads the address then, and records the email once the mail server
// accepted it; a claim is released when sending fails. A claim left by a
// run that stopped is taken over after a day.
//
// Deletion: the account is re-read and checked, then marked as being
// deleted only while what was checked (lastSeen, warnedAt) is unchanged;
// if that no longer matches it became active, and nothing is touched.
// Then services/account-deletion.js removes the same data as My Account,
// the account record last. Accounts left marked (a deletion stopped part
// way, here or in My Account) are finished on later runs.
//
// Never: superuser accounts; accounts without an email address (they
// cannot be warned, so they are counted and kept). Output and logs are
// counts only.
///////////////////////////////////////////////////////////////////////////
const Account = require('../models/account');
const logger = require('../loaders/logger');
const i18n = require('./i18n');
const lastSeen = require('./last-seen');
const preview = require('./preview');
const templates = require('./email-templates');
const accountDeletion = require('./account-deletion');

const DAY = 24 * 60 * 60 * 1000;
// Before this, no lastSeen was recorded: tracking never starts earlier
const MIN_TRACKING_START = new Date('2026-12-24T00:00:00Z');
// A send claim older than this was left by a run that stopped
const CLAIM_STALE_MS = DAY;
// A deletion mark older than this was left by a deletion that stopped
const DELETION_STALE_MS = 15 * 60 * 1000;
const FIELDS =
  'username email language created superuser lastSeen inactivity topics deleting';

const time = (d) => new Date(d).getTime();
const validDate = (d) => d !== undefined && d !== null && !isNaN(time(d));

/** Tracking start from INACTIVE_TRACKING_START (YYYY-MM-DD): never before the minimum. */
function trackingStartFrom(value) {
  const day =
    typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? new Date(value + 'T00:00:00Z')
      : null;
  return day && validDate(day) && day > MIN_TRACKING_START
    ? day
    : new Date(MIN_TRACKING_START);
}

const options = {
  trackingStart: trackingStartFrom(process.env.INACTIVE_TRACKING_START),
  months: 24,
  warnDays: 30,
  remindDays: 7,
};

/** date plus months, same time of day (a day that month lacks moves on). */
function addMonths(date, months) {
  const d = new Date(date);
  return new Date(
    Date.UTC(
      d.getUTCFullYear(),
      d.getUTCMonth() + months,
      d.getUTCDate(),
      d.getUTCHours(),
      d.getUTCMinutes(),
      d.getUTCSeconds(),
      d.getUTCMilliseconds()
    )
  );
}

/** The first UTC midnight at or after date. */
function ceilDay(date) {
  const day = lastSeen.dayOf(new Date(date));
  return day.getTime() < time(date) ? new Date(day.getTime() + DAY) : day;
}

/** When the account was last used at the latest, as described above. */
function lastUseOf(account, now) {
  const created = validDate(account.created)
    ? Math.min(time(account.created), time(now))
    : undefined;
  const dates = [
    lastSeen.latestOf(account.lastSeen),
    options.trackingStart,
    MIN_TRACKING_START,
    created,
  ].filter(validDate);
  return new Date(Math.max(...dates.map(time)));
}

/** The earliest moment the account may be deleted for not being used. */
const dueAt = (account, now) =>
  addMonths(lastUseOf(account, now), options.months);

/**
 * What is due for account at now: { action, deleteOn }, action one of
 * 'none', 'clear' (used since the warning), 'warn', 'remind', 'delete',
 * 'excluded' (superuser), 'deleting' (a deletion has started) or
 * 'noAddress' (due a warning, no email address).
 */
function planFor(account, now) {
  if (account.superuser === true) return { action: 'excluded' };
  if (account.deleting && validDate(account.deleting.at))
    return { action: 'deleting' };
  const state = account.inactivity || {};
  const warnedAt = validDate(state.warnedAt) ? new Date(state.warnedAt) : null;
  const seen = lastSeen.latestOf(account.lastSeen);
  if (warnedAt && seen && seen >= lastSeen.dayOf(warnedAt))
    return { action: 'clear' };
  const due = dueAt(account, now).getTime();
  if (!warnedAt) {
    if (time(now) < due - options.warnDays * DAY) return { action: 'none' };
    if (typeof account.email !== 'string' || account.email.trim() === '')
      return { action: 'noAddress' };
    const notice = time(now) + options.warnDays * DAY;
    return { action: 'warn', deleteOn: ceilDay(Math.max(due, notice)) };
  }
  // Every floor at once; a missing or broken deleteOn is worked out again
  const notice = warnedAt.getTime() + options.warnDays * DAY;
  const stated = validDate(state.deleteOn) ? time(state.deleteOn) : 0;
  const deleteOn = ceilDay(Math.max(due, notice, stated));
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
 * (the exact check is planFor's). Superusers and accounts being deleted
 * are left out.
 */
function candidatesQuery(now) {
  const warned = { 'inactivity.warnedAt': { $exists: true } };
  // Last use on or after this cannot be due a warning yet (a day's margin
  // for the month arithmetic; planFor decides)
  const cutoff = new Date(
    addMonths(
      new Date(time(now) + options.warnDays * DAY),
      -options.months
    ).getTime() + DAY
  );
  const notAfter = (field) => ({ [field]: { $not: { $gte: cutoff } } });
  const branches = [warned];
  if (options.trackingStart < cutoff && MIN_TRACKING_START < cutoff) {
    branches.push({
      $and: lastSeen.SOURCES.map((s) => notAfter('lastSeen.' + s)).concat(
        notAfter('created')
      ),
    });
  }
  return { superuser: { $ne: true }, 'deleting.at': null, $or: branches };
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
  // Due when checked, used again before the deletion: kept
  becameActive: 0,
  // Deletions stopped part way (here or in My Account), finished now
  resumedDeletions: 0,
  // Another run held the account's send claim
  claimedElsewhere: 0,
  // Due, but over this run's limits: done on a later run
  deferredWarnings: 0,
  deferredDeletions: 0,
  failedWarnings: 0,
  failedReminders: 0,
  failedDeletions: 0,
  failedConfirmations: 0,
});

/** The filter that matches account only while what was checked is unchanged. */
function unchanged(account) {
  const filter = {
    superuser: { $ne: true },
    'inactivity.warnedAt': account.inactivity.warnedAt,
  };
  for (const source of lastSeen.SOURCES) {
    const value = account.lastSeen && account.lastSeen[source];
    filter['lastSeen.' + source] = value === undefined ? null : value;
  }
  return filter;
}

/** Claims, sends and records one warning ('warn') or reminder ('remind'). */
async function sendClaimedAsync(kind, account, { mailer, clock, counts }) {
  const sent = kind === 'warn' ? 'warnings' : 'reminders';
  const failed = kind === 'warn' ? 'failedWarnings' : 'failedReminders';
  const claim = clock();
  const expected =
    kind === 'warn'
      ? { 'inactivity.warnedAt': null }
      : {
          'inactivity.warnedAt': account.inactivity.warnedAt,
          'inactivity.remindedAt': null,
        };
  const fresh = await Account.findOneAndUpdate(
    Object.assign(
      { _id: account._id, superuser: { $ne: true }, 'deleting.at': null },
      expected,
      {
        $or: [
          { 'inactivity.sending': null },
          {
            'inactivity.sending': {
              $lt: new Date(time(claim) - CLAIM_STALE_MS),
            },
          },
        ],
      }
    ),
    { $set: { 'inactivity.sending': claim } },
    { new: true }
  )
    .select(FIELDS)
    .lean();
  if (!fresh) {
    counts.claimedElsewhere += 1;
    return;
  }
  const release = () =>
    Account.updateOne(
      { _id: account._id, 'inactivity.sending': claim },
      { $unset: { 'inactivity.sending': 1 } }
    );
  // Still due, with the address as it is now
  const plan = planFor(fresh, clock());
  if (plan.action !== kind) {
    await release();
    if (plan.action === 'noAddress') counts.noAddress += 1;
    return;
  }
  const email = buildEmail(
    kind === 'warn' ? 'warning' : 'reminder',
    fresh,
    plan.deleteOn
  );
  if (!(await sendAsync(mailer, fresh, email))) {
    counts[failed] += 1;
    await release();
    return;
  }
  // The notice runs from when the mail server accepted it
  const acceptedAt = clock();
  counts[sent] += 1;
  const change =
    kind === 'warn'
      ? {
          $set: {
            'inactivity.warnedAt': acceptedAt,
            'inactivity.deleteOn': plan.deleteOn,
          },
          $unset: { 'inactivity.sending': 1, 'inactivity.remindedAt': 1 },
        }
      : {
          $set: { 'inactivity.remindedAt': acceptedAt },
          $unset: { 'inactivity.sending': 1 },
        };
  try {
    const result = await Account.updateOne(
      { _id: account._id, 'inactivity.sending': claim },
      change
    );
    if (result.matchedCount !== 1) counts[failed] += 1;
  } catch (e) {
    // Not recorded: the claim stays, so it is sent again only after a day
    counts[failed] += 1;
  }
}

/**
 * One run. apply: act (otherwise count what would be done, change
 * nothing, send nothing); limit: deletions at most; maxEmails: warnings
 * and reminders at most (reminders first); clock: a function returning
 * the time (now: a fixed time instead); mailer: a services/sendemail.js
 * Mailer; scope: a further account filter (tests). Resolves the counts.
 * Refuses in preview mode.
 */
async function runAsync({
  apply = false,
  limit = 50,
  maxEmails = 200,
  now,
  clock,
  mailer,
  scope,
} = {}) {
  if (preview.enabled()) throw new PreviewRefused();
  if (apply && !mailer) throw new Error('a mailer is needed to apply');
  if (!clock) clock = now ? () => new Date(now) : () => new Date();
  const scoped = (query) => (scope ? { $and: [query, scope] } : query);
  const counts = newCounts();
  const start = clock();
  let emails = 0;
  let deletions = 0;
  const due = { warn: [], remind: [], delete: [] };
  const cursor = Account.find(scoped(candidatesQuery(start)))
    .select(FIELDS)
    .lean()
    .cursor();
  for await (const account of cursor) {
    counts.checked += 1;
    const plan = planFor(account, start);
    if (plan.action === 'clear') {
      counts.cleared += 1;
      if (apply)
        await Account.updateOne(
          {
            _id: account._id,
            'inactivity.warnedAt': account.inactivity.warnedAt,
            // A claim left by a stopped run does not hold it up; a live
            // one is left to finish (cleared on the next run)
            $or: [
              { 'inactivity.sending': null },
              {
                'inactivity.sending': {
                  $lt: new Date(time(start) - CLAIM_STALE_MS),
                },
              },
            ],
          },
          { $unset: { inactivity: 1 } }
        );
    } else if (plan.action === 'noAddress') counts.noAddress += 1;
    else if (due[plan.action]) due[plan.action].push(account);
  }

  // Deletions stopped part way: finished first
  const stopped = await Account.find(
    scoped({
      'deleting.at': { $lt: new Date(time(start) - DELETION_STALE_MS) },
    })
  )
    .select(FIELDS)
    .lean();
  for (const account of stopped) {
    counts.checked += 1;
    if (deletions >= limit) {
      counts.deferredDeletions += 1;
      continue;
    }
    deletions += 1;
    if (!apply) {
      counts.resumedDeletions += 1;
      continue;
    }
    let removed;
    try {
      removed = await accountDeletion.finishAsync(account, account.deleting.at);
      counts.resumedDeletions += 1;
    } catch (e) {
      counts.failedDeletions += 1;
      continue;
    }
    // Confirmed only by the run that removed the account record
    if (removed && account.deleting.reason === 'inactive') {
      if (await sendAsync(mailer, account, buildEmail('deleted', account)))
        counts.confirmations += 1;
      else counts.failedConfirmations += 1;
    }
  }

  // Deletions: each was warned at least 30 days ago
  for (const account of due.delete) {
    if (deletions >= limit) {
      counts.deferredDeletions += 1;
      continue;
    }
    deletions += 1;
    if (!apply) {
      counts.deletions += 1;
      continue;
    }
    let fresh;
    let removed;
    try {
      // Read and checked again, then marked only while unchanged: from
      // the mark on, the account is deleted
      fresh = await Account.findById(account._id).select(FIELDS).lean();
      const at = clock();
      if (!fresh || planFor(fresh, at).action !== 'delete') {
        if (fresh) counts.becameActive += 1;
        continue;
      }
      const marked = await accountDeletion.markAsync(fresh, {
        reason: 'inactive',
        at,
        guard: unchanged(fresh),
      });
      if (!marked) {
        counts.becameActive += 1;
        continue;
      }
      removed = await accountDeletion.finishAsync(fresh, at);
      counts.deletions += 1;
    } catch (e) {
      counts.failedDeletions += 1;
      continue;
    }
    // Only from the run that removed the account record, to the address
    // read just before the deletion
    if (!removed) continue;
    if (await sendAsync(mailer, fresh, buildEmail('deleted', fresh)))
      counts.confirmations += 1;
    else counts.failedConfirmations += 1;
  }

  for (const kind of ['remind', 'warn']) {
    for (const account of due[kind]) {
      if (emails >= maxEmails) {
        if (kind === 'warn') counts.deferredWarnings += 1;
        continue;
      }
      emails += 1;
      if (!apply) {
        counts[kind === 'warn' ? 'warnings' : 'reminders'] += 1;
        continue;
      }
      try {
        await sendClaimedAsync(kind, account, { mailer, clock, counts });
      } catch (e) {
        counts[kind === 'warn' ? 'failedWarnings' : 'failedReminders'] += 1;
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
  MIN_TRACKING_START,
  options,
  trackingStartFrom,
  addMonths,
  ceilDay,
  lastUseOf,
  dueAt,
  planFor,
  candidatesQuery,
  buildEmail,
  runAsync,
  PreviewRefused,
};
