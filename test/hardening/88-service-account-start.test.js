'use strict';
// At start-up the service account is enabled if it was disabled. Its
// email address is marked verified only while it is blank (as the app
// creates it): an address it was given since, with a change pending or
// changed from blank, stays unverified, and the service account resets its
// password from a verified address only. Ordinary accounts can reset from
// their own address whether or not they verified it.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { app, mail, fixtures, SRC }) => {
  const request = require('supertest');
  const { Account } = fixtures;
  const LostPassword = require(path.join(SRC, 'models', 'lostPassword'));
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

  await t.test('an address given to it from blank is not marked verified, and gets no reset link', async () => {
    const user = await fixtures.createUser({ superuser: true });
    const given = 'given-' + user.username + '@new.example';
    // As saving a change from a blank address leaves it: no last verified
    // address, so no emailChange
    await Account.updateOne({ _id: user._id }, { $set: { email: given, isVerified: false, active: false } });
    assert.equal(await setupServiceAccount(user.username, 'Unused-Password-1'), true);
    const account = await Account.findById(user._id).lean();
    assert.equal(account.active, true, 'enabled');
    assert.equal(account.isVerified, false, 'the address stays unverified');
    const since = mail.length;
    const res = await request(app).post('/lost-password').set('Origin', fixtures.SITE_ORIGIN).type('form').send({ email: given });
    // The same answer as any address (109-email-enumeration)
    assert.equal(res.status, 202);
    await fixtures.mailSettled();
    assert.equal(mail.length, since, 'nothing sent to an unverified address');
    assert.equal(await LostPassword.countDocuments({ user: user._id }), 0);
  });

  await t.test('with a blank address an unverified service account is still set up', async () => {
    const user = await fixtures.createUser({ superuser: true });
    await Account.updateOne({ _id: user._id }, { $set: { isVerified: false, email: '' } });
    assert.equal(await setupServiceAccount(user.username, 'Unused-Password-1'), true);
    const account = await Account.findById(user._id).lean();
    assert.equal(account.isVerified, true);
    assert.equal(account.active, true);
    // Its address back, so no other test account shares a blank one
    await Account.updateOne({ _id: user._id }, { $set: { email: user.email } });
  });
  await t.test('an ordinary account that never verified its address can still reset its password', async () => {
    const user = await fixtures.createUser();
    await Account.updateOne({ _id: user._id }, { $set: { isVerified: false } });
    const since = mail.length;
    const res = await request(app).post('/lost-password').set('Origin', fixtures.SITE_ORIGIN).type('form').send({ email: user.email });
    assert.notEqual(res.status, 400);
    await fixtures.mailSettled();
    assert.equal(mail.length, since + 1, 'a reset link is sent to its own address');
    assert.equal(await LostPassword.countDocuments({ user: user._id }), 1);
  });
};
