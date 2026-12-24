'use strict';
// A command or state request for an account not yet marked as using Alexa
// marks it in the background: that waits in the account's queue, behind a
// token refresh (up to 10 s) or region discovery (up to 20 s), and the
// Lambda gives the web app about 1.5 s. The command is published to MQTT,
// and the state answered, without waiting for it.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');
const platformFakes = require('../platform-fakes');

module.exports = async (t, { app, broker, fixtures, SRC }) => {
  const fakes = platformFakes(SRC);
  const gateway = require(path.join(SRC, 'services', 'alexa-gateway'));
  const AlexaAuth = fixtures.model('alexa-auth');
  const { Account } = fixtures;
  const HOUR = 60 * 60 * 1000;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const services = async (user) => (await Account.findById(user._id)).activeServices;
  async function eventually(check, label) {
    for (let i = 0; i < 100; i++) {
      if (await check()) return;
      await sleep(20);
    }
    assert.fail(label);
  }

  /** A linked account whose access token has expired, not marked as using Alexa. */
  async function linkedNotMarked() {
    const user = await fixtures.createUser();
    const grant = await AlexaAuth.AlexaAuthGrantCode.create({ user: user._id, code: 'grant-' + user._id });
    await AlexaAuth.AlexaAuthRefreshToken.create({ user: user._id, token: 'Atzr|stored-' + user._id });
    await AlexaAuth.AlexaAuthAccessToken.create({
      user: user._id,
      grant: grant._id,
      token: 'Atza|stored-' + user._id,
      expires: new Date(Date.now() - HOUR),
    });
    await Account.updateOne({ _id: user._id }, { $set: { activeServices: [] } });
    return Account.findById(user._id);
  }

  async function whileRefreshIsHeld(user, fn) {
    fakes.install();
    const refresh = fakes.held();
    fakes.on(fakes.LWA, refresh.reply);
    const refreshing = gateway.getAccessTokenAsync(user);
    try {
      await refresh.arrived;
      await fn();
    } finally {
      refresh.release(fakes.lwaTokens());
      await refreshing;
      fakes.restore();
    }
  }

  await t.test('a command is published while a token refresh holds the account\'s queue', async () => {
    const user = await linkedNotMarked();
    const device = await fixtures.createDevice(user, { capabilities: ['PowerController'], displayCategories: ['SMARTPLUG'] });
    const token = await fixtures.bearerToken(user);
    const topic = 'command/' + user.username + '/' + device.endpointId;
    await whileRefreshIsHeld(user, async () => {
      const messageId = 'slow-refresh-' + Date.now();
      const pending = request(app)
        .post('/api/v1/command2')
        .set('Authorization', 'Bearer ' + token)
        .send({
          directive: {
            header: { namespace: 'Alexa.PowerController', name: 'TurnOn', payloadVersion: '3', messageId, correlationToken: 'corr' },
            endpoint: { scope: { type: 'BearerToken', token }, endpointId: String(device.endpointId), cookie: {} },
            payload: {},
          },
        })
        .then((res) => res);
      await eventually(() => broker.published.some((p) => p.topic === topic), 'published while the refresh is held');
      broker.emit('message', 'response/' + user.username + '/' + device.endpointId, Buffer.from(JSON.stringify({ messageId, success: true })));
      assert.equal((await pending).status, 200);
      assert.ok(!(await services(user)).includes('Amazon'), 'marked only once the queue is free');
    });
    await eventually(async () => (await services(user)).includes('Amazon'), 'Amazon marked active afterwards');
  });

  await t.test('a state request is answered while a token refresh holds the account\'s queue', async () => {
    const user = await linkedNotMarked();
    const device = await fixtures.createDevice(user);
    const token = await fixtures.bearerToken(user);
    await whileRefreshIsHeld(user, async () => {
      const res = await request(app)
        .get('/api/v1/getstate/' + device.endpointId)
        .set('Authorization', 'Bearer ' + token)
        .timeout(1500);
      assert.equal(res.status, 200);
    });
    await eventually(async () => (await services(user)).includes('Amazon'), 'Amazon marked active afterwards');
  });
};
