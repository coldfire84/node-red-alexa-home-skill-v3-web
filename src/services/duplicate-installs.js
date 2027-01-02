'use strict';
const config = require('../config/settings');
///////////////////////////////////////////////////////////////////////////
// Two copies of one Node-RED install replacing each other
///////////////////////////////////////////////////////////////////////////
// Two copies of an install (a restored backup, a copied folder) share its
// MQTT client ID. The broker keeps the newest connection and drops the
// other without publishing its Last Will, so both keep reconnecting and
// taking over from each other. Each copy says, in its availability message,
// a runId made when its Node-RED process started (presence-format.js).
//
// Detection, in memory per account and install: one runId, then another,
// then the first again (A, B, A, repeats of one runId counted once) within
// WINDOW_MS opens an incident; it closes after QUIET_MS without a change.
// One runId replacing another (a restart) is not an incident, nor is A, B,
// C, A. Retained messages (replays to a new subscription) are left out.
// The map holds at most MAX_ENTRIES installs, and at most
// MAX_PER_ACCOUNT for one account (any user may publish availability for any
// client ID of their own), so one account cannot fill it; new ones are not
// tracked while either is full. A timer drops entries not seen for
// WINDOW_MS with no open incident.
//
// Email, only when EMAIL_DUPLICATE_INSTALLS=1: an account gets at most one
// such email every REPEAT_MS (7 days), whatever the install or incident,
// and only to an active account with a verified address. Each send:
//   1. reserves the account: duplicateInstallNotice.reservedAt, set only
//      when sentAt is over REPEAT_MS old (or unset) and no reservation is
//      under RESERVATION_MS old, so a restart or a second process never
//      sends it twice;
//   2. builds the email, checks the incident is still open, and takes a
//      slot of the day (models/daily-count.js: one $inc while under
//      DAILY_MAX, so at most DAILY_MAX go out per UTC day across the site,
//      leaving room for the verification and password emails);
//   3. sends. Sent, or a failure that does not say the mail server
//      refused it (it may have been sent): sentAt is set, never retried.
//      Refused or a sending limit: the reservation is released (a limit
//      also holds these emails for HOLD_MS). Any failure before the mailer
//      is called also releases it.
// One send at a time per account. No reminder is sent.
//
// Nothing here is stored but reservedAt and sentAt; runIds stay in memory,
// and the Admin pages get counts only (summary()).
///////////////////////////////////////////////////////////////////////////
const logger = require('../loaders/logger');
const parseInbound = require('./mqtt-inbound').parse;
const format = require('./presence-format');

const MINUTE_MS = 60 * 1000;
const WINDOW_MS = 30 * MINUTE_MS;
const QUIET_MS = 15 * MINUTE_MS;
const RETRY_MS = 5 * MINUTE_MS;
const HOLD_MS = 60 * MINUTE_MS;
const REPEAT_MS = 7 * 24 * 60 * MINUTE_MS;
const RESERVATION_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * 60 * MINUTE_MS;
const DAILY_MAX = 50;
const MAX_ENTRIES = 50000;
// As node-red-clients.js MAX_CLIENTS
const MAX_PER_ACCOUNT = 20;
const MAX_RUNS = 8;

// The flag duplicate-bridge-emails (config/features.js): emailEnabled()
// whether any account may be emailed (shared work only),
// emailEnabled(username) whether it emails this account, asked again
// before each send (an early-access account at once)
const enabledFromEnv = (...who) =>
  require('../config/features').accountOrAnyone(require('../config/features').duplicateBridgeEmails, who);

/**
 * Whether runs (oldest first, no two the same in a row) has A, B, A one
 * after the other.
 */
function alternating(runs) {
  for (let i = 0; i + 2 < runs.length; i += 1) {
    if (runs[i] === runs[i + 2]) return true;
  }
  return false;
}

/**
 * Account(): the account model; Mailer(): a mailer class (services/mail);
 * templates(): services/email-templates.js; i18n(): services/i18n.js;
 * emailEnabled(): whether to email; now(): the clock, a Date.
 */
