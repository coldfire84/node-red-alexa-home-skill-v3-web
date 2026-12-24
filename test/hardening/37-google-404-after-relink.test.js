'use strict';
// A Request Sync answered 404 marks Google inactive for the account, but not
// when the account was linked with Google again while the request was under
// way: our OAuth server issued Google a token since it started. The resend
// script uses the same Request Sync (homegraph.requestSyncAsync).
const assert = require('assert/strict');
const crypto = require('crypto');
const path = require('path');
const platformFakes = require('../platform-fakes');

module.exports = async (t, { fixtures, SRC }) => {
  const fakes = platformFakes(SRC);
  const homegraph = require(path.join(SRC, 'services', 'homegraph'));
  const { Account, oauthModels } = fixtures;
  const GOOGLE_TOKEN = 'https://accounts.google.com/o/oauth2/token';
  const REQUEST_SYNC = 'https://homegraph.googleapis.com/v1/devices:requestSync';
  const NOT_FOUND = { status: 404, data: { error: { code: 404, status: 'NOT_FOUND' } } };
  const { privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  const google =
    (await oauthModels.Application.findOne({ domains: 'oauth-redirect.googleusercontent.com' })) ||
    (await fixtures.createApplication('oauth-redirect.googleusercontent.com'));
  const alexa = await fixtures.createApplication('pitangui.amazon.com');

  async function googleUser() {
    const user = await fixtures.createUser();
    await Account.updateOne({ _id: user._id }, { $set: { activeServices: ['Google'] } });
    return Account.findById(user._id);
  }
  const services = async (user) => (await Account.findById(user._id)).activeServices;

  async function withFakes(fn) {
    fakes.install();
    homegraph.setServiceAccount({ client_email: 'sa@test-project.iam.gserviceaccount.test', private_key: privateKey });
    fakes.on(GOOGLE_TOKEN, { status: 200, data: { access_token: 'ya29.fake-home-graph', expires_in: 3600 } });
    try {
      await fn();
    } finally {
      fakes.restore();
      homegraph.setServiceAccount(null);
    }
  }

  await t.test('a 404 marks Google inactive', async () => {
    await withFakes(async () => {
      const user = await googleUser();
      fakes.on(REQUEST_SYNC, NOT_FOUND);
      assert.equal((await homegraph.requestSyncAsync(user)).outcome, 'unlinked');
      assert.deepEqual(await services(user), []);
    });
  });

  await t.test('a 404 that arrives after Google linked the account again keeps Google active', async () => {
    await withFakes(async () => {
      const user = await googleUser();
      const answer = fakes.held();
      fakes.on(REQUEST_SYNC, answer.reply);
      const syncing = homegraph.requestSyncAsync(user);
      await answer.arrived;
      // Google links the account again: our OAuth server issues it a token
      const grant = await oauthModels.GrantCode.create({ user: user._id, application: google._id, active: true });
      await oauthModels.AccessToken.create({ user: user._id, application: google._id, grant: grant._id });
      answer.release(NOT_FOUND);
      assert.equal((await syncing).outcome, 'relinked');
      assert.deepEqual(await services(user), ['Google']);
    });
  });

  await t.test('a token issued to another application (Alexa) meanwhile does not keep Google active', async () => {
    await withFakes(async () => {
      const user = await googleUser();
      const answer = fakes.held();
      fakes.on(REQUEST_SYNC, answer.reply);
      const syncing = homegraph.requestSyncAsync(user);
      await answer.arrived;
      await oauthModels.AccessToken.create({ user: user._id, application: alexa._id });
      answer.release(NOT_FOUND);
      assert.equal((await syncing).outcome, 'unlinked');
      assert.deepEqual(await services(user), []);
    });
  });
};
