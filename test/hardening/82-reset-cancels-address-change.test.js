'use strict';
// A password reset while a change of email address is pending cancels the
// change: the reset link went to the last verified address, so the account
// goes back to it, verified, and no link made for the change verifies
// anything afterwards.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

module.exports = async (t, { app, mail, fixtures, SRC }) => {
  const { SITE_ORIGIN, PASSWORD } = fixtures;
  const Account = require(path.join(SRC, 'models', 'account'));
  const VerifyEmail = require(path.join(SRC, 'models', 'verifyEmail'));
  const LostPassword = require(path.join(SRC, 'models', 'lostPassword'));
  const NEW_PASSWORD = 'Another-Horse-77';
  let n = 0;
  const unique = (name) => name + '-' + ++n + '-' + Date.now().toString(36) + '@new.example';
  const save = (agent, account, email, extra = {}) =>
    agent
      .post('/account/' + account._id)
      .set('Origin', SITE_ORIGIN)
      .send(Object.assign({ email, country: 'GB', currentPassword: PASSWORD }, extra))
      // The link is made and sent from the mail queue, after the answer
      .then(async (res) => {
        await fixtures.mailSettled();
        return res;
      });
  // The code in the last reset link emailed to address (only its hash is
  // stored: services/link-tokens.js)
  const resetCode = (address) => {
    const found = mail.filter((m) => m.to === address && /\/change-password\//.test(m.text)).at(-1);
    return found && found.token;
  };
  const verify = (token) =>
    request(app).post('/verify').set('Origin', SITE_ORIGIN).type('form').send({ token });
  const linkTo = (address, since) => {
    const found = mail.slice(since).filter((m) => m.to === address && /^Verify/.test(m.subject));
    return found.length ? found[found.length - 1].token : undefined;
  };

  await t.test('a reset from the old address cancels the change; its link verifies nothing', async () => {
    const user = await fixtures.createUser();
    const agent = await fixtures.login(app, user);
    const to = unique('moved');
    const since = mail.length;
    assert.equal((await save(agent, user, to)).status, 201);
    const link = linkTo(to, since);
    assert.ok(link, 'a link was sent to the new address');
    // The reset link goes to the last verified address
    const asked = await request(app)
      .post('/lost-password')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .send({ email: user.email });
    assert.equal(asked.status, 202);
    await fixtures.mailSettled();
    assert.ok(await LostPassword.exists({ user: user._id }), 'a reset link');
    const used = await request(app)
      .post('/change-password')
      .set('Origin', SITE_ORIGIN)
      .send({ token: resetCode(user.email), password: NEW_PASSWORD });
    assert.equal(used.status, 202);
    const account = await Account.findById(user._id).lean();
    assert.equal(account.email, user.email);
    assert.equal(account.isVerified, true);
    assert.equal(account.emailChange, undefined);
    assert.equal(account.emailRevision, 1, 'raised by the reset that cancels the change');
    assert.equal(await VerifyEmail.countDocuments({ user: user._id }), 0);
    // The pending link no longer verifies anything
    assert.equal((await verify(link)).status, 400);
    const after = await Account.findById(user._id).lean();
    assert.equal(after.email, user.email);
    assert.equal(after.isVerified, true);
    await fixtures.login(app, user, NEW_PASSWORD);
  });

  await t.test('a reset with no change pending leaves the address alone', async () => {
    const user = await fixtures.createUser();
    await request(app).post('/lost-password').set('Origin', SITE_ORIGIN).type('form').send({ email: user.email });
    await fixtures.mailSettled();
    assert.ok(await LostPassword.exists({ user: user._id }), 'a reset link');
    const used = await request(app)
      .post('/change-password')
      .set('Origin', SITE_ORIGIN)
      .send({ token: resetCode(user.email), password: NEW_PASSWORD });
    assert.equal(used.status, 202);
    const account = await Account.findById(user._id).lean();
    assert.equal(account.email, user.email);
    assert.equal(account.isVerified, true);
    assert.equal(account.emailRevision, undefined);
  });
};
