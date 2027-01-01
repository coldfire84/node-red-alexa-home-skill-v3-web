'use strict';
///////////////////////////////////////////////////////////////////////////
// Email-first sign-up (docs/decisions/0010-email-first-sign-up-and-mail-
// queue.md). The sign-up page asks for an email address only, and gives one
// answer for every address. The work is recorded before the answer: a
// pending sign-up for the address (models/signup.js) and a signup-link
// email in the mail queue. The sender then decides, after the answer, what
// the address gets: a link to finish creating the account, or, when an
// account already has the address, the "you already have an account"
// email. Accounts are only made from a link that was opened, so nobody
// can make an account on an address they do not hold.
///////////////////////////////////////////////////////////////////////////
const crypto = require('crypto');
const config = require('../config/settings');
const defaults = require('../config/mail-defaults');
const Signup = require('../models/signup');
const Account = require('../models/account');
const logger = require('../loaders/logger');
const admission = require('./mail/admission');
const linkTokens = require('./link-tokens');
const preview = require('./preview');
const templates = require('./email-templates');
const { translator } = require('./i18n');
const { CASE_INSENSITIVE } = require('./account-indexes');

const KIND = 'signup-link';
const HOUR_MS = defaults.HOUR_MS;

const mail = () => require('./mail');
const accountMail = () => require('./account-mail');

const keyOf = (address) => admission.keyOf(address);

/** The account holding address (its address or the one it is leaving). */
function accountWithAddressAsync(address) {
  return Account.findOne({
    $or: [{ email: address }, { 'emailChange.previous': address }],
  })
    .collation(CASE_INSENSITIVE)
    .select('_id email emailChange');
}

/**
 * A sign-up request for address: admitted under the per-address limits,
 * recorded, and its email queued. Resolves 'queued', or 'limited' when a
 * limit or the queue bound stopped it (nothing queued; the answer is the
 * same). Rejects when the database cannot record it.
 */
async function requestAsync(address, locale, now = new Date()) {
  // A preview copy writes nothing and sends no email (counted by the queue)
  if (preview.enabled()) return mail().send(KIND, { to: address });
  const reservation = await admission.admitAsync(address, KIND, now);
  if (!reservation) {
    accountMail().stats.limited += 1;
    logger.log('info', '[Sign-up] Not queued: a limit was reached');
    return 'limited';
  }
  const addressKey = keyOf(address);
  try {
    // A new generation: links sent for an earlier request stop working
    await Signup.updateOne(
      { addressKey },
      {
        $inc: { generation: 1 },
        $set: {
          email: address,
          language: locale,
          expiresAt: new Date(now.getTime() + defaults.SIGNUP_LINK_LIFETIME_MS),
          tokenHashes: [],
          refused: 0,
        },
        $unset: { consumedAt: 1 },
      },
      { upsert: true }
    );
    await mail().send(KIND, {
      to: address,
      locale,
      admission: reservation,
      key: 'signup:' + addressKey,
    });
    return 'queued';
  } catch (e) {
    await admission.releaseAsync(reservation).catch(() => {});
    if (e instanceof mail().QueueFull) {
      accountMail().stats.limited += 1;
      logger.log('warn', '[Sign-up] Not queued: the mail queue is full');
      return 'limited';
    }
    throw e;
  }
}

// The site-wide count of sign-up link emails in the last hour
let sentTimes = [];
function takeSitePlace(now) {
  sentTimes = sentTimes.filter((at) => at > now - HOUR_MS);
  const perHour =
    config.get().MAIL_SIGNUP_PER_HOUR || defaults.MAIL_SIGNUP_PER_HOUR;
  if (sentTimes.length >= perHour) return false;
  sentTimes.push(now);
  return true;
}
/** Starts the site-wide count again (tests). */
function resetSiteCount() {
  sentTimes = [];
}

/**
 * The signup-link kind's email (services/mail/kinds.js), decided when it
 * is sent. An address an account holds gets "you already have an account"
 * (sent as signup-existing) and its pending sign-up is removed. Otherwise
 * a new link for the current generation: its hash is added to the pending
 * sign-up, so a retried send keeps the links it may already have
 * delivered.
 */
