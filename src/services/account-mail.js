'use strict';
const config = require('../config/settings');
///////////////////////////////////////////////////////////////////////////
// The account emails that answer a form: sign-up, lost password and
// verification resend (routes/default.js), and the deletion confirmation
///////////////////////////////////////////////////////////////////////////
// These forms must not tell whether an address has an account. Each route
// gives one answer whatever the account state (answerAsync), never sooner
// than settings.floorMs after the request arrived, so the time taken does
// not tell either. Before it answers, a route admits the email under the
// per-address limits (services/mail/admission.js) and queues it (services/
// mail): the same work for every address. Whether to send, and what, is
// decided later by the sender, in the kind's prepare function below. An
// address with no account is never emailed, apart from the verification
// email of a new account.
//
// The "you already have an account" email also has a site-wide hourly cap
// (settings.existsPerHour), so it adds no capacity to send mail to people
// who did not ask; all mail has an hourly ceiling too, and these emails
// are in its account lane (services/mail-budget.js).
///////////////////////////////////////////////////////////////////////////
const linkTokens = require('./link-tokens');
const preview = require('./preview');
const logger = require('../loaders/logger');
const templates = require('./email-templates');
const { translator } = require('./i18n');
const emailChange = require('./email-change');
const defaults = require('../config/mail-defaults');
const mail = require('./mail');
const admission = require('./mail/admission');
const { NOT_NEEDED } = require('./mail/kinds');
const VerifyEmail = require('../models/verifyEmail');
const LostPassword = require('../models/lostPassword');

const HOUR_MS = defaults.HOUR_MS;

const settings = {
  // The soonest any of the three routes answers
  floorMs: 400,
  // "You already have an account" emails a rolling hour, site-wide
  existsPerHour: defaults.MAIL_EXISTS_PER_HOUR,
  // How long an erasure on Admin waits to say the confirmation was sent
  deletedWaitMs: defaults.CHANGE_NOTICE_WAIT_MS,
};

// Counts since the app started, for the Admin statistics page: the
// account lane's sent and failed (services/mail), and what the limits held
// back
const stats = mail.stats.account;

// The privacy mailbox, named in the deletion confirmation
const PRIVACY_ADDRESS = 'privacy@cb-net.co.uk';

/** The key an address is limited by (services/mail/admission.js). */
const keyOf = admission.keyOf;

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
 * Admits one email of kind to address under the per-address limits, then
 * queues it: resolves true when queued, false when a limit or the queue
 * bound was reached (nothing queued; the answer is the same).
 */
async function queueAsync(kind, address, input) {
  // A preview copy admits nothing (the live app's quotas) and queues
  // nothing (counted by the queue)
  if (preview.enabled()) {
    await mail.send(kind, input);
    return true;
  }
  const limit = require('./mail/kinds').get(kind).admission;
  const reservation = limit ? await admission.admitAsync(address, limit) : null;
  if (limit && !reservation) {
    stats.limited += 1;
    logger.log('info', '[Account Mail] Not queued: a limit was reached', {
      kind,
    });
    return false;
  }
  try {
    await mail.send(
      kind,
      Object.assign({}, input, { admission: reservation || undefined })
    );
    return true;
  } catch (e) {
    await admission.releaseAsync(reservation).catch(() => {});
    if (e instanceof mail.QueueFull) {
      stats.limited += 1;
      logger.log('warn', '[Account Mail] Not queued: the mail queue is full', {
        kind,
      });
      return false;
    }
    throw e;
  }
}

// Mail work waiting or running after its answer
let pending = 0;
let idle = [];

/**
 * What the confirmation of a deletion needs, read before the deletion
 * starts: { to, username, language }, or null when the account has no
 * verified address.
 */
function deletedSnapshot(account) {
  const to = account && emailChange.lastVerifiedAddress(account);
  if (typeof to !== 'string' || to.trim() === '') return null;
  return { to, username: account.username, language: account.language };
}

/**
 * "Your account has been deleted", once the account record is gone (My
 * Account, Admin): queued with only the address, username and language,
 * dropped after 3 days whether sent or not. Resolves 'sent' when the mail
 * server took it within settings.deletedWaitMs, 'not sent' otherwise (it
 * is still tried while it can be), or 'skipped' (no verified address).
 */
