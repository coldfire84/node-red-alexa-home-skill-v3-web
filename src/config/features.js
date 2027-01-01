'use strict';
///////////////////////////////////////////////////////////////////////////
// One decision function per feature flag (config/flags.json). Code asks
// these, never the flags module, so each flag is named in one place (a
// test checks it).
//
// The flags tied to the privacy notice (NOTICE_FLAGS) are checked twice:
// start-up refuses one whose date rule is not EFFECTIVE in
// services/privacy-notice.js at 00:00 UTC (config/startup.js), and each
// decision below also needs that day to have come, so no file edit,
// override or fault can start them early. None of them runs in preview
// mode, which shares the live database.
///////////////////////////////////////////////////////////////////////////
const { flags } = require('./flags');

const NOTICE_FLAGS = ['notice-recording', 'unused-account-emails', 'duplicate-bridge-emails'];

/** The day the privacy notice in force takes effect, in milliseconds. */
function noticeEffectiveMs() {
  return Date.parse(require('../services/privacy-notice').EFFECTIVE + 'T00:00:00Z');
}

const preview = () => require('./settings').get().PREVIEW_MODE === true;

function noticeFlag(key, f = flags()) {
  return !preview() && f.getBooleanValue(key, false) === true && f.now() >= noticeEffectiveMs();
}

/** Records bridges, account history and the add-in version group. */
const recordNoticeData = () => noticeFlag('notice-recording');

/** The unused-account task may send warnings and start deletions. */
const unusedAccountEmails = () => noticeFlag('unused-account-emails');

/** Emails the owner when 2 copies of one bridge keep replacing each other. */
const duplicateBridgeEmails = () => noticeFlag('duplicate-bridge-emails');

const MODES = {
  off: { offline: 'off', silent: 'off' },
  log: { offline: 'log', silent: 'log' },
  silent: { offline: 'log', silent: 'on' },
  on: { offline: 'on', silent: 'on' },
};
/**
 * Early answers: the mode of the offline rules (broker, bridges, devices)
 * and of the not-answering rule, each off, log or on.
 */
function fastAnswersModes(f = flags()) {
  const variant = f.getStringValue('fast-answers', 'off');
  return Object.assign({}, MODES[variant] || MODES.off);
}

const GOOGLE_SENSORS = { all: 'all', test: 'test' };
/** The user names in GOOGLE_SENSORS_TEST_ACCOUNTS, in lower case. */
const googleSensorTesters = () =>
  String(require('./settings').get().GOOGLE_SENSORS_TEST_ACCOUNTS || '')
    .split(',')
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean);
/**
 * Whether Google gets the account's temperature and motion sensors: every
 * account on all, the accounts named in GOOGLE_SENSORS_TEST_ACCOUNTS on
 * test (admin accounts have no devices or links, so a test uses the
 * owner's own account), none on off.
 */
function googleSensors(account, f = flags()) {
  const variant = f.getStringValue('google-sensors', 'off');
  if (variant === GOOGLE_SENSORS.all) return true;
  return (
    variant === GOOGLE_SENSORS.test &&
    Boolean(account) &&
    typeof account.username === 'string' &&
    googleSensorTesters().includes(account.username.toLowerCase())
  );
}

/**
 * Every decision from the flags f (by default the app's), for
 * scripts/check-config.js, which evaluates them at other times.
 */
function decisionsWith(f) {
  return {
    record: noticeFlag('notice-recording', f),
    unused: noticeFlag('unused-account-emails', f),
    duplicate: noticeFlag('duplicate-bridge-emails', f),
    fastAnswers: fastAnswersModes(f),
  };
}

/** The decision function of each notice flag, for Admin, Settings. */
const NOTICE_DECISIONS = {
  'notice-recording': recordNoticeData,
  'unused-account-emails': unusedAccountEmails,
  'duplicate-bridge-emails': duplicateBridgeEmails,
};

module.exports = {
  NOTICE_FLAGS,
  NOTICE_DECISIONS,
  noticeEffectiveMs,
  recordNoticeData,
  unusedAccountEmails,
  duplicateBridgeEmails,
  fastAnswersModes,
  googleSensors,
  decisionsWith,
};
