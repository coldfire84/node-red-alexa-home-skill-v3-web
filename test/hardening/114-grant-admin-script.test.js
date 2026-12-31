'use strict';
// scripts/grant-admin.js (docs/operations/admin-role.md): grants the admin
// role to one verified account with nothing linked, takes it away, sets
// the superuser flag for a rollback to a release without the role, and
// ends the cutover. A dry run unless --apply; counts only, never a
// username or an address.
const assert = require('assert/strict');
const { tempDir, scriptDatabase, runScript } = require('../script-cli');

module.exports = async (t, { SRC }) => {
  const cwd = tempDir('grant-admin-');
  const SCRIPT = 'grant-admin.js';

  await t.test('mistakes in the arguments stop it before it connects', async () => {
    for (const args of [
      [],
      ['--apply'],
      ['--status', '--apply'],
      ['--email', 'a@example.test', '--apply', '--dry-run'],
      ['--email', 'a@example.test', '--rollback', '--legacy-superuser'],
      ['--email', 'a@example.test', '--allow-no-admin'],
      ['--status', '--allow-no-admin'],
      ['--finish-cutover', '--allow-no-admin'],
      ['--finish-cutover', '--rollback'],
      ['--status', '--finish-cutover'],
      ['--email'],
      ['x'],
    ]) {
      const r = await runScript(SCRIPT, args, { cwd });
      assert.equal(r.status, 2, args.join(' '));
      assert.equal(r.stdout, '', args.join(' '));
    }
  });

  const db = await scriptDatabase(SRC);
  try {
    // Redis on a closed port: the session clean-up reports it was not reached
    const env = Object.assign({ MQTT_USER: 'service-account', REDIS_SERVER: '127.0.0.1' }, db.env);
    const run = (args) => runScript(SCRIPT, args, { cwd, env });
    const accounts = db.db.collection('accounts');
    const broker = 'PBKDF2$sha256$901$salt$hash';
    const person = (name, extra = {}) =>
      Object.assign(
        { username: name, email: name + '@example.test', isVerified: true, active: true, password: broker, mqttPass: broker },
        extra
      );
    await accounts.insertMany([
      person('service-account', { email: '', superuser: true }),
      person('qz-owner-new'),
      person('qz-with-devices'),
      person('qz-with-link'),
      person('qz-unverified', { isVerified: false }),
      person('qz-disabled', { active: false }),
      person('qz-leaving', { deleting: { at: new Date(), reason: 'self' } }),
      person('qz-changing', { emailChange: { previous: 'old@example.test', at: new Date() } }),
      person('qz-old-superuser', { superuser: true }),
      person('qz-twin-a', { email: 'qz-twin@example.test' }),
      person('qz-twin-b', { email: 'QZ-TWIN@example.test' }),
    ]);
    const id = async (username) => (await accounts.findOne({ username }))._id;
    await db.db.collection('devices').insertOne({ username: 'qz-with-devices', friendlyName: 'Lamp' });
    await db.db.collection('grantcodes').insertOne({ user: await id('qz-with-link'), active: true, code: 'c1' });
    const snapshot = async () =>
      (await accounts.find({}).sort({ username: 1 }).toArray()).map((a) => {
        delete a._id;
        return a;
      });
    // No output names an account or an address
    const names = (await accounts.find({}).toArray()).flatMap((a) => [a.username, a.email].filter(Boolean));
    const private_ = (r) => {
      for (const s of names) {
        assert.ok(!r.stdout.includes(s), 'stdout has no account name or address');
        assert.ok(!r.stderr.includes(s), 'stderr has no account name or address');
      }
    };

    await t.test('status: counts only, nothing changed', async () => {
      const before = await snapshot();
      const r = await run(['--status']);
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /^Admin accounts: 0$/m);
      assert.match(r.stdout, /^Cutover: open/m);
      private_(r);
      assert.deepEqual(await snapshot(), before);
    });

    await t.test('refused: the service account, a superuser, unverified, disabled, being deleted, an unverified change, devices, links, two accounts, no account', async () => {
      const before = await snapshot();
      for (const [email, reason] of [
        ['', null],
        ['qz-old-superuser@example.test', /superuser flag/],
        ['qz-unverified@example.test', /not verified/],
        ['qz-disabled@example.test', /disabled/],
        ['qz-leaving@example.test', /being deleted/],
        ['qz-changing@example.test', /address change/],
        ['qz-with-devices@example.test', /holds devices \(1\)/],
        ['qz-with-link@example.test', /holds Alexa or Google links \(1\)/],
        ['qz-twin@example.test', /more than one account/],
        ['qz-nobody@example.test', /no account has this address/],
      ]) {
        if (email === '') continue;
        for (const apply of [[], ['--apply']]) {
          const r = await run(['--email', email].concat(apply));
          assert.equal(r.status, 1, email + ' ' + apply);
          assert.match(r.stderr, reason, email);
          private_(r);
        }
      }
      // The service account has no address: give it one for this check
      await accounts.updateOne({ username: 'service-account' }, { $set: { email: 'svc@example.test' } });
      const r = await run(['--email', 'svc@example.test', '--apply']);
      assert.equal(r.status, 1);
      assert.match(r.stderr, /service account/);
      await accounts.updateOne({ username: 'service-account' }, { $set: { email: '' } });
      assert.deepEqual(await snapshot(), before, 'nothing changed');
      assert.equal(await db.db.collection('adminaudits').countDocuments(), 0);
    });

    await t.test('finish-cutover is refused while no admin account exists', async () => {
      const r = await run(['--finish-cutover', '--apply']);
      assert.equal(r.status, 1);
      assert.match(r.stderr, /no admin account can sign in/);
      assert.equal(await db.db.collection('settings').countDocuments(), 0);
    });

    await t.test('a dry run changes nothing; --apply grants the role with an empty broker password', async () => {
      const before = await snapshot();
      const dry = await run(['--email', 'QZ-OWNER-NEW@example.test']);
      assert.equal(dry.status, 0, dry.stderr);
      assert.match(dry.stdout, /Test run \(nothing changed\)/);
      private_(dry);
      assert.deepEqual(await snapshot(), before);
      const r = await run(['--email', 'qz-owner-new@example.test', '--apply']);
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /^Applied: admin role 1, broker password cleared 1$/m);
      assert.match(r.stdout, /^Service account type set: 1$/m);
      assert.match(r.stdout, /^Service account sessions: not removed/m);
      private_(r);
      const owner = await accounts.findOne({ username: 'qz-owner-new' });
      assert.equal(owner.admin, true);
      assert.equal(owner.password, '');
      assert.equal(owner.mqttPass, '');
      assert.notEqual(owner.superuser, true);
      const service = await accounts.findOne({ username: 'service-account' });
      assert.equal(service.type, 'service');
      assert.equal(service.superuser, true, 'the broker login is kept');
      assert.equal(service.password, broker);
      const audit = await db.db.collection('adminaudits').find().toArray();
      assert.deepEqual(audit.map((a) => [a.subject, a.action, a.accountId]), [['admin-role', 'grant', String(owner._id)]]);
      // Granting again changes nothing
      const again = await run(['--email', 'qz-owner-new@example.test', '--apply']);
      assert.equal(again.status, 0);
      assert.match(again.stdout, /Already an admin account/);
      const status = await run(['--status']);
      assert.match(status.stdout, /^Admin accounts: 1$/m);
      assert.match(status.stdout, /^Admin accounts with a broker password or the superuser flag: 0$/m);
    });

    await t.test('legacy-superuser sets the flag and keeps the broker password empty; refused for an ordinary account', async () => {
      const refused = await run(['--email', 'qz-with-devices@example.test', '--legacy-superuser', '--apply']);
      assert.equal(refused.status, 1);
      assert.notEqual((await accounts.findOne({ username: 'qz-with-devices' })).superuser, true);
      const dry = await run(['--email', 'qz-owner-new@example.test', '--legacy-superuser']);
      assert.equal(dry.status, 0);
      assert.notEqual((await accounts.findOne({ username: 'qz-owner-new' })).superuser, true, 'dry run');
      const r = await run(['--email', 'qz-owner-new@example.test', '--legacy-superuser', '--apply']);
      assert.equal(r.status, 0, r.stderr);
      private_(r);
      const owner = await accounts.findOne({ username: 'qz-owner-new' });
      assert.deepEqual([owner.admin, owner.superuser, owner.password, owner.mqttPass], [true, true, '', '']);
      const status = await run(['--status']);
      assert.match(status.stdout, /^Admin accounts: 0$/m, 'not an admin while it has the flag');
      assert.match(status.stdout, /^Admin accounts with a broker password or the superuser flag: 1$/m);
      await accounts.updateOne({ username: 'qz-owner-new' }, { $set: { superuser: false } });
    });

    await t.test('finish-cutover: a dry run, then the end is stored once', async () => {
      const dry = await run(['--finish-cutover']);
      assert.equal(dry.status, 0, dry.stderr);
      assert.equal(await db.db.collection('settings').countDocuments(), 0);
      const r = await run(['--finish-cutover', '--apply']);
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /^Applied: cutover ended$/m);
      const stored = await db.db.collection('settings').findOne({ _id: 'admin-cutover' });
      assert.ok(stored.endedAt instanceof Date);
      const again = await run(['--finish-cutover', '--apply']);
      assert.equal(again.status, 0);
      assert.match(again.stdout, /ended already/);
      assert.equal((await db.db.collection('settings').findOne({ _id: 'admin-cutover' })).endedAt.getTime(), stored.endedAt.getTime());
      assert.match((await run(['--status'])).stdout, /^Cutover: ended/m);
    });

    await t.test('rollback of the last admin account that can sign in is refused without --allow-no-admin', async () => {
      const before = await snapshot();
      // A second admin account that cannot sign in does not count
      await accounts.insertOne(person('qz-admin-disabled', { admin: true, password: '', mqttPass: '', active: false }));
      try {
        for (const apply of [[], ['--apply']]) {
          const r = await run(['--email', 'qz-owner-new@example.test', '--rollback'].concat(apply));
          assert.equal(r.status, 1, apply.join(' '));
          assert.match(r.stdout, /^Other admin accounts that can sign in: 0$/m);
          assert.match(r.stderr, /last admin account that can sign in/);
          assert.match(r.stderr, /--allow-no-admin/);
          private_(r);
        }
      } finally {
        await accounts.deleteOne({ username: 'qz-admin-disabled' });
      }
      assert.deepEqual(await snapshot(), before, 'nothing changed');
      assert.equal((await accounts.findOne({ username: 'qz-owner-new' })).admin, true);
    });

    await t.test('rollback takes the role away while another admin can sign in; the account keeps no broker password', async () => {
      await accounts.insertOne(person('qz-second-admin', { admin: true, password: '', mqttPass: '' }));
      const dry = await run(['--email', 'qz-owner-new@example.test', '--rollback']);
      assert.equal(dry.status, 0, dry.stderr);
      assert.match(dry.stdout, /^Other admin accounts that can sign in: 1$/m);
      assert.equal((await accounts.findOne({ username: 'qz-owner-new' })).admin, true, 'dry run');
      const r = await run(['--email', 'qz-owner-new@example.test', '--rollback', '--apply']);
      assert.equal(r.status, 0, r.stderr);
      assert.doesNotMatch(r.stdout, /No admin account is left/);
      private_(r);
      const owner = await accounts.findOne({ username: 'qz-owner-new' });
      assert.equal(owner.admin, undefined);
      assert.deepEqual([owner.superuser, owner.password, owner.mqttPass], [false, '', '']);
      const none = await run(['--email', 'qz-with-devices@example.test', '--rollback', '--apply']);
      assert.equal(none.status, 0);
      assert.match(none.stdout, /Not an admin account/);
    });

    await t.test('--allow-no-admin takes the role from the last admin account, and says none is left', async () => {
      const refused = await run(['--email', 'qz-second-admin@example.test', '--rollback', '--apply']);
      assert.equal(refused.status, 1);
      assert.equal((await accounts.findOne({ username: 'qz-second-admin' })).admin, true);
      const r = await run(['--email', 'qz-second-admin@example.test', '--rollback', '--allow-no-admin', '--apply']);
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /No admin account is left/);
      assert.equal((await accounts.findOne({ username: 'qz-second-admin' })).admin, undefined);
      const actions = (await db.db.collection('adminaudits').find().sort({ at: 1 }).toArray()).map((a) => a.action);
      assert.deepEqual(actions, ['grant', 'legacy-superuser', 'finish-cutover', 'remove', 'remove']);
    });

    await t.test('one change to the admin role at a time: a held lock refuses a second run, which changes nothing', async () => {
      const settings = db.db.collection('settings');
      const LOCK = 'admin-role-change';
      await settings.insertOne({ _id: LOCK, at: new Date(), holder: 'another-run' });
      try {
        const before = await snapshot();
        for (const args of [
          ['--email', 'qz-owner-new@example.test', '--apply'],
          ['--email', 'qz-owner-new@example.test'],
          ['--email', 'qz-second-admin@example.test', '--legacy-superuser', '--apply'],
          ['--finish-cutover', '--apply'],
        ]) {
          const r = await run(args);
          assert.equal(r.status, 1, args.join(' '));
          assert.match(r.stderr, /another run is changing the admin role \(its lock is 0 min \d+ s old\)\. Nothing was changed/, args.join(' '));
          private_(r);
        }
        assert.deepEqual(await snapshot(), before, 'nothing changed');
        assert.equal((await settings.findOne({ _id: LOCK })).holder, 'another-run', 'the other run keeps its lock');
        // --status takes no lock
        assert.equal((await run(['--status'])).status, 0);
      } finally {
        await settings.deleteOne({ _id: LOCK });
      }
    });

    await t.test('an old lock is never taken over by itself; --break-lock breaks only an old one; the lock is released after a change and after a refusal', async () => {
      const settings = db.db.collection('settings');
      const LOCK = 'admin-role-change';
      // A young lock: refused even with --break-lock
      await settings.insertOne({ _id: LOCK, at: new Date(Date.now() - 60 * 1000), holder: 'a-young-run' });
      const before = await snapshot();
      const young = await run(['--email', 'qz-owner-new@example.test', '--break-lock', '--apply']);
      assert.equal(young.status, 1);
      assert.match(young.stderr, /the lock is only 1 min \d+ s old.*--break-lock removes a lock older than 5 min only/);
      assert.equal((await settings.findOne({ _id: LOCK })).holder, 'a-young-run');
      // An old lock (a run stopped after its count): refused without --break-lock
      await settings.updateOne({ _id: LOCK }, { $set: { at: new Date(Date.now() - 6 * 60 * 1000), holder: 'a-stopped-run' } });
      const old = await run(['--email', 'qz-owner-new@example.test', '--apply']);
      assert.equal(old.status, 1);
      assert.match(old.stderr, /its lock is 6 min \d+ s old\)\. Nothing was changed\..*give --break-lock/);
      assert.equal((await settings.findOne({ _id: LOCK })).holder, 'a-stopped-run', 'not taken over');
      assert.deepEqual(await snapshot(), before);
      // --status and --prepare-rollback take no lock, so no --break-lock
      assert.equal((await run(['--status', '--break-lock'])).status, 2);
      assert.equal((await run(['--prepare-rollback', '--break-lock'])).status, 2);
      // With --break-lock it is removed and the run goes on
      const r = await run(['--email', 'qz-owner-new@example.test', '--break-lock', '--apply']);
      assert.equal(r.status, 0, r.stderr);
      assert.equal((await accounts.findOne({ username: 'qz-owner-new' })).admin, true);
      assert.equal(await settings.countDocuments({ _id: LOCK }), 0, 'released after the change');
      // Refused (the last admin that can sign in): released as well
      const refused = await run(['--email', 'qz-owner-new@example.test', '--rollback', '--apply']);
      assert.equal(refused.status, 1);
      assert.match(refused.stderr, /last admin account/);
      assert.equal(await settings.countDocuments({ _id: LOCK }), 0, 'released after the refusal');
      // A dry run holds it only while it runs
      assert.equal((await run(['--email', 'qz-owner-new@example.test', '--legacy-superuser'])).status, 0);
      assert.equal(await settings.countDocuments({ _id: LOCK }), 0);
    });
  } finally {
    await db.stop();
  }
};
