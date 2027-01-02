'use strict';
///////////////////////////////////////////////////////////////////////////
// Every check that start-up makes before the app connects to anything, in
// one function, used by app.js and by scripts/check-config.js, so the
// script's answer is the app's:
//   1. settings (config/settings.js)
//   2. TRUST_PROXY and the unused-account task's sending limits, with the
//      parsers that use them
//   3. config/flags.json, and FLAG_OVERRIDES
//   4. the flags tied to the privacy notice: on and off variants, off by
//      default, and a date rule on EFFECTIVE at 00:00 UTC
//   5. config/add-in-releases.json
//   6. retired variable names: a warning each, except
//      INACTIVE_TRACKING_START later than the tracking start in code,
//      which is refused (ignoring it would bring deletions forward)
// A problem names what is wrong, never a value.
///////////////////////////////////////////////////////////////////////////
const settings = require('./settings');
const flagsModule = require('./flags');
const releases = require('./add-in-releases');

/**
 * The problems of the flags tied to the privacy notice in defs: each must
 * be on and off, off by default, and on by a date rule at EFFECTIVE in
 * services/privacy-notice.js, 00:00 UTC.
 */
function noticeProblems(defs) {
  const features = require('./features');
  const effective = features.noticeEffectiveMs() / 1000;
  const problems = [];
  for (const key of features.NOTICE_FLAGS) {
    const flag = Object.hasOwn(defs.flags, key) ? defs.flags[key] : null;
    if (!flag) {
      problems.push('flag ' + key + ' is missing');
      continue;
    }
    let rule = null;
    try {
      rule = flag && flag.targeting ? flagsModule.dateRule(flag.targeting) : null;
    } catch (e) {
      rule = null;
    }
    if (
      !flag ||
      typeof flag !== 'object' ||
      !flag.metadata ||
      flag.metadata.kind !== 'release' ||
      !flag.variants ||
      flag.variants.on !== true ||
      flag.variants.off !== false ||
      flag.defaultVariant !== 'off' ||
      !rule ||
      rule[0] !== effective ||
      rule[1] !== 'on' ||
      rule[2] !== 'off'
    )
      problems.push('flag ' + key + ' must be a release flag, off by default and on from the privacy notice date');
  }
  return problems;
}

/** { problems, warnings, legacy, overrides, overdue } for env. */
// Settings that are allowed but worth a line at start-up
function settingWarnings(values) {
  const warnings = [];
  // SMTP without TLS is for a local test server only
  if (values.MAIL_PLAINTEXT_LOCAL === true)
    warnings.push(
      require('../services/mail/plaintext').refused(values)
        ? 'MAIL_PLAINTEXT_LOCAL is set for a mail server that is not local: mail does not start'
        : 'MAIL_PLAINTEXT_LOCAL is set: email is sent without TLS'
    );
  // Test accounts (config/features.js): how many, never who
  const testers = require('./features').parseTestAccounts(
    values.FEATURE_TEST_ACCOUNTS
  ).length;
  if (testers)
    warnings.push(
      'FEATURE_TEST_ACCOUNTS names ' +
        testers +
        (testers === 1 ? ' account' : ' accounts') +
        ', which get every account feature at its fullest, once matched to an account'
    );
  return warnings;
}

function run(env = settings.environment()) {
  const loaded = settings.load(env);
  const problems = loaded.problems.slice();
  const warnings = loaded.warnings.slice();
  const values = loaded.values;

  // 2. Settings read by other modules' parsers
  const trust = require('../server/trust-proxy').trustProxySetting(
    values.TRUST_PROXY,
    loaded.production
  );
  if (trust.problem) problems.push(trust.problem);
  try {
    require('../services/tasks/inactive-accounts').limitsFrom(values);
  } catch (e) {
    problems.push(String(e && e.message));
  }

  // The sign-up, mail queue and password defaults agree with each other
  problems.push(...require('./mail-defaults').check());

  // 3. The flags and overrides
  let defs = null;
  let read = false;
  try {
    defs = flagsModule.readDefinitions();
    read = true;
  } catch (e) {
    problems.push('flags.json cannot be read');
  }
  // Every parsed document is checked (null too): one that is not an object
  // with a flags object stops the start, and the checks that need it are
  // skipped
  if (read && !(defs && typeof defs === 'object' && !Array.isArray(defs) && defs.flags && typeof defs.flags === 'object' && !Array.isArray(defs.flags))) {
    problems.push('flags.json must be an object with a flags object');
    defs = null;
  }
  let overrides = new Map();
  const overdue = [];
  if (defs) {
    for (const [key, flag] of Object.entries(defs.flags))
      if (!flag || typeof flag !== 'object' || Array.isArray(flag)) problems.push('flag ' + key + ' must be an object');
    let flagProblems;
    try {
      flagProblems = flagsModule.check(defs);
    } catch (e) {
      flagProblems = ['flags.json is not in the expected form'];
    }
    problems.push(...flagProblems);
    if (!flagProblems.length) {
      const parsed = flagsModule.parseOverrides(values.FLAG_OVERRIDES, defs);
      problems.push(...parsed.problems);
      overrides = parsed.map;
    }
    // 4. The notice flags
    problems.push(...noticeProblems(defs));
    const today = new Date().toISOString().slice(0, 10);
    for (const [key, flag] of Object.entries(defs.flags)) {
      const by = flag && flag.metadata && flag.metadata.removeBy;
      if (by && by < today) overdue.push(key);
    }
  }
  for (const key of overdue) warnings.push('flag ' + key + ' is past its removal date');
  for (const [key, variant] of overrides)
    warnings.push('FLAG_OVERRIDES sets ' + key + ' to ' + variant);
  warnings.push(...settingWarnings(values));

  // 5. Add-in releases
  try {
    problems.push(...releases.check(JSON.parse(require('fs').readFileSync(releases.FILE, 'utf8'))));
  } catch (e) {
    problems.push('add-in-releases.json cannot be read');
  }

  // 6. Retired names
  const tracking = String(env.INACTIVE_TRACKING_START || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(tracking)) {
    const start = require('../services/inactive-accounts').SETTINGS.trackingStart;
    const asked = new Date(tracking + 'T00:00:00Z');
    if (!Number.isNaN(asked.getTime()) && asked > start)
      problems.push(
        'INACTIVE_TRACKING_START is later than the tracking start in code: move MIN_TRACKING_START in src/services/inactive-accounts.js to that day, then remove the variable'
      );
  }
  for (const l of loaded.legacy)
    warnings.push(l.name + ' is no longer read: ' + l.replacedBy + ' (see Admin, Settings)');

  return { problems, warnings, legacy: loaded.legacy, overrides, overdue };
}

/** Runs the checks; logs each line; exits with code 1 on any problem. */
function checkOrExit(logger, env = settings.environment()) {
  const result = run(env);
  for (const w of result.warnings) logger.log('warn', '[Config] ' + w);
  if (result.problems.length) {
    for (const p of result.problems) logger.log('error', '[Config] ' + p);
    logger.log('error', '[Config] The app does not start until these are fixed');
    process.exit(1);
  }
  return result;
}

module.exports = { run, checkOrExit, noticeProblems };
