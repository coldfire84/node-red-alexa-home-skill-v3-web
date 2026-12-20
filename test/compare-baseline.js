// Before/after comparison.
//
// Runs the same test suites against a baseline revision of src/ (default:
// 23f868f, the revision in production before these changes) and against the
// working tree, then prints a matrix. Expectations:
//   characterisation: passes on both (existing behaviour is unchanged)
//   guards:           passes on both (protection already held, kept explicit)
//   hardening:        fails on the baseline, passes now (each fix is effective)
//
// Usage: node test/compare-baseline.js [git-ref]
'use strict';
const { execFileSync, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const REF = process.argv[2] || '23f868f';
const RUN_TIMEOUT_MS = 5 * 60 * 1000;

function prepareBaseline() {
  const dir = path.join(os.tmpdir(), 'web-baseline-' + REF);
  if (!fs.existsSync(path.join(dir, 'node_modules'))) {
    if (fs.existsSync(dir)) execFileSync('git', ['worktree', 'remove', '--force', dir], { cwd: ROOT });
    execFileSync('git', ['worktree', 'add', '--detach', dir, REF], { cwd: ROOT, stdio: 'ignore' });
    execFileSync('npm', ['ci', '--omit=dev', '--no-audit', '--no-fund'], { cwd: dir, stdio: 'ignore' });
  }
  return path.join(dir, 'src');
}

function run(srcDir, label) {
  const resultsFile = path.join(os.tmpdir(), 'web-results-' + label + '-' + process.pid + '.json');
  spawnSync(process.execPath, [path.join(__dirname, 'run.js')], {
    cwd: ROOT,
    env: Object.assign({}, process.env, { SRC_DIR: srcDir, RESULTS_FILE: resultsFile }),
    stdio: 'ignore',
    timeout: RUN_TIMEOUT_MS,
  });
  const list = JSON.parse(fs.readFileSync(resultsFile, 'utf8'));
  fs.unlinkSync(resultsFile);
  return new Map(list.map((r) => [r.name, r.ok]));
}

const baseline = run(prepareBaseline(), 'baseline');
const current = run(path.join(ROOT, 'src'), 'current');
const mark = (v) => (v === undefined ? '-' : v ? 'pass' : 'FAIL');
let problems = 0;
const rows = [];
for (const [name, now] of current) {
  const before = baseline.get(name);
  // The baseline is known to crash on one request (see report); everything
  // else outside the hardening suite must behave the same
  const expectBefore = !name.startsWith('hardening') && !name.startsWith('process');
  const ok = now === true && before === expectBefore;
  if (!ok) problems += 1;
  rows.push('| ' + name + ' | ' + mark(before) + ' | ' + mark(now) + ' | ' + (ok ? 'as expected' : '**UNEXPECTED**') + ' |');
}
console.log('| Test | ' + REF + ' | working tree | |');
console.log('| --- | --- | --- | --- |');
console.log(rows.join('\n'));
console.log('\n' + current.size + ' tests, ' + problems + ' unexpected');
process.exit(problems === 0 && current.size > 0 ? 0 : 1);
