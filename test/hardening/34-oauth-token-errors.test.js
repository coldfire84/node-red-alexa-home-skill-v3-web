'use strict';
// The OAuth token endpoint answers with an error, and keeps running, when a
// lookup or a save it depends on does not succeed: a refresh token whose
// application has no grant, a grant lookup that fails, and an access token
// that cannot be saved. A callback that throws here runs on a later tick
// (see services/with-callback.js), so it would end the process rather than
// fail one request.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

module.exports = async (t, { app, fixtures, SRC }) => {
  const { oauthModels } = fixtures;
  const REQUEST_TIMEOUT_MS = 3000;
  // The app's logger ends the process on an uncaught exception, as it does
  // in production; here it is kept running so that the remaining tests run
  // (and so that a revision without the fix fails these tests, not the run)
  const logger = require(path.join(SRC, 'loaders', 'logger'));
  const exitOnError = logger.exitOnError;
  logger.exitOnError = false;
  try {

    // Record exceptions that escape to the process while fn runs
    async function catchingEscapes(fn) {
      const escaped = [];
      const record = (e) => escaped.push(String(e && e.message));
      process.on('uncaughtException', record);
      try {
        const res = await fn().catch((e) => ({ status: 'no answer (' + e.message + ')' }));
        return { res, escaped };
      } finally {
        process.removeListener('uncaughtException', record);
      }
    }

    const exchange = (body) =>
      request(app).post('/auth/exchange').type('form').timeout(REQUEST_TIMEOUT_MS).send(body);

    async function refreshTokenWithoutGrant() {
      const user = await fixtures.createUser();
      const application = await fixtures.createApplication('no-grant.example.test');
      const refresh = await oauthModels.RefreshToken.create({ user: user._id, application: application._id });
      return { user, application, refresh };
    }

    // First: when the tests below fail, the request they started can still be
    // running (with its stub in place) after the test runner has moved on
    await t.test('an access token that cannot be saved is not handed out', async () => {
      const user = await fixtures.createUser();
      const application = await fixtures.createApplication('save.example.test');
      const grant = await oauthModels.GrantCode.create({ user: user._id, application: application._id, active: true, codeExpires: new Date(Date.now() + 60000), codeRedirectUri: 'https://save.example.test/callback' });
      const save = oauthModels.AccessToken.prototype.save;
      oauthModels.AccessToken.prototype.save = function () {
        return Promise.reject(new Error('save failed'));
      };
      let outcome;
      try {
        outcome = await catchingEscapes(() =>
          exchange({
            grant_type: 'authorization_code',
            code: grant.code,
            redirect_uri: 'https://save.example.test/callback',
            client_id: String(application.oauth_id),
            client_secret: application.oauth_secret,
          })
        );
      } finally {
        oauthModels.AccessToken.prototype.save = save;
      }
      assert.deepEqual(outcome.escaped, []);
      assert.equal(outcome.res.status, 500);
      assert.equal(outcome.res.body.access_token, undefined, 'no unsaved access token in the answer');
      assert.equal(await oauthModels.AccessToken.countDocuments({ user: user._id }), 0);
    });
    await t.test('a refresh token whose grant is missing is refused, not thrown', async () => {
      const { application, refresh } = await refreshTokenWithoutGrant();
      const { res, escaped } = await catchingEscapes(() =>
        exchange({
          grant_type: 'refresh_token',
          refresh_token: refresh.token,
          client_id: String(application.oauth_id),
          client_secret: application.oauth_secret,
        })
      );
      assert.deepEqual(escaped, [], 'no exception escapes to the process');
      assert.equal(res.status, 400);
      assert.equal(res.body.error, 'invalid_grant');
    });

    await t.test('a failed grant lookup answers with an error, not thrown', async () => {
      const user = await fixtures.createUser();
      const application = await fixtures.createApplication('lookup.example.test');
      await oauthModels.GrantCode.create({ user: user._id, application: application._id, active: true });
      const refresh = await oauthModels.RefreshToken.create({ user: user._id, application: application._id });
      const findOne = oauthModels.GrantCode.findOne;
      oauthModels.GrantCode.findOne = () => Promise.reject(new Error('lookup failed'));
      let outcome;
      try {
        outcome = await catchingEscapes(() =>
          exchange({
            grant_type: 'refresh_token',
            refresh_token: refresh.token,
            client_id: String(application.oauth_id),
            client_secret: application.oauth_secret,
          })
        );
      } finally {
        oauthModels.GrantCode.findOne = findOne;
      }
      assert.deepEqual(outcome.escaped, [], 'no exception escapes to the process');
      assert.equal(outcome.res.status, 500);
      assert.equal(outcome.res.body.access_token, undefined);
    });

    await t.test('a server fault answers 500 server_error, with no database detail', async () => {
      const user = await fixtures.createUser();
      const application = await fixtures.createApplication('fault.example.test');
      await oauthModels.GrantCode.create({ user: user._id, application: application._id, active: true });
      const refresh = await oauthModels.RefreshToken.create({ user: user._id, application: application._id });
      const findOne = oauthModels.GrantCode.findOne;
      oauthModels.GrantCode.findOne = () => {
        const e = new Error('E11000 duplicate key error collection: users.grantcodes index: code_1 dup key');
        e.name = 'MongoServerError';
        e.code = 11000;
        return Promise.reject(e);
      };
      let outcome;
      try {
        outcome = await catchingEscapes(() =>
          exchange({
            grant_type: 'refresh_token',
            refresh_token: refresh.token,
            client_id: String(application.oauth_id),
            client_secret: application.oauth_secret,
          })
        );
      } finally {
        oauthModels.GrantCode.findOne = findOne;
      }
      assert.equal(outcome.res.status, 500);
      assert.equal(outcome.res.body.error, 'server_error');
      assert.doesNotMatch(JSON.stringify(outcome.res.body), /E11000|grantcodes|duplicate|11000/);
    });

  } finally {
    // Exceptions from a revision without the fix can arrive a moment later
    await new Promise((resolve) => setTimeout(resolve, 200));
    logger.exitOnError = exitOnError;
  }
};
