///////////////////////////////////////////////////////////////////////////
// Checks the settings, flags and add-in versions as the web app would at
// start-up (src/config/startup.js, the same function), without starting
// anything or connecting to anything. Run it with the image and the
// Compose service the app will use, so it sees the same environment:
//
//   docker compose run --rm --no-deps red node scripts/check-config.js
//
// It reads the app's .env file, as the app does, and stops (exit 1) when
// that cannot be read. --env-path <path> reads another file instead.
//
// It prints the problems that would stop the start, the warnings, any
// FLAG_OVERRIDES entries, and a table of the retired variables still set:
// what each one meant, what decides now, today and from the privacy
// notice date, and "same" or "differs". It never prints a secret, and the
// old values only of the retired switches, which are not secrets.
//
// Exit status: 0 the app starts and no retired switch differs; 3 the app
// starts but at least one retired switch differs (the release goes ahead
// only when each difference is one the release notes expect); 1 the app
// would not start; 2 usage error.
///////////////////////////////////////////////////////////////////////////
'use strict';
const config = require('../src/config/settings');
const path = require('path');

const USAGE = 'Usage: node scripts/check-config.js [--env-path <path>]';

const onOff = (b) => (b ? 'on' : 'off');

/**
 * What each retired switch meant, and what the app does now and from
 * the notice date. Rows: { name, was, now, later, same }.
 */
function retiredRows(env, at) {
  const text = (name) => {
    const v = env[name];
    return v === undefined ? undefined : String(v).trim();
  };
  const rows = [];
  const add = (name, was, now, later) =>
    rows.push({ name, was, now, later, same: was === now });
  const fast = at.now.fastAnswers;
  const modeOf = (name) => {
    const v = (text(name) || 'off').toLowerCase();
    return ['off', 'log', 'on'].includes(v) ? v : 'off';
  };
  for (const name of ['RECORD_ADDIN_VERSIONS', 'RECORD_BRIDGES', 'RECORD_TRAFFIC'])
    if (text(name) !== undefined)
      add(name, onOff(text(name) === '1'), onOff(at.now.record), onOff(at.later.record));
  if (text('EMAIL_DUPLICATE_INSTALLS') !== undefined)
    add('EMAIL_DUPLICATE_INSTALLS', onOff(text('EMAIL_DUPLICATE_INSTALLS') === '1'), onOff(at.now.duplicate), onOff(at.later.duplicate));
  if (text('NODE_RED_NOTIFICATIONS') !== undefined)
    add('NODE_RED_NOTIFICATIONS', onOff(text('NODE_RED_NOTIFICATIONS') !== '0'), 'on', 'on');
  if (text('FAST_ANSWERS') !== undefined)
    add('FAST_ANSWERS', modeOf('FAST_ANSWERS'), fast.offline, at.later.fastAnswers.offline);
  if (text('FAST_ANSWERS_SILENT') !== undefined)
    add('FAST_ANSWERS_SILENT', modeOf('FAST_ANSWERS_SILENT'), fast.silent, at.later.fastAnswers.silent);
  if (text('OAUTH_REDIRECT_CHECK') !== undefined)
    add('OAUTH_REDIRECT_CHECK', text('OAUTH_REDIRECT_CHECK') === 'log' ? 'log only' : 'refuse', 'refuse', 'refuse');
  if (text('METRICS_HOST') !== undefined)
    add('METRICS_HOST', text('METRICS_HOST') || '127.0.0.1', '127.0.0.1', '127.0.0.1');
  if (text('ADD_IN_LATEST') !== undefined)
    add('ADD_IN_LATEST', text('ADD_IN_LATEST') || 'none', at.latest, at.latest);
  return rows;
}

/** The decisions now and at the notice date, from the files and overrides. */
function decisions(overrides) {
  const flagsModule = require('../src/config/flags');
  const features = require('../src/config/features');
  const defs = flagsModule.readDefinitions();
  const effective = features.noticeEffectiveMs();
  const at = (clock) =>
    features.decisionsWith(flagsModule.createFlags({ defs, overrides, clock: () => clock }));
  return {
    now: at(Date.now()),
    later: at(Math.max(Date.now(), effective)),
    latest: require('../src/config/add-in-releases').releases().latest,
    effectiveDay: new Date(effective).toISOString().slice(0, 10),
  };
}

function pad(cells, widths) {
  return cells.map((c, i) => String(c).padEnd(widths[i])).join('  ').trimEnd();
}

function table(head, rows) {
  const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => String(r[i]).length)));
  return [pad(head, widths)].concat(rows.map((r) => pad(r, widths)));
}

/** The report lines and the exit status for env. */
function report(env) {
  const startup = require('../src/config/startup');
  const result = startup.run(env);
  const lines = [];
  for (const p of result.problems) lines.push('Problem: ' + p);
  for (const w of result.warnings) lines.push('Warning: ' + w);
  if (result.problems.length) {
    lines.push('The app would not start.');
    return { lines, status: 1 };
  }
  const at = decisions(result.overrides);
  lines.push(
    'Flags today: notice-recording ' + onOff(at.now.record) +
      ', unused-account-emails ' + onOff(at.now.unused) +
      ', duplicate-bridge-emails ' + onOff(at.now.duplicate) +
      ', fast-answers ' + at.now.fastAnswers.offline + '/' + at.now.fastAnswers.silent
  );
  lines.push(
    'From ' + at.effectiveDay + ': notice-recording ' + onOff(at.later.record) +
      ', unused-account-emails ' + onOff(at.later.unused) +
      ', duplicate-bridge-emails ' + onOff(at.later.duplicate)
  );
  const rows = retiredRows(env, at);
  if (rows.length) {
    lines.push('Retired variables still set:');
    lines.push(
      ...table(
        ['Name', 'It meant', 'Now', 'From ' + at.effectiveDay, 'Today'],
        rows.map((r) => [r.name, r.was, r.now, r.later, r.same ? 'same' : 'differs'])
      ).map((l) => '  ' + l)
    );
  }
  const differs = rows.filter((r) => !r.same).length;
  lines.push(
    differs
      ? 'The app starts, but ' + differs + ' retired variable' + (differs === 1 ? '' : 's') + ' would behave differently today.'
      : 'The app starts.'
  );
  return { lines, status: differs ? 3 : 0 };
}

function main(argv) {
  // --env-path: another file than the app's, for a rehearsal or a test
  const file = argv.length === 2 && argv[0] === '--env-path' ? path.resolve(argv[1]) : argv.length === 0 ? config.ENV_FILE : null;
  if (!file) {
    console.error(USAGE);
    return 2;
  }
  // The same loading and the same failure as the app (config/settings.js)
  if (config.loadEnvFile(file)) {
    writeOut('Problem: the .env file cannot be read\nThe app would not start.\n');
    return 1;
  }
  const { lines, status } = report(config.environment());
  writeOut(lines.join('\n') + '\n');
  return status;
}

// Standard output is the script's alone: the app's log lines go to
// standard error
const writeOut = process.stdout.write.bind(process.stdout);

module.exports = { report, retiredRows };

if (require.main === module) {
  process.stdout.write = process.stderr.write.bind(process.stderr);
  process.exitCode = main(process.argv.slice(2));
}
