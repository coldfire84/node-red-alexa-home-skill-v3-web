'use strict';
// The unique index on accounts.addresses is built by
// scripts/backfill-addresses.js once every account has its list, never at
// start-up: the model does not declare it and the app only warns while it
// is missing. The script works every list out again from email and, while
// a change is pending, emailChange.previous (lower case): a dry run by
// default that writes nothing, --apply to set the lists and build the
// index, clashes as counts with account ids only, and a second run changes
// nothing. It also repairs lists left stale by a rollback, but only with
// the web app stopped (--app-stopped), since it drops the index to do so.
// Clashes are found with the index's collation. Older accounts that
// already share an address are left out of the index for that address,
// and the app still refuses that address to anyone else.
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
    await fixtures.mailSettled();
    assert.deepEqual((await Account.findById(user._id).lean()).addresses.sort(), [user.email.toLowerCase(), to].sort());
    const emailChange = require(path.join(SRC, 'services', 'email-change'));
    const LostPassword = require(path.join(SRC, 'models', 'lostPassword'));
    const link = await LostPassword.create({ user: user._id, revision: emailChange.revisionOf(await Account.findById(user._id)), passwordRevision: emailChange.passwordRevisionOf(await Account.findById(user._id)) });
    assert.equal(await emailChange.resetWithLinkAsync(link, 'Another-Password-9'), 'reset');
    assert.deepEqual((await Account.findById(user._id).lean()).addresses, [user.email.toLowerCase()]);
  });

  await t.test('mistakes in the arguments stop it before it connects', async () => {
    for (const args of [['--all'], ['--apply', '--apply'], ['--apply=1'], ['x'], ['--app-stopped']]) {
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

    await t.test('after a rollback, stale lists are repaired only with the web app stopped', async () => {
      // As a release before 0.58 leaves them: carol took the address dave
      // had, and dave's list still names it
      await accounts.updateOne({ _id: 4 }, { $set: { email: 'dave-later@example.test' } });
      await accounts.updateOne({ _id: 3 }, { $set: { email: 'dave-now@example.test' } });
      const before = await all();
      const dry = await runScript('backfill-addresses.js', [], { cwd, env: db.env });
      assert.equal(dry.status, 0, dry.stderr);
      assert.match(dry.stdout, /stop the web container first and use --apply --app-stopped/);
      // The index would have to be dropped while the app could write
      const refused = await runScript('backfill-addresses.js', ['--apply'], { cwd, env: db.env });
      assert.equal(refused.status, 1);
      assert.equal(refused.stderr.trim().split('\n').length, 1, refused.stderr);
      assert.match(refused.stderr, /stop the web container first, then run again with --apply --app-stopped/);
      assert.deepEqual(await all(), before, 'nothing changed');
      assert.ok(await addressIndex.findIndexAsync(db.db), 'the index is still in place');
      const r = await runScript('backfill-addresses.js', ['--apply', '--app-stopped'], { cwd, env: db.env });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /Lists set: 2/);
      assert.match(r.stdout, /accounts_addresses_ci_unique: built/);
      const after = await all();
      assert.deepEqual(after[2].addresses, ['dave-now@example.test']);
      assert.deepEqual(after[3].addresses, ['dave-later@example.test']);
    });

    await t.test('clashes are found as the index compares addresses, not by lower-casing', async () => {
      // Full-width letters: different in lower case, the same to the index
      const wide = String.fromCodePoint(0xff45, 0xff52, 0xff49, 0xff4e);
      await accounts.insertOne({ _id: 7, username: 'erin2', email: wide + '@example.test' });
      const dry = await runScript('backfill-addresses.js', [], { cwd, env: db.env });
      assert.equal(dry.status, 0, dry.stderr);
      assert.match(dry.stdout, /Addresses held by more than one account: 1/);
      assert.match(dry.stdout, /Accounts holding them \(ids\): 6 7/);
      assert.ok(!dry.stdout.includes(wide));
      noAddresses(dry);
      // With the index in place it is left as it is
      const r = await runScript('backfill-addresses.js', ['--apply', '--app-stopped'], { cwd, env: db.env });
      assert.equal(r.status, 1);
      assert.match(r.stdout, /accounts_addresses_ci_unique: present, left in place \(clashes\)/);
      assert.ok(await addressIndex.findIndexAsync(db.db), 'the index is still in place');
      assert.equal((await accounts.findOne({ _id: 7 })).addresses, undefined);
      await accounts.deleteOne({ _id: 7 });
    });

    await t.test('a failed build reports the account ids and puts the index back', async () => {
      const { backfillAsync, report } = require(path.join(__dirname, '..', '..', 'scripts', 'backfill-addresses.js'));
      await accounts.updateOne({ _id: 3 }, { $set: { email: 'carol-again@example.test' } });
      const before = await all();
      const counts = await backfillAsync(db.db, {
        apply: true,
        appStopped: true,
        // Written while the index was dropped: holds carol's new address
        beforeBuild: () => accounts.insertOne({ _id: 8, username: 'late', addresses: ['carol-again@example.test'] }),
      });
      assert.equal(counts.failed, true);
      assert.deepEqual(counts.failedIds, ['3', '8']);
      assert.match(counts.index, /lists put back/);
      assert.match(report(counts, true), /accounts holding one address \(ids\): 3 8/);
      assert.doesNotMatch(report(counts, true), /carol/);
      const index = await addressIndex.findIndexAsync(db.db);
      assert.ok(index, 'the index is built again');
      assert.equal(index.unique, true);
      assert.deepEqual((await all()).filter((d) => d._id !== 8), before, 'lists put back');
      await accounts.deleteOne({ _id: 8 });
    });
  } finally {
    await db.stop();
  }

  // Older accounts that already share an address, as the account email
  // index (services/account-indexes.js) leaves them
  const legacyDb = await scriptDatabase(SRC);
  try {
    const accountIndexes = require(path.join(SRC, 'services', 'account-indexes'));
    const accounts = legacyDb.db.collection('accounts');
    const cutoff = new Date('2026-01-01T00:00:00Z');
    const old = new Date('2020-05-01T00:00:00Z');
    const recent = new Date('2026-06-01T00:00:00Z');
    await accounts.insertMany([
      // Case only
      { _id: 11, username: 'l1', email: 'Shared@Example.test', created: old },
      { _id: 12, username: 'l2', email: 'shared@example.test', created: old },
      // Exactly the same, one of them while changing from it
      { _id: 13, username: 'l3', email: 'same@example.test', created: old },
      { _id: 14, username: 'l4', email: 'same@example.test' },
      { _id: 15, username: 'l5', email: 'l5-new@example.test', emailChange: { previous: 'SAME@example.test', at: old }, created: old },
      // Newer accounts: one shares an older account's address, one not
      { _id: 21, username: 'n1', email: 'SHARED@example.test', created: recent },
      { _id: 22, username: 'n2', email: 'n2@example.test', created: recent },
    ]);
    const made = await accountIndexes.createAccountIndexes(legacyDb.db, { now: cutoff, log: () => {} });
    assert.equal(made.status, 'created');

    await t.test('older accounts sharing an address are counted apart from clashes', async () => {
      const r = await runScript('backfill-addresses.js', [], { cwd, env: legacyDb.env });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /Cutoff for older accounts \(accounts_email_ci_unique_new\): 2026-01-01T00:00:00.000Z/);
      assert.match(r.stdout, /Older accounts sharing an address, left out of the index: 5/);
      assert.match(r.stdout, /Addresses held by more than one account: 0/);
      assert.ok(!/shared@|same@/i.test(r.stdout + r.stderr), 'no addresses printed');
    });

    await t.test('--apply leaves their shared address out and builds the index', async () => {
      const r = await runScript('backfill-addresses.js', ['--apply'], { cwd, env: legacyDb.env });
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /accounts_addresses_ci_unique: built/);
      const docs = await accounts.find({}).sort({ _id: 1 }).toArray();
      const by = Object.fromEntries(docs.map((d) => [d._id, d]));
      assert.deepEqual(by[11].addresses, []);
      assert.deepEqual(by[11].sharedAddresses, ['shared@example.test']);
      assert.deepEqual(by[12].addresses, []);
      assert.deepEqual(by[13].addresses, []);
      assert.deepEqual(by[14].sharedAddresses, ['same@example.test']);
      assert.deepEqual(by[15].addresses, ['l5-new@example.test']);
      assert.deepEqual(by[15].sharedAddresses, ['same@example.test']);
      // The newer account keeps the address in the index
      assert.deepEqual(by[21].addresses, ['shared@example.test']);
      assert.equal(by[21].sharedAddresses, undefined);
      assert.deepEqual(by[22].addresses, ['n2@example.test']);
      const again = await runScript('backfill-addresses.js', ['--apply'], { cwd, env: legacyDb.env });
      assert.equal(again.status, 0, again.stderr);
      assert.match(again.stdout, /Lists set: 0/);
      assert.match(again.stdout, /accounts_addresses_ci_unique: present/);
      // Any other account taking the address is refused by the index
      await assert.rejects(accounts.updateOne({ _id: 22 }, { $set: { addresses: ['Shared@example.test'] } }), (e) => e.code === 11000);
    });
  } finally {
    await legacyDb.stop();
  }

  await t.test('in the app, an address older accounts share stays theirs and they can still move', async () => {
    const emailChange = require(path.join(SRC, 'services', 'email-change'));
    const LostPassword = require(path.join(SRC, 'models', 'lostPassword'));
    const tag = Date.now().toString(36);
    const sharedAddress = 'legacy-' + tag + '@example.test';
    const a = await fixtures.createUser();
    const b = await fixtures.createUser();
    // As the backfill leaves two older accounts holding one address
    await Account.collection.updateOne({ _id: a._id }, { $set: { email: sharedAddress, addresses: [], sharedAddresses: [sharedAddress], created: new Date('2020-01-01') } });
    await Account.collection.updateOne({ _id: b._id }, { $set: { email: sharedAddress.toUpperCase(), addresses: [], sharedAddresses: [sharedAddress], created: new Date('2020-01-01') } });
    const other = await fixtures.createUser();
    const otherAgent = await fixtures.login(app, other);
    for (const to of [sharedAddress, 'Legacy-' + tag + '@Example.test']) {
      const res = await otherAgent.post('/account/' + other._id).set('Origin', SITE_ORIGIN).send({ email: to, country: 'GB', currentPassword: PASSWORD });
      assert.equal(res.status, 400, to);
    }
    assert.equal((await Account.findById(other._id).lean()).email, other.email);
    // An older account moves to a new address: the shared one stays out
    const agent = await fixtures.login(app, a);
    const to = 'moved-' + tag + '@new.example';
    const res = await agent.post('/account/' + a._id).set('Origin', SITE_ORIGIN).send({ email: to, country: 'GB', currentPassword: PASSWORD });
    assert.equal(res.status, 201, res.text);
    await fixtures.mailSettled();
    assert.deepEqual((await Account.findById(a._id).lean()).addresses, [to]);
    // A reset cancels the change: back to the shared address, still left out
    const link = await LostPassword.create({ user: a._id, revision: emailChange.revisionOf(await Account.findById(a._id)), passwordRevision: emailChange.passwordRevisionOf(await Account.findById(a._id)) });
    assert.equal(await emailChange.resetWithLinkAsync(link, 'Another-Password-9'), 'reset');
    const after = await Account.findById(a._id).lean();
    assert.equal(after.email, sharedAddress);
    assert.deepEqual(after.addresses, []);
    assert.deepEqual(after.sharedAddresses, [sharedAddress]);
  });
};
