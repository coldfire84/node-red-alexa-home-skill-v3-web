'use strict';
// The token endpoint reads client credentials from an HTTP Basic header
// (RFC 6749 section 2.3.1) as well as from the body, answers scope as one
// space-separated string, and issues access tokens for an hour.
const assert = require('assert/strict');
const request = require('supertest');

module.exports = async (t, { app, fixtures }) => {
  const { oauthModels } = fixtures;
  const application = await fixtures.createApplication('basic.example.test');
  const user = await fixtures.createUser();
  await oauthModels.GrantCode.create({ user: user._id, application: application._id, scope: ['access_devices', 'create_devices'], active: true });
  const refresh = await oauthModels.RefreshToken.create({ user: user._id, application: application._id });
  const basic = (id, secret) => 'Basic ' + Buffer.from(encodeURIComponent(id) + ':' + encodeURIComponent(secret)).toString('base64');
  const post = (fields, header) => {
    const req = request(app).post('/auth/exchange').type('form').timeout(3000);
    if (header) req.set('Authorization', header);
    return req.send(Object.assign({ grant_type: 'refresh_token', refresh_token: refresh.token }, fields));
  };
  const id = String(application.oauth_id);
  const secret = application.oauth_secret;

  await t.test('Basic credentials alone, or with the same client_id in the body, are accepted', async () => {
    assert.equal((await post({}, basic(id, secret))).status, 200);
    assert.equal((await post({ client_id: id }, basic(id, secret))).status, 200);
  });

  await t.test('Basic credentials with a secret in the body, or another client_id, are invalid_request', async () => {
    for (const fields of [{ client_secret: secret }, { client_id: id, client_secret: secret }, { client_id: '999999' }]) {
      const res = await post(fields, basic(id, secret));
      assert.equal(res.status, 400, JSON.stringify(fields));
      assert.equal(res.body.error, 'invalid_request');
      assert.equal(res.body.access_token, undefined);
    }
  });

  await t.test('wrong or malformed Basic credentials get 401 invalid_client with a Basic challenge', async () => {
    for (const header of [basic(id, 'wrong'), basic('999999', secret), basic('12x', secret), 'Basic !!!', 'Basic ' + Buffer.from('no-colon').toString('base64')]) {
      const res = await post({}, header);
      assert.equal(res.status, 401, header);
      assert.equal(res.body.error, 'invalid_client', header);
      assert.match(res.headers['www-authenticate'] || '', /^Basic /, header);
      assert.equal(res.body.access_token, undefined);
    }
  });

  await t.test('body credentials that fail get 401 without a Basic challenge', async () => {
    const res = await post({ client_id: id, client_secret: 'wrong' });
    assert.equal(res.status, 401);
    assert.equal(res.headers['www-authenticate'], undefined);
  });

  await t.test('scope is one space-separated string on a refresh and on a code exchange', async () => {
    const refreshed = await post({ client_id: id, client_secret: secret });
    assert.equal(refreshed.status, 200);
    assert.equal(refreshed.body.scope, 'access_devices create_devices');
    // A code exchange, first with no valid access token, then with one (it
    // is handed out again): both say the scope the same way
    await oauthModels.AccessToken.deleteMany({ user: user._id, application: application._id });
    const code = async () => {
      const c = 'scope-code-' + Math.random().toString(36).slice(2);
      await oauthModels.GrantCode.updateOne({ user: user._id, application: application._id }, { $set: { code: c, codeExpires: new Date(Date.now() + 60000), codeUsedAt: null, codeRedirectUri: 'https://basic.example.test/cb' } });
      return post({ grant_type: 'authorization_code', code: c, redirect_uri: 'https://basic.example.test/cb', client_id: id, client_secret: secret });
    };
    const fresh = await code();
    assert.equal(fresh.status, 200);
    assert.equal(fresh.body.scope, 'access_devices create_devices');
    const again = await code();
    assert.equal(again.status, 200);
    assert.equal(again.body.access_token, fresh.body.access_token, 'the valid token handed out again');
    assert.equal(again.body.scope, 'access_devices create_devices');
  });

  await t.test('no scope is sent when the grant has none', async () => {
    const other = await fixtures.createUser();
    await oauthModels.GrantCode.create({ user: other._id, application: application._id, scope: [], active: true });
    const token = await oauthModels.RefreshToken.create({ user: other._id, application: application._id });
    const res = await post({ refresh_token: token.token, client_id: id, client_secret: secret });
    assert.equal(res.status, 200);
    assert.equal(Object.hasOwn(res.body, 'scope'), false);
  });

  await t.test('access tokens last an hour', async () => {
    const res = await post({ client_id: id, client_secret: secret });
    assert.ok(res.body.expires_in > 3590 && res.body.expires_in <= 3600, String(res.body.expires_in));
    const stored = await oauthModels.AccessToken.findOne({ token: res.body.access_token }).lean();
    const left = stored.expires.getTime() - Date.now();
    assert.ok(left > 59 * 60000 && left <= 60 * 60000, String(left));
  });
};
