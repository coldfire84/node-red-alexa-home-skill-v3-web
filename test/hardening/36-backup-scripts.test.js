'use strict';
// The backup scripts only ever delete what the same run created:
//   backup.sh        a second run in the same second does not reuse (and, if
//                    it fails, delete) the first run's directory
//   restore-test.sh  the scratch container and volume get a generated name
//                    and this run's label; only what carries the label is
//                    removed, and a volume that is not this run's is not used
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
  // docker, with state in files under STATE: "volume create" keeps an
  // existing volume (and its labels) as Docker does; FOREIGN_VOLUME makes
  // every new volume look like another process made it first; FAIL_RUN
  // makes "run" fail; mongodump fails (so a backup stops after creating its
  // directory); OTHER is a container and a volume made by someone else,
  // carrying another run's label
  const docker = fake(
    'docker',
    `echo "$*" >> ${JSON.stringify(calls)}
S="$STATE"; mkdir -p "$S/v" "$S/c"
label_of() { for a in "$@"; do case "$a" in *restore-test.run=*) echo "\${a#*restore-test.run=}";; esac; done; }
case "$1 $2" in
  "volume create") name="\${@: -1}"; if [ ! -e "$S/v/$name" ]; then if [ -n "$FOREIGN_VOLUME" ]; then echo other > "$S/v/$name"; else label_of "$@" > "$S/v/$name"; fi; fi; exit 0 ;;
  "volume inspect") name="\${@: -1}"; [ -e "$S/v/$name" ] || exit 1; cat "$S/v/$name"; exit 0 ;;
  "volume ls") want=$(label_of "\${@}" | head -1); for f in "$S/v"/*; do [ -e "$f" ] && [ "$(cat "$f")" = "$want" ] && basename "$f"; done; exit 0 ;;
  "volume rm") rm -f "$S/v/\${@: -1}"; exit 0 ;;
esac
case "$1" in
  inspect) echo "mongo:6.0" ;;
  ps) case "$*" in *label=*) want=$(label_of $*); for f in "$S/c"/*; do [ -e "$f" ] && [ "$(cat "$f")" = "$want" ] && basename "$f"; done ;; esac ;;
  rm) rm -f "$S/c/\${@: -1}" ;;
  run) [ -n "$FAIL_RUN" ] && exit 125; n=; prev=; for a in "$@"; do [ "$prev" = --name ] && n="$a"; prev="$a"; done; label_of "$@" > "$S/c/$n" ;;
  exec) case "$*" in *--archive*) exit 1 ;; *"du -sm"*) echo 0 ;; *"command -v"*) echo mongosh ;; *ping*) echo 1 ;; esac ;;
esac
exit 0
`
  );
  const state = path.join(work, 'state');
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
      env: Object.assign({}, process.env, { DOCKER: docker, AGE: age, STATE: state, FOREIGN_VOLUME: '', FAIL_RUN: '' }, env),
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

    // Someone else's container and volume, labelled for another run
    const others = () => {
      fs.rmSync(state, { recursive: true, force: true });
      fs.mkdirSync(path.join(state, 'v'), { recursive: true });
      fs.mkdirSync(path.join(state, 'c'), { recursive: true });
      fs.writeFileSync(path.join(state, 'v', 'restore-test-other'), 'other\n');
      fs.writeFileSync(path.join(state, 'c', 'restore-test-other'), 'other\n');
    };
    const left = (kind) => fs.readdirSync(path.join(state, kind)).sort();

    await t.test('restore-test.sh: a failed start removes only the volume it created, by its label', async () => {
      fs.rmSync(calls, { force: true });
      others();
      const res = run('restore-test.sh', ['--identity', identity, backup], { FAIL_RUN: '1' });
      assert.notEqual(res.status, 0);
      const created = logged().match(/^volume create --label restore-test\.run=([0-9a-f]{16}) restore-test-\1$/m);
      assert.ok(created, 'a generated name and this run\'s label');
      assert.deepEqual(left('v'), ['restore-test-other'], 'its own volume removed, the other kept');
      assert.deepEqual(left('c'), ['restore-test-other']);
    });

    await t.test('restore-test.sh: a volume of that name that is not this run\'s is not used or removed', async () => {
      fs.rmSync(calls, { force: true });
      others();
      const res = run('restore-test.sh', ['--identity', identity, backup], { FOREIGN_VOLUME: '1' });
      assert.notEqual(res.status, 0);
      assert.match(res.stderr, /not this run's/);
      assert.doesNotMatch(logged(), /^run /m, 'nothing started on it');
      assert.equal(left('v').length, 2, 'both volumes kept');
      assert.deepEqual(removals(), [], 'nothing removed');
    });

    await t.test('restore-test.sh: a run that passes removes its container and volume only', async () => {
      fs.rmSync(calls, { force: true });
      others();
      run('restore-test.sh', ['--identity', identity, backup]);
      assert.deepEqual(left('v'), ['restore-test-other']);
      assert.deepEqual(left('c'), ['restore-test-other']);
      assert.match(logged(), /^run -d --name restore-test-[0-9a-f]{16} --label restore-test\.run=/m);
    });
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
};
