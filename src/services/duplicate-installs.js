'use strict';
///////////////////////////////////////////////////////////////////////////
// Two copies of one Node-RED install replacing each other
///////////////////////////////////////////////////////////////////////////
// Two copies of an install (a restored backup, a copied folder) share its
// MQTT client ID. The broker keeps the newest connection and drops the
// other without publishing its Last Will, so both keep reconnecting and
// taking over from each other. Each copy says, in its presence message,
// a runId made when its Node-RED process started (presence-format.js).
//
// Detection, in memory per account and install: two or more runIds taking
// turns (A, B, A) within WINDOW_MS opens an incident; it closes after
// QUIET_MS without a change. One runId replacing another (a restart) is
// not an incident. Retained messages (replays to a new subscription) are
// left out. The map holds at most MAX_ENTRIES installs; an entry not seen
// for WINDOW_MS, with no open incident, is dropped.
//
// Email, only when EMAIL_DUPLICATE_INSTALLS=1: one email to the account's
// address per incident. Before sending, the account is claimed with one
// findOneAndUpdate on duplicateInstallNotice (the incident key, a hash of
// the install and the two runIds, and when): a claim only succeeds for a
// new key and when no such email went to the account in the last
// ACCOUNT_REPEAT_MS, so a restart or a second process never sends the same
// email twice, and an account never gets more than one a day. At most
// DAILY_MAX of these emails go out per UTC day across the site (counted
// from the accounts), so they cannot use up the mail allowance the
// verification and password emails share. The incident is checked again
// just before sending; a failed send gives the claim back, and a sending
// limit also holds these emails for HOLD_MS. No reminder is sent.
//
// Nothing here is stored but the claim; runIds stay in memory, and the
// Admin pages get counts only (summary()).
///////////////////////////////////////////////////////////////////////////
const crypto = require('crypto');
const logger = require('../loaders/logger');
const parseInbound = require('./mqtt-inbound').parse;
const format = require('./presence-format');

const MINUTE_MS = 60 * 1000;
const WINDOW_MS = 30 * MINUTE_MS;
const QUIET_MS = 15 * MINUTE_MS;
const RETRY_MS = 5 * MINUTE_MS;
const HOLD_MS = 60 * MINUTE_MS;
const ACCOUNT_REPEAT_MS = 24 * 60 * MINUTE_MS;
const DAY_MS = 24 * 60 * MINUTE_MS;
const DAILY_MAX = 50;
const MAX_ENTRIES = 50000;
const MAX_RUNS = 8;

const enabledFromEnv = () => process.env.EMAIL_DUPLICATE_INSTALLS === '1';

/** The incident key: a short hash of the install and the two runIds. */
function incidentKey(installId, runs) {
  return crypto
    .createHash('sha256')
    .update(installId + ' ' + runs.slice().sort().join(' '))
    .digest('hex')
    .slice(0, 24);
}

/**
 * The two runIds taking turns in runs (oldest first, no two the same in a
 * row): the first that comes back and the one after it; null if none does.
 */
function alternating(runs) {
  for (let i = 0; i < runs.length; i += 1) {
    if (runs.indexOf(runs[i], i + 1) !== -1) return [runs[i], runs[i + 1]];
  }
  return null;
}

/**
 * Account(): the account model; Mailer(): services/sendemail.js;
 * templates(): services/email-templates.js; i18n(): services/i18n.js;
 * emailEnabled(): whether to email; now(): the clock, a Date.
 */
