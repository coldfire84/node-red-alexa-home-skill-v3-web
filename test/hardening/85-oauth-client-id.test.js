'use strict';
// The OAuth client_id is read by one parser on the token endpoint and on
// the start of linking: decimal text or a whole number in the safe
// integer range. A field of the wrong type or shape is an invalid_request;
// a client that is unknown, or whose secret is wrong, is an invalid_client
// (HTTP 401 on the token endpoint), never a server error.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

module.exports = async (t, { app, fixtures, SRC }) => {
  const { oauthModels } = fixtures;
  const logger = require(path.join(SRC, 'loaders', 'logger'));
  const REDIRECT = 'https://client-id.example.test/cb';
  const application = await fixtures.createApplication('client-id.example.test');
  const user = await fixtures.createUser();
  const grant = await oauthModels.GrantCode.create({ user: user._id, application: application._id, active: true });
  const refresh = await oauthModels.RefreshToken.create({ user: user._id, application: application._id });
  void grant;
  const exchange = (fields, form = true) => {
    const req = request(app).post('/auth/exchange').timeout(3000);
    const body = Object.assign({ grant_type: 'refresh_token', refresh_token: refresh.token }, fields);
    return form ? req.type('form').send(body) : req.send(body);
  };

  await t.test('a malformed client_id or client_secret on the token endpoint is invalid_request (400)', async () => {
    const secret = application.oauth_secret;
    const tries = [
      [{ client_id: '42junk', client_secret: secret }, true],
      [{ client_id: ' ' + application.oauth_id, client_secret: secret }, true],
      [{ client_id: '4.2e1', client_secret: secret }, true],
      [{ client_id: '9'.repeat(17), client_secret: secret }, true],
      [{ client_id: [String(application.oauth_id)], client_secret: secret }, false],
      [{ client_id: { $gt: 0 }, client_secret: secret }, false],
      [{ client_id: application.oauth_id + 0.5, client_secret: secret }, false],
      [{ client_id: -1, client_secret: secret }, false],
      [{ client_id: 2 ** 60, client_secret: secret }, false],
      [{ client_id: String(application.oauth_id), client_secret: { $ne: null } }, false],
      [{ client_id: String(application.oauth_id), client_secret: [secret] }, false],
    ];
    for (const [fields, form] of tries) {
      const res = await exchange(fields, form);
      assert.equal(res.status, 400, JSON.stringify(fields));
      assert.equal(res.body.error, 'invalid_request', JSON.stringify(fields));
      assert.equal(res.body.access_token, undefined);
    }
  });

  await t.test('an unknown client, a wrong secret or no client credentials is invalid_client (401)', async () => {
    const tries = [
      { client_id: String(application.oauth_id), client_secret: 'wrong' },
      { client_id: '999999999', client_secret: application.oauth_secret },
      { client_secret: application.oauth_secret },
      { client_id: String(application.oauth_id) },
    ];
    for (const fields of tries) {
      const res = await exchange(fields);
      assert.equal(res.status, 401, JSON.stringify(fields));
      assert.equal(res.body.error, 'invalid_client', JSON.stringify(fields));
      assert.doesNotMatch(String(res.body.error_description), /999999999/, 'the id sent is not echoed');
    }
  });

  await t.test('a client_id as text or as a JSON number still works', async () => {
    for (const [client_id, form] of [[String(application.oauth_id), true], [application.oauth_id, false]]) {
      const res = await exchange({ client_id, client_secret: application.oauth_secret }, form);
      assert.equal(res.status, 200, JSON.stringify(client_id));
      assert.ok(res.body.access_token);
    }
  });

  await t.test('the start of linking reads client_id with the same parser', async () => {
    const codes = [];
    const original = logger.log;
    logger.log = function (level, message) {
      const m = /Linking request refused \((\w+)\)/.exec(String(message));
      if (m) codes.push(m[1]);
      return original.apply(this, arguments);
    };
    const start = (query) => request(app).get('/auth/start?' + query + '&response_type=code&state=s&scope=access_devices&redirect_uri=' + encodeURIComponent(REDIRECT));
    try {
      for (const [query, code] of [
        ['client_id=42junk', 'invalid_request'],
        ['client_id[]=' + application.oauth_id, 'invalid_request'],
        ['client_id=' + '9'.repeat(17), 'invalid_request'],
        ['client_id=999999999', 'invalid_client'],
      ]) {
        codes.length = 0;
        const res = await start(query);
        assert.equal(res.status, 400, query);
        assert.deepEqual(codes, [code], query);
      }
      const ok = await start('client_id=' + application.oauth_id);
      assert.equal(ok.status, 200);
    } finally {
      logger.log = original;
    }
  });
};
