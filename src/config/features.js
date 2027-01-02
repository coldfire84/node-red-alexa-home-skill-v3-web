'use strict';
///////////////////////////////////////////////////////////////////////////
// The decisions of the feature flags (config/flags.json). Code asks this
// module, never the flags module: raw flag reads are here only (and in
// the start-up check, config/startup.js); a test checks it.
//
// One registry (REGISTRY) lists every flag with its gates, and one
// function (decide) makes every decision, in this order, first match wins:
//   1. preview mode: a notice feature is off (a preview shares the live
//      database);
//   2. the flag's state DISABLED, or a value that cannot be read: the
//      feature's off value;
//   3. FLAG_OVERRIDES: its value, for everyone (a kill switch);
//   4. an early-access account: the fullest value, whatever the date;
//   5. a notice feature before the privacy notice date: off;
//   6. the flag's value (its own date rule, or its default).
// So a switch-off beats the group, the group beats dates, and dates beat
// everyone else.
//
// Early-access accounts: the accounts named in FEATURE_TEST_ACCOUNTS (user
// names, comma-separated, set on the server only). Their owners have
// agreed in writing to early access, including data recorded before a
// feature's privacy notice date; the operator keeps that record, and
// names an account only with its owner's written agreement. At start-up
// (resolveEarlyAccessAsync) each name is matched to an account id; only a
// name matched then counts, and an account decision that carries an id
// must carry that id. Names are never logged or shown: the log and Admin
// show counts.
//
// Account decisions take an account (or { username }, or a user name):
// feature.gate(account). Without one the answer is what everyone gets.
// feature.anyone() is for timers and shared work only: whether any
// account may get the feature now. It returns true or false and grants
// nothing; each capture and each write asks gate(account).
// Sign-up has no account: emailFirstSignUp() is its global decision.
//
// This app runs as one web process: membership, overrides and the clock
// are read on every decision in that process.
///////////////////////////////////////////////////////////////////////////
const { flags } = require('./flags');

// account: an account feature (early access applies; false: none exists
// yet). notice: tied to the privacy notice date. early: false keeps the
// feature from early-access accounts (the unused-account job only logs
// for them). off: the value when switched off; fullest: what early access
// gets; values: every value the code accepts. Display only, for Admin,
// Settings: name; impact, what it does to people (keys of IMPACTS; may be
// empty); dryRun, the value that runs the logic and changes nothing;
// detail, a few words on a value.
const REGISTRY = Object.freeze({
  'notice-recording': Object.freeze({ name: 'Bridge and usage records', impact: Object.freeze(['collects', 'notice']), account: true, notice: true, off: false, fullest: true, values: [true, false] }),
  'unused-account-emails': Object.freeze({ name: 'Unused-account warnings and deletion', impact: Object.freeze(['deletes', 'emails', 'notice']), account: true, notice: true, early: false, off: false, fullest: true, values: [true, false], alsoNeeds: 'the Unused accounts task switched on in Admin, Tasks' }),
  'duplicate-bridge-emails': Object.freeze({ name: 'Duplicate-bridge emails', impact: Object.freeze(['emails', 'notice']), account: true, notice: true, off: false, fullest: true, values: [true, false] }),
  'fast-answers': Object.freeze({ name: 'Fast answers', impact: Object.freeze([]), dryRun: 'log', detail: Object.freeze({ silent: 'stopped bridges only' }), account: true, off: 'off', fullest: 'on', values: ['off', 'log', 'silent', 'on'] }),
  'google-sensors': Object.freeze({ name: 'Google Home sensors', impact: Object.freeze([]), account: true, off: 'off', fullest: 'all', values: ['off', 'all'] }),
  'email-first-sign-up': Object.freeze({ name: 'Email-first sign-up', impact: Object.freeze([]), account: false, off: false, values: [true, false] }),
});

// What a feature can do to people, for Admin, Settings (display only)
const IMPACTS = Object.freeze({
  deletes: Object.freeze({ label: 'Deletes data', about: 'Removes personal data or an account in a way the person cannot undo.' }),
  emails: Object.freeze({ label: 'Emails users', about: 'Sends email the person did not just ask for (not sign-up links or password resets).' }),
  collects: Object.freeze({ label: 'Collects personal data', about: 'Stores new data about a person, their bridges or their use of the service.' }),
  notice: Object.freeze({ label: 'Needs privacy notice', about: 'May not be on for everyone before the privacy notice that covers it takes effect.' }),
});

const NOTICE_FLAGS = Object.freeze(Object.keys(REGISTRY).filter((k) => REGISTRY[k].notice));

/** The day the privacy notice in force takes effect, in milliseconds. */
function noticeEffectiveMs() {
  return Date.parse(require('../services/privacy-notice').EFFECTIVE + 'T00:00:00Z');
}

const settings = () => require('./settings').get();
const preview = () => settings().PREVIEW_MODE === true;