async function prepareAsync(message) {
  const { NOT_NEEDED } = require('./mail/kinds');
  const addressKey = keyOf(message.to);
  const existing = await accountWithAddressAsync(message.to);
  if (existing) {
    await Signup.deleteOne({ addressKey });
    const email = await accountMail().prepareExistingAsync(
      Object.assign({}, message, {
        account: existing._id,
        to: accountMail().storedAddress(existing, message.to),
      })
    );
    return email === NOT_NEEDED
      ? email
      : Object.assign({ kind: 'signup-existing' }, email);
  }
  const now = new Date();
  const pending = await Signup.findOne({
    addressKey,
    consumedAt: { $exists: false },
    expiresAt: { $gt: now },
  }).lean();
  if (!pending) return NOT_NEEDED;
  if (!takeSitePlace(now.getTime())) {
    accountMail().stats.limited += 1;
    logger.log(
      'info',
      '[Sign-up] Not sent: the hourly cap for sign-up emails was reached'
    );
    return NOT_NEEDED;
  }
  const { token, hash } = linkTokens.create();
  const added = await Signup.updateOne(
    {
      _id: pending._id,
      generation: pending.generation,
      consumedAt: { $exists: false },
    },
    {
      $push: {
        tokenHashes: { $each: [hash], $slice: -defaults.SIGNUP_MAX_LINKS },
      },
    }
  );
  if (added.matchedCount !== 1) return NOT_NEEDED;
  const text = translator(pending.language || message.locale);
  const brand = config.get().BRAND;
  const body = templates.render(
    'signupLink',
    { brand, fqdn: config.get().WEB_HOSTNAME, token },
    text
  );
  return Object.assign(
    { to: pending.email, subject: text.t('email.signup.subject', { brand }) },
    body
  );
}

/** The pending sign-up a link's code opens, or null. Writes nothing. */
async function findAsync(token, now = new Date()) {
  const hash = linkTokens.storedValueOf(token);
  if (!hash) return null;
  const pending = await Signup.findOne({
    tokenHashes: hash,
    consumedAt: { $exists: false },
    expiresAt: { $gt: now },
  }).lean();
  return pending ? Object.assign(pending, { hash }) : null;
}

// The finish cookie: an HMAC of the link's hash under the cookie secret,
// set when the form is shown and checked when it is sent, so the form
// cannot be sent from another site (docs/decisions/0010)
const FINISH_COOKIE = 'signup_finish';
const FINISH_PATH = '/new-user/finish';
function cookieValue(hash, secret = config.get().COOKIE_SECRET || '') {
  return crypto
    .createHmac('sha256', secret)
    .update('signup-finish:' + hash)
    .digest('base64url');
}
function cookieMatches(given, hash) {
  if (typeof given !== 'string') return false;
  const a = Buffer.from(given);
  const b = Buffer.from(cookieValue(hash));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Counts a refused finish; at SIGNUP_MAX_REFUSED the sign-up is removed. */
async function refuseAsync(pending) {
  const after = await Signup.findOneAndUpdate(
    { _id: pending._id },
    { $inc: { refused: 1 } },
    { returnDocument: 'after' }
  ).lean();
  if (after && after.refused >= defaults.SIGNUP_MAX_REFUSED)
    await Signup.deleteOne({ _id: pending._id });
}

/**
 * Uses the link, once: the one request that sets consumedAt goes on.
 * Resolves true for that request.
 */
async function consumeAsync(pending, now = new Date()) {
  const won = await Signup.updateOne(
    {
      _id: pending._id,
      tokenHashes: pending.hash,
      generation: pending.generation,
      consumedAt: { $exists: false },
      expiresAt: { $gt: now },
    },
    { $set: { consumedAt: now } }
  );
  return won.modifiedCount === 1;
}

/** Gives the link back after the account could not be made. */
function releaseAsync(pending) {
  return Signup.updateOne(
    { _id: pending._id, consumedAt: { $exists: true } },
    { $unset: { consumedAt: 1 } }
  );
}

/** Removes a pending sign-up: finished, or its address has an account. */
function removeAsync(pending) {
  return Signup.deleteOne({ _id: pending._id });
}

module.exports = {
  KIND,
  FINISH_COOKIE,
  FINISH_PATH,
  requestAsync,
  prepareAsync,
  findAsync,
  cookieValue,
  cookieMatches,
  refuseAsync,
  consumeAsync,
  releaseAsync,
  removeAsync,
  resetSiteCount,
};
