'use strict';
// The unique index on accounts.addresses is built by
// scripts/backfill-addresses.js once every account has its list, never at
// start-up: the model does not declare it and the app only warns while it
// is missing. The script works every list out again from email and, while
// a change is pending, emailChange.previous (lower case): a dry run by
// default that writes nothing, --apply to set the lists and build the
// index, clashes as counts with account ids only, and a second run changes
// nothing. It also repairs lists left stale by a rollback.
const assert = require('assert/strict');
const path = require('path');
const { tempDir, scriptDatabase, runScript } = require('../script-cli');

module.exports = async (t, { app, fixtures, SRC }) => {
  const request = require('supertest');
  const { Account, SITE_ORIGIN, PASSWORD } = fixtures;
  const addressIndex = require(path.join(SRC, 'services', 'address-index'));
  const cwd = tempDir('backfill-addresses-');

  await t.test('the model does not declare the index, so start-up never builds it', async () => {
    const names = Account.schema.indexes().map(([, options]) => options && options.name);
    assert.ok(!names.includes(addressIndex.NAME));
  });

  await t.test('the start-up check warns while the index is missing', async () => {
    const messages = [];
    const empty = Account.db.client.db('no-address-index-' + Date.now().toString(36));
    await addressIndex.logIndexStatusAsync(empty, { log: (level, message) => messages.push([level, message]) });
    assert.equal(messages.length, 1);
    assert.equal(messages[0][0], 'warn');
    assert.match(messages[0][1], /backfill-addresses/);
  });

  await t.test('the service account holds no address', async () => {
    const service = await Account.findOne({ username: process.env.MQTT_USER }).lean();
    assert.equal(service.email, '');
    assert.deepEqual(service.addresses, []);
  });

  await t.test('a reset that cancels a change keeps the list in lower case', async () => {
    const user = await fixtures.createUser({ email: 'Mixed' + Date.now().toString(36) + '@Example.test' });
    const agent = await fixtures.login(app, user);
    const to = 'moving-' + user.username + '@new.example';
    const res = await agent.post('/account/' + user._id).set('Origin', SITE_ORIGIN).send({ email: to, country: 'GB', currentPassword: PASSWORD });
    assert.equal(res.status, 201);
    assert.deepEqual((await Account.findById(user._id).lean()).addresses.sort(), [user.email.toLowerCase(), to].sort());
    const emailChange = require(path.join(SRC, 'services', 'email-change'));
    const LostPassword = require(path.join(SRC, 'models', 'lostPassword'));
    const link = await LostPassword.create({ user: user._id, revision: emailChange.revisionOf(await Account.findById(user._id)) });
    assert.equal(await emailChange.resetWithLinkAsync(link, 'Another-Password-9'), 'reset');
    assert.deepEqual((await Account.findById(user._id).lean()).addresses, [user.email.toLowerCase()]);
  });

  await t.test('mistakes in the arguments stop it before it connects', async () => {
    for (const args of [['--all'], ['--apply', '--apply'], ['--apply=1'], ['x']]) {
      const r = await runScript('backfill-addresses.js', args, { cwd });
      assert.equal(r.status, 2, args.join(' '));
      assert.doesNotMatch(r.stdout + r.stderr, /Connecting to MongoDB/);
    }
    const r = await runScript('backfill-addresses.js', [], { cwd, env: { PREVIEW_MODE: '1' } });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /refused in preview mode/);
  });

  const db = await scriptDatabase(SRC);
  try {
    const accounts = db.db.collection('accounts');
    const docs = [
      { _id: 1, username: 'alice', email: 'Alice@Example.test' },
      { _id: 2, username: 'bob', email: 'bob-new@example.test', emailChange: { previous: 'Bob@Example.test', at: new Date() } },
      { _id: 3, username: 'carol', email: 'ALICE@example.test' },
      // Left stale by a release that did not keep the list (a rollback)
      { _id: 4, username: 'dave', email: 'dave-now@example.test', addresses: ['dave-before@example.test'] },
      { _id: 5, username: 'service-account', email: '' },
      { _id: 6, username: 'erin', email: 'erin@example.test', addresses: ['erin@example.test'] },
    ];
    await accounts.insertMany(docs);
    const all = () => accounts.find({}).sort({ _id: 1 }).toArray();
    const noAddresses = (r) => {
      for (const part of ['alice', 'bob', 'dave', 'erin']) assert.ok(!(r.stdout + r.stderr).toLowerCase().includes(part + '@') && !(r.stdout + r.stderr).toLowerCase().includes(part + '-'), 'no addresses printed');
    };

    await t.test('a dry run counts the lists and clashes and writes nothing', async () => {
      const before = await all();
      const r = await runScript('backfill-addresses.js', [], { cwd, env: db.env });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /Dry run: nothing changed/);
      assert.match(r.stdout, /Accounts: 6/);
      assert.match(r.stdout, /Lists to set: 5/);
      assert.match(r.stdout, /Addresses held by more than one account: 1/);
      assert.match(r.stdout, /Accounts holding them \(ids\): 1 3/);
      assert.match(r.stdout, /accounts_addresses_ci_unique: missing/);
      noAddresses(r);
      assert.deepEqual(await all(), before);
      assert.equal(await addressIndex.findIndexAsync(db.db), null);
    });

    await t.test('--apply with a clash sets the lists but does not build the index', async () => {
      const r = await runScript('backfill-addresses.js', ['--apply'], { cwd, env: db.env });
      assert.equal(r.status, 1);
      assert.match(r.stdout, /Lists set: 5/);
      assert.match(r.stdout, /accounts_addresses_ci_unique: not built \(clashes\)/);
      noAddresses(r);
      const after = await all();
      assert.deepEqual(after.map((d) => d.addresses), [
        ['alice@example.test'],
        ['bob-new@example.test', 'bob@example.test'],
        ['alice@example.test'],
        ['dave-now@example.test'],
        [],
        ['erin@example.test'],
      ]);
      assert.equal(await addressIndex.findIndexAsync(db.db), null);
    });

    await t.test('once the clash is resolved, --apply builds the index; a second run changes nothing', async () => {
      await accounts.updateOne({ _id: 3 }, { $set: { email: 'carol@example.test' } });
      const r = await runScript('backfill-addresses.js', ['--apply'], { cwd, env: db.env });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /Lists set: 1/);
      assert.match(r.stdout, /accounts_addresses_ci_unique: built/);
      const index = await addressIndex.findIndexAsync(db.db);
      assert.equal(index.unique, true);
      assert.equal(index.collation.strength, 2);
      const before = await all();
      const again = await runScript('backfill-addresses.js', ['--apply'], { cwd, env: db.env });
      assert.equal(again.status, 0, again.stderr);
      assert.match(again.stdout, /Lists set: 0/);
      assert.match(again.stdout, /accounts_addresses_ci_unique: present/);
      assert.deepEqual(await all(), before);
    });

    await t.test('after a rollback and a new release, stale lists are repaired with the index in place', async () => {
      // As a release before 0.58 leaves them: carol took the address dave
      // had, and dave's list still names it
      await accounts.updateOne({ _id: 4 }, { $set: { email: 'dave-later@example.test' } });
      await accounts.updateOne({ _id: 3 }, { $set: { email: 'dave-now@example.test' } });
      const r = await runScript('backfill-addresses.js', ['--apply'], { cwd, env: db.env });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /Lists set: 2/);
      assert.match(r.stdout, /accounts_addresses_ci_unique: built/);
      const after = await all();
      assert.deepEqual(after[2].addresses, ['dave-now@example.test']);
      assert.deepEqual(after[3].addresses, ['dave-later@example.test']);
    });
  } finally {
    await db.stop();
  }
};
