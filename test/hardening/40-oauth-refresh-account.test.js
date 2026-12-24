'use strict';
// A refresh uses the grant of the refresh token's own account: with two
// accounts on one application, the other account's grant (its state or its
// scope) never decides the refresh, and a requested scope can only narrow
// the original one.
const assert = require('assert/strict');
const request = require('supertest');

module.exports = async (t, { app, fixtures }) => {
  const { oauthModels } = fixtures;

  // B's grant is written first, so a lookup by application alone finds it
  async function twoAccounts(domain, grantA) {
    const application = await fixtures.createApplication(domain);
    const a = await fixtures.createUser();
    const b = await fixtures.createUser();
    const grantB = await oauthModels.GrantCode.create({ user: b._id, application: application._id, scope: ['read', 'write'], active: true });
    const grantOfA = grantA === null ? null : await oauthModels.GrantCode.create(Object.assign({ user: a._id, application: application._id, scope: ['read'], active: true }, grantA));
    const refresh = await oauthModels.RefreshToken.create({ user: a._id, application: application._id });
    return { application, a, b, grantA: grantOfA, grantB, refresh };
  }
  const refreshAs = (application, refresh, extra = {}) =>
    request(app)
      .post('/auth/exchange')
      .type('form')
      .timeout(3000)
      .send(Object.assign({ grant_type: 'refresh_token', refresh_token: refresh.token, client_id: String(application.oauth_id), client_secret: application.oauth_secret }, extra));

  await t.test("two accounts on one application: A's refresh gets A's grant and scope", async () => {
    const s = await twoAccounts('shared.example.test', {});
    const res = await refreshAs(s.application, s.refresh);
    assert.equal(res.status, 200);
    const issued = await oauthModels.AccessToken.findOne({ token: res.body.access_token });
    assert.equal(String(issued.user), String(s.a._id));
    assert.equal(String(issued.grant), String(s.grantA._id), "bound to A's grant");
    assert.deepEqual([...issued.scope], ['read'], "A's scope, not B's wider one");
  });

  await t.test("a revoked grant for A refuses A's refresh while B's grant is active", async () => {
    const s = await twoAccounts('revoked.example.test', { active: false });
    const res = await refreshAs(s.application, s.refresh);
    assert.equal(res.status, 403);
    assert.equal(res.body.error, 'invalid_grant');
    assert.equal(await oauthModels.AccessToken.countDocuments({ user: s.a._id }), 0);
  });

  await t.test("no grant for A refuses A's refresh while B's grant is active", async () => {
    const s = await twoAccounts('nogrant.example.test', null);
    const res = await refreshAs(s.application, s.refresh);
    assert.equal(res.status, 403);
    assert.equal(await oauthModels.AccessToken.countDocuments({ user: s.a._id }), 0);
  });

  await t.test('a requested scope can narrow the original grant, never widen it', async () => {
    const s = await twoAccounts('scope.example.test', { scope: ['read', 'list'] });
    const wider = await refreshAs(s.application, s.refresh, { scope: 'read write' });
    assert.equal(wider.status, 400);
    assert.equal(wider.body.error, 'invalid_scope');
    assert.equal(await oauthModels.AccessToken.countDocuments({ user: s.a._id }), 0);
    const narrower = await refreshAs(s.application, s.refresh, { scope: 'read' });
    assert.equal(narrower.status, 200);
    const issued = await oauthModels.AccessToken.findOne({ token: narrower.body.access_token });
    assert.deepEqual([...issued.scope], ['read']);
  });
};
