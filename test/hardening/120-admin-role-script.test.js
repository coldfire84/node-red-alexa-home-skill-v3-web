'use strict';
// scripts/admin-role.js (docs/operations/admin-role.md, "Add or remove an
// admin"): list, add and remove, with the checks and the lock it shares
// with grant-admin.js (scripts/lib/admin-role-change.js). A dry run
// unless --apply; counts only, never a username or an address.
const assert = require('assert/strict');
const { tempDir, scriptDatabase, runScript } = require('../script-cli');

module.exports = async (t, { SRC }) => {
  const cwd = tempDir('admin-role-');
  const SCRIPT = 'admin-role.js';

  await t.test('mistakes in the arguments stop it before it connects', async () => {
    for (const args of [
      [],
      ['--apply'],
      ['grant', '--email', 'a@example.test'],
      ['list', '--apply'],
      ['list', '--email', 'a@example.test'],
      ['add'],
      ['add', '--apply'],
      ['add', '--email', 'a@example.test', '--allow-no-admin'],
      ['remove', '--email', 'a@example.test', '--apply', '--dry-run'],
      ['remove', '--email'],
      ['remove', 'a@example.test'],
    ]) {
      const r = await runScript(SCRIPT, args, { cwd });
      assert.equal(r.status, 2, args.join(' '));
      assert.equal(r.stdout, '', args.join(' '));
    }
  });

  const db = await scriptDatabase(SRC);
  try {
    const env = Object.assign({ MQTT_USER: 'service-account', REDIS_SERVER: '127.0.0.1' }, db.env);
    const run = (...args) => runScript(SCRIPT, args, { cwd, env });
    const accounts = db.db.collection('accounts');
    const settings = db.db.collection('settings');
    const audits = db.db.collection('adminaudits');
    const broker = 'PBKDF2$sha256$901$salt$hash';
    const person = (name, extra = {}) =>
      Object.assign(
        { username: name, email: name + '@example.test', isVerified: true, active: true, password: broker, mqttPass: broker },
        extra
      );
    await accounts.insertMany([
      person('service-account', { email: '', superuser: true }),
      person('qa-first'),
      person('qa-second'),
      person('qa-with-devices'),
    ]);
    await db.db.collection('devices').insertOne({ username: 'qa-with-devices', friendlyName: 'Lamp' });
    const snapshot = async () =>
      (await accounts.find({}).sort({ username: 1 }).toArray()).map((a) => {
        delete a._id;
        return a;
      });
    const names = (await accounts.find({}).toArray()).flatMap((a) => [a.username, a.email].filter(Boolean));
    const private_ = (r) => {
      for (const s of names) {
        assert.ok(!r.stdout.includes(s), 'stdout has no account name or address');
        assert.ok(!r.stderr.includes(s), 'stderr has no account name or address');
      }
    };
    const admin = async (username) => (await accounts.findOne({ username })).admin === true;

    await t.test('list: counts only, nothing changed', async () => {
      const before = await snapshot();
      const r = await run('list');
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /^Admin accounts: 0$/m);
      assert.match(r.stdout, /^Admin accounts that can sign in: 0$/m);
      assert.match(r.stdout, /^Admin accounts with a broker password or the superuser flag \(target 0\): 0$/m);
      private_(r);
      assert.deepEqual(await snapshot(), before);
    });

    await t.test('add: a dry run changes nothing; --apply gives the role with no broker password', async () => {
      const before = await snapshot();
      const dry = await run('add', '--email', 'qa-first@example.test');
      assert.equal(dry.status, 0, dry.stderr);
      assert.match(dry.stdout, /^Test run \(nothing changed\)/m);
      assert.deepEqual(await snapshot(), before);
      const r = await run('add', '--email', 'QA-FIRST@example.test', '--apply');
      assert.equal(r.status, 0, r.stderr);
      private_(r);
      const a = await accounts.findOne({ username: 'qa-first' });
      assert.equal(a.admin, true);
      assert.equal(a.password, '');
      assert.equal(a.mqttPass, '');
      const audit = await audits.find({ action: 'grant' }).toArray();
      assert.equal(audit.length, 1);
      assert.equal(audit[0].by, 'admin-role.js');
      assert.match((await run('list')).stdout, /^Admin accounts that can sign in: 1$/m);
    });

    await t.test('add: refused for an account with devices, nothing changed', async () => {
      const before = await snapshot();
      const r = await run('add', '--email', 'qa-with-devices@example.test', '--apply');
      assert.equal(r.status, 1);
      assert.match(r.stderr, /refused: it holds devices/);
      private_(r);
      assert.deepEqual(await snapshot(), before);
    });

    await t.test('remove: the last admin that can sign in is refused without --allow-no-admin', async () => {
      const before = await snapshot();
      for (const args of [['--apply'], []]) {
        const r = await run('remove', '--email', 'qa-first@example.test', ...args);
        assert.equal(r.status, 1);
        assert.match(r.stderr, /last admin account that can sign in/);
        private_(r);
      }
      assert.deepEqual(await snapshot(), before);
      assert.equal(await settings.countDocuments({ _id: 'admin-role-change' }), 0, 'the lock is released');
    });

    await t.test('remove: a dry run, then --apply while another admin can sign in', async () => {
      assert.equal((await run('add', '--email', 'qa-second@example.test', '--apply')).status, 0);
      const dry = await run('remove', '--email', 'qa-first@example.test');
      assert.equal(dry.status, 0, dry.stderr);
      assert.match(dry.stdout, /^Other admin accounts that can sign in: 1$/m);
      assert.match(dry.stdout, /^Test run \(nothing changed\)/m);
      assert.equal(await admin('qa-first'), true);
      const r = await run('remove', '--email', 'qa-first@example.test', '--apply');
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /^Applied: admin role removed 1$/m);
      private_(r);
      const a = await accounts.findOne({ username: 'qa-first' });
      assert.equal(a.admin, undefined);
      assert.equal(a.superuser, false);
      assert.equal(a.password, '');
      assert.equal((await audits.findOne({ action: 'remove' })).by, 'admin-role.js');
    });

    await t.test('remove --allow-no-admin takes the role from the last admin', async () => {
      const r = await run('remove', '--email', 'qa-second@example.test', '--allow-no-admin', '--apply');
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /No admin account is left/);
      assert.equal(await admin('qa-second'), false);
    });

    await t.test('list and the last-admin check count an admin whose new address is not verified yet, as sign-in does', async () => {
      await accounts.insertMany([
        person('qa-moved', { admin: true, password: '', mqttPass: '', isVerified: false, emailChange: { previous: 'qa-moved-old@example.test' } }),
        person('qa-unverified', { admin: true, password: '', mqttPass: '', isVerified: false }),
      ]);
      try {
        const r = await run('list');
        assert.equal(r.status, 0, r.stderr);
        assert.match(r.stdout, /^Admin accounts: 2$/m);
        assert.match(r.stdout, /^Admin accounts that can sign in: 1$/m);
        // The unverified one is not the last admin that can sign in: the
        // moved one still signs in
        const dry = await run('remove', '--email', 'qa-unverified@example.test');
        assert.equal(dry.status, 0, dry.stderr);
        assert.match(dry.stdout, /^Other admin accounts that can sign in: 1$/m);
        const last = await run('remove', '--email', 'qa-moved@example.test');
        assert.equal(last.status, 1);
        assert.match(last.stderr, /last admin account that can sign in/);
      } finally {
        await accounts.deleteMany({ username: { $in: ['qa-moved', 'qa-unverified'] } });
      }
    });

    await t.test('a held lock refuses add and remove, which change nothing; list still runs; only --break-lock breaks an old lock', async () => {
      await settings.insertOne({ _id: 'admin-role-change', at: new Date(), holder: 'another-run' });
      try {
        const before = await snapshot();
        for (const args of [
          ['add', '--email', 'qa-first@example.test', '--apply'],
          ['remove', '--email', 'qa-first@example.test', '--allow-no-admin', '--apply'],
        ]) {
          const r = await run(...args);
          assert.equal(r.status, 1, args.join(' '));
          assert.match(r.stderr, /another run is changing the admin role \(its lock is 0 min \d+ s old\)\. Nothing was changed/);
        }
        assert.deepEqual(await snapshot(), before);
        assert.equal((await run('list')).status, 0);
        assert.equal((await settings.findOne({ _id: 'admin-role-change' })).holder, 'another-run');
        const young = await run('add', '--email', 'qa-first@example.test', '--break-lock', '--apply');
        assert.equal(young.status, 1);
        assert.match(young.stderr, /the lock is only 0 min \d+ s old/);
        assert.deepEqual(await snapshot(), before);
        await settings.updateOne({ _id: 'admin-role-change' }, { $set: { at: new Date(Date.now() - 6 * 60 * 1000) } });
        const old = await run('add', '--email', 'qa-first@example.test', '--apply');
        assert.equal(old.status, 1);
        assert.match(old.stderr, /its lock is 6 min \d+ s old.*give --break-lock/);
        assert.deepEqual(await snapshot(), before, 'an old lock is not taken over');
        assert.equal((await run('list', '--break-lock')).status, 2);
        const r = await run('add', '--email', 'qa-first@example.test', '--break-lock', '--apply');
        assert.equal(r.status, 0, r.stderr);
        assert.equal(await admin('qa-first'), true);
        assert.equal(await settings.countDocuments({ _id: 'admin-role-change' }), 0, 'released after the change');
      } finally {
        await settings.deleteOne({ _id: 'admin-role-change' });
      }
    });
  } finally {
    await db.stop();
  }
};
