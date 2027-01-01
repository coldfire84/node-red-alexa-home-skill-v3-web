'use strict';
// Verifying a changed address of an account verified before promotes the
// address only: the MQTT password (the broker password), the password
// field and the topics reference stay as they are, even when the password
// changes at the same moment. First-time MQTT set-up stays on the sign-up
// verification. A link is used up only once the account is verified, so
// a failure on the way can be tried again with the same link.
const assert = require('assert/strict');
const crypto = require('crypto');
const path = require('path');
const request = require('supertest');

module.exports = async (t, { app, mail, fixtures, SRC }) => {
  const linkTokens = require(path.join(SRC, 'services', 'link-tokens'));
  const { SITE_ORIGIN, PASSWORD } = fixtures;
  const mongoose = require(require.resolve('mongoose', { paths: [SRC] }));
  const Account = require(path.join(SRC, 'models', 'account'));
  const Topics = require(path.join(SRC, 'models', 'topics'));
  const VerifyEmail = require(path.join(SRC, 'models', 'verifyEmail'));
  const { userTopics } = require(path.join(SRC, 'services', 'mqtt-topics'));
  let n = 0;
  const unique = () => 'changed-' + ++n + '-' + Date.now().toString(36) + '@new.example';
  const verify = (token) => request(app).post('/verify').set('Origin', SITE_ORIGIN).type('form').send({ token });
  const credentials = async (id) => {
    const a = await Account.findById(id).lean();
    return { mqttPass: a.mqttPass, password: a.password, topics: String(a.topics) };
  };
  // A verified account with its own topics document, and a pending
  // change of address with its link
  async function changed() {
    const user = await fixtures.createUser();
    const topics = await Topics.create({ topics: ['command/' + user.username + '/#'] });
    await Account.updateOne({ _id: user._id }, { $set: { topics: topics._id } });
    const agent = await fixtures.login(app, user);
    const to = unique();
    const since = mail.length;
    const res = await agent
      .post('/account/' + user._id)
      .set('Origin', SITE_ORIGIN)
      .send({ email: to, country: 'GB', currentPassword: PASSWORD });
    assert.equal(res.status, 201);
    await fixtures.mailSettled();
    const link = mail.slice(since).find((m) => m.to === to && m.token).token;
    return { user, to, link };
  }
  async function changePassword(username, password) {
    const account = await Account.findOne({ username });
    await account.setPassword(password);
    await account.save();
    const withHash = await Account.findByUsername(username, true);
    const mqttPass = 'PBKDF2$sha256$901$' + withHash.salt + '$' + withHash.hash;
    await Account.updateOne({ username }, { $set: { mqttPass, password: mqttPass } });
  }

  await t.test('the broker password and topics are unchanged; only the address is verified', async () => {
    const { user, to, link } = await changed();
    const before = await credentials(user._id);
    const res = await verify(link);
    assert.equal(res.status, 202, res.text);
    const after = await Account.findById(user._id).lean();
    assert.equal(after.email, to);
    assert.equal(after.isVerified, true);
    assert.equal(after.emailChange, undefined);
    assert.deepEqual(await credentials(user._id), before);
    // No topics document made for it
    assert.equal(await Topics.countDocuments({ topics: userTopics(user.username) }), 0);
    assert.equal(await VerifyEmail.countDocuments({ token: linkTokens.hashOf(link) }), 0, 'used up');
  });

  await t.test('with a password change at the same moment, the new broker password stays', async () => {
    const { user, link } = await changed();
    // The password changes just after the verification read the account
    const find = Account.findByUsername;
    Account.findByUsername = function (username) {
      const read = find.apply(this, arguments);
      return Promise.resolve(read).then(async (account) => {
        Account.findByUsername = find;
        await changePassword(username, 'Another-Password-77');
        return account;
      });
    };
    let res;
    try {
      res = await verify(link);
    } finally {
      Account.findByUsername = find;
    }
    assert.equal(res.status, 202, res.text);
    const withHash = await Account.findByUsername(user.username, true);
    const expected = 'PBKDF2$sha256$901$' + withHash.salt + '$' + withHash.hash;
    const now = await credentials(user._id);
    assert.equal(now.mqttPass, expected);
    assert.equal(now.password, expected);
  });

  await t.test('a failure while verifying leaves the link to try again', async () => {
    const { user, link } = await changed();
    const updateOne = Account.updateOne;
    let failed = false;
    Account.updateOne = function () {
      if (!failed) {
        failed = true;
        return Promise.reject(new mongoose.Error('database unavailable'));
      }
      return updateOne.apply(this, arguments);
    };
    try {
      assert.equal((await verify(link)).status, 500);
    } finally {
      Account.updateOne = updateOne;
    }
    assert.equal(await VerifyEmail.countDocuments({ token: linkTokens.hashOf(link) }), 1, 'kept');
    assert.equal((await Account.findById(user._id).lean()).isVerified, false);
    assert.equal((await verify(link)).status, 202);
    assert.equal((await Account.findById(user._id).lean()).isVerified, true);
    assert.equal((await verify(link)).status, 400, 'used up once verified');
  });

  await t.test('a failure to remove the used link after verifying still answers success', async () => {
    const { user, link } = await changed();
    const deleteOne = VerifyEmail.deleteOne;
    VerifyEmail.deleteOne = () => Promise.reject(new mongoose.Error('database unavailable'));
    try {
      const res = await verify(link);
      assert.equal(res.status, 202, res.text);
    } finally {
      VerifyEmail.deleteOne = deleteOne;
    }
    assert.equal((await Account.findById(user._id).lean()).isVerified, true);
    // The link stays until it expires but cannot verify again
    assert.equal(await VerifyEmail.countDocuments({ token: linkTokens.hashOf(link) }), 1);
    assert.equal((await verify(link)).status, 400);
  });

  await t.test('sign-up verification still sets up the MQTT topics and password', async () => {
    const user = await fixtures.createUser({ isVerified: false });
    await Account.updateOne({ _id: user._id }, { $set: { mqttPass: '', password: '' } });
    const link = await VerifyEmail.create({ user: user._id, email: user.email, revision: 0, token: crypto.randomBytes(16).toString('hex') });
    assert.equal((await verify(link.token)).status, 202);
    const after = await Account.findById(user._id).lean();
    assert.equal(after.isVerified, true);
    assert.match(after.mqttPass, /^PBKDF2\$sha256\$901\$/);
    const topics = await Topics.findById(after.topics).lean();
    assert.deepEqual(topics.topics, userTopics(user.username));
  });
};