function createDuplicateInstalls({
  Account = () => require('../models/account'),
  Mailer = () => require('./sendemail'),
  templates = () => require('./email-templates'),
  i18n = () => require('./i18n'),
  emailEnabled = enabledFromEnv,
  now = () => new Date(),
  maxEntries = MAX_ENTRIES,
  dailyMax = DAILY_MAX,
} = {}) {
  // "username installId" -> { username, installId, last, runs: [{ run,
  // at }], seenAt, open, lastChangeAt, key, notified, triedAt }
  const entries = new Map();
  const stats = {
    incidents: 0,
    closed: 0,
    emailsSent: 0,
    emailsFailed: 0,
    notEmailed: 0,
    full: 0,
  };
  let holdUntil = 0;
  let timer = null;

  function closeIfQuiet(entry, time) {
    if (entry.open && time - entry.lastChangeAt >= QUIET_MS) {
      entry.open = false;
      entry.runs = [];
      stats.closed += 1;
    }
  }

  /** Closes quiet incidents and drops entries not seen for WINDOW_MS. */
  function sweep(time = now().getTime()) {
    for (const [id, entry] of entries) {
      closeIfQuiet(entry, time);
      if (!entry.open && time - entry.seenAt >= WINDOW_MS) entries.delete(id);
    }
  }

  /** One presence report: username, installId, runId, at (ms). */
  function observe(username, installId, run, time) {
    const id = username + ' ' + installId;
    let entry = entries.get(id);
    if (!entry) {
      if (entries.size >= maxEntries) sweep(time);
      if (entries.size >= maxEntries) {
        stats.full += 1;
        return null;
      }
      entry = {
        username,
        installId,
        last: null,
        runs: [],
        seenAt: time,
        open: false,
        lastChangeAt: 0,
        key: null,
        notified: false,
        triedAt: 0,
      };
      entries.set(id, entry);
    }
    entry.seenAt = time;
    closeIfQuiet(entry, time);
    if (entry.last === run) return entry;
    if (entry.last !== null) entry.lastChangeAt = time;
    entry.last = run;
    entry.runs = entry.runs
      .filter((r) => time - r.at < WINDOW_MS)
      .concat({ run, at: time })
      .slice(-MAX_RUNS);
    const pair = alternating(entry.runs.map((r) => r.run));
    if (pair && !entry.open) {
      const key = incidentKey(installId, pair);
      entry.open = true;
      entry.lastChangeAt = time;
      stats.incidents += 1;
      // The same two copies again (after a quiet spell): same incident
      if (entry.key !== key) {
        entry.key = key;
        entry.notified = false;
      }
      logger.log(
        'warn',
        '[Presence] Two copies of one Node-RED install are replacing each other'
      );
    }
    return entry;
  }

  /** Whether the incident of entry is still open. */
  function stillOpen(entry) {
    const time = now().getTime();
    closeIfQuiet(entry, time);
    return (
      entry.open &&
      entries.get(entry.username + ' ' + entry.installId) === entry
    );
  }

  function sendAsync(to, email) {
    return new Promise((resolve) => {
      try {
        const MailerClass = Mailer();
        new MailerClass().send(
          to,
          process.env.MAIL_USER,
          email.subject,
          email.text,
          email.html,
          (ok, info) =>
            resolve(ok === true ? 'sent' : (info && info.outcome) || 'failed'),
          { hideAddress: true }
        );
      } catch (e) {
        resolve('failed');
      }
    });
  }

  /** The email in the account's language: { subject, text, html }. */
  function buildEmail(account) {
    const words = i18n().translator(account.language || i18n().FALLBACK);
    const brand = process.env.BRAND;
    const subject = words.t('email.duplicate.subject', { brand });
    const body = templates().render(
      'duplicateInstall',
      {
        subject,
        brand,
        username: account.username,
        fqdn: process.env.WEB_HOSTNAME,
      },
      words
    );
    return { subject, text: body.text, html: body.html };
  }

  /** Emails the account owner about entry's incident, at most once. */
  async function notifyAsync(entry) {
    const time = now();
    if (!emailEnabled()) {
      stats.notEmailed += 1;
      return 'off';
    }
    if (time.getTime() < holdUntil) return 'held';
    const Model = Account();
    const dayStart = new Date(Math.floor(time.getTime() / DAY_MS) * DAY_MS);
    const today = await Model.countDocuments({
      'duplicateInstallNotice.at': { $gte: dayStart },
    });
    if (today >= dailyMax) {
      stats.notEmailed += 1;
      return 'daily limit';
    }
    if (!stillOpen(entry)) return 'closed';
    const key = entry.key;
    const before = await Model.findOneAndUpdate(
      {
        username: entry.username,
        email: { $type: 'string', $ne: '' },
        'duplicateInstallNotice.key': { $ne: key },
        $or: [
          { 'duplicateInstallNotice.at': null },
          {
            'duplicateInstallNotice.at': {
              $lte: new Date(time.getTime() - ACCOUNT_REPEAT_MS),
            },
          },
        ],
      },
      { $set: { duplicateInstallNotice: { at: time, key } } },
      {
        projection: {
          username: 1,
          email: 1,
          language: 1,
          duplicateInstallNotice: 1,
        },
      }
    ).lean();
    // Sent for this incident already, or another email in the last day,
    // or no address
    if (!before) {
      entry.notified = true;
      return 'not claimed';
    }
    const giveBack = () =>
      Model.updateOne(
        { _id: before._id, 'duplicateInstallNotice.key': key },
        before.duplicateInstallNotice && before.duplicateInstallNotice.at
          ? { $set: { duplicateInstallNotice: before.duplicateInstallNotice } }
          : { $unset: { duplicateInstallNotice: 1 } }
      );
    if (!stillOpen(entry)) {
      await giveBack();
      return 'closed';
    }
    const outcome = await sendAsync(before.email, buildEmail(before));
    if (outcome === 'sent') {
      entry.notified = true;
      stats.emailsSent += 1;
      return 'sent';
    }
    stats.emailsFailed += 1;
    if (outcome === 'limit') holdUntil = time.getTime() + HOLD_MS;
    await giveBack();
    logger.log(
      'warn',
      '[Presence] Could not send the two-copies email: ' + outcome
    );
    return outcome;
  }

  /**
   * One MQTT message (the 'message' event arguments); never throws.
   * Resolves what was done about an email, for the tests.
   */
  function handle(topic, message, packet) {
    try {
      if (packet && packet.retain) return null;
      const inbound = parseInbound(topic, message, packet);
      if (!inbound || inbound.kind !== 'presence' || !inbound.payload) {
        return null;
      }
      const installId = format.installIdOf(inbound.clientId);
      if (!installId) return null;
      const read = format.readOnline(inbound.payload);
      if (!read || read.type !== format.NODE_RED || !read.runId) return null;
      const time = now().getTime();
      const entry = observe(inbound.user, installId, read.runId, time);
      if (!entry || !entry.open || entry.notified) return null;
      if (time - entry.triedAt < RETRY_MS) return null;
      entry.triedAt = time;
      return notifyAsync(entry).catch((e) => {
        stats.emailsFailed += 1;
        logger.log(
          'warn',
          '[Presence] Could not send the two-copies email: ' +
            ((e && e.name) || 'error')
        );
        return 'error';
      });
    } catch (e) {
      return null;
    }
  }

  /** Listen to the web app's MQTT client; sweep once a minute. */
  function attach(client) {
    client.on('message', handle);
    if (!timer) {
      timer = setInterval(() => sweep(), MINUTE_MS);
      if (timer.unref) timer.unref();
    }
  }

  /** Counts only, since the app started. */
  function summary() {
    let open = 0;
    for (const entry of entries.values()) if (entry.open) open += 1;
    return Object.assign(
      { emailEnabled: emailEnabled(), open, tracked: entries.size },
      stats
    );
  }

  return { handle, attach, sweep, summary, alternating };
}

module.exports = Object.assign(createDuplicateInstalls(), {
  createDuplicateInstalls,
  incidentKey,
  WINDOW_MS,
  QUIET_MS,
  RETRY_MS,
  ACCOUNT_REPEAT_MS,
});
