'use strict';
///////////////////////////////////////////////////////////////////////////
// The rule for every new password: the sign-up finish page, reset by link,
// change on My Account and scripts/reset-admin-password.js. Sign-in never
// checks it, so existing passwords keep working until they are changed.
//
// NIST SP 800-63B-4 and the OWASP Authentication Cheat Sheet: at least
// PASSWORD_MIN_CHARS characters, counted as Unicode code points; no
// composition rules; any printable character and the space (control
// characters, line breaks among them, are refused); no trimming,
// truncation or normalisation; and a breached-password check
// (services/breached-passwords). The stored hash (PBKDF2-HMAC-SHA256)
// takes the whole password; the maximum only bounds the work per request.
// A password with spaces and non-ASCII characters works on the website,
// the add-in's device list and the broker (test/features/60-passwords-
// with-any-characters.test.js, test/broker).
///////////////////////////////////////////////////////////////////////////
const logger = require('../loaders/logger');
const {
  PASSWORD_MIN_CHARS,
  PASSWORD_MAX_CHARS,
} = require('../config/mail-defaults');

// Control characters (C0, DEL and C1) and lone surrogates
const NOT_PRINTABLE = /[\p{Cc}\p{Cs}]/u;

/** The message key for what is wrong with a new password, or null. */
function problemOf(password) {
  if (typeof password !== 'string' || password.length === 0)
    return 'api.passwordMissing';
  if (NOT_PRINTABLE.test(password)) return 'api.passwordCharacters';
  const chars = [...password].length;
  if (chars < PASSWORD_MIN_CHARS || chars > PASSWORD_MAX_CHARS)
    return 'api.passwordLength';
  return null;
}

// The check in use; tests replace it (setChecker)
let checker = null;
const current = () => checker || require('./breached-passwords');
/** Replaces the breached-password check (tests); null puts it back. */
function setChecker(replacement) {
  checker = replacement;
}

/**
 * The message key for a new password that may not be used, or null when
 * it may. The breached check fails open: when it is unavailable the
 * password is accepted and one line is logged, with nothing about it.
 */
async function problemAsync(password) {
  const found = problemOf(password);
  if (found) return found;
  let verdict;
  try {
    verdict = await current().checkPassword(password);
  } catch (e) {
    verdict = 'unavailable';
  }
  if (verdict === 'breached') return 'api.passwordBreached';
  if (verdict !== 'ok')
    logger.log(
      'warn',
      '[Password] The breached-password check was unavailable: password accepted'
    );
  return null;
}

module.exports = {
  problemOf,
  problemAsync,
  setChecker,
  PASSWORD_MIN_CHARS,
  PASSWORD_MAX_CHARS,
};
