'use strict';
// A Request Sync or Report State answered 404 marks Google inactive for the
// account, but not when the account was linked with Google again while the
// request was under way: our OAuth server answered Google's code exchange
// since it started (the account's Google link generation moved on). The
// resend script uses the same Request Sync (homegraph.requestSyncAsync).
const assert = require('assert/strict');
const crypto = require('crypto');
const path = require('path');
const platformFakes = require('../platform-fakes');

module.exports = async (t, { app, fixtures, SRC }) => {
  const request = require('supertest');
  const axios = require('axios');
  const funcGhome = require(path.join(SRC, 'services', 'func-ghome'));
  const stateService = require(path.join(SRC, 'services', 'state'));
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

  // Google links the account (again): the code exchange at our OAuth
  // server, as Google makes it. The grant step keeps one grant per account
  // and application and gives it a new code each time (as here), and with a
  // token still valid our server hands the same one out again: nothing new
  // is stored then.
  async function googleLinks(user) {
    const grant =
      (await oauthModels.GrantCode.findOne({ user: user._id, application: google._id })) ||
      (await oauthModels.GrantCode.create({ user: user._id, application: google._id, active: true }));
    const code = 'relink-' + crypto.randomBytes(12).toString('hex');
    await oauthModels.GrantCode.updateOne(
      { _id: grant._id },
      { $set: { code, codeExpires: new Date(Date.now() + 60000), codeUsedAt: null, codeRedirectUri: 'https://oauth-redirect.googleusercontent.com/r/test' } }
    );
    const res = await request(app).post('/auth/exchange').type('form').send({
      grant_type: 'authorization_code',
      code,
      redirect_uri: 'https://oauth-redirect.googleusercontent.com/r/test',
      client_id: String(google.oauth_id),
      client_secret: google.oauth_secret,
    });
    assert.equal(res.status, 200, 'linked');
    return res.body;
  }
  // Linked a while ago (document ids carry their creation time)
  const { ObjectId } = require('mongoose').Types;
  const earlier = () =>
    new ObjectId((Math.floor(Date.now() / 1000) - 600).toString(16).padStart(8, '0') + new ObjectId().toHexString().slice(8));
  async function alreadyLinked(user) {
    const grant = await oauthModels.GrantCode.create({ _id: earlier(), user: user._id, application: google._id, active: true });
    await oauthModels.AccessToken.create({ _id: earlier(), user: user._id, application: google._id, grant: grant._id });
    await oauthModels.RefreshToken.create({ _id: earlier(), user: user._id, application: google._id });
  }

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
      await googleLinks(user);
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

  await t.test('a relink that hands out the token Google already holds also keeps Google active', async () => {
    await withFakes(async () => {
      const user = await googleUser();
      await alreadyLinked(user);
      const answer = fakes.held();
      fakes.on(REQUEST_SYNC, answer.reply);
      const syncing = homegraph.requestSyncAsync(user);
      await answer.arrived;
      await googleLinks(user);
      answer.release(NOT_FOUND);
      assert.equal((await syncing).outcome, 'relinked');
      assert.deepEqual(await services(user), ['Google']);
    });
  });

  // Report State (func-ghome.js) sends with axios; its answers are faked
  // with an axios adapter
  async function reportStateAnswered404(user, meanwhile) {
    const adapter = axios.defaults.adapter;
    axios.defaults.adapter = async () => {
      await meanwhile();
      throw Object.assign(new Error('Request failed with status code 404'), { response: { status: 404, data: NOT_FOUND.data } });
    };
    try {
      const report = { requestId: 'r-1', agentUserId: String(user._id), payload: { devices: { states: {} } } };
      await funcGhome.sendStateAsync('ya29.fake-home-graph', report, user.username, user.googleLink);
      // The removal is not awaited by older code
      await new Promise((resolve) => setTimeout(resolve, 50));
    } finally {
      axios.defaults.adapter = adapter;
    }
  }

  await t.test('Report State: a 404 marks Google inactive', async () => {
    const user = await googleUser();
    await reportStateAnswered404(user, async () => {});
    assert.deepEqual(await services(user), []);
  });

  await t.test('Report State: a 404 that arrives after Google linked the account again keeps Google active', async () => {
    const user = await googleUser();
    await alreadyLinked(user);
    await reportStateAnswered404(user, () => googleLinks(user));
    assert.deepEqual(await services(user), ['Google']);
  });

  await t.test('a Request Sync sent while a code exchange is under way does not remove the activation it ends with', async () => {
    await withFakes(async () => {
      const user = await googleUser();
      await alreadyLinked(user);
      // The exchange is held after it has found the grant
      let release;
      const held = new Promise((resolve) => (release = resolve));
      let reached;
      const reachedExchange = new Promise((resolve) => (reached = resolve));
      const findOne = oauthModels.AccessToken.findOne;
      oauthModels.AccessToken.findOne = function () {
        const query = findOne.apply(this, arguments);
        reached();
        return held.then(() => query);
      };
      let linking;
      try {
        linking = googleLinks(user);
        await reachedExchange;
        const answer = fakes.held();
        fakes.on(REQUEST_SYNC, answer.reply);
        const syncing = homegraph.requestSyncAsync(user);
        await answer.arrived;
        release();
        await linking;
        answer.release(NOT_FOUND);
        assert.equal((await syncing).outcome, 'relinked');
      } finally {
        release();
        oauthModels.AccessToken.findOne = findOne;
      }
      assert.deepEqual(await services(user), ['Google']);
    });
  });

  // Report State as a device state update sends it (state.js reads the
  // account, then reports), answered 404; meanwhile() runs before the answer
  async function stateUpdateAnswered404(user, meanwhile) {
    const device = await fixtures.createDevice(user, {
      friendlyName: 'Lamp ' + user._id,
      capabilities: ['PowerController'],
      displayCategories: ['LIGHT'],
      state: { power: 'OFF' },
    });
    const adapter = axios.defaults.adapter;
    let reported;
    const answered = new Promise((resolve) => (reported = resolve));
    axios.defaults.adapter = async (config) => {
      if (!String(config.url).includes('reportStateAndNotification')) return adapter(config);
      await meanwhile();
      reported();
      throw Object.assign(new Error('Request failed with status code 404'), { response: { status: 404, data: NOT_FOUND.data } });
    };
    try {
      assert.deepEqual(await stateService.updateDeviceState(user.username, device.endpointId, { state: { power: 'ON' } }), { outcome: 'updated' });
      await answered;
      await new Promise((resolve) => setTimeout(resolve, 100));
    } finally {
      axios.defaults.adapter = adapter;
    }
  }

  await t.test('Report State from a state update: a 404 with no relink removes Google, one after a relink keeps it', async () => {
    await withFakes(async () => {
      const stale = await googleUser();
      // Activated once already: a stored link generation
      await Account.updateOne({ _id: stale._id }, { $set: { googleLink: 3 } });
      await stateUpdateAnswered404(stale, async () => {});
      assert.deepEqual(await services(stale), [], 'the stale activation is removed');

      const relinked = await googleUser();
      await Account.updateOne({ _id: relinked._id }, { $set: { googleLink: 3 } });
      await alreadyLinked(relinked);
      await stateUpdateAnswered404(relinked, () => googleLinks(relinked));
      assert.deepEqual(await services(relinked), ['Google'], 'kept after the relink');
    });
  });
};
