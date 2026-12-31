'use strict';
const config = require('../config/settings');
///////////////////////////////////////////////////////////////////////////
// The account emails that answer a form: sign-up, lost password and
// verification resend (routes/default.js)
///////////////////////////////////////////////////////////////////////////
// These forms must not tell whether an address has an account. Each route
// gives one answer whatever the account state (answerAsync), never sooner
// than settings.floorMs after the request arrived, so the time taken does
// not tell either, and the mail work (looking accounts up where the answer
// does not need it, making links, the limits, sending) runs after the
// answer (later). An address with no account is never emailed, apart from
// the verification email of a new account.
//
// Limits, per address (keyOf: an HMAC of the lower-cased address under a
// server secret, stored in "mailsends" for a day, never the address): at
// most one email of each kind every 15 minutes, and five of all kinds
// together a day. Past them nothing is sent and the answer is the same.
// The "you already have an account" email, new in 0.60, also has a
// site-wide hourly cap (settings.existsPerHour), so it adds no capacity to
// send mail to people who did not ask; all mail has an hourly ceiling too,
// and these emails are in its account lane (services/mail-budget.js).
///////////////////////////////////////////////////////////////////////////
const crypto = require('crypto');
const logger = require('../loaders/logger');
const Mailer = require('./sendemail');
const templates = require('./email-templates');
const { translator } = require('./i18n');
const emailChange = require('./email-change');
const MailSend = require('../models/mail-send');
const VerifyEmail = require('../models/verifyEmail');
const LostPassword = require('../models/lostPassword');

const mailer = new Mailer();
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const settings = {
  // The soonest any of the three routes answers
  floorMs: 400,
  // One email of a kind per address in this time
  kindGapMs: 15 * MINUTE_MS,
  // Emails of all kinds per address a day
  perAddressPerDay: 5,
  // "You already have an account" emails a rolling hour, site-wide
  existsPerHour: 20,
  // Waits between tries of the deletion confirmation
  deletedRetryMs: [1000, 3000],
};

// Counts since the app started, for the Admin statistics page
const stats = { sent: 0, failed: 0, limited: 0, deletedNotSent: 0 };

// The privacy mailbox, named in the deletion confirmation
const PRIVACY_ADDRESS = 'privacy@cb-net.co.uk';

// The HMAC key: MAIL_LIMIT_SECRET or COOKIE_SECRET; without either, one
// made for this process (the limits then start again after a restart)
let secret;
function secretOf() {
  if (!secret)
    secret =
      config.get().MAIL_LIMIT_SECRET ||
      config.get().COOKIE_SECRET ||
      crypto.randomBytes(32).toString('hex');
  return secret;
}

/** The key an address is limited by. */
function keyOf(address) {
  return crypto
    .createHmac('sha256', secretOf())
    .update(String(address).trim().toLowerCase())
    .digest('hex');
}

// The site-wide count of "already have an account" emails
let existsTimes = [];
function takeSitePlace(now) {
  existsTimes = existsTimes.filter((at) => at > now - HOUR_MS);
  if (existsTimes.length >= settings.existsPerHour) return false;
  existsTimes.push(now);
  return true;
}
/** Starts the site-wide count again (tests). */
function resetSiteCount() {
  existsTimes = [];
}

/**
 * The reservation (truthy, its id) when an email of this kind may go to
 * this address now, and it is counted; false when a limit is reached
 * (nothing is counted). Two requests at the same moment may both be
 * refused, never both sent past a limit.
 */
async function allowAsync(address, kind, now = new Date()) {
  const key = keyOf(address);
  const mine = await MailSend.create({ address: key, kind, at: now });
  const [sameKind, today] = await Promise.all([
    MailSend.countDocuments({
      address: key,
      kind,
      at: { $gt: new Date(now.getTime() - settings.kindGapMs) },
    }),
    MailSend.countDocuments({
      address: key,
      at: { $gt: new Date(now.getTime() - DAY_MS) },
    }),
  ]);
  let ok = sameKind <= 1 && today <= settings.perAddressPerDay;
  if (ok && kind === 'exists' && !takeSitePlace(now.getTime())) ok = false;
  if (!ok) {
    await MailSend.deleteOne({ _id: mine._id });
    stats.limited += 1;
    logger.log('info', '[Account Mail] Not sent: a limit was reached', {
      kind,
    });
  }
  return ok ? mine._id : false;
}

