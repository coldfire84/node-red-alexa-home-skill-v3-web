'use strict';
// Admin accounts and the MQTT service account are never deleted, whoever
// asks: DELETE /account/:id (My Account and Admin, Accounts) answers 403,
// and the shared deletion (services/account-deletion.js) refuses them for
// every route, so the web app keeps its own broker login.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { app, fixtures, SRC }) => {
  const { Account, Devices, SITE_ORIGIN } = fixtures;
  const DeletedAccount = fixtures.model('deleted-account');
  const accountDeletion = require(path.join(SRC, 'services', 'account-deletion'));
  const deleted = require(path.join(SRC, 'services', 'deleted-accounts'));
  const inactive = require(path.join(SRC, 'services', 'inactive-accounts'));
  const remove = (agent, account) => agent.delete('/account/' + account._id).set('Origin', SITE_ORIGIN);

  const admin = await fixtures.createUser({ superuser: true });
  const adminAgent = await fixtures.login(app, admin);
  const service = await Account.findOne({ username: process.env.MQTT_USER });
  assert.ok(service, 'the test database has the service account');

  async function intact(account) {
    const now = await Account.findById(account._id).lean();
    assert.ok(now, 'still there');
    assert.equal(now.deleting, undefined, 'not marked');
    assert.equal(await DeletedAccount.exists({ _id: account._id }), null, 'no deletion recorded');
  }

  await t.test('a superuser cannot delete the service account', async () => {
    const res = await remove(adminAgent, service);
    assert.equal(res.status, 403);
    assert.equal(res.text, 'Admin and service accounts cannot be deleted.');
    await intact(service);
  });

  await t.test('a superuser cannot delete another superuser, or itself', async () => {
    const other = await fixtures.createUser({ superuser: true });
    await fixtures.createDevice(other);
    assert.equal((await remove(adminAgent, other)).status, 403);
    await intact(other);
    assert.equal(await Devices.countDocuments({ username: other.username }), 1);
    assert.equal((await remove(adminAgent, admin)).status, 403);
    await intact(admin);
    // Still signed in
    assert.equal((await adminAgent.get('/admin/data-requests')).status, 200);
  });

  await t.test('an ordinary account is still deleted, by its owner or a superuser', async () => {
    const own = await fixtures.createUser();
    const ownAgent = await fixtures.login(app, own);
    assert.equal((await remove(ownAgent, own)).status, 202);
    assert.equal(await Account.exists({ _id: own._id }), null);
    const other = await fixtures.createUser();
    assert.equal((await remove(adminAgent, other)).status, 202);
    assert.equal(await Account.exists({ _id: other._id }), null);
  });

  await t.test('the shared deletion refuses them for every reason, in any letter case', async () => {
    const lookalike = await fixtures.createUser({ username: String(process.env.MQTT_USER).toUpperCase() });
    for (const target of [service, admin, lookalike]) {
      assert.equal(accountDeletion.protectedReason(target) !== null, true, target.username);
      for (const reason of ['self', 'inactive', 'admin'])
        assert.equal(await accountDeletion.deleteAccountAsync(target, { reason }), false, reason);
      assert.equal(await accountDeletion.markAsync(target, { reason: 'inactive' }), false);
      await intact(target);
    }
  });

  await t.test('a protected account marked before this rule is left alone', async () => {
    const at = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    const other = await fixtures.createUser({ superuser: true });
    await Account.updateOne({ _id: other._id }, { $set: { deleting: { at, reason: 'self' } } });
    assert.equal(await accountDeletion.finishAsync(other, at), false);
    assert.equal(await accountDeletion.deleteAccountAsync(other), false);
    assert.ok(await Account.exists({ _id: other._id }));
    assert.equal(inactive.planFor(service.toObject(), new Date()).action, 'excluded');
    await Account.updateOne({ _id: other._id }, { $unset: { deleting: 1 } });
  });

  await t.test('the code and the database apply one rule to lookalike names', async () => {
    const name = String(process.env.MQTT_USER);
    const variants = [
      name.toUpperCase(),
      name.replace('s', String.fromCharCode(0x17f)), // long s
      name.replace('e', String.fromCharCode(0xe9)), // e with acute
    ].filter((v) => v !== name);
    for (const username of variants) {
      const u = (await Account.findOne({ username })) || (await fixtures.createUser({ username }));
      const inCode = accountDeletion.protectedReason(u) === 'service';
      const marked = await accountDeletion.markAsync(u, { reason: 'self' });
      assert.equal(inCode, !marked, username + ': the code and the database agree');
      if (marked) await Account.updateOne({ _id: u._id }, { $unset: { deleting: 1 } });
    }
    assert.equal(accountDeletion.protectedReason({ username: name.toUpperCase() }), 'service');
  });

  await t.test('promoted after it was read: not deleted', async () => {
    const u = await fixtures.createUser();
    const at = new Date();
    assert.equal(await accountDeletion.markAsync(u, { reason: 'self', at }), true);
    // finishAsync reads the account, then is promoted before the delete
    const personalData = require(path.join(SRC, 'services', 'personal-data'));
    const read = personalData.readAsync;
    personalData.readAsync = async (id) => {
      const full = await read(id);
      await Account.updateOne({ _id: id }, { $set: { superuser: true } });
      return full;
    };
    try {
      assert.equal(await accountDeletion.finishAsync(u, at), false);
    } finally {
      personalData.readAsync = read;
    }
    assert.ok(await Account.exists({ _id: u._id }));
  });

  await t.test('marked protected accounts never fill the unused-account batch', async () => {
    const stale = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    const marked = [];
    for (let i = 0; i < 3; i++) {
      const a = await fixtures.createUser({ superuser: true });
      await Account.updateOne({ _id: a._id }, { $set: { deleting: { at: stale, reason: 'self' } } });
      marked.push(a);
    }
    const plain = await fixtures.createUser();
    await Account.updateOne({ _id: plain._id }, { $set: { deleting: { at: stale, reason: 'self' } } });
    const found = await Account.find({ $and: [accountDeletion.notProtected(), { 'deleting.at': { $lt: new Date() } }] })
      .collation(accountDeletion.CASE_INSENSITIVE)
      .select('_id')
      .lean();
    const ids = found.map((a) => String(a._id));
    assert.ok(ids.includes(String(plain._id)));
    for (const a of marked) assert.ok(!ids.includes(String(a._id)));
    for (const a of marked.concat([plain])) await Account.updateOne({ _id: a._id }, { $unset: { deleting: 1 } });
  });

  await t.test('a restore replay never deletes them', async () => {
    const list = [service, admin].map((a) => ({ id: String(a._id), reason: 'admin' }));
    const counts = await deleted.reapplyAsync(list, { apply: true });
    assert.deepEqual(counts, { listed: 2, invalid: 0, present: 0, protected: 2, deleted: 0, failed: 0 });
    await intact(service);
    await intact(admin);
  });
};
