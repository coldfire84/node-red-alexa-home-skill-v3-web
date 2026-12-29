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
    assert.equal(res.status, 400);
    assert.equal(res.body.error, 'invalid_grant');
    assert.equal(await oauthModels.AccessToken.countDocuments({ user: s.a._id }), 0);
  });

  await t.test("no grant for A refuses A's refresh while B's grant is active", async () => {
    const s = await twoAccounts('nogrant.example.test', null);
    const res = await refreshAs(s.application, s.refresh);
    assert.equal(res.status, 400);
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

  await t.test('a refresh token left from an earlier grant is refused once the account links again', async () => {
    const { SITE_ORIGIN, PASSWORD } = fixtures;
    const application = await fixtures.createApplication('relink.example.test');
    const redirect = 'https://relink.example.test/callback';
    const user = await fixtures.createUser();
    // An earlier link whose grant was removed but whose tokens were left
    // (an unlink stopped part way)
    const old = await oauthModels.RefreshToken.create({ user: user._id, application: application._id });
    await oauthModels.AccessToken.create({ user: user._id, application: application._id });
    // The account links again, with a wider scope
    const browser = request.agent(app);
    const start = '/auth/start?client_id=' + application.oauth_id + '&response_type=code&scope=' + encodeURIComponent('read write') + '&state=s&redirect_uri=' + encodeURIComponent(redirect);
    const consent = await browser.get(start);
    assert.equal(consent.status, 200);
    const transactionId = /name="transaction_id" value="([^"]+)"/.exec(consent.text)[1];
    const finish = await browser.post('/auth/finish').set('Origin', SITE_ORIGIN).type('form').send({
      transaction_id: transactionId,
      response_type: 'code',
      client_id: String(application.oauth_id),
      auth_url: start,
      scope: 'read write',
      username: user.username,
      password: PASSWORD,
    });
    assert.equal(finish.status, 302);
    const code = new URL(finish.headers.location).searchParams.get('code');
    const linked = await request(app).post('/auth/exchange').type('form').send({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirect,
      client_id: String(application.oauth_id),
      client_secret: application.oauth_secret,
    });
    assert.equal(linked.status, 200);
    assert.notEqual(linked.body.refresh_token, old.token, 'a new refresh token, not the earlier one');
    const refused = await refreshAs(application, old);
    assert.equal(refused.status, 400, 'the earlier refresh token is refused');
    const fresh = await refreshAs(application, { token: linked.body.refresh_token });
    assert.equal(fresh.status, 200, 'the new one works');
  });

  await t.test('two authorizations at once for one account and application end with one grant; the later code links and keeps its tokens', async () => {
    const { SITE_ORIGIN, PASSWORD } = fixtures;
    const application = await fixtures.createApplication('concurrent.example.test');
    const redirect = 'https://concurrent.example.test/callback';
    const user = await fixtures.createUser();
    async function authorize() {
      const browser = request.agent(app);
      const start = '/auth/start?client_id=' + application.oauth_id + '&response_type=code&scope=read&state=s&redirect_uri=' + encodeURIComponent(redirect);
      const consent = await browser.get(start);
      const transactionId = /name="transaction_id" value="([^"]+)"/.exec(consent.text)[1];
      return () =>
        browser.post('/auth/finish').set('Origin', SITE_ORIGIN).type('form').send({
          transaction_id: transactionId,
          response_type: 'code',
          client_id: String(application.oauth_id),
          auth_url: start,
          scope: 'read',
          username: user.username,
          password: PASSWORD,
        });
    }
    const exchange = (code) =>
      request(app).post('/auth/exchange').type('form').send({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirect,
        client_id: String(application.oauth_id),
        client_secret: application.oauth_secret,
      });
    const [first, second] = [await authorize(), await authorize()];
    // The first grant lookup for this account waits until the second has
    // looked too, as two requests arriving together would (or 300 ms, when
    // the second waits its turn instead)
    const findOne = oauthModels.GrantCode.findOne;
    let release;
    const bothLooked = new Promise((resolve) => (release = resolve));
    let looks = 0;
    oauthModels.GrantCode.findOne = function (filter) {
      const query = findOne.apply(this, arguments);
      if (!filter || String(filter.user && (filter.user._id || filter.user)) !== String(user._id)) return query;
      looks += 1;
      if (looks === 1) return bothLooked.then(() => query);
      release();
      return query;
    };
    let finishedFirst;
    let finishedSecond;
    try {
      const timer = setTimeout(release, 300);
      [finishedFirst, finishedSecond] = await Promise.all([first(), second()]);
      clearTimeout(timer);
    } finally {
      release();
      oauthModels.GrantCode.findOne = findOne;
    }
    assert.equal(finishedFirst.status, 302);
    assert.equal(finishedSecond.status, 302);
    assert.equal(await oauthModels.GrantCode.countDocuments({ user: user._id, application: application._id }), 1, 'one grant');
    // Each authorization writes a new code on the one grant: the later code
    // links, and the earlier one is refused cleanly, not with a server error
    const codes = [finishedFirst, finishedSecond].map((r) => new URL(r.headers.location).searchParams.get('code'));
    assert.notEqual(codes[0], codes[1], 'a new code for each authorization');
    const current = (await oauthModels.GrantCode.findOne({ user: user._id, application: application._id }).lean()).code;
    const earlier = codes.find((c) => c !== current);
    const refusedEarlier = await exchange(earlier);
    assert.equal(refusedEarlier.status, 400);
    assert.equal(refusedEarlier.body.error, 'invalid_grant');
    const linked = await exchange(current);
    assert.equal(linked.status, 200);
    const refreshed = await refreshAs(application, { token: linked.body.refresh_token });
    assert.equal(refreshed.status, 200, "the completed link's refresh token still works");
    assert.ok(await oauthModels.AccessToken.exists({ token: linked.body.access_token }), 'and its access token is kept');
  });
};
