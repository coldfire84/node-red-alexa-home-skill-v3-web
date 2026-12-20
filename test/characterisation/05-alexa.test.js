'use strict';
// Alexa: account linking (OAuth 2.0 code grant), discovery, state and
// commands acknowledged by Node-RED over MQTT
const assert = require('assert/strict');
const request = require('supertest');

const tick = () => new Promise((resolve) => setTimeout(resolve, 20));
const ALEXA_REDIRECT = 'https://pitangui.amazon.com/api/skill/link/M2AAAAAAAAAAAA';

async function waitForPublish(broker, topicPrefix) {
  for (let i = 0; i < 100; i++) {
    const hit = broker.published.find((p) => p.topic.startsWith(topicPrefix));
    if (hit) return hit;
    await tick();
  }
  throw new Error('nothing published to ' + topicPrefix);
}

module.exports = async (t, { app, broker, fixtures }) => {
  const { SITE_ORIGIN, PASSWORD } = fixtures;
  const user = await fixtures.createUser();
  const plug = await fixtures.createDevice(user, { friendlyName: 'Plug', capabilities: ['PowerController'], displayCategories: ['SMARTPLUG'] });
  const application = await fixtures.createApplication('pitangui.amazon.com');
  let accessToken;
  let refreshToken;

  await t.test('account linking: consent page, sign in, code, token exchange', async () => {
    const browser = request.agent(app);
    const start =
      '/auth/start?client_id=' + application.oauth_id +
      '&response_type=code&scope=access_devices&state=xyz&redirect_uri=' +
      encodeURIComponent(ALEXA_REDIRECT);
    const consent = await browser.get(start);
    assert.equal(consent.status, 200);
    const transactionId = /name="transaction_id" value="([^"]+)"/.exec(consent.text)[1];

    const finish = await browser
      .post('/auth/finish')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .send({
        transaction_id: transactionId,
        response_type: 'code',
        client_id: String(application.oauth_id),
        auth_url: start,
        scope: 'access_devices',
        username: user.username,
        password: PASSWORD,
      });
    assert.equal(finish.status, 302);
    const redirect = new URL(finish.headers.location);
    assert.equal(redirect.origin + redirect.pathname, ALEXA_REDIRECT);
    assert.equal(redirect.searchParams.get('state'), 'xyz');
    const code = redirect.searchParams.get('code');
    assert.ok(code);

    // Amazon exchanges the code server-to-server
    const token = await request(app).post('/auth/exchange').type('form').send({
      grant_type: 'authorization_code',
      code,
      redirect_uri: ALEXA_REDIRECT,
      client_id: String(application.oauth_id),
      client_secret: application.oauth_secret,
    });
    assert.equal(token.status, 200);
    assert.ok(token.body.access_token);
    assert.ok(token.body.refresh_token);
    assert.ok(token.body.expires_in > 0);
    accessToken = token.body.access_token;
    refreshToken = token.body.refresh_token;
  });

  await t.test('token exchange with a wrong client secret fails', async () => {
    const res = await request(app).post('/auth/exchange').type('form').send({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: String(application.oauth_id),
      client_secret: 'wrong',
    });
    assert.notEqual(res.status, 200);
  });

  await t.test('refresh token grant issues an access token', async () => {
    const res = await request(app).post('/auth/exchange').type('form').send({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: String(application.oauth_id),
      client_secret: application.oauth_secret,
    });
    assert.equal(res.status, 200);
    assert.ok(res.body.access_token);
  });

  await t.test('discovery with the bearer token (Lambda GET /api/v1/devices)', async () => {
    const res = await request(app).get('/api/v1/devices').set('Authorization', 'Bearer ' + accessToken);
    assert.equal(res.status, 200);
    assert.equal(res.body[0].endpointId, String(plug.endpointId));
    assert.ok(res.body[0].capabilities.some((c) => c.interface === 'Alexa.PowerController'));
  });

  await t.test('discovery without a token is 401', async () => {
    assert.equal((await request(app).get('/api/v1/devices')).status, 401);
  });

  await t.test('command: published to command/<user>/<id>, answered when Node-RED acks', async () => {
    const messageId = 'msg-' + Date.now();
    const pending = request(app)
      .post('/api/v1/command2')
      .set('Authorization', 'Bearer ' + accessToken)
      .send({
        directive: {
          header: { namespace: 'Alexa.PowerController', name: 'TurnOn', payloadVersion: '3', messageId, correlationToken: 'corr' },
          endpoint: { scope: { type: 'BearerToken', token: accessToken }, endpointId: String(plug.endpointId), cookie: {} },
          payload: {},
        },
      })
      .then((res) => res);
    const topic = 'command/' + user.username + '/' + plug.endpointId;
    const published = await waitForPublish(broker, topic);
    const command = JSON.parse(published.message);
    assert.equal(command.directive.header.name, 'TurnOn');
    assert.equal(command.directive.endpoint.scope.token, undefined, 'token removed before publishing');
    broker.emit('message', 'response/' + user.username + '/' + plug.endpointId, Buffer.from(JSON.stringify({ messageId, success: true })));
    const res = await pending;
    assert.equal(res.status, 200);
    assert.ok(JSON.stringify(res.body).includes('powerState'));
  });
};