async function deletedAsync(snapshot) {
  if (!snapshot) return 'skipped';
  const outcome = await mail.sendAndWait(
    'deleted',
    {
      to: snapshot.to,
      params: { username: snapshot.username },
      locale: snapshot.language || 'en',
    },
    { waitMs: settings.deletedWaitMs }
  );
  if (outcome === 'sent') return 'sent';
  logger.log('warn', '[Account Mail] Deletion confirmation not sent yet');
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
/** Resolves once no mail work is waiting and the queue has sent what it can (tests). */
async function whenIdle() {
  if (pending !== 0) await new Promise((resolve) => idle.push(resolve));
  await mail.whenIdle();
  if (pending !== 0) return whenIdle();
}

/** Waits until the floor after started has passed. */
async function floorAsync(started) {
  const wait = started + settings.floorMs - Date.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
}

/**
 * Answers with status and text (plain text, or JSON when text is an
 * object) no sooner than settings.floorMs after started (ms), then runs
 * job, if given, after the answer.
 */
async function answerAsync(res, started, status, text, job) {
  await floorAsync(started);
  if (text && typeof text === 'object') res.status(status).json(text);
  else res.status(status).type('text/plain').send(text);
  if (job) later(job);
}

const brand = () => config.get().BRAND;
const host = () => config.get().WEB_HOSTNAME;
const Account = () => require('../models/account');
const beingDeleted = (account) =>
  Boolean(account.deleting && account.deleting.at);

/**
 * The verification email for an account not yet verified, with a new link
 * made when it is sent.
 */
function verificationAsync(account, locale) {
  return queueAsync('verify', account.email, {
    to: account.email,
    account: account._id,
    locale,
    key: String(account._id) + ':' + emailChange.revisionOf(account),
  });
}

/**
 * The verification email again (POST /verify-resend), for whatever account
 * has the address typed, if it still needs verifying: decided when sent.
 */
function verificationForAddressAsync(address, locale) {
  return queueAsync('verify', address, {
    to: address,
    locale,
    key: 'address:' + keyOf(address),
  });
}

/** The verify kind's email (services/mail/kinds.js). */
async function prepareVerificationAsync(message) {
  const account = message.account
    ? await Account().findById(message.account)
    : await Account().findOne({ email: message.to });
  // Only an account that still needs verifying, in its language
  if (!account || account.isVerified === true || beingDeleted(account))
    return NOT_NEEDED;
  const { token, hash } = linkTokens.create();
  await VerifyEmail.create({
    user: account._id,
    email: account.email,
    revision: emailChange.revisionOf(account),
    token: hash,
  });
  const text = translator(account.language || message.locale);
  const body = templates.render(
    'verifyEmail',
    {
      token,
      username: account.username,
      fqdn: host(),
      brand: brand(),
      change: false,
    },
    text
  );
  return Object.assign(
    {
      to: account.email,
      account: account._id,
      subject: text.t('email.verify.subject', { brand: brand() }),
    },
    body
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
 * has, to the stored address.
 */
function existingAccountAsync(account, typed, locale) {
  const to = storedAddress(account, typed);
  return queueAsync('signup-existing', to, {
    to,
    account: account._id,
    locale: account.language || locale,
    key: 'address:' + keyOf(to),
  });
}

/**
 * A new password reset link for account, bound to its emailRevision and
 * passwordRevision: resolves the code for the email. Only the code's hash
 * is stored (services/link-tokens.js).
 */
async function newResetLinkAsync(account) {
  const { token, hash } = linkTokens.create();
  await LostPassword.create({
    uuid: hash,
    user: account._id,
    revision: emailChange.revisionOf(account),
    passwordRevision: emailChange.passwordRevisionOf(account),
  });
  return token;
}

/**
 * The signup-existing kind's email. When the account is not verified the
 * email carries a link to set its password instead of a verification
 * link, so that whoever verifies the account also chose its password
 * (someone else may have signed up with this address).
 */
async function prepareExistingAsync(message) {
  const account = await Account().findById(message.account);
  if (!account || beingDeleted(account)) return NOT_NEEDED;
  if (!takeSitePlace(Date.now())) {
    stats.limited += 1;
    logger.log(
      'info',
      '[Account Mail] Not sent: the hourly cap for this email was reached'
    );
    return NOT_NEEDED;
  }
  let uuid = null;
  // As the lost-password route allows: the account's own address, no
  // change under way, and never an unverified superuser
  if (
    account.isVerified !== true &&
    message.to === account.email &&
    !(account.emailChange && account.emailChange.previous) &&
    account.superuser !== true &&
    account.admin !== true
  ) {
    uuid = await newResetLinkAsync(account);
  }
  const text = translator(account.language || message.locale);
  const body = templates.render(
    'existingAccount',
    { username: account.username, fqdn: host(), brand: brand(), uuid },
    text
  );
  return Object.assign(
    {
      to: message.to,
      subject: text.t('email.existing.subject', { brand: brand() }),
    },
    body
  );
}

/** Lost password (POST /lost-password): whether to send, decided when sent. */
function resetAsync(address, locale) {
  return queueAsync('reset', address, {
    to: address,
    locale,
    key: 'address:' + keyOf(address),
  });
}

/**
 * The reset kind's email. The account's own address can reset the
 * password (opening the link shows the address is theirs), unless it is a
 * changed address not yet verified: then only the last verified one can
 * (services/email-change.js). A superuser resets only from a verified one,
 * and the service account never (its password is changed with
 * scripts/rotate-service-password.js). An address two accounts share gets
 * a note with the support contact instead (reset-help).
 */
async function prepareResetAsync(message) {
  const email = message.to;
  const users = await Account()
    .find({
      type: { $ne: 'service' },
      username: { $ne: config.get().MQTT_USER },
      $or: [
        {
          email,
          'emailChange.previous': { $exists: false },
          $or: [{ isVerified: true }, { superuser: { $ne: true } }],
        },
        { 'emailChange.previous': email },
      ],
    })
    .limit(2);
  if (users.length === 0) return NOT_NEEDED;
  if (users.length > 1) {
    logger.log('warn', '[Lost Password] Address matches two accounts', {
      accounts: users.map((u) => String(u._id)),
    });
    const text = translator(message.locale);
    const body = templates.render(
      'resetHelp',
      { fqdn: host(), brand: brand(), contact: emailChange.supportEmail() },
      text
    );
    return Object.assign(
      {
        to: email,
        kind: 'reset-help',
        subject: text.t('email.resetHelp.subject', { brand: brand() }),
      },
      body
    );
  }
  // Bound to the account's emailRevision: once a new address is verified
  // the link resets nothing (a change only started leaves it working)
  const account = users[0];
  const uuid = await newResetLinkAsync(account);
  const text = translator(account.language || message.locale);
  const body = templates.render(
    'resetPassword',
    { uuid, username: account.username, fqdn: host(), brand: brand() },
    text
  );
  return Object.assign(
    {
      to: email,
      account: account._id,
      subject: text.t('email.reset.subject', { brand: brand() }),
    },
    body
  );
}

/** The deleted kind's email. */
async function prepareDeletedAsync(message) {
  const text = translator(message.locale || 'en');
  const subject = text.t('email.inactive.deletedSubject', { brand: brand() });
  const body = templates.render(
    'inactiveAccount',
    {
      kind: 'erased',
      subject,
      brand: brand(),
      username: message.params.username,
      date: text.formatDate(message.createdAt),
      privacy: PRIVACY_ADDRESS,
      fqdn: host(),
    },
    text
  );
  return Object.assign({ to: message.to, subject }, body);
}

module.exports = {
  settings,
  stats,
  keyOf,
  floorAsync,
  answerAsync,
  later,
  whenIdle,
  deletedSnapshot,
  deletedAsync,
  resetSiteCount,
  verificationAsync,
  verificationForAddressAsync,
  existingAccountAsync,
  resetAsync,
  prepareVerificationAsync,
  prepareExistingAsync,
  prepareResetAsync,
  prepareDeletedAsync,
  storedAddress,
};

// The emails of these kinds are rendered here (services/mail/kinds.js);
// through the exports, so they can be replaced in tests
const kinds = require('./mail/kinds');
kinds.provide('signup-existing', (m) => module.exports.prepareExistingAsync(m));
kinds.provide('verify', (m) => module.exports.prepareVerificationAsync(m));
kinds.provide('reset', (m) => module.exports.prepareResetAsync(m));
kinds.provide('deleted', (m) => module.exports.prepareDeletedAsync(m));
