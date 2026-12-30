'use strict';
// After a backup is restored, the accounts deleted since are deleted again
// from the saved list (services/deleted-accounts.js,
// scripts/reapply-deletions.js). Ids only; a test run changes nothing.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { fixtures, SRC }) => {
  const deleted = require(path.join(SRC, 'services', 'deleted-accounts'));
  const accountDeletion = require(path.join(SRC, 'services', 'account-deletion'));
  const { parse } = require(path.join(SRC, '..', 'scripts', 'reapply-deletions'));
  const DeletedAccount = fixtures.model('deleted-account');
  const { Account } = fixtures;

  await t.test('the list holds ids, dates and reasons only', async () => {
    const u = await fixtures.createUser();
    await accountDeletion.deleteAccountAsync(u, { reason: 'self' });
    const list = await deleted.listAsync();
    const entry = list.find((e) => e.id === String(u._id));
    assert.deepEqual(Object.keys(entry).sort(), ['at', 'id', 'reason']);
    assert.equal(entry.reason, 'self');
    assert.ok(!JSON.stringify(list).includes(u.username));
    const index = DeletedAccount.schema.indexes().find(([keys]) => keys.at === 1);
    assert.equal(index[1].expireAfterSeconds, 60 * 24 * 60 * 60);
  });

  await t.test('a restored account is deleted again; a test run only counts', async () => {
    const u = await fixtures.createUser();
    const saved = (await Account.collection.findOne({ _id: u._id }));
    await accountDeletion.deleteAccountAsync(u, { reason: 'admin' });
    const list = (await deleted.listAsync()).filter((e) => e.id === String(u._id));
    // The restore brings the account back
    await Account.collection.insertOne(saved);
    const dry = await deleted.reapplyAsync(list.concat([{ id: 'bad' }, { id: '0123456789abcdef01234567' }]));
    assert.deepEqual(dry, { listed: 3, invalid: 1, present: 1, protected: 0, deleted: 0, failed: 0 });
    assert.ok(await Account.exists({ _id: u._id }));
    await assert.rejects(deleted.reapplyAsync({ id: list[0].id }, { apply: true }), /not an array/);
    await assert.rejects(deleted.reapplyAsync(list.concat([{ id: 'bad' }]), { apply: true }), /Nothing was deleted/);
    assert.ok(await Account.exists({ _id: u._id }));
    const applied = await deleted.reapplyAsync(list, { apply: true });
    assert.equal(applied.deleted, 1);
    assert.equal(await Account.exists({ _id: u._id }), null);
  });

  await t.test('the script takes --list, or --from with or without --apply', () => {
    assert.equal(parse(['--list']).list, true);
    assert.equal(parse(['--from', 'x.json', '--apply']).apply, true);
    for (const bad of [[], ['--list', '--from', 'x'], ['--list', '--apply'], ['--apply']])
      assert.throws(() => parse(bad), /--list|--from/);
  });
};
