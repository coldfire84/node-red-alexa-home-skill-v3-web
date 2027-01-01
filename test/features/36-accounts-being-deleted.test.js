'use strict';
// An account being deleted cannot sign in (the same failure as a wrong
// password), cannot be linked, and its OAuth codes and refresh tokens are
// refused. A deletion asked for that takes over one the unused-account
// task started keeps the new reason on its mark, so a resume after a stop
// keeps no address either.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

module.exports = async (t, { app, fixtures, SRC }) => {
  const { Account, oauthModels, SITE_ORIGIN, PASSWORD } = fixtures;
  const MailAdmission = fixtures.model('mail-admission');
  const admission = require(path.join(SRC, 'services', 'mail', 'admission'));
  const DeletionNotice = fixtures.model('deletion-notice');
  const accountDeletion = require(
    path.join(SRC, 'services', 'account-deletion')
  );
  const accountMail = require(path.join(SRC, 'services', 'account-mail'));
  const mark = (u, reason = 'self', at = new Date()) =>
    Account.updateOne({ _id: u._id }, { $set: { deleting: { at, reason } } });

  async function signInMessage(username, password) {
    const agent = request.agent(app);
    const res = await agent
      .post('/login')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .send({ username, password });
    assert.equal(res.status, 302);
    const page = await agent.get(
      new URL(res.headers.location, 'http://x').pathname
    );
    return (/id="login-error"[^>]*>([\s\S]*?)<\/p>/.exec(page.text) || [])[1];
  }

  await t.test(
    'a marked account cannot sign in, and fails as a wrong password does',
    async () => {
      // Two accounts: a failed attempt makes the next one on that account wait
      const other = await fixtures.createUser();
      const wrong = await signInMessage(other.username, 'not-the-password');
      const u = await fixtures.createUser();
      await mark(u);
      const marked = await signInMessage(u.username, PASSWORD);
      assert.ok(wrong, 'a message is shown');
      assert.equal(marked, wrong);
    }
  );

  async function consent(application, redirect) {
    const browser = request.agent(app);
    const start =
      '/auth/start?client_id=' +
      application.oauth_id +
      '&response_type=code&scope=read&state=s&redirect_uri=' +
      encodeURIComponent(redirect);
    const page = await browser.get(start);
    assert.equal(page.status, 200);
    const transactionId = /name="transaction_id" value="([^"]+)"/.exec(
      page.text
    )[1];
    return (user) =>
      browser
        .post('/auth/finish')
        .set('Origin', SITE_ORIGIN)
        .type('form')
        .send({
          transaction_id: transactionId,
          response_type: 'code',
          client_id: String(application.oauth_id),
          auth_url: start,
          scope: 'read',
          username: user.username,
          password: PASSWORD,
        });
  }
  const codeOf = (res) =>
    res.headers.location
      ? new URL(res.headers.location, 'http://x').searchParams.get('code')
      : null;
  const exchange = (application, fields) =>
    request(app)
      .post('/auth/exchange')
      .type('form')
      .send(
        Object.assign(
          {
            client_id: String(application.oauth_id),
            client_secret: application.oauth_secret,
          },
          fields
        )
      );

  await t.test('a marked account gets no linking code', async () => {
    const application = await fixtures.createApplication(
      'marked-link.example.test'
    );
    const u = await fixtures.createUser();
    const finish = await consent(
      application,
      'https://marked-link.example.test/cb'
    );
    await mark(u);
    const res = await finish(u);
    assert.equal(res.status, 302);
    assert.equal(codeOf(res), null);
    assert.equal(
      await oauthModels.GrantCode.countDocuments({ user: u._id }),
      0
    );
  });

  await t.test(
    'a code issued before the mark is refused at the exchange',
    async () => {
      const application = await fixtures.createApplication(
        'marked-code.example.test'
      );
      const redirect = 'https://marked-code.example.test/cb';
      const u = await fixtures.createUser();
      const finish = await consent(application, redirect);
      const code = codeOf(await finish(u));
      assert.ok(code);
      await mark(u);
      const res = await exchange(application, {
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirect,
      });
      assert.equal(res.status, 400);
      assert.equal(res.body.error, 'invalid_grant');
      assert.equal(
        await oauthModels.AccessToken.countDocuments({ user: u._id }),
        0
      );
    }
  );

  await t.test(
    'the refresh token of a marked or disabled account is refused',
    async () => {
      const application = await fixtures.createApplication(
        'marked-refresh.example.test'
      );
      for (const change of [
        { deleting: { at: new Date(), reason: 'self' } },
        { active: false },
      ]) {
        const u = await fixtures.createUser();
        await oauthModels.GrantCode.create({
          user: u._id,
          application: application._id,
          scope: ['read'],
          active: true,
        });
        const refresh = await oauthModels.RefreshToken.create({
          user: u._id,
          application: application._id,
        });
        await Account.updateOne({ _id: u._id }, { $set: change });
        const res = await exchange(application, {
          grant_type: 'refresh_token',
          refresh_token: refresh.token,
        });
        assert.equal(res.status, 400, JSON.stringify(change));
        assert.equal(res.body.error, 'invalid_grant');
        assert.equal(
          await oauthModels.AccessToken.countDocuments({ user: u._id }),
          0
        );
      }
    }
  );

  await t.test(
    'an erasure that takes over an unused-account deletion keeps its reason through a stop and a resume',
    async () => {
      const u = await fixtures.createUser();
      const at = new Date(Date.now() - 3600000);
      await mark(u, 'inactive', at);
      await DeletionNotice.create({
        _id: u._id,
        email: u.email,
        username: u.username,
        language: 'en',
        deletedAt: at,
        expiresAt: new Date(Date.now() + 86400000),
      });
      await admission.admitAsync(u.email, 'verify');
      // The erasure stops just before the account record goes
      const deleteOne = Account.deleteOne;
      Account.deleteOne = async () => {
        throw new Error('stopped');
      };
      try {
        await assert.rejects(
          accountDeletion.deleteAccountAsync(await Account.findById(u._id), {
            reason: 'admin',
          })
        );
      } finally {
        Account.deleteOne = deleteOne;
      }
      const stopped = await Account.findById(u._id).lean();
      assert.equal(
        stopped.deleting.reason,
        'admin',
        'the mark carries the erasure'
      );
      assert.equal(+stopped.deleting.at, +at, 'the same mark');
      // The unused-account task resumes it as it does any stopped deletion
      assert.equal(
        await accountDeletion.finishAsync(stopped, stopped.deleting.at),
        true
      );
      assert.equal(await Account.exists({ _id: u._id }), null);
      assert.equal(
        await DeletionNotice.exists({ _id: u._id }),
        null,
        'no deletion email queued'
      );
      assert.equal(
        await MailAdmission.countDocuments({
          _id: new RegExp('^' + accountMail.keyOf(u.email) + '\\|'),
        }),
        0,
        'no limit records'
      );
    }
  );
};
