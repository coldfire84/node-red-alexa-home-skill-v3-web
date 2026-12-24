'use strict';
// The backup scripts only ever delete what the same run created:
//   backup.sh        a second run in the same second does not reuse (and, if
//                    it fails, delete) the first run's directory
//   restore-test.sh  a --name already used by a container or volume is
//                    refused, and a failure removes only what this run made
// docker and age are replaced by small scripts that log their arguments.
const assert = require('assert/strict');
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

module.exports = async (t, { SRC }) => {
  const scripts = path.join(SRC, '..', 'scripts', 'backup');
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'web-backup-test-'));
  const calls = path.join(work, 'calls.log');
  const fake = (name, body) => {
    const p = path.join(work, name);
    fs.writeFileSync(p, '#!/usr/bin/env bash\n' + body, { mode: 0o755 });
    return p;
  };
  // docker: CONTAINERS and VOLUMES list names that already exist, FAIL_RUN
  // makes "run" fail, and mongodump fails (so a backup stops after creating
  // its directory)
  const docker = fake(
    'docker',
    `echo "$*" >> ${JSON.stringify(calls)}
case "$1 $2" in
  "container inspect") for n in $CONTAINERS; do [ "$n" = "$3" ] && exit 0; done; exit 1 ;;
  "volume inspect") for n in $VOLUMES; do [ "$n" = "$3" ] && exit 0; done; exit 1 ;;
esac
case "$1" in
  inspect) echo "mongo:6.0" ;;
  ps) ;;
  run) [ -n "$FAIL_RUN" ] && exit 125 ;;
  exec) case "$*" in *--archive*) exit 1 ;; *"du -sm"*) echo 0 ;; esac ;;
esac
exit 0
`
  );
  // age: -o writes the input to the file (backup); otherwise prints a config
  // archive holding a manifest (restore)
  const age = fake(
    'age',
    `while [ $# -gt 0 ]; do [ "$1" = -o ] && { cat > "$2"; exit 0; }; shift; done
tmp=$(mktemp -d); printf 'mongodb server: db version v6.0.19\\n' > "$tmp/MANIFEST.txt"
printf 'services: {}\\n' > "$tmp/compose.yaml"
tar -czf - -C "$tmp" MANIFEST.txt compose.yaml; rm -rf "$tmp"`
  );
  const run = (script, args, env = {}) =>
    spawnSync('bash', [path.join(scripts, script), ...args], {
      encoding: 'utf8',
      env: Object.assign({}, process.env, { DOCKER: docker, AGE: age, CONTAINERS: '', VOLUMES: '', FAIL_RUN: '' }, env),
    });
  const logged = () => (fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8') : '');

  try {
    await t.test('backup.sh: an existing run directory is left alone', async () => {
      const out = path.join(work, 'out');
      const recipients = path.join(work, 'recipients.txt');
      fs.writeFileSync(recipients, 'age1examplepublickey\n');
      // The run directory is named by the UTC second; take the next few
      const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
      const now = Date.now();
      const taken = [0, 1, 2, 3].map((s) => path.join(out, stamp(now + s * 1000)));
      for (const dir of taken) {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'SHA256SUMS'), 'first run\n');
      }
      const res = run('backup.sh', ['--recipients', recipients, '--out', out]);
      assert.notEqual(res.status, 0);
      assert.match(res.stderr, /already exists/);
      for (const dir of taken)
        assert.ok(fs.existsSync(path.join(dir, 'SHA256SUMS')), 'the other run is kept: ' + dir);
    });

    // A backup directory whose checksums pass; age prints a manifest list
    const backup = path.join(work, 'backup');
    fs.mkdirSync(backup);
    for (const f of ['mongodb.archive.gz.age', 'config.tar.gz.age']) fs.writeFileSync(path.join(backup, f), f);
    spawnSync('sh', ['-c', 'sha256sum mongodb.archive.gz.age config.tar.gz.age > SHA256SUMS'], { cwd: backup });
    const identity = path.join(work, 'identity.txt');
    fs.writeFileSync(identity, 'AGE-SECRET-KEY-EXAMPLE\n');
    const removals = () => logged().split('\n').filter((l) => /^(rm |volume rm )/.test(l));

    for (const kind of ['container', 'volume']) {
      await t.test('restore-test.sh: a ' + kind + ' already named --name is refused and kept', async () => {
        fs.rmSync(calls, { force: true });
        const res = run('restore-test.sh', ['--identity', identity, '--name', 'cc-test-in-use', backup], {
          [kind === 'container' ? 'CONTAINERS' : 'VOLUMES']: 'cc-test-in-use',
        });
        assert.notEqual(res.status, 0);
        assert.match(res.stderr, /already exists/);
        assert.deepEqual(removals(), [], 'nothing removed');
        assert.doesNotMatch(logged(), /volume create|^run /m, 'nothing created');
      });
    }

    await t.test('restore-test.sh: a failed start removes only the volume it created', async () => {
      fs.rmSync(calls, { force: true });
      const res = run('restore-test.sh', ['--identity', identity, '--name', 'cc-test-fresh', backup], { FAIL_RUN: '1' });
      assert.notEqual(res.status, 0);
      assert.deepEqual(removals(), ['volume rm -f cc-test-fresh']);
    });
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
};