function createDuplicateInstalls({
  Account = () => require('../models/account'),
  Mailer = () => require('./mail').mailerClass('duplicate-bridge'),
  templates = () => require('./email-templates'),
  i18n = () => require('./i18n'),
  DailyCount = () => require('../models/daily-count'),
  emailEnabled = enabledFromEnv,
  now = () => new Date(),
  maxEntries = MAX_ENTRIES,
  maxPerAccount = MAX_PER_ACCOUNT,
  dailyMax = DAILY_MAX,
} = {}) {
  // "username installId" -> { username, installId, last, runs: [{ run,
  // at }], seenAt, open, lastChangeAt, notified, triedAt }
  const entries = new Map();
  // username -> how many of its installs are in entries
  const perAccount = new Map();
  // Accounts with a send under way
  const sending = new Set();
  // username + installId -> when its last incident closed (ms), oldest
  // first, kept for WINDOW_MS (recentIncident())
  const closedAt = new Map();
  const stats = {
    incidents: 0,
    closed: 0,
    emailsSent: 0,
    emailsFailed: 0,
    emailsUncertain: 0,
    notEmailed: 0,
    full: 0,
    accountFull: 0,
  };
  let holdUntil = 0;
  let timer = null;

  function closeIfQuiet(entry, time) {
    if (entry.open && time - entry.lastChangeAt >= QUIET_MS) {
      entry.open = false;
      entry.runs = [];
      stats.closed += 1;
      const id = entry.username + ' ' + entry.installId;
      closedAt.delete(id);
      while (closedAt.size >= maxEntries)
        closedAt.delete(closedAt.keys().next().value);
      closedAt.set(id, time);
    }
  }

  /**
   * Whether the install has an incident open, or had one that closed in the
   * last WINDOW_MS (services/fast-answers.js: its empty messages may be one
   * copy's close, not the install going).
   */
  function recentIncident(username, installId) {
    const time = now().getTime();
    const id = username + ' ' + installId;
    const entry = entries.get(id);
    if (entry) {
      closeIfQuiet(entry, time);
      if (entry.open) return true;
    }
    const at = closedAt.get(id);
    return at !== undefined && time - at < WINDOW_MS;
  }

  /** Closes quiet incidents and drops entries not seen for WINDOW_MS. */
  function sweep(time = now().getTime()) {
    for (const [id, at] of closedAt) {
      if (time - at < WINDOW_MS) break;
      closedAt.delete(id);
    }
    for (const [id, entry] of entries) {
      closeIfQuiet(entry, time);
      if (!entry.open && time - entry.seenAt >= WINDOW_MS) {
        entries.delete(id);
        const left = (perAccount.get(entry.username) || 1) - 1;
        if (left > 0) perAccount.set(entry.username, left);
        else perAccount.delete(entry.username);
      }
    }
  }

  /** One availability report: username, installId, runId, at (ms). */
  function observe(username, installId, run, time) {
    const id = username + ' ' + installId;
    let entry = entries.get(id);
    if (!entry) {
      if (entries.size >= maxEntries) {
        stats.full += 1;
        return null;
      }
      const tracked = perAccount.get(username) || 0;
      if (tracked >= maxPerAccount) {
        stats.accountFull += 1;
        return null;
      }
      perAccount.set(username, tracked + 1);
      entry = {
        username,
        installId,
        last: null,
        runs: [],
        seenAt: time,
        open: false,
        lastChangeAt: 0,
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
    if (!entry.open && alternating(entry.runs.map((r) => r.run))) {
      entry.open = true;
      entry.notified = false;
      entry.lastChangeAt = time;
      stats.incidents += 1;
      logger.log(
        'warn',
        '[Availability] Two copies of one Node-RED install are replacing each other'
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
          require('./mail-from').fromAddress(),
          email.subject,
          email.text,
          email.html,
          (ok, info) =>
            resolve(ok === true ? 'sent' : (info && info.outcome) || 'failed'),
          // Service mail: the operational lane (services/mail-budget.js)
          { hideAddress: true, lane: 'operational' }
        );
      } catch (e) {
        // Thrown before the mail server was reached
        resolve('not sent');
      }
    });
  }

  /** The email in the account's language: { subject, text, html }. */
  function buildEmail(account) {
    const words = i18n().translator(account.language || i18n().FALLBACK);
    const brand = config.get().BRAND;
    const subject = words.t('email.duplicate.subject', { brand });
    const body = templates().render(
      'duplicateInstall',
      {
        subject,
        brand,
        username: account.username,
        fqdn: config.get().WEB_HOSTNAME,
      },
      words
    );
    return { subject, text: body.text, html: body.html };
  }

  /**
   * Takes one of the day's DAILY_MAX slots; false when none is left. One
   * update per try: the day's document is made by the first.
   */
  async function reserveSlotAsync(time) {
    if (dailyMax <= 0) return false;
    const day = new Date(Math.floor(time.getTime() / DAY_MS) * DAY_MS);
    const _id = 'duplicate-install-email:' + day.toISOString().slice(0, 10);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const doc = await DailyCount()
          .findOneAndUpdate(
            { _id, count: { $lt: dailyMax } },
            { $inc: { count: 1 }, $setOnInsert: { day } },
            { upsert: true, new: true }
          )
          .lean();
        return Boolean(doc);
      } catch (e) {
        // The day is full (the insert of a full day's document is refused),
        // or another process made the document first: try once more
        if (!(e && e.code === 11000)) throw e;
      }
    }
    return false;
  }

  /** Emails the account owner about entry's incident, at most once. */
  async function notifyAsync(entry) {
    const time = now();
    if (!emailEnabled(entry.username)) {
      stats.notEmailed += 1;
      return 'off';
    }
    if (time.getTime() < holdUntil) return 'held';
    if (sending.has(entry.username)) return 'in flight';
    sending.add(entry.username);
    try {
      if (!stillOpen(entry)) return 'closed';
      const Model = Account();
      const claim = await Model.findOneAndUpdate(
        {
          username: entry.username,
          active: { $ne: false },
          isVerified: true,
          email: { $type: 'string', $ne: '' },
          $and: [
            {
              $or: [
                { 'duplicateInstallNotice.sentAt': null },
                {
                  'duplicateInstallNotice.sentAt': {
                    $lte: new Date(time.getTime() - REPEAT_MS),
                  },
                },
              ],
            },
            {
              $or: [
                { 'duplicateInstallNotice.reservedAt': null },
                {
                  'duplicateInstallNotice.reservedAt': {
                    $lte: new Date(time.getTime() - RESERVATION_MS),
                  },
                },
              ],
            },
          ],
        },
        { $set: { 'duplicateInstallNotice.reservedAt': time } },
        { projection: { username: 1, email: 1, language: 1 } }
      ).lean();
      // Emailed in the last 7 days, being emailed, or not to be emailed
      if (!claim) {
        entry.notified = true;
        return 'not claimed';
      }
      const release = () =>
        Model.updateOne(
          { _id: claim._id, 'duplicateInstallNotice.reservedAt': time },
          { $unset: { 'duplicateInstallNotice.reservedAt': 1 } }
        );
      // The account found is the one emailed: checked again by its name
      if (!emailEnabled(claim.username)) {
        await release();
        stats.notEmailed += 1;
        return 'off';
      }
      let email;
      try {
        email = buildEmail(claim);
      } catch (e) {
        await release();
        throw e;
      }
      if (!stillOpen(entry)) {
        await release();
        return 'closed';
      }
      let slot;
      try {
        slot = await reserveSlotAsync(time);
      } catch (e) {
        await release();
        throw e;
      }
      if (!slot) {
        await release();
        stats.notEmailed += 1;
        return 'daily limit';
      }
      const outcome = await sendAsync(claim.email, email);
      if (['refused', 'limit', 'not sent'].includes(outcome)) {
        stats.emailsFailed += 1;
        if (outcome === 'limit') holdUntil = time.getTime() + HOLD_MS;
        await release();
        logger.log(
          'warn',
          '[Availability] Could not send the two-copies email: ' + outcome
        );
        return outcome;
      }
      // Sent, or perhaps sent: never sent again
      await Model.updateOne(
        { _id: claim._id },
        {
          $set: { 'duplicateInstallNotice.sentAt': time },
          $unset: { 'duplicateInstallNotice.reservedAt': 1 },
        }
      );
      entry.notified = true;
      if (outcome === 'sent') {
        stats.emailsSent += 1;
        return 'sent';
      }
      stats.emailsUncertain += 1;
      logger.log(
        'warn',
        '[Availability] The two-copies email may not have been sent: ' + outcome
      );
      return 'uncertain';
    } finally {
      sending.delete(entry.username);
    }
  }

  /**
   * One MQTT message (the 'message' event arguments); never throws.
   * Resolves what was done about an email, for the tests.
   */
  function handle(topic, message, packet) {
    try {
      if (packet && packet.retain) return null;
      const inbound = parseInbound(topic, message, packet);
      if (!inbound || inbound.kind !== 'availability' || !inbound.payload) {
        return null;
      }
      const installId = format.installIdOf(inbound.clientId, inbound.user);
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
          '[Availability] Could not send the two-copies email: ' +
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

  return { handle, attach, sweep, summary, reserveSlotAsync, recentIncident };
}

module.exports = Object.assign(createDuplicateInstalls(), {
  createDuplicateInstalls,
  alternating,
  WINDOW_MS,
  QUIET_MS,
  RETRY_MS,
  REPEAT_MS,
  DAILY_MAX,
  MAX_PER_ACCOUNT,
});