// A send that certainly did not go (the hourly ceiling, or a refusal from
// the mail server) gives its place in the address limits back, so the
// person can ask again; one that may have gone (no answer) keeps it
const NOT_SENT = new Set(['limit', 'refused']);
async function releaseAsync(reservation) {
  if (reservation) await MailSend.deleteOne({ _id: reservation });
}

// The email's name in the log
const LABELS = {
  verify: 'Verification email',
  reset: 'Password reset email',
  resetHelp: 'Password reset help email',
  exists: 'Existing account email',
  deleted: 'Deletion confirmation email',
};

/**
 * Sends one email; resolves true when the mail server took it. The log
 * has the outcome and the account id, never the address. reservation:
 * allowAsync's, given back when the email certainly did not go.
 */
async function sendAsync(to, subject, body, kind, account, reservation) {
  const sent = await deliverAsync(to, subject, body, kind, account);
  if (!sent.ok && NOT_SENT.has(sent.outcome)) await releaseAsync(reservation);
  return sent.ok;
}
function deliverAsync(to, subject, body, kind, account) {
  const meta = account ? { account: String(account._id) } : {};
  return new Promise((resolve) => {
    mailer.send(
      to,
      require('./mail-from').fromAddress(),
      subject,
      body.text,
      body.html,
      (ok, info) => {
        if (ok) {
          stats.sent += 1;
          logger.log('info', '[Account Mail] ' + LABELS[kind] + ' sent', meta);
        } else {
          stats.failed += 1;
          logger.log(
            'error',
            '[Account Mail] ' + LABELS[kind] + ' not sent',
            meta
          );
        }
        resolve({ ok: Boolean(ok), outcome: info && info.outcome });
      }
    );
  });
}

// Mail work waiting or running after its answer
let pending = 0;
let idle = [];
/**
 * What the confirmation of a deletion needs, read before the deletion
 * starts and held in memory only: { to, username, language }, or null when
 * the account has no verified address.
 */
function deletedSnapshot(account) {
  const to = account && emailChange.lastVerifiedAddress(account);
  if (typeof to !== 'string' || to.trim() === '') return null;
  return { to, username: account.username, language: account.language };
}

/**
 * "Your account has been deleted", once the account record is gone (My
 * Account, Admin): resolves 'sent', 'not sent' or 'skipped' (no verified
 * address). Writes nothing: no send record, no queue, so no address is
 * kept. A few tries a little apart; then only a count is logged.
 */
