'use strict';
const config = require('../config/settings');
///////////////////////////////////////////////////////////////////////////
// Unused accounts: an account not used for one year is deleted, after a
// warning email 30 days before and a reminder 7 days before
// (docs/operations/inactive-accounts.md). Run daily by the scheduled task
// (services/tasks/inactive-accounts.js), or by hand with
// scripts/inactive-accounts.js; a dry run unless apply is set.
//
// The values below (SETTINGS, MIN_TRACKING_START) are what the privacy
// notice (privacy.keepAccountFor) and the emails (email.inactive.*) state.
// Changing one is a code change, made together with the notice and the
// emails in every language.
// The privacy notice and the emails say one year from 0.58. The notice
// takes effect on its effective date (services/privacy-notice.js). Until
// then NOTICE_LIVE stays false, and real runs start no deletion for
// inactivity and send no warning or reminder. They still finish deletions
// already started (dry runs count everything). It is set to true in a
// change released on or after that date.
//
// Last use: the latest of account.lastSeen (services/last-seen.js),
// tracking start and the moment the account was created (a created date
// in the future counts as now). Tracking start is never before
// 2026-12-24 (lastSeen was added in 0.55, deployed then);
// INACTIVE_TRACKING_START can only move it later. Nothing older is
// inferred, and nothing is rounded down.
//
// Each account's dates come from its own emails, never from a shared day,
// so a backlog spread over many days by the pace is safe:
//   L + 12 months - 30 days   first warning; inactivity.warnedAt is the
//                             time the mail server accepted it, and
//                             inactivity.deleteOn the day stated in it:
//                             L + 12 months, or 30 days after the warning
//                             if that is later, rounded up to the next
//                             03:00 UTC (the run time) at or after it
//   deleteOn - 7 days         reminder; one sent late (held back by the
//                             pace) states a new day, 7 days after it is
//                             sent, rounded up the same way, and that is
//                             stored. The day only ever moves later
//   deleteOn                  deleted, then a short confirmation
// A deletion needs all of: now >= L + 12 months, now >= warnedAt + 30
// days, now >= remindedAt + 7 days, now >= deleteOn. So no account is
// deleted without both emails. Any use after the warning (a lastSeen day
// on or after the warning's day) clears the warning: nothing is needed on
// the request paths. A warnedAt of null counts as no warning.
//
// Emails: each run claims an account (inactivity.sending) before it sends,
// reads the address then, and records the email once the mail server
// accepted it; a claim is released when sending fails. A claim left by a
// run that stopped is taken over after a day. Sending is paced
// (services/mail-pace.js) and stops at the first limit or temporary error
// (the rest waits for the next run). A warning or reminder refused outright
// for its address is tried again on the next run; after the third refused
// run the first attempt is recorded as sent (undeliverable), so an account
// with a dead address is still deleted in time, with both steps recorded.
// Only a refusal for the recipient at RCPT TO counts (services/
// mail-outcome.js), and a streak belongs to one step, one address and one
// period of inactivity: a new address, or use of the account, starts it
// again. A temporary error stops the run and leaves the streak as it is.
//
// Order within a run, all from the day's email budget: deletions stopped
// part way, reminders (earliest day first), deletions (earliest day first;
// each needs room for its confirmation), first warnings (earliest last use
// first).
//
// Deletion: the account is re-read and checked, then marked as being
// deleted only while what was checked (lastSeen, warnedAt) is unchanged;
// if that no longer matches it became active, and nothing is touched.
// Then what the confirmation email needs (address, language, username)
// goes to a small queue (models/deletion-notice.js, kept 30 days at most),
// and services/account-deletion.js removes the same data as My Account,
// the account record included. The confirmation is sent from the queue
// with a slot and a live lease, now or on a later run, and removed once
// sent or refused for good. Accounts left marked (a deletion stopped part
// way, here or in My Account) are finished on later runs.
//
// NOTICE_LIVE false (newDeletions): a real run starts no new deletion for
// inactivity, and sends no warning or reminder. It still finishes the
// deletions already started (by their owner in My Account, or by an
// earlier run) and sends their queued confirmations.
//
// Early-access accounts (FEATURE_TEST_ACCOUNTS, config/features.js):
// while the flag unused-account-emails is off for everyone, a real run
// sends them nothing and deletes none of them; it logs how many would
// be warned, reminded or deleted (counts only). Deletions already
// started (by their owner in My Account) and their confirmations are
// finished as before, for every account.
//
// Never: superuser, admin and service accounts; accounts without a verified email address
// (they cannot be warned, so they are counted and kept). Every email goes
// to the account's last verified address (services/email-change.js): its
// address once verified, or while a change is pending the address before
// it. The warning records a fingerprint of the address it went to
// (inactivity.warnedAddress) and the account's emailRevision then
// (inactivity.warnedRevision); once the last verified address is another
// one, or the revision has moved on, the warning is cleared and the next
// run warns the address the account has now.
// Output and logs are counts only.
///////////////////////////////////////////////////////////////////////////
const { setImmediate: yieldAsync } = require('node:timers/promises');
const mongoose = require('mongoose');
const Account = require('../models/account');
const logger = require('../loaders/logger');
const i18n = require('./i18n');
const lastSeen = require('./last-seen');
const preview = require('./preview');
const templates = require('./email-templates');
const accountDeletion = require('./account-deletion');
const DeletionNotice = require('../models/deletion-notice');
const { createPace } = require('./mail-pace');
const { TaskError } = require('./scheduled-tasks');
const { lastVerifiedAddress, revisionOf } = require('./email-change');

const DAY = 24 * 60 * 60 * 1000;
// Before this, no lastSeen was recorded: tracking never starts earlier
const MIN_TRACKING_START = new Date('2026-12-24T00:00:00Z');
// A send claim older than this was left by a run that stopped
const CLAIM_STALE_MS = DAY;
// A deletion mark older than this was left by a deletion that stopped
const DELETION_STALE_MS = 15 * 60 * 1000;
// Refused runs before a warning or reminder is recorded as undeliverable
const REFUSED_RUNS = 3;
// Yield to the event loop every this many accounts read
const YIELD_EVERY = 200;
const FIELDS =
  'username email isVerified emailChange emailRevision language created superuser admin type lastSeen inactivity topics deleting';

