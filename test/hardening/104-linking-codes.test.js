'use strict';
// Authorisation codes: each authorisation writes a new code on the
// account's grant for the client, with the redirect URL and any PKCE
// challenge it was issued for. A code works once, for 10 minutes, only for
// its own client, and with PKCE only with the matching S256 verifier. The
// grant itself (and so every link already made) stays as it is: refreshes
// never use the code or the redirect URL.
const assert = require('assert/strict');
const path = require('path');
const crypto = require('crypto');
const request = require('supertest');

const REDIRECT = 'https://pitangui.amazon.com/api/skill/link/M2CODETEST';
const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const CHALLENGE = crypto.createHash('sha256').update(VERIFIER).digest('base64url');

module.exports = async (t, { app, fixtures, SRC }) => {
  const { SITE_ORIGIN, PASSWORD, oauthModels } = fixtures;
  const logger = require(path.join(SRC, 'loaders', 'logger'));
  const alexa = await fixtures.createApplication('pitangui.amazon.com', [REDIRECT]);
  const other = await fixtures.createApplication('layla.amazon.com', [REDIRECT]);

  const startUrl = (application, extra = '') =>
    '/auth/start?client_id=' + application.oauth_id + '&response_type=code&scope=access_devices&state=s1&redirect_uri=' + encodeURIComponent(REDIRECT) + extra;
  function formFields(html) {
    const form = /<form action="\/auth\/finish" method="post">([\s\S]*?)<\/form>/.exec(html);
    assert.ok(form, 'the sign-in form');
    const fields = {};
    for (const m of form[1].matchAll(/<input\b[^>]*>/g)) {
      const name = /\sname="([^"]*)"/.exec(m[0]);
      const value = /\svalue="([^"]*)"/.exec(m[0]);
      if (name) fields[name[1]] = value ? value[1].replace(/&#34;/g, '"').replace(/&amp;/g, '&') : '';
    }
    return fields;
  }
  async function authorize(user, { application = alexa, extra = '' } = {}) {
    const browser = request.agent(app);
    const page = await browser.get(startUrl(application, extra));
    assert.equal(page.status, 200);
    const res = await browser.post('/auth/finish').set('Origin', SITE_ORIGIN).type('form').send(Object.assign(formFields(page.text), { username: user.username, password: PASSWORD }));
    assert.equal(res.status, 302);
    return new URL(res.headers.location).searchParams.get('code');
  }
  const exchange = (fields, application = alexa) =>
    request(app).post('/auth/exchange').type('form').send(Object.assign({ client_id: String(application.oauth_id), client_secret: application.oauth_secret }, fields));
  const exchangeCode = (code, extra = {}, application = alexa) => exchange(Object.assign({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT }, extra), application);
  const refresh = (token) => exchange({ grant_type: 'refresh_token', refresh_token: token });
  const devices = (token) => request(app).get('/api/v1/devices').set('Authorization', 'Bearer ' + token);
  function refusedGrant(res, what) {
    assert.equal(res.status, 400, what + ': ' + res.status);
    assert.equal(res.body.error, 'invalid_grant', what);
    assert.equal(res.body.access_token, undefined, what);
  }
  async function logged(fn) {
    const lines = [];
    const real = logger.log;
    logger.log = function (level, message, ...rest) {
      lines.push(level + ' ' + message);
      return real.call(this, level, message, ...rest);
    };
    try {
      return { result: await fn(), lines };
    } finally {
      logger.log = real;
    }
  }

  await t.test('a code is stored with its redirect URL and an expiry 10 minutes ahead', async () => {
    const before = Date.now();
    const code = await authorize(await fixtures.createUser());
    const grant = await oauthModels.GrantCode.findOne({ code }).lean();
    assert.equal(grant.codeRedirectUri, REDIRECT);
    const expires = new Date(grant.codeExpires).getTime();
    assert.ok(expires >= before + 10 * 60 * 1000 - 1000 && expires <= Date.now() + 10 * 60 * 1000, String(grant.codeExpires));
    assert.equal(grant.codeUsedAt, null);
  });

  await t.test('a used code is refused with 400 invalid_grant, and the tokens it gave keep working', async () => {
    const code = await authorize(await fixtures.createUser());
    const first = await exchangeCode(code);
    assert.equal(first.status, 200);
    refusedGrant(await exchangeCode(code), 'second exchange');
    assert.equal((await devices(first.body.access_token)).status, 200);
    assert.equal((await refresh(first.body.refresh_token)).status, 200);
  });

  await t.test('an expired code is refused', async () => {
    const code = await authorize(await fixtures.createUser());
    await oauthModels.GrantCode.updateOne({ code }, { $set: { codeExpires: new Date(Date.now() - 1000) } });
    refusedGrant(await exchangeCode(code), 'expired');
  });

  await t.test('a code shown by another client is refused and still works for its own client', async () => {
    const code = await authorize(await fixtures.createUser());
    const wrong = await exchangeCode(code, {}, other);
    assert.notEqual(wrong.status, 200);
    assert.equal(wrong.body.access_token, undefined);
    assert.equal((await exchangeCode(code)).status, 200, 'not used up by the other client');
  });

  await t.test('a new authorisation replaces the code; an earlier code fails cleanly', async () => {
    const user = await fixtures.createUser();
    const first = await authorize(user);
    const second = await authorize(user);
    assert.notEqual(first, second);
    refusedGrant(await exchangeCode(first), 'the replaced code');
    assert.equal((await exchangeCode(second)).status, 200);
  });

  await t.test('linking again keeps the earlier tokens and the grant', async () => {
    const user = await fixtures.createUser();
    const linked = (await exchangeCode(await authorize(user))).body;
    const grantBefore = await oauthModels.GrantCode.findOne({ user: user._id, application: alexa._id }).lean();
    await authorize(user);
    const grantAfter = await oauthModels.GrantCode.findOne({ user: user._id, application: alexa._id }).lean();
    assert.equal(String(grantAfter._id), String(grantBefore._id), 'the same grant');
    assert.equal(await oauthModels.GrantCode.countDocuments({ user: user._id, application: alexa._id }), 1);
    assert.equal((await devices(linked.access_token)).status, 200);
    assert.equal((await refresh(linked.refresh_token)).status, 200);
  });

  await t.test('a grant made before codes expired still refreshes, and its old code is refused', async () => {
    const user = await fixtures.createUser();
    const grant = await oauthModels.GrantCode.create({ user: user._id, application: alexa._id, scope: ['access_devices'], active: true });
    await oauthModels.GrantCode.collection.updateOne({ _id: grant._id }, { $unset: { codeExpires: '', codeUsedAt: '', codeRedirectUri: '' } });
    const token = await oauthModels.RefreshToken.create({ user: user._id, application: alexa._id });
    const res = await refresh(token.token);
    assert.equal(res.status, 200);
    assert.equal((await devices(res.body.access_token)).status, 200);
    refusedGrant(await exchangeCode(grant.code), 'the old code');
  });

  await t.test('a different redirect_uri at the token endpoint is refused and logged, without the code; the code stays usable', async () => {
    const code = await authorize(await fixtures.createUser());
    const { result, lines } = await logged(() => exchangeCode(code, { redirect_uri: 'https://pitangui.amazon.com/api/skill/link/OTHER' }));
    refusedGrant(result, 'a different redirect_uri');
    const warnings = lines.filter((l) => l.startsWith('warn') && /redirect_uri/.test(l));
    assert.equal(warnings.length, 1, lines.join(' | '));
    assert.ok(!warnings[0].includes(code), 'the code is not logged');
    assert.ok(warnings[0].includes(alexa.title));
    assert.match(warnings[0], /\(refused\)/);
    assert.equal((await oauthModels.GrantCode.findOne({ code }).lean()).codeUsedAt, null, 'not used up');
    assert.equal((await exchangeCode(code)).status, 200, 'the right redirect_uri still exchanges it');
    // The same redirect logs no warning
    const again = await authorize(await fixtures.createUser());
    const same = await logged(() => exchangeCode(again));
    assert.equal(same.result.status, 200);
    assert.equal(same.lines.filter((l) => l.startsWith('warn') && /redirect_uri/.test(l)).length, 0);
  });

  await t.test('PKCE S256: the right verifier is accepted', async () => {
    const code = await authorize(await fixtures.createUser(), { extra: '&code_challenge=' + CHALLENGE + '&code_challenge_method=S256' });
    const grant = await oauthModels.GrantCode.findOne({ code }).lean();
    assert.equal(grant.codeChallenge, CHALLENGE);
    assert.equal(grant.codeChallengeMethod, 'S256');
    assert.equal((await exchangeCode(code, { code_verifier: VERIFIER })).status, 200);
  });

  await t.test('PKCE S256: a missing, wrong or malformed verifier is invalid_grant', async () => {
    for (const verifier of [undefined, 'x'.repeat(43), 'short', VERIFIER + '!']) {
      const code = await authorize(await fixtures.createUser(), { extra: '&code_challenge=' + CHALLENGE + '&code_challenge_method=S256' });
      refusedGrant(await exchangeCode(code, verifier === undefined ? {} : { code_verifier: verifier }), String(verifier));
    }
  });

  await t.test('PKCE: a failed verifier check does not use up the code', async () => {
    const code = await authorize(await fixtures.createUser(), { extra: '&code_challenge=' + CHALLENGE + '&code_challenge_method=S256' });
    refusedGrant(await exchangeCode(code, {}), 'missing');
    refusedGrant(await exchangeCode(code, { code_verifier: 'x'.repeat(43) }), 'wrong');
    assert.equal((await oauthModels.GrantCode.findOne({ code }).lean()).codeUsedAt, null, 'not claimed');
    assert.equal((await exchangeCode(code, { code_verifier: VERIFIER })).status, 200);
    refusedGrant(await exchangeCode(code, { code_verifier: VERIFIER }), 'used once');
    // A downgrade attempt does not use up a code issued without a challenge
    const plain = await authorize(await fixtures.createUser());
    refusedGrant(await exchangeCode(plain, { code_verifier: VERIFIER }), 'downgrade');
    assert.equal((await exchangeCode(plain)).status, 200);
  });

  await t.test('PKCE: a verifier for a code issued without a challenge is invalid_grant', async () => {
    const code = await authorize(await fixtures.createUser());
    refusedGrant(await exchangeCode(code, { code_verifier: VERIFIER }), 'downgrade');
  });

  await t.test('PKCE: plain, a missing method or a malformed challenge is refused at the start', async () => {
    for (const extra of [
      '&code_challenge=' + CHALLENGE,
      '&code_challenge=' + CHALLENGE + '&code_challenge_method=plain',
      '&code_challenge=' + CHALLENGE + '&code_challenge_method=s256',
      '&code_challenge=short&code_challenge_method=S256',
      '&code_challenge_method=S256',
      '&code_challenge=' + CHALLENGE + '&code_challenge=' + CHALLENGE + '&code_challenge_method=S256',
    ]) {
      const res = await request(app).get(startUrl(alexa, extra)).set('Accept', 'text/html');
      assert.equal(res.status, 400, extra);
      assert.equal(res.headers.location, undefined, extra);
      assert.doesNotMatch(res.text, /action="\/auth\/finish"/, extra);
    }
  });

  await t.test('two exchanges of one code at once: one succeeds, the other is invalid_grant', async () => {
    const code = await authorize(await fixtures.createUser());
    const answers = await Promise.all([exchangeCode(code), exchangeCode(code)]);
    const statuses = answers.map((r) => r.status).sort();
    assert.deepEqual(statuses, [200, 400]);
    refusedGrant(answers.find((r) => r.status !== 200), 'the second');
  });
};
