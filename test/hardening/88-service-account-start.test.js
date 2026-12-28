'use strict';
// At start-up the service account is enabled if it was disabled. That
// does not mark its email address verified while a change of address is
// pending: the address it was changed to is not verified, and password
// reset still goes to the last verified address only.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { fixtures, SRC }) => {
  const { Account } = fixtures;
  const { setupServiceAccount } = require(path.join(SRC, 'services', 'func-services'));

  await t.test('a pending change keeps its unverified address unverified', async () => {
    const user = await fixtures.createUser({ superuser: true });
    const previous = user.email;
    await Account.updateOne(
      { _id: user._id },
      { $set: { email: 'changed-' + user.username + '@new.example', isVerified: false, active: false, emailChange: { previous, at: new Date() } } }
    );
    assert.equal(await setupServiceAccount(user.username, 'Unused-Password-1'), true);
    const account = await Account.findById(user._id).lean();
    assert.equal(account.active, true, 'enabled');
    assert.equal(account.isVerified, false, 'the new address stays unverified');
    assert.equal(account.emailChange.previous, previous);
  });

  await t.test('without a pending change an unverified service account is still set up', async () => {
    const user = await fixtures.createUser({ superuser: true });
    await Account.updateOne({ _id: user._id }, { $set: { isVerified: false } });
    assert.equal(await setupServiceAccount(user.username, 'Unused-Password-1'), true);
    const account = await Account.findById(user._id).lean();
    assert.equal(account.isVerified, true);
    assert.equal(account.active, true);
  });
};
