'use strict';
// scripts/archive/resend-device-lists.js run as an operator runs it: arguments are
// checked before anything else happens, an applying run needs an explicit
// scope, and files it did not create are never changed or removed.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { tempDir, scriptDatabase, runScript, bytesOf } = require('../script-cli');

module.exports = async (t, { SRC }) => {
  const SCRIPT = 'archive/resend-device-lists.js';
  const ID = '5f0c2a9e8b1d4c3a2e1f0a9b';
  const cwd = tempDir('resend-cli-');
  const connects = (r) => /Connecting to MongoDB/.test(r.stdout + r.stderr);

  try {
    await t.test('mistakes in the arguments stop it before it connects, without repeating the value', async () => {
      const cases = [
        [['--account'], /--account needs a value/],
        [['--apply', '--account'], /--account needs a value/],
        [['--account', ''], /--account needs a value/],
        [['--account='], /--account needs a value/],
        [['--account', '--apply'], /--account needs a value/],
        [['--apply', '--acount', ID], /unknown option/],
        [['--account', ID, '--account', ID], /--account is given more than once/],
        [['--apply', '--apply', '--all'], /--apply is given more than once/],
        [['--account', 'user@example.test'], /--account takes an account id/],
        [['--account', ID + '0'], /--account takes an account id/],
        [['--account', ID, '--all'], /choose either --account or --all/],
        [['--resume', 'progress.json'], /--resume continues an --apply run/],
        [['--apply', '--all', '--state'], /--state needs a value/],
        [['--apply', '--all', '--state', 'a.json', '--resume', 'b.json'], /choose either --state \(a new run\) or --resume/],
        [['--apply', '--account', ID, '--state', 'a.json'], /--state names the progress file of --apply --all/],
        [['--all', '--state', 'a.json'], /--state names the progress file of --apply --all/],
        [['--apply', '--all', '--state', 'a.json', '--state', 'b.json'], /--state is given more than once/],
        [['--apply'], /needs --account <id> \(one account\) or --all/],
        [['--apply', '--days', '7'], /needs --account/],
        [['--days', '0'], /--days takes a whole number/],
        [['--rate', 'fast'], /--rate takes a number/],
        [['--all=yes'], /--all takes no value/],
        [[ID], /unexpected argument/],
      ];
      for (const [args, message] of cases) {
        const r = await runScript(SCRIPT, args, { cwd });
        assert.equal(r.status, 2, args.join(' '));
        assert.match(r.stderr, message, args.join(' '));
        assert.match(r.stderr, /^Usage: /m);
        assert.ok(!connects(r), args.join(' ') + ': no database connection');
        assert.ok(!r.stderr.includes('user@example.test') && !r.stderr.includes(ID + '0'), 'value not repeated');
      }
    });

    const db = await scriptDatabase(SRC);
    try {
      // One active account (a device state update today) that uses neither
      // assistant: an applying run has nothing to send, so nothing leaves
      // the test
      const accounts = db.db.collection('accounts');
      const devices = db.db.collection('devices');
      const { insertedId } = await accounts.insertOne({ username: 'cli-user', email: 'cli@example.test', activeServices: [] });
      await devices.insertOne({ username: 'cli-user', endpointId: 1, friendlyName: 'Lamp', state: { time: new Date().toISOString() } });
      const accountId = String(insertedId);
      const opts = { cwd, env: db.env };
      const progressFiles = () => fs.readdirSync(cwd).filter((f) => f.startsWith('resend-device-lists.'));

      await t.test('a dry run sends nothing and writes no file', async () => {
        const r = await runScript(SCRIPT, [], opts);
        assert.equal(r.status, 0, r.stderr);
        assert.match(r.stdout, /Dry run: accounts active since .*: 1 accounts, 0 to send/);
        assert.match(r.stdout, /no Login with Amazon client id\/secret: Alexa skipped; no Home Graph key: Google skipped/);
        assert.deepEqual(progressFiles(), []);
        assert.ok(!r.stdout.includes(accountId) && !r.stdout.includes('cli-user'));
      });

      await t.test('an explicit global apply runs, and removes the progress file it created', async () => {
        const r = await runScript(SCRIPT, ['--apply', '--all'], opts);
        assert.equal(r.status, 0, r.stderr);
        assert.match(r.stdout, /Progress file: .*resend-device-lists\.apply-all\.\d+T\d+Z\.json/);
        assert.match(r.stdout, /Finished: 1 accounts done/);
        assert.deepEqual(progressFiles(), []);
        const one = await runScript(SCRIPT, ['--apply', '--account', accountId], opts);
        assert.equal(one.status, 0, one.stderr);
        assert.deepEqual(progressFiles(), []);
      });

      await t.test('--state names the progress file of --apply --all, which must not exist yet', async () => {
        const named = path.join(cwd, 'resend-run.json');
        const r = await runScript(SCRIPT, ['--apply', '--all', '--state', 'resend-run.json'], opts);
        assert.equal(r.status, 0, r.stderr);
        assert.ok(r.stdout.includes('Progress file: ' + named + ' '), r.stdout);
        assert.match(r.stdout, /Finished: 1 accounts done/);
        assert.equal(fs.existsSync(named), false, 'removed when the run finishes');
        assert.deepEqual(progressFiles(), [], 'no file of the default name either');
        // An existing file is refused and left as it is
        const text = 'MONGO_PASSWORD=keep-me\n';
        fs.writeFileSync(named, text);
        const taken = await runScript(SCRIPT, ['--apply', '--all', '--state', named], opts);
        assert.equal(taken.status, 1);
        assert.match(taken.stderr, /already exists/);
        assert.ok(!taken.stderr.includes('keep-me'));
        assert.equal(fs.readFileSync(named, 'utf8'), text);
        fs.rmSync(named);
      });

      await t.test('a file it did not create is never changed or removed, in any mode', async () => {
        const unrelated = path.join(cwd, 'settings.env');
        const text = 'MONGO_PASSWORD=keep-me\n';
        fs.writeFileSync(unrelated, text);
        const runs = [
          ['--resume', unrelated],
          ['--apply', '--resume', unrelated],
          ['--apply', '--all', '--resume', unrelated],
          ['--apply', '--account', accountId, '--resume', unrelated],
        ];
        for (const args of runs) {
          const r = await runScript(SCRIPT, args, opts);
          assert.notEqual(r.status, 0, args.join(' '));
          assert.equal(fs.readFileSync(unrelated, 'utf8'), text, args.join(' '));
        }
        const r = await runScript(SCRIPT, ['--apply', '--resume', unrelated], opts);
        assert.match(r.stderr, /^Failed: the progress file is not valid JSON/m);
        assert.ok(!r.stderr.includes('keep-me'));
      });

      const progress = (fields) =>
        JSON.stringify(
          Object.assign(
            {
              kind: 'resend-device-lists',
              version: 2,
              runId: '0123456789abcdef',
              scope: { all: true },
              days: 7,
              since: new Date(Date.now() - 7 * 86400000).toISOString(),
              ids: [accountId],
              next: 0,
              done: 0,
              alexa: { accepted: 0, failed: 0 },
              google: { accepted: 0, failed: 0 },
              failed: [],
            },
            fields
          )
        );

      await t.test('a progress file cut short is refused and kept; a leftover temporary file does not stop a resume', async () => {
        const file = path.join(cwd, 'interrupted.json');
        const whole = progress({});
        fs.writeFileSync(file, whole.slice(0, whole.length - 20));
        const before = bytesOf(file);
        const cut = await runScript(SCRIPT, ['--apply', '--resume', file], opts);
        assert.equal(cut.status, 1);
        assert.match(cut.stderr, /not valid JSON/);
        assert.equal(bytesOf(file), before);
        // A checkpoint stopped before its rename leaves only a temporary file
        fs.writeFileSync(file, whole);
        const temp = path.join(cwd, '.interrupted.json.12345.abcd1234.tmp');
        fs.writeFileSync(temp, whole.slice(0, 30));
        const ok = await runScript(SCRIPT, ['--apply', '--resume', file], opts);
        assert.equal(ok.status, 0, ok.stderr);
        assert.match(ok.stdout, /resuming after 0 done, 0 to retry/);
        assert.equal(fs.existsSync(file), false, 'its own file is removed when finished');
        assert.ok(fs.existsSync(temp), 'other files are not touched');
      });

      await t.test('a resume whose options differ from the run is refused and the file kept', async () => {
        const file = path.join(cwd, 'scoped.json');
        fs.writeFileSync(file, progress({ scope: { accounts: [accountId] } }));
        const before = bytesOf(file);
        for (const args of [
          ['--apply', '--all', '--resume', file],
          ['--apply', '--account', ID, '--resume', file],
          ['--apply', '--days', '30', '--resume', file],
        ]) {
          const r = await runScript(SCRIPT, args, opts);
          assert.equal(r.status, 1, args.join(' '));
          assert.match(r.stderr, /differs from the run being resumed/);
          assert.ok(!r.stderr.includes(accountId) && !r.stderr.includes(ID));
          assert.equal(bytesOf(file), before);
        }
      });

      await t.test('a database failure prints a category, not the error text', async () => {
        const r = await runScript(SCRIPT, ['--account', accountId], {
          cwd,
          env: Object.assign({}, db.env, { MONGO_PASSWORD: 'wrong-password' }),
        });
        assert.equal(r.status, 1);
        assert.match(r.stderr, /^Failed: database error \(Mongo\w*\)$/m);
        assert.ok(!r.stderr.includes('wrong-password'));
      });
    } finally {
      await db.stop();
    }
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
};