const time = (d) => new Date(d).getTime();
const validDate = (d) => d !== undefined && d !== null && !isNaN(time(d));

// Matches no account
const NO_ACCOUNT = Object.freeze({ _id: { $in: [] } });

/**
 * Kept for callers from before early access: always null now (early-access
 * accounts get no new work before the notice date).
 */
async function testScopeAsync() {
  return (await newWorkAsync()).testScope;
}

/**
 * The new work (warnings, reminders, new deletions) the flag
 * unused-account-emails allows now, read from the flag once, so whether it
 * runs and for whom cannot disagree: on, filter (null: every account;
 * off: NO_ACCOUNT), testScope (null), earlyScope (the early-access
 * accounts, counted in the log while off for everyone) and allows(account), checked
 * again before each new deletion and email (the flag may have changed
 * since).
 */
async function newWorkAsync() {
  const features = require('../config/features');
  const f = features.unusedAccountEmails;
  if (f.forEveryone())
    return { on: true, filter: null, testScope: null, allows: () => f.forEveryone() };
  // Before the notice date early-access accounts get no warning and no
  // deletion: a run only counts what would be due for them, in the log
  // (earlyScope). So no warning sent before the date can count towards a
  // deletion after it.
  const ids = features.earlyAccessIds();
  return {
    on: false,
    filter: NO_ACCOUNT,
    testScope: null,
    earlyScope: ids.length ? { _id: { $in: ids.map((id) => new mongoose.Types.ObjectId(id)) } } : null,
    allows: () => false,
  };
}

/** The address the account's emails go to: its last verified one, or null. */
function noticeAddress(account) {
  const address = lastVerifiedAddress(account);
  return typeof address === 'string' && address.trim() !== '' ? address : null;
}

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

// What the privacy notice and the emails state (see above)
const SETTINGS = Object.freeze({
  trackingStart: new Date(MIN_TRACKING_START),
  months: 12,
  warnDays: 30,
  remindDays: 7,
  // Deletion days are rounded up to this hour, UTC: the task's run time
  runHourUtc: 3,
});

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

/** The first hh:00 UTC (the run time) at or after date. */
function ceilRun(date, hourUtc = SETTINGS.runHourUtc) {
  const d = new Date(date);
  let t = Date.UTC(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate(),
    hourUtc
  );
  if (t < d.getTime()) t += DAY;
  return new Date(t);
}

/** When the account was last used at the latest, as described above. */
function lastUseOf(account, now, settings = SETTINGS) {
  const created = validDate(account.created)
    ? Math.min(time(account.created), time(now))
    : undefined;
  const dates = [
    lastSeen.latestOf(account.lastSeen),
    settings.trackingStart,
    MIN_TRACKING_START,
    created,
  ].filter(validDate);
  return new Date(Math.max(...dates.map(time)));
}

/** The earliest moment the account may be deleted for not being used. */
const dueAt = (account, now, settings = SETTINGS) =>
  addMonths(lastUseOf(account, now, settings), settings.months);

/**
 * What is due for account at now: { action, deleteOn }, action one of
 * 'none', 'clear' (used since the warning, or warned at an address that
 * is no longer its last verified one), 'warn', 'remind', 'delete',
 * 'excluded' (superuser or the MQTT service account), 'deleting' (a deletion has started) or
 * 'noAddress' (due a warning, no verified email address). deleteOn: the day a
 * warning or reminder sent now states, or the stored day.
 */
function planFor(account, now, settings = SETTINGS) {
  if (accountDeletion.protectedReason(account)) return { action: 'excluded' };
  if (account.deleting && validDate(account.deleting.at))
    return { action: 'deleting' };
  const state = account.inactivity || {};
  const warnedAt = validDate(state.warnedAt) ? new Date(state.warnedAt) : null;
  const seen = lastSeen.latestOf(account.lastSeen);
  if (warnedAt && seen && seen >= lastSeen.dayOf(warnedAt))
    return { action: 'clear' };
  // Warned at an address that is no longer the last verified one
  if (warnedAt && warnedElsewhere(state, account)) return { action: 'clear' };
  const due = dueAt(account, now, settings).getTime();
  if (!warnedAt) {
    if (time(now) < due - settings.warnDays * DAY) return { action: 'none' };
    if (!noticeAddress(account)) return { action: 'noAddress' };
    return { action: 'warn', deleteOn: warnDeleteOn(due, now, settings) };
  }
  // Every floor at once; a missing or broken deleteOn is worked out again.
  // The same rounding as the date stated in the emails
  const notice = warnedAt.getTime() + settings.warnDays * DAY;
  const stated = validDate(state.deleteOn) ? time(state.deleteOn) : 0;
  const remindDays = settings.remindDays * DAY;
  const reminded = validDate(state.remindedAt)
    ? time(state.remindedAt) + remindDays
    : 0;
  const deleteOn = ceilRun(
    Math.max(due, notice, stated, reminded),
    settings.runHourUtc
  );
  if (!validDate(state.remindedAt)) {
    if (time(now) < deleteOn.getTime() - remindDays)
      return { action: 'none', deleteOn };
    // Sent late: the day moves to 7 days after it
    return {
      action: 'remind',
      deleteOn: remindDeleteOn(deleteOn, now, settings),
    };
  }
  if (time(now) >= deleteOn.getTime()) return { action: 'delete', deleteOn };
  return { action: 'none', deleteOn };
}

/** The day a warning sent (accepted) at sentAt states: full notice, rounded up. */
function warnDeleteOn(due, sentAt, settings = SETTINGS) {
  return ceilRun(
    Math.max(time(due), time(sentAt) + settings.warnDays * DAY),
    settings.runHourUtc
  );
}

