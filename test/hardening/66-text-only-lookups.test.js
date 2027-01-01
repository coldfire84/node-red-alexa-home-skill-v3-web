'use strict';
// Tokens, ids and secrets that the app looks up in the database are used
// only when they are text: a JSON body can hold an object or a list
// instead, and is refused. Form fields such as token[$ne]= are read as
// plain names by the app's form parser; they are refused too.
const assert = require('assert/strict');
const path = require('path');
const crypto = require('crypto');
const request = require('supertest');

module.exports = async (t, { app, broker, mail, fixtures, SRC }) => {
  const { SITE_ORIGIN, PASSWORD } = fixtures;
  const model = (name) => require(path.join(SRC, 'models', name));
  const LostPassword = model('lostPassword');
  const VerifyEmail = model('verifyEmail');
  const Account = model('account');
  const Devices = model('devices');
  const oauthModels = model('oauth');
  const NEW_PASSWORD = 'Another-Horse-77';

  const changePassword = (body, form) => {
    const req = request(app).post('/change-password').set('Origin', SITE_ORIGIN);
    return form ? req.type('form').send(body) : req.send(body);
  };
  async function resetFor(user) {
    const res = await request(app)
      .post('/lost-password')
      .set('Origin', SITE_ORIGIN)
      .send({ email: user.email });
    assert.equal(res.status, 202);
    await fixtures.mailSettled();
    const link = await LostPassword.findOne({ user: user._id }).lean();
    // The code is in the email only: the link holds its hash
    const sent = mail.filter((m) => m.to === user.email && /\/change-password\//.test(m.text)).at(-1);
    return Object.assign(link, { code: sent.token });
  }

  await t.test('a password reset token that is not text is refused and changes nothing', async () => {
    const user = await fixtures.createUser();
    const reset = await resetFor(user);
    const before = await LostPassword.countDocuments();
    for (const [body, form] of [
      [{ token: { $ne: null }, password: NEW_PASSWORD }, false],
      [{ token: [reset.code], password: NEW_PASSWORD }, false],
      ['token[$ne]=&password=' + NEW_PASSWORD, true],
      ['token[$gt]=&password=' + NEW_PASSWORD, true],
    ]) {
      const res = await changePassword(body, form);
      assert.equal(res.status, 400, JSON.stringify(body));
    }
    assert.equal(await LostPassword.countDocuments(), before, 'no reset used');
    // The old password still signs in
    await fixtures.login(app, user, PASSWORD);
  });

  await t.test('a password reset token of another shape is refused', async () => {
    const res = await changePassword({ token: 'x'.repeat(41), password: NEW_PASSWORD });
    assert.equal(res.status, 400);
  });

  await t.test('a valid password reset token still sets the password', async () => {
    const user = await fixtures.createUser();
    const reset = await resetFor(user);
    const res = await changePassword({ token: reset.code, password: NEW_PASSWORD });
    assert.equal(res.status, 202);
    assert.equal(await LostPassword.countDocuments({ _id: reset._id }), 0);
    await fixtures.login(app, user, NEW_PASSWORD);
  });

  const verify = (body, form) => {
    const req = request(app).post('/verify').set('Origin', SITE_ORIGIN);
    return form ? req.type('form').send(body) : req.send(body);
  };
  async function unverified() {
    const user = await fixtures.createUser({ isVerified: false });
    const link = await VerifyEmail.create({
      user: user._id,
      token: crypto.randomBytes(16).toString('hex'),
    });
    return { user, link };
  }

  await t.test('an email verification token that is not text is refused and verifies nothing', async () => {
    const { user, link } = await unverified();
    for (const [body, form] of [
      [{ token: { $ne: null } }, false],
      [{ token: [link.token] }, false],
      ['token[$ne]=', true],
      ['token[$regex]=.', true],
    ]) {
      const res = await verify(body, form);
      assert.equal(res.status, 400, JSON.stringify(body));
    }
    assert.equal((await Account.findById(user._id)).isVerified, false);
  });

  await t.test('a valid email verification token still verifies the account', async () => {
    const { user, link } = await unverified();
    const res = await verify({ token: link.token });
    assert.equal(res.status, 202);
    assert.equal((await Account.findById(user._id)).isVerified, true);
  });

  await t.test('an access token that is not text signs no one in', async () => {
    const user = await fixtures.createUser();
    const token = await fixtures.bearerToken(user);
    const body = await request(app)
      .post('/api/v1/devices')
      .send({ access_token: { $ne: null } });
    assert.equal(body.status, 401);
    const list = await request(app)
      .get('/api/v1/devices')
      .query('access_token=' + token + '&access_token=other');
    assert.equal(list.status, 401);
    const valid = await request(app)
      .get('/api/v1/devices')
      .set('Authorization', 'Bearer ' + token);
    assert.equal(valid.status, 200);
  });

  async function linked(domain) {
    const user = await fixtures.createUser();
    const application = await fixtures.createApplication(domain);
    const grant = await oauthModels.GrantCode.create({
      user: user._id,
      application: application._id,
      active: true,
      codeExpires: new Date(Date.now() + 60000),
      codeRedirectUri: 'https://' + domain + '/cb',
    });
    const refresh = await oauthModels.RefreshToken.create({
      user: user._id,
      application: application._id,
    });
    return { user, application, grant, refresh };
  }
  const exchange = (body, form) => {
    const req = request(app).post('/auth/exchange').timeout(3000);
    return form ? req.type('form').send(body) : req.send(body);
  };

  await t.test('the token endpoint refuses a client secret, code or refresh token that is not text', async () => {
    const { application, grant, refresh } = await linked('text-only.example.test');
    const client = {
      client_id: String(application.oauth_id),
      client_secret: application.oauth_secret,
    };
    const tries = [
      [{ grant_type: 'refresh_token', refresh_token: refresh.token, client_id: String(application.oauth_id), client_secret: { $ne: null } }, false],
      [{ grant_type: 'refresh_token', refresh_token: refresh.token, client_id: { $gt: 0 }, client_secret: application.oauth_secret }, false],
      [Object.assign({ grant_type: 'refresh_token', refresh_token: { $ne: null } }, client), false],
      [Object.assign({ grant_type: 'authorization_code', code: { $ne: null }, redirect_uri: 'https://text-only.example.test/cb' }, client), false],
      ['grant_type=refresh_token&refresh_token=' + refresh.token + '&client_id=' + application.oauth_id + '&client_secret[$ne]=', true],
      ['grant_type=refresh_token&refresh_token[$ne]=&client_id=' + application.oauth_id + '&client_secret=' + application.oauth_secret, true],
      ['grant_type=authorization_code&code[$ne]=&redirect_uri=https://text-only.example.test/cb&client_id=' + application.oauth_id + '&client_secret=' + application.oauth_secret, true],
    ];
    const tokensBefore = await oauthModels.AccessToken.countDocuments();
    for (const [body, form] of tries) {
      const res = await exchange(body, form);
      assert.notEqual(res.status, 200, JSON.stringify(body));
      assert.equal(res.body.access_token, undefined, JSON.stringify(body));
    }
    assert.equal(await oauthModels.AccessToken.countDocuments(), tokensBefore);
    // As text, the same refresh token and code still work
    const ok = await exchange(Object.assign({ grant_type: 'refresh_token', refresh_token: refresh.token }, client), true);
    assert.equal(ok.status, 200);
    assert.ok(ok.body.access_token);
    const code = await exchange(
      Object.assign({ grant_type: 'authorization_code', code: grant.code, redirect_uri: 'https://text-only.example.test/cb' }, client),
      true
    );
    assert.equal(code.status, 200);
    assert.ok(code.body.access_token);
  });

  await t.test('a device update with an id that is not text finds no device', async () => {
    const user = await fixtures.createUser();
    const device = await fixtures.createDevice(user);
    const agent = await fixtures.login(app, user);
    const res = await agent
      .post('/device/' + device._id)
      .set('Origin', SITE_ORIGIN)
      .send({
        _id: { $ne: null },
        username: user.username,
        friendlyName: 'Renamed lamp',
        description: device.description,
        capabilities: device.capabilities,
        displayCategories: device.displayCategories,
        reportState: true,
        attributes: {},
      });
    assert.equal(res.status, 404);
    assert.equal((await Devices.findById(device._id)).friendlyName, device.friendlyName);
  });

  await t.test('an Alexa command with an endpointId that is not text or a number sends nothing', async () => {
    const user = await fixtures.createUser();
    await fixtures.createDevice(user);
    const token = await fixtures.bearerToken(user);
    const sent = broker.published.length;
    const res = await request(app)
      .post('/api/v1/command2')
      .timeout(3000)
      .set('Authorization', 'Bearer ' + token)
      .send({
        directive: {
          header: { namespace: 'Alexa.PowerController', name: 'TurnOn', messageId: 'text-only-1', payloadVersion: '3' },
          endpoint: { endpointId: { $ne: null }, scope: { type: 'BearerToken', token: 'x' } },
          payload: {},
        },
      });
    assert.equal(res.status, 404);
    assert.equal(
      broker.published.slice(sent).filter((m) => m.topic.startsWith('command/' + user.username)).length,
      0
    );
  });
};