/** Text as the list of early-access names: user names in lower case. */
function parseTestAccounts(text) {
  const names = String(text || '')
    .split(',')
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean);
  return Object.freeze([...new Set(names)]);
}

let parsedFrom = null;
let parsed = Object.freeze([]);
const rawNames = () => String(settings().FEATURE_TEST_ACCOUNTS || '');
/** FEATURE_TEST_ACCOUNTS as a list, parsed once per value. */
function testAccounts() {
  const raw = rawNames();
  if (raw !== parsedFrom) {
    parsed = parseTestAccounts(raw);
    parsedFrom = raw;
  }
  return parsed;
}

// The names matched to account ids, for the value they were matched from
let resolved = { raw: null, ids: new Map() };
/**
 * The matched names (name -> id) while the setting is unchanged. A change
 * seen once drops the matches, so going back to the earlier value grants
 * nobody until matched again.
 */
function matched() {
  if (resolved.raw !== rawNames()) resolved = { raw: null, ids: new Map() };
  return resolved.ids;
}

/**
 * Matches each early-access name to an account id (case-insensitive, as
 * sign-up stores names). Resolves { named, found }: counts only.
 */
async function resolveEarlyAccessAsync(Account = require('../models/account')) {
  const raw = rawNames();
  const names = testAccounts();
  const ids = new Map();
  if (names.length) {
    const rows = await Account.find({ username: { $in: names } })
      .collation({ locale: 'en', strength: 2 })
      .select('_id username')
      .lean();
    for (const r of rows) ids.set(String(r.username).toLowerCase(), String(r._id));
  }
  resolved = { raw, ids };
  return { named: names.length, found: ids.size };
}

/** The ids of the early-access accounts matched at start-up. */
const earlyAccessIds = () => [...matched().values()];

/**
 * Whether who (an account, { username } or a user name) is an
 * early-access account: named, matched to an account at start-up, and
 * with that account's id when it carries one.
 */
function isTestAccount(who) {
  const obj = who && typeof who === 'object' ? who : null;
  const name = typeof who === 'string' ? who : obj ? obj.username : undefined;
  if (typeof name !== 'string' || name === '') return false;
  const lower = name.toLowerCase();
  if (!testAccounts().includes(lower)) return false;
  const id = matched().get(lower);
  if (!id) return false;
  const given = obj ? (obj._id !== undefined && obj._id !== null ? obj._id : obj.id) : undefined;
  return given === undefined || given === null || String(given) === id;
}

const MEMBER = Symbol('any early-access account');

/**
 * The one decision: { value, why } of key for who. why: preview,
 * disabled, error, override, early, date or flag. Unknown keys and values
 * the code does not accept fail closed.
 */
function decide(key, who, f = flags()) {
  const spec = Object.hasOwn(REGISTRY, key) ? REGISTRY[key] : null;
  if (!spec) {
    if (require('./settings').testing()) throw new Error('unknown feature ' + key);
    return { value: false, why: 'error' };
  }
  const off = spec.off;
  if (spec.notice && preview()) return { value: off, why: 'preview' };
  let d;
  try {
    d = typeof off === 'boolean' ? f.getBooleanDetails(key, off) : f.getStringDetails(key, off);
  } catch (e) {
    return { value: off, why: 'error' };
  }
  // DISABLED in the file wins over an override too
  if (who === MEMBER && !spec.account) who = undefined;
  let state;
  try {
    const def = f.definitions().flags[key];
    state = def && def.state;
  } catch (e) {
    state = undefined;
  }
  if (d.reason === 'DISABLED' || state === 'DISABLED') return { value: off, why: 'disabled' };
  if (d.reason === 'ERROR' || !spec.values.includes(d.value)) return { value: off, why: 'error' };
  // An override is for everyone, early access too. A notice feature still
  // waits for its date (a release flag can only be overridden to off)
  if (d.reason === 'OVERRIDE') {
    if (spec.notice && d.value !== off && f.now() < noticeEffectiveMs()) return { value: off, why: 'date' };
    return { value: d.value, why: 'override' };
  }
  const member = who === MEMBER || isTestAccount(who);
  if (spec.account && spec.early !== false && member) return { value: spec.fullest, why: 'early' };
  if (spec.notice && f.now() < noticeEffectiveMs()) return { value: off, why: 'date' };
  return { value: d.value, why: 'flag' };
}

/** The value of key for who (see decide). */
const enabledFor = (key, who, f = flags()) => decide(key, who === MEMBER ? undefined : who, f).value;

/** What everyone but early-access accounts gets of key. */
const publicValue = (key, f = flags()) => decide(key, undefined, f).value;

/** The widest value any account may get now, for timers and shared work. */
function widest(key, f = flags()) {
  const spec = REGISTRY[key];
  if (spec && spec.account && spec.early !== false && matched().size) {
    const early = decide(key, MEMBER, f);
    if (early.why === 'early') return early.value;
  }
  return publicValue(key, f);
}