/** The day a reminder sent (accepted) at sentAt states: never earlier than deleteOn. */
function remindDeleteOn(deleteOn, sentAt, settings = SETTINGS) {
  return ceilRun(
    Math.max(time(deleteOn), time(sentAt) + settings.remindDays * DAY),
    settings.runHourUtc
  );
}

/**
 * Accounts that may have something due at now: every account with a
 * warning outstanding, and those whose dates are all before the cutoff
 * (the exact check is planFor's). Superusers and accounts being deleted
 * are left out.
 */
function candidatesQuery(now, settings = SETTINGS) {
  const warned = { 'inactivity.warnedAt': { $exists: true } };
  // Last use on or after this cannot be due a warning yet (a day's margin
  // for the month arithmetic; planFor decides)
  const cutoff = new Date(
    addMonths(
      new Date(time(now) + settings.warnDays * DAY),
      -settings.months
    ).getTime() + DAY
  );
  const notAfter = (field) => ({ [field]: { $not: { $gte: cutoff } } });
  const branches = [warned];
  if (settings.trackingStart < cutoff && MIN_TRACKING_START < cutoff) {
    branches.push({
      $and: lastSeen.SOURCES.map((s) => notAfter('lastSeen.' + s)).concat(
        notAfter('created')
      ),
    });
  }
  return { superuser: { $ne: true }, admin: { $ne: true }, 'deleting.at': null, $or: branches };
}

/** The email for kind ('warning', 'reminder' or 'deleted'): { subject, text, html }. */
function buildEmail(kind, account, deleteOn) {
  const words = i18n.translator(account.language || i18n.FALLBACK);
  const brand = config.get().BRAND;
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
      fqdn: config.get().WEB_HOSTNAME,
    },
    words
  );
  return { subject, text: body.text, html: body.html };
}

/**
 * Sends one email. Resolves 'sent' when the mail server accepted it, else
 * what the failure means (services/mail-outcome.js outcomeOf): 'refused',
 * 'limit' or 'unavailable'.
 */
function sendAsync(mailer, to, email) {
  return new Promise((resolve) => {
    try {
      mailer.send(
        to,
        require('./mail-from').fromAddress(),
        email.subject,
        email.text,
        email.html,
        (ok, info) =>
          resolve(
            ok === true
              ? 'sent'
              : ['refused', 'limit'].includes(info && info.outcome)
                ? info.outcome
                : 'unavailable'
          ),
        // Operational lane: it may use only its share of the hourly
        // ceiling, so account mail keeps its room (services/mail-budget.js)
        { hideAddress: true, lane: 'operational' }
      );
    } catch (e) {
      resolve('unavailable');
    }
  });
}

/** The run ends at the first of these: nothing more is sent. */
const STOPS = { limit: 'mail limit', unavailable: 'mail unavailable' };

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
  // Admin or service accounts found marked for deletion: left alone
  protectedAccounts: 0,
  // Due when checked, used again before the deletion: kept
  becameActive: 0,
  // Deletions stopped part way (here or in My Account), finished now
  resumedDeletions: 0,
  // Another run held the account's send claim
  claimedElsewhere: 0,
  // Due, but over this run's budget or caps, or after sending stopped:
  // done on a later run
  deferredWarnings: 0,
  deferredReminders: 0,
  deferredDeletions: 0,
  // Refused outright for the address: tried again on the next run
  refusedWarnings: 0,
  refusedReminders: 0,
  refusedConfirmations: 0,
  // Refused on three runs: the first attempt recorded as sent
  undeliverableWarnings: 0,
  undeliverableReminders: 0,
  failedWarnings: 0,
  failedReminders: 0,
  failedDeletions: 0,
  failedConfirmations: 0,
  // Deleted, the confirmation waiting for a slot on a later run
  pendingConfirmations: 0,
});

/** The filter that matches account only while its lastSeen days are unchanged. */
function seenFilter(account) {
  const filter = {};
  for (const source of lastSeen.SOURCES) {
    const value = account.lastSeen && account.lastSeen[source];
    filter['lastSeen.' + source] = value === undefined ? null : value;
  }
  return filter;
}

/** The filter that matches account only while what was checked is unchanged. */
function unchanged(account) {
  return Object.assign(seenFilter(account), {
    superuser: { $ne: true }, admin: { $ne: true },
    'inactivity.warnedAt': account.inactivity.warnedAt,
  });
}

/**
 * Claims, sends and records one warning ('warn') or reminder ('remind').
 * Resolves what happened: 'sent', 'refused', 'skipped', or a stop
 * ('limit', 'unavailable').
 */
