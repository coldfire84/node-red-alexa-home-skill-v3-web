'use strict';
///////////////////////////////////////////////////////////////////////////
// Changing an account's email address (POST /account/:user_id). The new
// address is not verified until its owner opens the link sent to it, with
// the same verification tokens as sign-up (models/verifyEmail.js: 12 hours,
// and refused once the account is verified). Each token is for one
// address: a change removes the account's earlier tokens, and a token for
// another address is refused (routes/default.js POST /verify).
//
// The account keeps signing in while the new address is unverified.
// account.emailChange records that the account was verified before the
// change: previous is the last verified address and at is when the latest
// change was made. Both are removed once the new address is verified. That
// address gets a short email saying the address changed, with the new
// address masked.
///////////////////////////////////////////////////////////////////////////
const crypto = require('crypto');
const VerifyEmail = require('../models/verifyEmail');
const logger = require('../loaders/logger');
const i18n = require('./i18n');
const templates = require('./email-templates');

// Where the owner of the old address can ask for help
const CONTACT_EMAIL = 'privacy@cb-net.co.uk';

/** True when a and b are the same address, ignoring case. */
function sameAddress(a, b) {
  return (
    typeof a === 'string' &&
    typeof b === 'string' &&
    a.trim().toLowerCase() === b.trim().toLowerCase()
  );
}

/**
 * An address with its local part hidden after the first character, for
 * an email to another address: "jane@example.com" is "j***@example.com".
 */
function maskAddress(address) {
  const text = String(address || '');
  const at = text.lastIndexOf('@');
  if (at < 1) return '***';
  return text[0] + '***' + text.slice(at);
}

/**
 * True when the account may sign in with its email address unverified:
 * it was verified before the address was changed.
 */
function verifiedBeforeChange(account) {
  return Boolean(
    account && account.emailChange && account.emailChange.previous
  );
}

/**
 * Applies a change of address to account (not saved): the address is
 * unverified, and a verified account records its verified address.
 * Returns the address to tell about the change, or null.
 */
function applyChange(account, newAddress, now = new Date()) {
  const previous = account.isVerified
    ? account.email
    : verifiedBeforeChange(account)
      ? account.emailChange.previous
      : null;
  account.email = newAddress;
  account.isVerified = false;
  if (previous) account.emailChange = { previous, at: now };
  // Back to the last verified address: its owner gets the link instead
  return previous && !sameAddress(previous, newAddress) ? previous : null;
}

/** Sends one email; resolves true when the mailer accepted it. */
function sendAsync(mailer, to, subject, body) {
  return new Promise((resolve) => {
    try {
      mailer.send(
        to,
        process.env.MAIL_USER,
        subject,
        body.text,
        body.html,
        (ok) => resolve(ok === true),
        { hideAddress: true }
      );
    } catch (e) {
      resolve(false);
    }
  });
}

/**
 * The verification token for account's current address. Earlier tokens
 * of the account are removed first, so only the latest link works.
 */
async function newToken(account) {
  await VerifyEmail.deleteMany({ user: account._id });
  const token = new VerifyEmail({
    user: account._id,
    email: account.email,
    token: crypto.randomBytes(16).toString('hex'),
  });
  await token.save();
  return token;
}

/** The email to the old address: { subject, text, html }. */
function buildNotice(account, previous, words, at) {
  const brand = process.env.BRAND;
  const subject = words.t('email.changed.subject', { brand });
  const body = templates.render(
    'emailChanged',
    {
      brand,
      subject,
      username: account.username,
      date: words.formatDateTime(at),
      masked: maskAddress(account.email),
      contact: CONTACT_EMAIL,
      fqdn: process.env.WEB_HOSTNAME,
    },
    words
  );
  return { subject, text: body.text, html: body.html };
}

/**
 * After a change of address has been saved: a verification link to the
 * new address and, when notify is given, the notice to that address.
 * Resolves { verification, notice } (true when sent). Never rejects.
 */
async function sendChangeEmails(account, notify, { mailer, locale }) {
  const sent = { verification: false, notice: false };
  const words = i18n.translator(account.language || locale);
  try {
    const token = await newToken(account);
    const body = mailer.buildVerifyEmail(
      token.token,
      account.username,
      process.env.WEB_HOSTNAME,
      words,
      { change: true }
    );
    sent.verification = await sendAsync(
      mailer,
      account.email,
      words.t('email.verify.changeSubject', { brand: process.env.BRAND }),
      body
    );
  } catch (e) {
    logger.log('error', '[Update User] Verification email not sent', {
      error: e.name,
    });
  }
  if (notify) {
    try {
      const at = (account.emailChange && account.emailChange.at) || new Date();
      const notice = buildNotice(account, notify, words, at);
      sent.notice = await sendAsync(mailer, notify, notice.subject, notice);
    } catch (e) {
      logger.log('error', '[Update User] Address change notice not sent', {
        error: e.name,
      });
    }
  }
  return sent;
}

module.exports = {
  CONTACT_EMAIL,
  sameAddress,
  maskAddress,
  verifiedBeforeChange,
  applyChange,
  newToken,
  sendChangeEmails,
};