/** One on/off account feature. */
function feature(key) {
  const spec = REGISTRY[key];
  const on = (value) => value === true || (value !== spec.off && value === spec.fullest);
  return Object.freeze({
    /** Whether it applies to who (an account); without one, as for everyone. */
    gate: (who) => on(enabledFor(key, who)),
    /** Whether it applies to every account. */
    forEveryone: () => on(publicValue(key)),
    /** For timers and shared work only: whether any account may get it now. */
    anyone: () => on(widest(key)),
  });
}

/** Records bridges, account history and the add-in version group. */
const recording = feature('notice-recording');

/** The unused-account task may send warnings and start deletions. */
const unusedAccountEmails = feature('unused-account-emails');

/** Emails the owner when 2 copies of one bridge keep replacing each other. */
const duplicateBridgeEmails = feature('duplicate-bridge-emails');

/** Temperature and motion sensors in Google: on all, or early access. */
const googleSensors = feature('google-sensors');

/**
 * Sign-up asks for the email address first (routes/signup.js). Not an
 * account feature: there is no account yet. The only global decision.
 */
const emailFirstSignUp = (f = flags()) => decide('email-first-sign-up', undefined, f).value === true;

const MODES = {
  off: { offline: 'off', silent: 'off' },
  log: { offline: 'log', silent: 'log' },
  silent: { offline: 'log', silent: 'on' },
  on: { offline: 'on', silent: 'on' },
};
/**
 * Early answers: the mode of the offline rules (broker, bridges, devices)
 * and of the not-answering rule, each off, log or on.
 * fastAnswersModes(who): that account's; fastAnswersModes(): the widest
 * any account may get, for the work the accounts share (reading the
 * broker and the device lists), never for one account's answer.
 */
function fastAnswersModes(...who) {
  const variant = who.length ? enabledFor('fast-answers', who[0]) : widest('fast-answers');
  return Object.assign({}, MODES[variant] || MODES.off);
}

/**
 * Every decision for accounts other than early-access ones, from the
 * flags f, for scripts/check-config.js, which evaluates them at other
 * times.
 */
function decisionsWith(f) {
  const modes = MODES[publicValue('fast-answers', f)] || MODES.off;
  return {
    record: publicValue('notice-recording', f),
    unused: publicValue('unused-account-emails', f),
    duplicate: publicValue('duplicate-bridge-emails', f),
    emailFirstSignUp: emailFirstSignUp(f),
    fastAnswers: Object.assign({}, modes),
  };
}

/** The decision for everyone but early-access accounts, of each notice flag, for Admin, Settings. */
const NOTICE_DECISIONS = Object.freeze(
  Object.fromEntries(NOTICE_FLAGS.map((key) => [key, () => publicValue(key)]))
);

/** What an early-access account gets of key, as Admin shows it, or undefined. */
const fullestOf = (key) => {
  const spec = Object.hasOwn(REGISTRY, key) ? REGISTRY[key] : null;
  return spec && spec.account && spec.early !== false ? spec.fullest : undefined;
};

/**
 * Every flag with its state now, for Admin, Settings: the evaluator's row,
 * with decision (what everyone gets, from decide) and early (what the
 * early-access accounts get and why, from decide; null while none is
 * matched), earlyCount, spec (the registry entry, or an empty one) and
 * startsLater (its date rule is still ahead).
 */
function describeFlags(f = flags()) {
  const count = matched().size;
  const now = f.now();
  return f.describe().map((row) => {
    const known = Object.hasOwn(REGISTRY, row.key);
    return Object.assign({}, row, {
      spec: known ? REGISTRY[row.key] : {},
      startsLater: Boolean(row.rule && row.rule.from.getTime() > now),
      decision: known ? decide(row.key, undefined, f) : { value: row.value, why: 'flag' },
      early: known && count ? decide(row.key, MEMBER, f) : null,
      earlyCount: count,
    });
  });
}

/**
 * A service's question: with an account, whether it applies to that
 * account; with none given, the scheduling question (anyone()).
 */
const accountOrAnyone = (f, who) => (who.length ? f.gate(who[0]) : f.anyone());

module.exports = {
  accountOrAnyone,
  REGISTRY,
  IMPACTS,
  NOTICE_FLAGS,
  NOTICE_DECISIONS,
  noticeEffectiveMs,
  parseTestAccounts,
  testAccounts,
  resolveEarlyAccessAsync,
  earlyAccessIds,
  isTestAccount,
  decide,
  enabledFor,
  fullestOf,
  recording,
  unusedAccountEmails,
  duplicateBridgeEmails,
  googleSensors,
  emailFirstSignUp,
  fastAnswersModes,
  decisionsWith,
  describeFlags,
};
