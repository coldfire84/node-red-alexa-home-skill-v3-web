'use strict';
// Verification and password reset links carry a code of 32 random bytes,
// base64url (43 characters). Only its SHA-256 is stored, so nothing read
// from the database can be used as a link. Links sent before 0.66, stored
// as they are, still work until they expire. A link past its lifetime is
// refused even while MongoDB still holds it.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

module.exports = async (t, { app, mail, fixtures, SRC }) => {
  const { Account, SITE_ORIGIN } = fixtures;
  const linkTokens = require(path.join(SRC, 'services', 'link-tokens'));
  const emailChange = require(path.join(SRC, 'services', 'email-change'));
  const VerifyEmail = require(path.join(SRC, 'models', 'verifyEmail'));
  const LostPassword = require(path.join(SRC, 'models', 'lostPassword'));
  const NEW_PASSWORD = 'a new password that is long enough';
  const post = (route, body) =>
    request(app).post(route).set('Origin', SITE_ORIGIN).type('form').send(body);
  const mailTo = (address, subject) =>
    mail.filter((m) => m.to === address && subject.test(m.subject)).at(-1);
  const bindings = (account) => ({
    revision: emailChange.revisionOf(account),
    passwordRevision: emailChange.passwordRevisionOf(account),
  });

  await t.test(
    'a new code is 43 characters of base64url, and only its SHA-256 is stored',
    async () => {
      const codes = new Set();
      for (let i = 0; i < 50; i += 1) {
        const { token, hash } = linkTokens.create();
        assert.match(token, /^[A-Za-z0-9_-]{43}$/);
        assert.equal(Buffer.from(token, 'base64url').length, 32);
        assert.match(hash, /^[0-9a-f]{64}$/);
        assert.equal(
          hash,
          require('crypto').createHash('sha256').update(token).digest('hex')
        );
        codes.add(token);
      }
      assert.equal(codes.size, 50);
    }
  );

  await t.test(
    'a verification link works once; the database holds its hash, never the code',
    async () => {
      const user = await fixtures.createUser({ isVerified: false });
      assert.equal(
        (await post('/verify-resend', { email: user.email })).status,
        202
      );
      await fixtures.mailSettled();
      const sent = mailTo(user.email, /^Verify/);
      assert.match(sent.token, linkTokens.TOKEN_SHAPE);
      const stored = await VerifyEmail.find({ user: user._id }).lean();
      assert.deepEqual(
        stored.map((s) => s.token),
        [linkTokens.hashOf(sent.token)]
      );
      assert.ok(!JSON.stringify(stored).includes(sent.token));
      // The stored hash is not a link
      assert.equal(
        (await post('/verify', { token: stored[0].token })).status,
        400
      );
      assert.equal((await post('/verify', { token: sent.token })).status, 202);
      assert.equal((await Account.findById(user._id)).isVerified, true);
      assert.equal(
        (await post('/verify', { token: sent.token })).status,
        400,
        'once'
      );
    }
  );

  await t.test(
    'a reset link works once; the database holds its hash, never the code',
    async () => {
      const user = await fixtures.createUser();
      assert.equal(
        (await post('/lost-password', { email: user.email })).status,
        202
      );
      await fixtures.mailSettled();
      const sent = mailTo(user.email, /reset/i);
      assert.match(sent.token, linkTokens.TOKEN_SHAPE);
      const stored = await LostPassword.find({ user: user._id }).lean();
      assert.deepEqual(
        stored.map((s) => s.uuid),
        [linkTokens.hashOf(sent.token)]
      );
      assert.equal(
        (
          await post('/change-password', {
            token: stored[0].uuid,
            password: NEW_PASSWORD,
          })
        ).status,
        400
      );
      assert.equal(
        (
          await post('/change-password', {
            token: sent.token,
            password: NEW_PASSWORD,
          })
        ).status,
        202
      );
      assert.equal(
        (
          await post('/change-password', {
            token: sent.token,
            password: NEW_PASSWORD,
          })
        ).status,
        400,
        'once'
      );
    }
  );

  await t.test(
    'links sent before 0.66, stored as they are, still work',
    async () => {
      const unverified = await fixtures.createUser({ isVerified: false });
      const account = await Account.findById(unverified._id);
      const old = await VerifyEmail.create({
        user: account._id,
        email: account.email,
        revision: emailChange.revisionOf(account),
        token: require('crypto').randomBytes(16).toString('hex'),
      });
      assert.equal((await post('/verify', { token: old.token })).status, 202);
      const user = await fixtures.createUser();
      const oldReset = await LostPassword.create(
        Object.assign(
          { user: user._id },
          bindings(await Account.findById(user._id))
        )
      );
      assert.match(oldReset.uuid, /^[A-Za-z0-9_-]{42}$/);
      assert.equal(
        (
          await post('/change-password', {
            token: oldReset.uuid,
            password: NEW_PASSWORD,
          })
        ).status,
        202
      );
    }
  );

  await t.test(
    'a reset link past its lifetime is refused while it is still stored',
    async () => {
      const user = await fixtures.createUser();
      const { token, hash } = linkTokens.create();
      const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000 - 1000);
      await LostPassword.create(
        Object.assign(
          { uuid: hash, user: user._id, createdDate: dayAgo },
          bindings(await Account.findById(user._id))
        )
      );
      assert.equal(
        (await post('/change-password', { token, password: NEW_PASSWORD }))
          .status,
        400
      );
      assert.equal(await LostPassword.exists({ uuid: hash }), null, 'removed');
      await fixtures.login(app, user);
    }
  );
};