async function sendClaimedAsync(
  kind,
  account,
  {
    mailer,
    clock,
    counts,
    settings,
    beforeSendAsync = async () => 'go',
    handoffAsync = async () => 'go',
  }
) {
  const warn = kind === 'warn';
  const claim = clock();
  const expected = warn
    ? { 'inactivity.warnedAt': null }
    : {
        'inactivity.warnedAt': account.inactivity.warnedAt,
        'inactivity.remindedAt': null,
      };
  const fresh = await Account.findOneAndUpdate(
    Object.assign(
      { _id: account._id, superuser: { $ne: true }, admin: { $ne: true }, 'deleting.at': null },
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
    return 'skipped';
  }
  const release = (more = {}) =>
    Account.updateOne(
      { _id: account._id, 'inactivity.sending': claim },
      Object.assign({ $unset: { 'inactivity.sending': 1 } }, more)
    );
  // Still due, with the address as it is now
  const plan = planFor(fresh, clock(), settings);
  if (plan.action !== kind) {
    await release();
    if (plan.action === 'noAddress') counts.noAddress += 1;
    return 'skipped';
  }
  // The send slot (pace) and the lease, just before the mail server
  const go = await beforeSendAsync();
  if (go !== 'go') {
    await release();
    return go;
  }
  // After the wait: the account as it is now, still claimed, still due,
  // with its address now; the day is worked out again
  const current = await Account.findOne({
    _id: account._id,
    'inactivity.sending': claim,
    superuser: { $ne: true }, admin: { $ne: true },
    'deleting.at': null,
  })
    .select(FIELDS)
    .lean();
  const sendPlan = current ? planFor(current, clock(), settings) : null;
  if (!sendPlan || sendPlan.action !== kind) {
    await release();
    if (sendPlan && sendPlan.action === 'noAddress') counts.noAddress += 1;
    return 'skipped';
  }
  // The window, checked at the hand-off to the mail server
  const handoff = await handoffAsync();
  if (handoff !== 'go') {
    await release();
    return handoff;
  }
  const stated = sendPlan.deleteOn;
  const email = buildEmail(warn ? 'warning' : 'reminder', current, stated);
  // The last verified address (planFor has checked there is one)
  const to = noticeAddress(current);
  const submittedAt = clock();
  const outcome = await sendAsync(mailer, to, email);
  if (outcome === 'refused') {
    await recordRefusedAsync(kind, current, {
      claim,
      submittedAt,
      counts,
      settings,
    });
    return 'refused';
  }
  if (outcome !== 'sent') {
    // Nothing recorded: sent on a later run
    counts[warn ? 'failedWarnings' : 'failedReminders'] += 1;
    await release();
    return outcome;
  }
  // The notice runs from when the mail server accepted it: the stored
  // day is the stated one, or later if acceptance took past a run time
  const acceptedAt = clock();
  const deleteOn = warn
    ? new Date(
        Math.max(
          time(stated),
          time(
            warnDeleteOn(
              dueAt(current, acceptedAt, settings),
              acceptedAt,
              settings
            )
          )
        )
      )
    : remindDeleteOn(stated, acceptedAt, settings);
  counts[warn ? 'warnings' : 'reminders'] += 1;
  const change = warn
    ? {
        $set: {
          'inactivity.warnedAt': acceptedAt,
          'inactivity.deleteOn': deleteOn,
          'inactivity.warnedAddress': addressKey(to),
          'inactivity.warnedRevision': revisionOf(current),
        },
        $unset: {
          'inactivity.sending': 1,
          'inactivity.remindedAt': 1,
          'inactivity.refused': 1,
        },
      }
    : {
        $set: {
          'inactivity.remindedAt': acceptedAt,
          'inactivity.deleteOn': deleteOn,
        },
        $unset: { 'inactivity.sending': 1, 'inactivity.refused': 1 },
      };
  try {
    const result = await Account.updateOne(
      { _id: account._id, 'inactivity.sending': claim },
      change
    );
    if (result.matchedCount !== 1)
      counts[warn ? 'failedWarnings' : 'failedReminders'] += 1;
  } catch (e) {
    // Not recorded: the claim stays, so it is sent again only after a day
    counts[warn ? 'failedWarnings' : 'failedReminders'] += 1;
  }
  return 'sent';
}

/**
 * A warning or reminder refused outright for the address: counted on the
 * account; on the third refused run the first attempt is recorded as sent,
 * marked undeliverable.
 */
async function recordRefusedAsync(
  kind,
  fresh,
  { claim, submittedAt, counts, settings }
) {
  const warn = kind === 'warn';
  const before = (fresh.inactivity && fresh.inactivity.refused) || {};
  // The streak's address and period of inactivity: a warning's from the
  // last use, a reminder's from its warning
  const address = addressKey(noticeAddress(fresh));
  const episode = warn
    ? lastUseOf(fresh, submittedAt, settings)
    : new Date(fresh.inactivity.warnedAt);
  const same =
    before.kind === kind &&
    validDate(before.firstAt) &&
    before.address === address &&
    validDate(before.episode) &&
    time(before.episode) === episode.getTime();
  const refused = {
    kind,
    address,
    episode,
    count: (same ? before.count || 0 : 0) + 1,
    // The first attempt: when it was handed to the mail server
    firstAt: same ? new Date(before.firstAt) : submittedAt,
  };
  let change;
  if (refused.count < REFUSED_RUNS) {
    counts[warn ? 'refusedWarnings' : 'refusedReminders'] += 1;
    change = {
      $set: { 'inactivity.refused': refused },
      $unset: { 'inactivity.sending': 1 },
    };
  } else {
    counts[warn ? 'undeliverableWarnings' : 'undeliverableReminders'] += 1;
    // The countdown runs from the first attempt: the day it would have
    // stated then
    const deleteOn = warn
      ? warnDeleteOn(
          dueAt(fresh, refused.firstAt, settings),
          refused.firstAt,
          settings
        )
      : remindDeleteOn(
          planFor(fresh, refused.firstAt, settings).deleteOn || refused.firstAt,
          refused.firstAt,
          settings
        );
    change = warn
      ? {
          $set: {
            'inactivity.warnedAt': refused.firstAt,
            'inactivity.deleteOn': deleteOn,
            'inactivity.undeliverable.warning': true,
            'inactivity.warnedAddress': address,
            'inactivity.warnedRevision': revisionOf(fresh),
          },
          $unset: {
            'inactivity.sending': 1,
            'inactivity.refused': 1,
            'inactivity.remindedAt': 1,
          },
        }
      : {
          $set: {
            'inactivity.remindedAt': refused.firstAt,
            'inactivity.deleteOn': deleteOn,
            'inactivity.undeliverable.reminder': true,
          },
          $unset: { 'inactivity.sending': 1, 'inactivity.refused': 1 },
        };
  }
  // Only while the address and the period of inactivity are the ones
  // refused (the same warning, and no use since)
  await Account.updateOne(
    Object.assign(seenFilter(fresh), {
      _id: fresh._id,
      'inactivity.sending': claim,
      email: fresh.email,
      'emailChange.previous':
        fresh.emailChange && fresh.emailChange.previous !== undefined
          ? fresh.emailChange.previous
          : null,
      'inactivity.warnedAt': warn ? null : fresh.inactivity.warnedAt,
    }),
    change
  );
  // Address changed meanwhile: the claim is released, nothing counted
  await Account.updateOne(
    { _id: fresh._id, 'inactivity.sending': claim },
    { $unset: { 'inactivity.sending': 1 } }
  );
}

/**
 * True when the recorded warning went to an address that is no longer the
 * account's last verified one: another fingerprint, or another
 * emailRevision (so changing A to B and back to A does not keep the
 * warning sent to A before). A warning recorded before the revision was
 * kept stands while its fingerprint matches; one with neither stands only
 * while the account's address has never been changed (revision 0).
 */
function warnedElsewhere(state, account) {
  const fingerprint = addressKey(noticeAddress(account));
  const hasFingerprint = typeof state.warnedAddress === 'string';
  if (hasFingerprint && state.warnedAddress !== fingerprint) return true;
  if (Number.isInteger(state.warnedRevision))
    return state.warnedRevision !== revisionOf(account);
  return !hasFingerprint && revisionOf(account) !== 0;
}

/** A short fingerprint of an address (the streak's, not the address itself). */
function addressKey(email) {
  return require('crypto')
    .createHash('sha256')
    .update(
      String(email || '')
        .trim()
        .toLowerCase()
    )
    .digest('hex')
    .slice(0, 16);
}

/**
 * Keeps at most keep items of the lowest key (bounded memory); counts the
 * rest as dropped. Items are sorted by key once the scan is done.
 */
function boundedList(keep) {
  let items = [];
  let dropped = 0;
  const trim = () => {
    items.sort((a, b) => a.key - b.key);
    if (items.length > keep) {
      dropped += items.length - keep;
      items = items.slice(0, keep);
    }
  };
  return {
    add(key, account) {
      items.push({ key, account });
      if (items.length >= Math.max(2 * keep, 1000)) trim();
    },
    done() {
      trim();
      return { items: items.map((i) => i.account), dropped };
    },
  };
}

/**
 * One run. apply: act (otherwise count what would be done, change
 * nothing, send nothing). limits: { perHour, windowStart, windowEnd,
 * maxEmails, maxDeletions } from the scheduled task (paced: emails only in
 * the window, at the pace); without it, limit (deletions) and maxEmails
 * cap the run, unpaced (tests). clock: a function returning the time (now:
 * a fixed time instead); sleep(ms, signal): waits for a send slot; mailer:
 * a mailer (services/mail mailerClass); signal: stops between accounts (the
 * counts so far are returned); progress(counts): told after each account;
 * scope: a further account filter by _id (tests); newDeletions: what
 * new work a real run may start, as newWorkAsync() resolves it (the
 * task), or a boolean (tests: false for a run that only finishes
 * deletions already started and sends their confirmations, as before the
 * notice; true, with the test-account scope read here); asReal: with apply false, count what
 * a real run would do now, newDeletions included (the counts Run now
 * confirms, and the preview from Find unused accounts). Resolves the counts; rejects
 * with a TaskError ('mail limit', 'mail unavailable', with the counts)
 * when sending had to stop. Refuses in preview mode.
 */
/** query, limited to the accounts of filter when there is one. */
const withScope = (query, filter) =>
  filter ? { $and: [query, filter] } : query;

// What new work may start, and for whom: resolved once (the task,
// newWorkAsync), or from a boolean (tests)
async function workFrom(newDeletions) {
  if (newDeletions && typeof newDeletions === 'object') return newDeletions;
  return { on: newDeletions, filter: await testScopeAsync(), allows: () => true };
}

// Early access before the notice date: what would be due for the
// early-access accounts, logged as counts; nothing is sent or changed
async function logEarlyAsync(earlyScope, start, settings) {
  try {
    const due = { warn: 0, remind: 0, delete: 0 };
    const rows = await Account.find(withScope(candidatesQuery(start, settings), earlyScope))
      .select(FIELDS)
      .lean();
    for (const account of rows) {
      const { action } = planFor(account, start, settings);
      if (Object.hasOwn(due, action)) due[action] += 1;
    }
    logger.log('info', '[Inactive] Early access: no email or deletion before the notice date', due);
    return due;
  } catch (e) {
    logger.log('warn', '[Inactive] Early access: could not count', { error: e.message });
    return null;
  }
}

// A run's rules for new work: startsNew (a real run before NOTICE_LIVE
// starts no warnings, reminders or new deletions), candidates(query) (only
// none while off for everyone) and stillAllowed(account) (checked
// again just before each new deletion and email)
function newWorkRules(work, { apply, asReal, scoped }) {
  return {
    startsNew: apply || asReal ? work.on === true : true,
    candidates: (query) => scoped(withScope(query, work.filter)),
    stillAllowed: (account) => !apply || work.allows(account),
  };
}

async function runAsync({
  apply = false,
  limit = 50,
  maxEmails = 200,
  limits,
  now,
  clock,
  sleep,
  mailer,
  scope,
  signal,
  progress = () => {},
  settings = SETTINGS,
  paceStore,
  live = () => true,
  newDeletions = true,
  asReal = false,
} = {}) {
  if (preview.enabled()) throw new PreviewRefused();
  const work = await workFrom(newDeletions);
  if (apply && !mailer) throw new Error('a mailer is needed to apply');
  if (!clock) clock = now ? () => new Date(now) : () => new Date();
  const scoped = (query) => (scope ? { $and: [query, scope] } : query);
  const { startsNew, candidates, stillAllowed } = newWorkRules(work, {
    apply,
    asReal,
    scoped,
  });
  const aborted = () => Boolean(signal && signal.aborted);
  const counts = newCounts();
  const start = clock();
  if (apply && work.earlyScope) await logEarlyAsync(work.earlyScope, start, settings);
  const maxDeletions = limits ? limits.maxDeletions : limit;
  // Paced in a real run with limits (a slot taken just before each email);
  // a dry run, or a run without limits (tests), counts down a budget
  const paceOptions = { clock };
  if (sleep) paceOptions.sleep = sleep;
  if (paceStore) paceOptions.store = paceStore;
  const pace = limits && apply ? createPace(limits, paceOptions) : null;
  let budget = limits ? createPace(limits, { clock }).budget : maxEmails;
  const takeBudget = () => {
    if (budget <= 0) return false;
    budget -= 1;
    return true;
  };
  // Room for one more email, without taking it
  const roomAsync = async () => (pace ? pace.roomAsync() : budget > 0);
  // Before an email: 'go', 'closed' (no slot) or 'stopped' (the lease may
  // not hold, or the run was stopped)
  const beforeSendAsync = async () => {
    const slot = pace ? await pace.slotAsync(signal) : takeBudget();
    if (!slot) return aborted() ? 'stopped' : 'closed';
    return live() ? 'go' : 'stopped';
  };
  // At the hand-off to the mail server: the window is still open, and the
  // next slot counts from now. After that wait (a database write), the
  // lease and the stop signal are checked again: nothing is sent without
  // them
  const handoffAsync = async () => {
    if (pace && !(await pace.handoffAsync())) return 'closed';
    return !live() || aborted() ? 'stopped' : 'go';
  };
  let deletions = 0;
  let stop = null;
  // No more slots in this run (budget, window): the rest waits
  let closed = false;

  // Only the accounts this run can handle are kept
  const keep = Math.max(
    1,
    limits ? createPace(limits, { clock }).budget : maxEmails
  );
  const lists = {
    remind: boundedList(keep),
    delete: boundedList(Math.max(1, Math.min(keep, maxDeletions))),
    warn: boundedList(keep),
  };
  const cursor = Account.find(
    startsNew
      ? candidates(candidatesQuery(start, settings))
      : { _id: { $exists: false } }
  )
    .select(FIELDS)
    .lean()
    .cursor();
  try {
    for await (const account of cursor) {
      if (aborted()) break;
      counts.checked += 1;
      if (counts.checked % YIELD_EVERY === 0) await yieldAsync();
      const plan = planFor(account, start, settings);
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
      else if (plan.action === 'warn')
        lists.warn.add(lastUseOf(account, start, settings).getTime(), account);
      else if (plan.action === 'remind' || plan.action === 'delete')
        lists[plan.action].add(plan.deleteOn.getTime(), account);
    }
  } finally {
    await cursor.close();
  }
  const due = {};
  for (const kind of Object.keys(lists)) due[kind] = lists[kind].done();
  counts.deferredReminders += due.remind.dropped;
  counts.deferredDeletions += due.delete.dropped;
  counts.deferredWarnings += due.warn.dropped;
  if (aborted()) return finish();

  // Deletions stopped part way: finished first
  // Admin and service accounts left out here, so they never fill the batch
  const stopped = await Account.find(
    scoped({
      $and: [
        accountDeletion.notProtected(),
        { 'deleting.at': { $lt: new Date(time(start) - DELETION_STALE_MS) } },
      ],
    })
  )
    .collation(accountDeletion.CASE_INSENSITIVE)
    .select(FIELDS)
    .limit(Math.max(1, maxDeletions))
    .lean();
  for (const account of stopped) {
    if (aborted() || stop) break;
    counts.checked += 1;
    // Never deleted, whoever marked them (counted, not named)
    if (accountDeletion.protectedReason(account)) {
      counts.protectedAccounts += 1;
      continue;
    }
    const confirm = account.deleting.reason === 'inactive';
    if (
      deletions >= maxDeletions ||
      (confirm && (closed || !(await roomAsync())))
    ) {
      counts.deferredDeletions += 1;
      continue;
    }
    deletions += 1;
    if (!apply) {
      if (confirm) budget -= 1;
      counts.resumedDeletions += 1;
      continue;
    }
    if (!live()) break;
    let notice = null;
    try {
      // The confirmation's details go to the queue first
      if (confirm)
        notice = await queueNoticeAsync(account, account.deleting.at);
      await accountDeletion.finishAsync(account, account.deleting.at);
      counts.resumedDeletions += 1;
    } catch (e) {
      counts.failedDeletions += 1;
      continue;
    }
    if (notice) await confirmAsync(notice);
    progress(counts);
  }

  // Confirmations of deletions already done, waiting in the queue
  const queued = await DeletionNotice.find(scoped({}))
    .sort({ deletedAt: 1 })
    .limit(keep)
    .lean();
  for (const notice of queued) {
    if (aborted() || stop || closed) break;
    if (!apply) {
      if (takeBudget()) counts.pendingConfirmations += 1;
      continue;
    }
    await confirmAsync(notice);
    progress(counts);
  }

  // Reminders, earliest day first
  for (let i = 0; i < due.remind.items.length; i++) {
    if (aborted()) break;
    if (!stillAllowed(due.remind.items[i])) {
      counts.deferredReminders += 1;
      continue;
    }
    if (stop || closed || (!apply && !takeBudget())) {
      counts.deferredReminders += due.remind.items.length - i;
      break;
    }
    if (!apply) {
      counts.reminders += 1;
      continue;
    }
    if ((await sendOneAsync('remind', due.remind.items[i])) === 'closed') {
      counts.deferredReminders += due.remind.items.length - i;
      break;
    }
    progress(counts);
  }

  // Deletions, earliest day first; each needs room for its confirmation
  for (let i = 0; i < due.delete.items.length; i++) {
    if (aborted()) break;
    if (stop || closed || deletions >= maxDeletions || !(await roomAsync())) {
      counts.deferredDeletions += due.delete.items.length - i;
      break;
    }
    // After the wait for room: immediately before the deletion
    if (!stillAllowed(due.delete.items[i])) {
      counts.deferredDeletions += 1;
      continue;
    }
    deletions += 1;
    if (!apply) {
      budget -= 1;
      counts.deletions += 1;
      continue;
    }
    await deleteOneAsync(due.delete.items[i]);
    progress(counts);
  }

  // First warnings, earliest last use first, with what is left
  for (let i = 0; i < due.warn.items.length; i++) {
    if (aborted()) break;
    if (!stillAllowed(due.warn.items[i])) {
      counts.deferredWarnings += 1;
      continue;
    }
    if (stop || closed || (!apply && !takeBudget())) {
      counts.deferredWarnings += due.warn.items.length - i;
      break;
    }
    if (!apply) {
      counts.warnings += 1;
      continue;
    }
    if ((await sendOneAsync('warn', due.warn.items[i])) === 'closed') {
      counts.deferredWarnings += due.warn.items.length - i;
      break;
    }
    progress(counts);
  }
  return finish();

  async function sendOneAsync(kind, account) {
    let outcome;
    try {
      outcome = await sendClaimedAsync(kind, account, {
        mailer,
        clock,
        counts,
        settings,
        beforeSendAsync,
        handoffAsync,
      });
    } catch (e) {
      counts[kind === 'warn' ? 'failedWarnings' : 'failedReminders'] += 1;
      return 'failed';
    }
    if (outcome === 'closed') closed = true;
    if (STOPS[outcome]) stop = STOPS[outcome];
    return outcome;
  }

  // The details the confirmation email needs, queued before the account
  // is removed (one entry per account, whatever repeats it)
  async function queueNoticeAsync(account, at) {
    const notice = {
      _id: account._id,
      // The last verified address, as the warning and reminder had
      email: noticeAddress(account) || undefined,
      language: account.language,
      username: account.username,
      deletedAt: at,
      expiresAt: new Date(time(at) + DeletionNotice.KEEP_DAYS * DAY),
    };
    await DeletionNotice.updateOne(
      { _id: account._id },
      { $setOnInsert: notice },
      { upsert: true }
    );
    return notice;
  }

  // The confirmation of a deletion that is done, from the queue: sent
  // with a slot and a live lease (now, or on a later run), and removed
  // once sent or refused for good. One run at a time sends it (sending).
  // Sent only once the account is gone: a notice queued for a deletion
  // that then failed waits until a later run finishes that deletion.
  async function confirmAsync(notice) {
    if (await Account.exists({ _id: notice._id })) return;
    // No verified address to send it to
    if (!notice.email) {
      await DeletionNotice.deleteOne({ _id: notice._id });
      return;
    }
    const claim = clock();
    const claimed = await DeletionNotice.updateOne(
      {
        _id: notice._id,
        $or: [
          { sending: null },
          { sending: { $lt: new Date(time(claim) - CLAIM_STALE_MS) } },
        ],
      },
      { $set: { sending: claim } }
    );
    if (claimed.matchedCount !== 1) return;
    const release = () =>
      DeletionNotice.updateOne(
        { _id: notice._id, sending: claim },
        { $unset: { sending: 1 } }
      );
    let go = await beforeSendAsync();
    if (go === 'go') go = await handoffAsync();
    if (go !== 'go') {
      if (go === 'closed') closed = true;
      counts.pendingConfirmations += 1;
      await release();
      return;
    }
    const outcome = await sendAsync(
      mailer,
      notice.email,
      buildEmail('deleted', notice)
    );
    if (outcome === 'sent' || outcome === 'refused') {
      counts[outcome === 'sent' ? 'confirmations' : 'refusedConfirmations'] +=
        1;
      await DeletionNotice.deleteOne({ _id: notice._id, sending: claim });
      return;
    }
    counts.failedConfirmations += 1;
    await release();
    stop = STOPS[outcome];
  }

  async function deleteOneAsync(account) {
    let fresh;
    let notice;
    const at = clock();
    try {
      // Read and checked again, then marked only while unchanged: from
      // the mark on, the account is deleted
      fresh = await Account.findById(account._id).select(FIELDS).lean();
      if (!fresh || planFor(fresh, at, settings).action !== 'delete') {
        if (fresh) counts.becameActive += 1;
        return;
      }
      // The lease, just before the deletion
      if (!live()) return;
      const marked = await accountDeletion.markAsync(fresh, {
        reason: 'inactive',
        at,
        guard: unchanged(fresh),
      });
      if (!marked) {
        counts.becameActive += 1;
        return;
      }
      // Still held after the mark? Else a later run finishes it
      if (!live()) return;
      // To the address read just before the deletion; then the account
      // and its records go, whatever happens to the email
      notice = await queueNoticeAsync(fresh, at);
      await accountDeletion.finishAsync(fresh, at);
      counts.deletions += 1;
    } catch (e) {
      counts.failedDeletions += 1;
      return;
    }
    await confirmAsync(notice);
  }

  function finish() {
    logger.log(
      stop ? 'warn' : 'info',
      '[Inactive Accounts] ' +
        (apply ? 'Run' : 'Dry run') +
        (aborted() ? ' (stopped)' : '') +
        (stop ? ' (sending stopped: ' + stop + ')' : ''),
      counts
    );
    if (stop && !aborted()) throw new TaskError(stop, counts);
    return counts;
  }
}

/**
 * The dry run's forecast, assuming nobody uses their account again and no
 * send fails: what is due at 7, 30 and 90 days from now, and a day-by-day
 * simulation of daily runs at the pace, window and deletion cap, from the
 * dates of the accounts due in the next 90 days. Reads only; works on
 * counts by day after the database read. signal: stops the read early
 * (the result is then incomplete).
 */
async function forecastAsync({
  now,
  clock,
  limits,
  scope,
  signal,
  settings = SETTINGS,
} = {}) {
  const start = now ? new Date(now) : clock ? clock() : new Date();
  const scoped = (query) => (scope ? { $and: [query, scope] } : query);
  const horizons = [7, 30, 90];
  const comingUp = {};
  for (const days of horizons)
    comingUp[days] = { warnings: 0, reminders: 0, deletions: 0 };
  const today = Math.floor(start.getTime() / DAY);
  // The run (03:00 UTC) a time falls to, as the live job rounds it
  const dayIndex = (t) =>
    Math.max(
      0,
      Math.floor(ceilRun(t, settings.runHourUtc).getTime() / DAY) - today
    );
  // Queues of counts by day: { day: when due (day index), then: a later date }
  const warnQ = new Map(); // warn day -> Map(dueDay -> count)
  const remindQ = new Map(); // remind day -> Map(deleteDay -> count)
  const deleteQ = new Map(); // delete day -> count
  const bump = (map, day, inner) => {
    if (inner === undefined) return map.set(day, (map.get(day) || 0) + 1);
    if (!map.has(day)) map.set(day, new Map());
    const m = map.get(day);
    m.set(inner, (m.get(inner) || 0) + 1);
  };
  const horizon = new Date(start.getTime() + 90 * DAY);
  const cursor = Account.find(
    scoped(
      withScope(candidatesQuery(horizon, settings), await testScopeAsync())
    )
  )
    .select(FIELDS)
    .lean()
    .cursor();
  let read = 0;
  try {
    for await (const account of cursor) {
      // Stopped (shutdown, or the lease): the caller records the run as
      // interrupted and discards this forecast
      if (signal && signal.aborted) break;
      if (++read % YIELD_EVERY === 0) await yieldAsync();
      for (const days of horizons) {
        const plan = planFor(
          account,
          new Date(start.getTime() + days * DAY),
          settings
        );
        const key = {
          warn: 'warnings',
          remind: 'reminders',
          delete: 'deletions',
        }[plan.action];
        if (key) comingUp[days][key] += 1;
      }
      const state = account.inactivity || {};
      const plan90 = planFor(account, horizon, settings);
      if (
        ['excluded', 'deleting', 'noAddress', 'clear', 'none'].includes(
          plan90.action
        )
      )
        continue;
      const due = dueAt(account, start, settings).getTime();
      if (!validDate(state.warnedAt)) {
        bump(warnQ, dayIndex(due - settings.warnDays * DAY), dayIndex(due));
      } else if (!validDate(state.remindedAt)) {
        const deleteOn =
          planFor(account, start, settings).deleteOn || plan90.deleteOn;
        const day = dayIndex(deleteOn.getTime());
        bump(remindQ, Math.max(0, day - settings.remindDays), day);
      } else {
        const until = Math.max(
          (plan90.deleteOn || start).getTime(),
          time(state.remindedAt) + settings.remindDays * DAY
        );
        bump(deleteQ, dayIndex(until));
      }
    }
  } finally {
    await cursor.close();
  }
  return {
    comingUp,
    backlog: simulate({ warnQ, remindQ, deleteQ, limits, settings }),
  };
}

/**
 * Daily runs over the queues (counts by day), in the job's order, at the
 * day's budget and deletion cap. Resolves the days until every due warning
 * is sent, the day index of the last deletion and the busiest day's emails.
 */
function simulate({
  warnQ,
  remindQ,
  deleteQ,
  limits,
  settings = SETTINGS,
  maxDays = 3 * 366,
}) {
  const budget = limits
    ? createPace(limits, { clock: () => new Date(0) }).budget
    : 0;
  const cap = limits ? limits.maxDeletions : 0;
  const total = (q) => {
    let n = 0;
    for (const v of q.values())
      n += v instanceof Map ? [...v.values()].reduce((a, b) => a + b, 0) : v;
    return n;
  };
  const accounts = total(warnQ) + total(remindQ) + total(deleteQ);
  const result = {
    accounts,
    warningsDue: total(warnQ),
    daysToWarnAll: 0,
    lastDeletionDay: null,
    busiestDayEmails: 0,
    finished: accounts === 0,
  };
  if (!accounts || budget <= 0) return result;
  // Take up to n from the queue entries due by day, earliest first
  const take = (map, day, n, onTaken) => {
    const days = [...map.keys()].filter((d) => d <= day).sort((a, b) => a - b);
    let taken = 0;
    for (const d of days) {
      const value = map.get(d);
      if (value instanceof Map) {
        for (const inner of [...value.keys()].sort((a, b) => a - b)) {
          const k = Math.min(value.get(inner), n - taken);
          if (k <= 0) break;
          onTaken(inner, k);
          taken += k;
          if (value.get(inner) === k) value.delete(inner);
          else value.set(inner, value.get(inner) - k);
        }
        if (!value.size) map.delete(d);
      } else {
        const k = Math.min(value, n - taken);
        if (k > 0) {
          onTaken(d, k);
          taken += k;
          if (value === k) map.delete(d);
          else map.set(d, value - k);
        }
      }
      if (taken >= n) break;
    }
    return taken;
  };
  // A warning or reminder sent during a run states a day rounded up to the
  // next run time: one day more than its period
  const warnDelay = settings.warnDays + 1;
  for (let day = 0; day <= maxDays; day++) {
    let used = 0;
    used += take(remindQ, day, budget - used, (deleteDay, k) => {
      const until = Math.max(deleteDay, day + settings.remindDays + 1);
      deleteQ.set(until, (deleteQ.get(until) || 0) + k);
    });
    const deleted = take(deleteQ, day, Math.min(cap, budget - used), () => {});
    used += deleted;
    if (deleted) result.lastDeletionDay = day;
    used += take(warnQ, day, budget - used, (dueDay, k) => {
      const deleteDay = Math.max(dueDay, day + warnDelay);
      const remindDay = deleteDay - settings.remindDays;
      if (!remindQ.has(remindDay)) remindQ.set(remindDay, new Map());
      const m = remindQ.get(remindDay);
      m.set(deleteDay, (m.get(deleteDay) || 0) + k);
      result.daysToWarnAll = day + 1;
    });
    result.busiestDayEmails = Math.max(result.busiestDayEmails, used);
    if (!warnQ.size && !remindQ.size && !deleteQ.size) {
      result.finished = true;
      break;
    }
  }
  return result;
}

module.exports = {
  MIN_TRACKING_START,
  SETTINGS,
  REFUSED_RUNS,
  trackingStartFrom,
  addMonths,
  ceilRun,
  warnDeleteOn,
  remindDeleteOn,
  addressKey,
  lastUseOf,
  dueAt,
  planFor,
  candidatesQuery,
  buildEmail,
  runAsync,
  forecastAsync,
  simulate,
  newCounts,
  PreviewRefused,
  testScopeAsync,
  newWorkAsync,
  logEarlyAsync,
};
// Until the privacy notice that states the one-year period takes effect,
// real runs start no deletion for inactivity (see above): the flag
// unused-account-emails, on from that day (config/features.js)
Object.defineProperty(module.exports, 'NOTICE_LIVE', {
  enumerable: true,
  get: () => require('../config/features').unusedAccountEmails.forEveryone(),
});
