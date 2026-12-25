'use strict';
// scripts/archive/repair-devices.js run as an operator runs it: arguments are
// checked before anything else happens, writing to every account needs
// --all, files it did not create are never changed or removed, and a
// device it could not write gives exit status 1 until a resume writes it.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { tempDir, scriptDatabase, runScript, bytesOf } = require('../script-cli');

module.exports = async (t, { SRC }) => {
  const SCRIPT = 'archive/repair-devices.js';
  const ID = '5f0c2a9e8b1d4c3a2e1f0a9b';
  const cwd = tempDir('repair-cli-');
  const connects = (r) => /Connecting to MongoDB/.test(r.stdout + r.stderr);

  try {
    await t.test('mistakes in the arguments stop it before it connects, without repeating the value', async () => {
      const cases = [
        [['--apply', '--account'], /--account needs a value/],
        [['--apply', '--account', ''], /--account needs a value/],
        [['--apply', '--account', ' '], /--account needs a value/],
        [['--apply', '--acount', ID], /unknown option/],
        [['--apply', '--restart', '--all'], /unknown option/],
        [['--apply', '--all', '--all'], /--all is given more than once/],
        [['--apply', '--account', 'not-an-id'], /--account takes an account id/],
        [['--apply', '--account', ID, '--all'], /choose either --account or --all/],
        [['--apply', '--all', '--state', 'a.json', '--resume', 'b.json'], /choose either --state/],
        [['--resume', 'b.json'], /--resume continues an --apply run/],
        [['--state', 'a.json'], /--state names the progress file of --apply --all/],
        [['--apply', '--account', ID, '--state', 'a.json'], /--state names the progress file/],
        [['--apply'], /needs --account <id> \(one account\) or --all/],
      ];
      for (const [args, message] of cases) {
        const r = await runScript(SCRIPT, args, { cwd });
        assert.equal(r.status, 2, args.join(' '));
        assert.match(r.stderr, message, args.join(' '));
        assert.ok(!connects(r), args.join(' ') + ': no database connection');
        assert.ok(!r.stderr.includes('not-an-id'), 'value not repeated');
      }
    });

    const db = await scriptDatabase(SRC);
    try {
      const accounts = db.db.collection('accounts');
      const devices = db.db.collection('devices');
      const { insertedId } = await accounts.insertOne({ username: 'cli-owner', email: 'cli@example.test', country: 'GB' });
      const accountId = String(insertedId);
      const plug = (name) => ({
        username: 'cli-owner',
        endpointId: Math.floor(Math.random() * 1e9),
        friendlyName: name,
        description: '',
        capabilities: ['PowerController'],
        displayCategories: ['SMARTPLUG'],
        reportState: false,
        attributes: {},
      });
      await devices.insertMany([plug('Plug A'), plug('Plug B')]);
      const opts = { cwd, env: db.env };
      const progressFiles = () => fs.readdirSync(cwd).filter((f) => f.startsWith('repair-devices.'));
      const refuse = (on) =>
        db.db.command({
          collMod: 'devices',
          validator: on ? { description: { $ne: 'Device controlled by Node-RED' } } : {},
          validationLevel: on ? 'strict' : 'off',
        });

      await t.test('a file it did not create is never changed or removed, in any mode', async () => {
        const unrelated = path.join(cwd, 'ghomejwt.json');
        const text = '{"client_email":"keep@example.test","private_key":"keep"}';
        fs.writeFileSync(unrelated, text);
        const runs = [
          ['--state', unrelated],
          ['--resume', unrelated],
          ['--apply', '--all', '--state', unrelated],
          ['--apply', '--all', '--restart', '--state', unrelated],
          ['--apply', '--resume', unrelated],
          ['--apply', '--all', '--resume', unrelated],
          ['--apply', '--account', accountId, '--resume', unrelated],
        ];
        for (const args of runs) {
          const r = await runScript(SCRIPT, args, opts);
          assert.notEqual(r.status, 0, args.join(' '));
          assert.equal(fs.readFileSync(unrelated, 'utf8'), text, args.join(' '));
          assert.ok(!r.stderr.includes('keep@example.test'));
        }
        // Nothing was written to the devices either
        assert.equal(await devices.countDocuments({ description: '' }), 2);
        fs.rmSync(unrelated);
      });

      await t.test('a dry run of everything writes nothing', async () => {
        const r = await runScript(SCRIPT, [], opts);
        assert.equal(r.status, 0, r.stderr);
        assert.match(r.stdout, /Dry run: all accounts/);
        assert.match(r.stdout, /to change: 2/);
        assert.equal(await devices.countDocuments({ description: '' }), 2);
        assert.deepEqual(progressFiles(), []);
      });

      await t.test('a write that fails gives status 1 and keeps the progress file; a resume writes it and removes the file', async () => {
        await refuse(true);
        let file;
        try {
          const r = await runScript(SCRIPT, ['--apply', '--all'], opts);
          assert.equal(r.status, 1, r.stdout + r.stderr);
          assert.match(r.stdout, /failed to write: 2/);
          assert.match(r.stdout, /2 devices were not written; the progress file is kept/);
          assert.equal(progressFiles().length, 1);
          file = path.join(cwd, progressFiles()[0]);
          const still = await runScript(SCRIPT, ['--apply', '--resume', file], opts);
          assert.equal(still.status, 1);
          assert.ok(fs.existsSync(file));
        } finally {
          await refuse(false);
        }
        const before = bytesOf(file);
        // A resume for another scope is refused and the file kept
        const other = await runScript(SCRIPT, ['--apply', '--account', accountId, '--resume', file], opts);
        assert.equal(other.status, 1);
        assert.match(other.stderr, /^Failed: --account differs from the run being resumed$/m);
        assert.ok(!other.stderr.includes(accountId));
        assert.equal(bytesOf(file), before);
        const done = await runScript(SCRIPT, ['--apply', '--resume', file], opts);
        assert.equal(done.status, 0, done.stdout + done.stderr);
        assert.match(done.stdout, /tried again: changed: 2/);
        assert.equal(fs.existsSync(file), false);
        assert.equal(await devices.countDocuments({ description: 'Device controlled by Node-RED' }), 2);
      });

      await t.test('an explicit global apply with a named progress file, and one account', async () => {
        await devices.insertOne(plug('Plug C'));
        const named = path.join(cwd, 'named-progress.json');
        const r = await runScript(SCRIPT, ['--apply', '--all', '--state', named], opts);
        assert.equal(r.status, 0, r.stderr);
        assert.match(r.stdout, /changed: 1/);
        assert.equal(fs.existsSync(named), false);
        const one = await runScript(SCRIPT, ['--apply', '--account', accountId], opts);
        assert.equal(one.status, 0, one.stderr);
        assert.match(one.stdout, /Repairing: one account/);
        const unknown = await runScript(SCRIPT, ['--account', ID], opts);
        assert.equal(unknown.status, 1);
        assert.match(unknown.stderr, /^Failed: No account has that id$/m);
        assert.ok(!unknown.stderr.includes(ID));
      });
    } finally {
      await db.stop();
    }
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
};
