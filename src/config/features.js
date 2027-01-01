'use strict';
///////////////////////////////////////////////////////////////////////////
// The decisions of the feature flags (config/flags.json). Code asks this
// module, never the flags module, so each flag is named in one place (a
// test checks it).
//
// Test accounts: the accounts named in FEATURE_TEST_ACCOUNTS (user names,
// comma-separated, set on the server only) get every account feature at
// its fullest setting (FULLEST), whatever its flag says; every other
// account gets the flag's value. The list is read once per value:
// trimmed, in lower case, blanks and repeats dropped. Sign-up stores user
// names in lower case and a case-insensitive index keeps them unique, so
// comparing in lower case cannot take in another account. A caller with
// no user name for the account (none given, or only an id) gets the
// flag's value: an unknown account is never a test account. The names are
// never logged or shown; Admin shows only how many there are.
//
// enabledFor(key, who) is that decision. Each flag's gate follows one rule:
// gate() with no argument says whether the feature runs at all (on for
// everyone, or for test accounts), for start-up, timers and shared work;
// gate(who), with an account, { username } or a user name, says whether
// it applies to that account.
//
// The flags tied to the privacy notice (NOTICE_FLAGS) are checked twice:
// start-up refuses one whose date rule is not EFFECTIVE in
// services/privacy-notice.js at 00:00 UTC (config/startup.js), and each
// decision below also needs that day to have come, for test accounts too:
// the date is when the notice describing the data and the emails takes
// effect, not a pace for the mail (the mail limits apply to every account
// as before). So no file edit, override, test account or fault can start
// them early. None of them runs in preview mode, which shares the live
// database.
///////////////////////////////////////////////////////////////////////////
const { flags } = require('./flags');

const NOTICE_FLAGS = ['notice-recording', 'unused-account-emails', 'duplicate-bridge-emails'];

// What a test account gets for each account feature
const FULLEST = {
  'notice-recording': true,
  'unused-account-emails': true,
  'duplicate-bridge-emails': true,
  'fast-answers': 'on',
  'google-sensors': 'all',
};
const OFF = { boolean: false, string: 'off' };

/** The day the privacy notice in force takes effect, in milliseconds. */
function noticeEffectiveMs() {
  return Date.parse(require('../services/privacy-notice').EFFECTIVE + 'T00:00:00Z');
}

const settings = () => require('./settings').get();
const preview = () => settings().PREVIEW_MODE === true;

/** Text as the list of test accounts: user names in lower case. */
function parseTestAccounts(text) {
  const names = String(text || '')
    .split(',')
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean);
  return Object.freeze([...new Set(names)]);
}

let parsedFrom = null;
let parsed = Object.freeze([]);
/** FEATURE_TEST_ACCOUNTS as a list, parsed once per value. */
function testAccounts() {
  const raw = String(settings().FEATURE_TEST_ACCOUNTS || '');
  if (raw !== parsedFrom) {
    parsed = parseTestAccounts(raw);
    parsedFrom = raw;
  }
  return parsed;
}

/** Whether who (an account, { username } or a user name) is a test account. */
function isTestAccount(who) {
  const name =
    typeof who === 'string' ? who : who && typeof who === 'object' ? who.username : undefined;
  return typeof name === 'string' && name !== '' && testAccounts().includes(name.toLowerCase());
}

/** Whether a notice flag may apply at all now: its day has come, not a preview. */
const noticeAllows = (key, f) => !NOTICE_FLAGS.includes(key) || (!preview() && f.now() >= noticeEffectiveMs());

/** The flag's own value, from the flags f (a notice flag: off before its day). */
function valueOf(key, f = flags()) {
  const type = typeof FULLEST[key];
  const value = type === 'boolean' ? f.getBooleanValue(key, false) : f.getStringValue(key, OFF[type]);
  return noticeAllows(key, f) ? value : OFF[type];
}

