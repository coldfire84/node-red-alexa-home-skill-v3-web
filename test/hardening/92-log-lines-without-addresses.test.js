'use strict';
// Sending a verification email again logs the outcome and the account id,
// never the address it went to. The same holds for the other emails about
// address changes and password resets.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

module.exports = async (t, { app, fixtures, SRC }) => {
  const { SITE_ORIGIN, PASSWORD, Account } = fixtures;
  const logger = require(path.join(SRC, 'loaders', 'logger'));
  async function logsOf(fn) {
    const lines = [];
    const original = logger.log;
    logger.log = function () {
      lines.push(JSON.stringify(Array.from(arguments)));
      return original.apply(this, arguments);
    };
    try {
      await fn();
    } finally {
      logger.log = original;
    }
    return lines.join('\n');
  }

  await t.test('a resent verification email logs the outcome and account id only', async () => {
    const user = await fixtures.createUser({ isVerified: false });
    const text = await logsOf(async () => {
      const res = await request(app).post('/verify-resend').set('Origin', SITE_ORIGIN).type('form').send({ email: user.email });
      assert.equal(res.status, 202);
      await fixtures.mailSettled();
    });
    assert.ok(!text.includes(user.email), 'no address in the log');
    assert.match(text, /\[Mail\] Sent.*"kind":"verify"/);
    assert.ok(text.includes(String(user._id)));
  });

  await t.test('address changes and password resets log no address', async () => {
    const user = await fixtures.createUser();
    const agent = await fixtures.login(app, user);
    const to = 'logged-' + Date.now().toString(36) + '@new.example';
    const text = await logsOf(async () => {
      const changed = await agent
        .post('/account/' + user._id)
        .set('Origin', SITE_ORIGIN)
        .send({ email: to, country: 'GB', currentPassword: PASSWORD });
      assert.equal(changed.status, 201);
      await fixtures.mailSettled();
      const asked = await request(app).post('/lost-password').set('Origin', SITE_ORIGIN).type('form').send({ email: user.email });
      assert.equal(asked.status, 202);
      await fixtures.mailSettled();
    });
    assert.ok(!text.includes(user.email), 'no old address in the log');
    assert.ok(!text.includes(to), 'no new address in the log');
    assert.ok(await Account.exists({ _id: user._id }));
  });
};