async function deletedAsync(snapshot, at = new Date()) {
  if (!snapshot) return 'skipped';
  const text = translator(snapshot.language || 'en');
  const subject = text.t('email.inactive.deletedSubject', { brand: brand() });
  const body = templates.render(
    'inactiveAccount',
    {
      kind: 'erased',
      subject,
      brand: brand(),
      username: snapshot.username,
      date: text.formatDate(at),
      privacy: PRIVACY_ADDRESS,
      fqdn: host(),
    },
    text
  );
  for (let attempt = 0; ; attempt += 1) {
    const sent = await deliverAsync(snapshot.to, subject, body, 'deleted');
    if (sent.ok) return 'sent';
    const wait = settings.deletedRetryMs[attempt];
    if (wait === undefined || sent.outcome === 'refused') break;
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
  stats.deletedNotSent += 1;
  logger.log('warn', '[Account Mail] Deletion confirmation not sent', {
    notSent: stats.deletedNotSent,
  });
  return 'not sent';
}

/** Runs job after the current answer has gone; its failure is logged. */
function later(job) {
  pending += 1;
  setImmediate(async () => {
    try {
      await job();
    } catch (e) {
      logger.log('error', '[Account Mail] Mail work failed: ' + e.message);
    } finally {
      pending -= 1;
      if (pending === 0) {
        const waiting = idle;
        idle = [];
        waiting.forEach((resolve) => resolve());
      }
    }
  });
}
/** Resolves once no mail work is waiting (tests). */
function whenIdle() {
  return pending === 0
    ? Promise.resolve()
    : new Promise((resolve) => idle.push(resolve));
}

/**
 * Answers with status and text (plain text, or JSON when text is an
 * object) no sooner than settings.floorMs after started (ms), then runs
 * job, if given, after the answer.
 */
async function answerAsync(res, started, status, text, job) {
  const wait = started + settings.floorMs - Date.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  if (text && typeof text === 'object') res.status(status).json(text);
  else res.status(status).type('text/plain').send(text);
  if (job) later(job);
}

const brand = () => config.get().BRAND;
const host = () => config.get().WEB_HOSTNAME;

/**
 * The verification email for an account not yet verified, to its address,
 * with a new link.
 */
async function verificationAsync(account, locale) {
  const reservation = await allowAsync(account.email, 'verify');
  if (!reservation) return false;
  const token = new VerifyEmail({
    user: account,
    email: account.email,
    revision: emailChange.revisionOf(account),
    token: crypto.randomBytes(16).toString('hex'),
  });
  await token.save();
  const text = translator(locale);
  const body = mailer.buildVerifyEmail(
    token.token,
    account.username,
    host(),
    text
  );
  return sendAsync(
    account.email,
    text.t('email.verify.subject', { brand: brand() }),
    body,
    'verify',
    account,
    reservation
  );
}

// The account's address that matches the one typed (ignoring case): its
// address, or the one it is changing away from
function storedAddress(account, typed) {
  const want = String(typed).toLowerCase();
  if (String(account.email).toLowerCase() === want) return account.email;
  const previous = account.emailChange && account.emailChange.previous;
  return typeof previous === 'string' && previous.toLowerCase() === want
    ? previous
    : account.email;
}

/**
 * "You already have an account", for a sign-up with an address an account
 * has, to the stored address. When the account is not verified the email
 * carries a link to set its password instead of a verification link, so
 * that whoever verifies the account also chose its password (someone else
 * may have signed up with this address).
 */
async function existingAccountAsync(account, typed, locale) {
  const to = storedAddress(account, typed);
  const reservation = await allowAsync(to, 'exists');
  if (!reservation) return false;
  let uuid = null;
  // As the lost-password route allows: the account's own address, no
  // change under way, and never an unverified superuser
  if (
    account.isVerified !== true &&
    to === account.email &&
    !(account.emailChange && account.emailChange.previous) &&
    account.superuser !== true &&
    account.admin !== true
  ) {
    const link = new LostPassword({
      user: account,
      revision: emailChange.revisionOf(account),
      passwordRevision: emailChange.passwordRevisionOf(account),
    });
    await link.save();
    uuid = link.uuid;
  }
  const text = translator(account.language || locale);
  const body = templates.render(
    'existingAccount',
    { username: account.username, fqdn: host(), brand: brand(), uuid },
    text
  );
  return sendAsync(
    to,
    text.t('email.existing.subject', { brand: brand() }),
    body,
    'exists',
    account,
    reservation
  );
}

/** The password reset email, to the address asked for. */
async function resetAsync(account, to, locale) {
  const reservation = await allowAsync(to, 'reset');
  if (!reservation) return false;
  const link = new LostPassword({
    user: account,
    revision: emailChange.revisionOf(account),
    passwordRevision: emailChange.passwordRevisionOf(account),
  });
  await link.save();
  const text = translator(account.language || locale);
  const body = mailer.buildLostPasswordBody(
    link.uuid,
    account.username,
    host(),
    text
  );
  return sendAsync(
    to,
    text.t('email.reset.subject', { brand: brand() }),
    body,
    'reset',
    account,
    reservation
  );
}

/**
 * Lost password for an address two accounts share (one has it, the other
 * is changing away from it): no link, a note with the support contact.
 */
async function resetHelpAsync(to, locale) {
  const reservation = await allowAsync(to, 'reset');
  if (!reservation) return false;
  const text = translator(locale);
  const body = templates.render(
    'resetHelp',
    { fqdn: host(), brand: brand(), contact: emailChange.supportEmail() },
    text
  );
  return sendAsync(
    to,
    text.t('email.resetHelp.subject', { brand: brand() }),
    body,
    'resetHelp',
    null,
    reservation
  );
}

module.exports = {
  settings,
  stats,
  keyOf,
  allowAsync,
  answerAsync,
  later,
  whenIdle,
  deletedSnapshot,
  deletedAsync,
  resetSiteCount,
  verificationAsync,
  existingAccountAsync,
  resetAsync,
  resetHelpAsync,
};