/**
 * The value of key for who: the fullest for a test account (a notice flag
 * still waits for its day), the flag's value for anyone else.
 */
function enabledFor(key, who, f = flags()) {
  if (isTestAccount(who)) return noticeAllows(key, f) ? FULLEST[key] : OFF[typeof FULLEST[key]];
  return valueOf(key, f);
}

/** The widest value any account gets now: the fullest while test accounts are named. */
function widest(key, f = flags()) {
  if (testAccounts().length && noticeAllows(key, f)) return FULLEST[key];
  return valueOf(key, f);
}

/** One on/off feature's gate: gate() or gate(who) (see above). */
function feature(key) {
  const on = (value) => value === true || value === FULLEST[key];
  return Object.freeze({
    gate: (...who) => on(who.length ? enabledFor(key, who[0]) : widest(key)),
    /** Whether it applies to every account (false: test accounts only, or none). */
    forEveryone: () => on(valueOf(key)),
  });
}

/** Records bridges, account history and the add-in version group. */
const recording = feature('notice-recording');

/** The unused-account task may send warnings and start deletions. */
const unusedAccountEmails = feature('unused-account-emails');

/** Emails the owner when 2 copies of one bridge keep replacing each other. */
const duplicateBridgeEmails = feature('duplicate-bridge-emails');

/** Temperature and motion sensors in Google: on all, or for a test account. */
const googleSensors = feature('google-sensors');

/**
 * Sign-up asks for the email address first (routes/signup.js). On unless
 * FLAG_OVERRIDES turns it off, which puts back the form of earlier
 * releases. Not an account feature: there is no account yet, so test
 * accounts do not change it.
 */
const emailFirstSignUp = (f = flags()) => f.getBooleanValue('email-first-sign-up', true) === true;

const MODES = {
  off: { offline: 'off', silent: 'off' },
  log: { offline: 'log', silent: 'log' },
  silent: { offline: 'log', silent: 'on' },
  on: { offline: 'on', silent: 'on' },
};
/**
 * Early answers: the mode of the offline rules (broker, bridges, devices)
 * and of the not-answering rule, each off, log or on.
 * fastAnswersModes(who): that account's (a test account: on);
 * fastAnswersModes(): the widest any account gets, for the work the
 * accounts share.
 */
function fastAnswersModes(...who) {
  const variant = who.length ? enabledFor('fast-answers', who[0]) : widest('fast-answers');
  return Object.assign({}, MODES[variant] || MODES.off);
}

/**
 * Every decision for accounts other than test accounts, from the flags f
 * (by default the app's), for scripts/check-config.js, which evaluates
 * them at other times.
 */
function decisionsWith(f) {
  const modes = MODES[valueOf('fast-answers', f)] || MODES.off;
  return {
    record: valueOf('notice-recording', f),
    unused: valueOf('unused-account-emails', f),
    duplicate: valueOf('duplicate-bridge-emails', f),
    emailFirstSignUp: emailFirstSignUp(f),
    fastAnswers: Object.assign({}, modes),
  };
}

/** The decision for every account but test accounts, of each notice flag, for Admin, Settings. */
const NOTICE_DECISIONS = {
  'notice-recording': () => valueOf('notice-recording'),
  'unused-account-emails': () => valueOf('unused-account-emails'),
  'duplicate-bridge-emails': () => valueOf('duplicate-bridge-emails'),
};

/** What a test account gets of key, as Admin shows it, or undefined. */
const fullestOf = (key) => FULLEST[key];

module.exports = {
  NOTICE_FLAGS,
  NOTICE_DECISIONS,
  noticeEffectiveMs,
  parseTestAccounts,
  testAccounts,
  isTestAccount,
  enabledFor,
  fullestOf,
  recording,
  unusedAccountEmails,
  duplicateBridgeEmails,
  googleSensors,
  emailFirstSignUp,
  fastAnswersModes,
  decisionsWith,
};
