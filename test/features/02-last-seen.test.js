'use strict';
// Each account records the day each source last used it (lastSeen.alexa,
// .google, .nodeRed, .portal): at most one write per account, source and
// day in a process, a $max that never moves a date back, and never in the
// way of the request that caused it.
const assert = require('assert/strict');
const crypto = require('crypto');
const path = require('path');
const request = require('supertest');
const platformFakes = require('../platform-fakes');

module.exports = async (t, { app, broker, fixtures, SRC }) => {
  const lastSeen = require(path.join(SRC, 'services', 'last-seen'));
  const notify = require(path.join(SRC, 'services', 'notify'));
  const homegraph = require(path.join(SRC, 'services', 'homegraph'));
  const { Account } = fixtures;
  const realNow = lastSeen.options.now;
  const DAY = 24 * 60 * 60 * 1000;
  const today = () => lastSeen.dayOf(new Date());
  const tick = () => new Promise((r) => setTimeout(r, 10));

  // Writes are not awaited by the code under test: wait for them here
  async function seen(user, source, until = (v) => v !== undefined) {
    let value;
    for (let i = 0; i < 100; i++) {
      const account = await Account.findById(user._id).lean();
      value = account.lastSeen && account.lastSeen[source];
      if (until(value)) return value;
      await tick();
    }
    return value;
  }
  // Lets fire-and-forget writes finish before checking nothing was written
  async function settle() {
    for (let i = 0; i < 10; i++) await tick();
  }
  const sameDay = (a, b) => a && b && new Date(a).getTime() === new Date(b).getTime();

  await notify.whenIdle();
  lastSeen.reset();

  await t.test('days are stored as UTC midnight', async () => {
    const day = lastSeen.dayOf(new Date('2026-03-04T23:59:59.999+01:00'));
    assert.equal(day.toISOString(), '2026-03-04T00:00:00.000Z');
    assert.equal(lastSeen.dayOf(new Date('2026-03-05T00:00:00Z')).toISOString(), '2026-03-05T00:00:00.000Z');
  });

  await t.test('one write per account, source and day; other sources and accounts write their own', async () => {
    const user = await fixtures.createUser();
    const other = await fixtures.createUser();
    const before = Object.assign({}, lastSeen.stats);
    assert.equal(await lastSeen.touch(user, 'alexa'), true);
    assert.equal(await lastSeen.touch(user, 'alexa'), false);
    assert.equal(await lastSeen.touch({ username: user.username }, 'alexa'), false, 'keyed by username');
    assert.equal(await lastSeen.touch(user, 'google'), true);
    assert.equal(await lastSeen.touch(other, 'alexa'), true);
    assert.equal(lastSeen.stats.written - before.written, 3);
    assert.equal(lastSeen.stats.skipped - before.skipped, 2);
    const account = await Account.findById(user._id).lean();
    assert.ok(sameDay(account.lastSeen.alexa, today()));
    assert.ok(sameDay(account.lastSeen.google, today()));
    assert.equal(account.lastSeen.nodeRed, undefined);
    assert.equal(account.lastSeen.portal, undefined);
  });

  await t.test('a new UTC day writes again and moves the date on', async () => {
    const user = await fixtures.createUser();
    let clock = new Date('2026-06-01T23:59:00Z');
    lastSeen.options.now = () => clock;
    try {
      assert.equal(await lastSeen.touch(user, 'nodeRed'), true);
      assert.equal(await lastSeen.touch(user, 'nodeRed'), false);
      clock = new Date('2026-06-02T00:01:00Z');
      assert.equal(await lastSeen.touch(user, 'nodeRed'), true, 'the cache is cleared at the day change');
      assert.equal(await lastSeen.touch(user, 'nodeRed'), false);
      const account = await Account.findById(user._id).lean();
      assert.equal(account.lastSeen.nodeRed.toISOString(), '2026-06-02T00:00:00.000Z');
    } finally {
      lastSeen.options.now = realNow;
      lastSeen.reset();
    }
  });

  await t.test('the cache is bounded: when full the oldest entry goes, and writing again is harmless', async () => {
    const users = [await fixtures.createUser(), await fixtures.createUser(), await fixtures.createUser()];
    const saved = lastSeen.options.maxEntries;
    lastSeen.options.maxEntries = 2;
    try {
      for (const user of users) assert.equal(await lastSeen.touch(user, 'portal'), true);
      // The third entry made room by dropping users[0] only: the others
      // are still remembered, so they are not written again
      assert.equal(await lastSeen.touch(users[1], 'portal'), false);
      assert.equal(await lastSeen.touch(users[2], 'portal'), false);
      assert.equal(await lastSeen.touch(users[0], 'portal'), true);
      for (const user of users) assert.ok(sameDay(await seen(user, 'portal'), today()));
    } finally {
      lastSeen.options.maxEntries = saved;
      lastSeen.reset();
    }
  });

  await t.test('$max never moves a date back', async () => {
    const user = await fixtures.createUser();
    const later = new Date(today().getTime() + 3 * DAY);
    await Account.updateOne({ _id: user._id }, { $set: { 'lastSeen.alexa': later } });
    assert.equal(await lastSeen.touch(user, 'alexa'), true);
    const account = await Account.findById(user._id).lean();
    assert.ok(sameDay(account.lastSeen.alexa, later), 'a later day is kept');
    const earlier = new Date(today().getTime() - 3 * DAY);
    await Account.updateOne({ _id: user._id }, { $set: { 'lastSeen.google': earlier } });
    assert.equal(await lastSeen.touch(user, 'google'), true);
    assert.ok(sameDay((await Account.findById(user._id).lean()).lastSeen.google, today()), 'an earlier day is replaced');
  });

  await t.test('only the day is stored: nothing else is added to the account', async () => {
    const user = await fixtures.createUser();
    const before = await Account.findById(user._id).lean();
    await lastSeen.touch(user, 'portal');
    const after = await Account.findById(user._id).lean();
    assert.deepEqual(Object.keys(after).sort(), Object.keys(before).concat('lastSeen').sort());
    assert.deepEqual(Object.keys(after.lastSeen), ['portal']);
  });

  await t.test('unknown sources and accounts without a username are ignored', async () => {
    assert.equal(await lastSeen.touch({ username: 'x' }, 'email'), false);
    assert.equal(await lastSeen.touch(undefined, 'alexa'), false);
    assert.equal(await lastSeen.touch({}, 'alexa'), false);
  });

  // Sources

  await t.test('alexa: discovery and state with the skill\'s bearer token', async () => {
    const user = await fixtures.createUser();
    const device = await fixtures.createDevice(user);
    const token = await fixtures.bearerToken(user);
    const res = await request(app).get('/api/v1/devices').set('Authorization', 'Bearer ' + token);
    assert.equal(res.status, 200);
    assert.ok(sameDay(await seen(user, 'alexa'), today()));
    const second = await fixtures.createUser();
    const secondDevice = await fixtures.createDevice(second);
    const state = await request(app)
      .get('/api/v1/getstate/' + secondDevice.endpointId)
      .set('Authorization', 'Bearer ' + (await fixtures.bearerToken(second)));
    assert.equal(state.status, 200);
    assert.ok(sameDay(await seen(second, 'alexa'), today()));
    await settle();
    assert.equal((await Account.findById(user._id).lean()).lastSeen.nodeRed, undefined);
    assert.ok(device);
  });

  await t.test('alexa: a command with the skill\'s bearer token', async () => {
    const user = await fixtures.createUser();
    const plug = await fixtures.createDevice(user);
    const token = await fixtures.bearerToken(user);
    // No answer from Node-RED is needed: the record is made when the call arrives
    request(app)
      .post('/api/v1/command2')
      .set('Authorization', 'Bearer ' + token)
      .send({
        directive: {
          header: { namespace: 'Alexa.PowerController', name: 'TurnOn', messageId: 'm-' + plug.endpointId, payloadVersion: '3' },
          endpoint: { endpointId: String(plug.endpointId), scope: { type: 'BearerToken', token } },
          payload: {},
        },
      })
      .timeout(3000)
      .catch(() => {});
    assert.ok(sameDay(await seen(user, 'alexa'), today()));
    // Answer the command so nothing is left waiting
    const topic = 'command/' + user.username + '/' + plug.endpointId;
    for (let i = 0; i < 100 && !broker.published.find((p) => p.topic === topic); i++) await tick();
    broker.emit('message', 'response/' + user.username + '/' + plug.endpointId, Buffer.from(JSON.stringify({ messageId: 'm-' + plug.endpointId, success: true })));
  });

  await t.test('nodeRed (not alexa): the device and state API with the account password', async () => {
    const user = await fixtures.createUser();
    const device = await fixtures.createDevice(user);
    const res = await request(app).get('/api/v1/devices').set('Authorization', fixtures.basicAuth(user));
    assert.equal(res.status, 200);
    assert.ok(sameDay(await seen(user, 'nodeRed'), today()));
    const state = await request(app).get('/api/v1/getstate/' + device.endpointId).set('Authorization', fixtures.basicAuth(user));
    assert.equal(state.status, 200);
    await settle();
    assert.equal((await Account.findById(user._id).lean()).lastSeen.alexa, undefined);
  });

  await t.test('nothing is recorded for a call that fails authentication', async () => {
    const user = await fixtures.createUser();
    const res = await request(app).get('/api/v1/devices').set('Authorization', fixtures.basicAuth(user, 'Wrong-Password-1'));
    assert.equal(res.status, 401);
    await settle();
    assert.equal((await Account.findById(user._id).lean()).lastSeen, undefined);
  });

  await t.test('google: every fulfilment intent with the bearer token', async () => {
    // DISCONNECT removes the tokens of Google's application
    // (removed afterwards: later suites register their own)
    const googleApp = (await fixtures.oauthModels.Application.findOne({ domains: 'oauth-redirect.googleusercontent.com' }))
      ? null
      : await fixtures.createApplication('oauth-redirect.googleusercontent.com');
    try {
    for (const intent of ['action.devices.SYNC', 'action.devices.QUERY', 'action.devices.EXECUTE', 'action.devices.DISCONNECT']) {
      const user = await fixtures.createUser();
      const device = await fixtures.createDevice(user);
      const token = await fixtures.bearerToken(user);
      const payload =
        intent === 'action.devices.QUERY'
          ? { devices: [{ id: String(device.endpointId) }] }
          : intent === 'action.devices.EXECUTE'
          ? { commands: [{ devices: [{ id: String(device.endpointId) }], execution: [{ command: 'action.devices.commands.OnOff', params: { on: true } }] }] }
          : undefined;
      request(app)
        .post('/api/ghome/action')
        .set('Authorization', 'Bearer ' + token)
        .send({ requestId: 'r-' + intent, inputs: [{ intent, payload }] })
        .timeout(3000)
        .catch(() => {});
      assert.ok(sameDay(await seen(user, 'google'), today()), intent);
      if (intent === 'action.devices.EXECUTE') {
        const topic = 'command/' + user.username + '/' + device.endpointId;
        for (let i = 0; i < 100 && !broker.published.find((p) => p.topic === topic); i++) await tick();
        broker.emit('message', 'response/' + user.username + '/' + device.endpointId, Buffer.from(JSON.stringify({ messageId: 'r-' + intent, success: true })));
      }
    }
    } finally {
      // The DISCONNECT is answered before its last step: let it finish first
      await settle();
      if (googleApp) await fixtures.oauthModels.Application.deleteOne({ _id: googleApp._id });
    }
  });

  await t.test('google: a Request Sync after the owner changes devices; not after an administrator\'s change', async () => {
    const fakes = platformFakes(SRC);
    const saved = Object.assign({}, notify.options);
    const { privateKey } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });
    fakes.install();
    homegraph.setServiceAccount({ client_email: 'sa@test-project.iam.gserviceaccount.test', private_key: privateKey });
    notify.options.debounceMs = 20;
    notify.options.maxWaitMs = 200;
    fakes.on('https://accounts.google.com/o/oauth2/token', { status: 200, data: { access_token: 'ya29.fake', expires_in: 3600 } });
    fakes.on('https://homegraph.googleapis.com/v1/devices:requestSync', { status: 200, data: {} });
    try {
      const owner = await fixtures.createUser();
      await Account.updateOne({ _id: owner._id }, { $set: { activeServices: ['Google'] } });
      const device = await fixtures.createDevice(owner);
      notify.changed(owner, device.endpointId);
      await notify.whenIdle();
      assert.ok(sameDay(await seen(owner, 'google'), today()));

      const other = await fixtures.createUser();
      await Account.updateOne({ _id: other._id }, { $set: { activeServices: ['Google'] } });
      const otherDevice = await fixtures.createDevice(other);
      notify.deleted(other, otherDevice.endpointId, { byOwner: false });
      await notify.whenIdle();
      await settle();
      const syncs = fakes.calls.filter((c) => c.url.endsWith('devices:requestSync'));
      assert.equal(syncs.length, 2, 'both changes were sent to Google');
      assert.equal((await Account.findById(other._id).lean()).lastSeen, undefined);
    } finally {
      await notify.whenIdle();
      fakes.restore();
      homegraph.setServiceAccount(null);
      Object.assign(notify.options, saved);
    }
  });

  await t.test('portal: a successful sign-in, not a failed one', async () => {
    const user = await fixtures.createUser();
    await fixtures.login(app, user);
    assert.ok(sameDay(await seen(user, 'portal'), today()));
    const other = await fixtures.createUser();
    await request(app)
      .post('/login')
      .set('Origin', fixtures.SITE_ORIGIN)
      .type('form')
      .send({ username: other.username, password: 'Wrong-Password-1' });
    await settle();
    assert.equal((await Account.findById(other._id).lean()).lastSeen, undefined);
  });

  await t.test('nodeRed: state and response messages on the broker', async () => {
    const user = await fixtures.createUser();
    const light = await fixtures.createDevice(user);
    broker.emit('message', 'state/' + user.username + '/' + light.endpointId, Buffer.from(JSON.stringify({ messageId: 'state-ls', payload: { state: { power: 'ON' } } })));
    assert.ok(sameDay(await seen(user, 'nodeRed'), today()));
    const other = await fixtures.createUser();
    broker.emit('message', 'response/' + other.username + '/1', Buffer.from(JSON.stringify({ messageId: 'none', success: true })));
    assert.ok(sameDay(await seen(other, 'nodeRed'), today()));
  });

  await t.test('firstResponse: set once by the first state or response message, not by availability', async () => {
    const user = await fixtures.createUser();
    const online = Buffer.from(JSON.stringify({ status: 'online' }));
    await lastSeen.noteBrokerMessage('availability/' + user.username + '/c1', online, { retain: false });
    await settle();
    assert.equal((await Account.findById(user._id).lean()).firstResponse, undefined, 'availability only: nodes installed, no flow yet');
    const light = await fixtures.createDevice(user);
    await lastSeen.noteBrokerMessage('response/' + user.username + '/' + light.endpointId, Buffer.from(JSON.stringify({ messageId: 'r1', success: true })), {});
    await settle();
    const first = (await Account.findById(user._id).lean()).firstResponse;
    assert.ok(sameDay(first, today()));
    const earlier = new Date(Date.UTC(2026, 11, 1));
    await Account.updateOne({ _id: user._id }, { $set: { firstResponse: earlier } });
    lastSeen.reset();
    await lastSeen.firstResponse(user.username);
    assert.equal((await Account.findById(user._id).lean()).firstResponse.getTime(), earlier.getTime(), 'never moved once set');
  });

  await t.test('help home: Install the nodes and Your first flow are done from what Node-RED did', async () => {
    const user = await fixtures.createUser();
    const agent = await fixtures.login(app, user);
    const doneSlugs = async () => {
      const html = (await agent.get('/help').expect(200)).text;
      return ['install-nodes', 'first-flow'].filter((slug) => new RegExp('<li class="done"><a href="[^"]*/start/' + slug + '"').test(html));
    };
    assert.deepEqual(await doneSlugs(), []);
    await Account.updateOne({ _id: user._id }, { $set: { 'lastSeen.nodeRed': today() } });
    assert.deepEqual(await doneSlugs(), ['install-nodes']);
    await Account.updateOne({ _id: user._id }, { $set: { firstResponse: today() } });
    assert.deepEqual(await doneSlugs(), ['install-nodes', 'first-flow']);
  });

  await t.test('nodeRed: a live availability "online" message; not a retained, offline or other one', async () => {
    const user = await fixtures.createUser();
    const online = Buffer.from(JSON.stringify({ status: 'online' }));
    assert.equal(await lastSeen.noteBrokerMessage('availability/' + user.username + '/c1', online, { retain: true }), false, 'retained');
    assert.equal(await lastSeen.noteBrokerMessage('availability/' + user.username + '/c1', Buffer.from(''), {}), false, 'offline');
    assert.equal(await lastSeen.noteBrokerMessage('availability/' + user.username + '/c1', Buffer.from('not json'), {}), false);
    assert.equal(await lastSeen.noteBrokerMessage('command/' + user.username + '/1', online, {}), false, 'sent by the web app');
    assert.equal((await Account.findById(user._id).lean()).lastSeen, undefined);
    assert.equal(await lastSeen.noteBrokerMessage('availability/' + user.username + '/c1', online, { retain: false }), true);
    assert.ok(sameDay(await seen(user, 'nodeRed'), today()));
  });

  await t.test('nodeRed: malformed broker messages are not activity and do not stop later ones', async () => {
    const user = await fixtures.createUser();
    const light = await fixtures.createDevice(user);
    const state = 'state/' + user.username + '/' + light.endpointId;
    const response = 'response/' + user.username + '/' + light.endpointId;
    const availability = 'availability/' + user.username + '/c1';
    const bad = [
      [state, Buffer.from('not json')],
      [state, Buffer.from('null')],
      [state, Buffer.from('[1]')],
      [state, Buffer.alloc(0), { retain: true }], // a retained state message cleared
      [state, Buffer.from(JSON.stringify({ messageId: 'big', payload: { pad: 'x'.repeat(70 * 1024) } }))],
      [response, Buffer.from('{"messageId":')],
      [response, Buffer.alloc(0)],
      ['state/' + user.username, Buffer.from('{}')],
      [state + '/extra', Buffer.from('{}')],
      ['response/' + user.username + '/' + 'x'.repeat(300), Buffer.from('{}')],
      [availability, Buffer.from(JSON.stringify({ status: 'online', pad: 'x'.repeat(17 * 1024) }))],
      [availability, Buffer.from('not json')],
      ['availability/' + user.username + '/' + 'c'.repeat(200), Buffer.from('{"status":"online"}')],
    ];
    for (const [topic, payload, packet] of bad) {
      assert.doesNotThrow(() => broker.emit('message', topic, payload, packet || {}), topic);
      assert.equal(await lastSeen.noteBrokerMessage(topic, payload, packet || {}), false, topic);
    }
    await settle();
    assert.equal((await Account.findById(user._id).lean()).lastSeen, undefined, 'nothing recorded');
    broker.emit('message', state, Buffer.from(JSON.stringify({ messageId: 'state-ok', payload: { state: { power: 'ON' } } })), {});
    assert.ok(sameDay(await seen(user, 'nodeRed'), today()), 'a later valid message is recorded');
  });

  // Failures

  await t.test('a failing write is counted and never reaches the request', async () => {
    const user = await fixtures.createUser();
    await fixtures.createDevice(user);
    const token = await fixtures.bearerToken(user);
    const realUpdateOne = Account.updateOne;
    const before = lastSeen.stats.failed;
    let calls = 0;
    Account.updateOne = function (filter, update) {
      if (update && update.$max) {
        calls += 1;
        return { exec: () => Promise.reject(new Error('database unavailable')) };
      }
      return realUpdateOne.apply(this, arguments);
    };
    try {
      const res = await request(app).get('/api/v1/devices').set('Authorization', 'Bearer ' + token);
      assert.equal(res.status, 200);
      assert.equal(res.body.length, 1);
      await settle();
      assert.equal(calls, 1);
      assert.equal(lastSeen.stats.failed - before, 1);
      // Not retried today: one failure is one write
      const again = await request(app).get('/api/v1/devices').set('Authorization', 'Bearer ' + token);
      assert.equal(again.status, 200);
      await settle();
      assert.equal(calls, 1);
    } finally {
      Account.updateOne = realUpdateOne;
    }
  });

  await t.test('a write that throws at once never reaches the request either', async () => {
    const user = await fixtures.createUser();
    const realUpdateOne = Account.updateOne;
    Account.updateOne = function (filter, update) {
      if (update && update.$max) throw new Error('cannot build the update');
      return realUpdateOne.apply(this, arguments);
    };
    try {
      const agent = await fixtures.login(app, user);
      assert.ok(agent, 'sign-in still succeeds');
      broker.emit('message', 'response/' + user.username + '/1', Buffer.from(JSON.stringify({ messageId: 'none', success: true })));
    } finally {
      Account.updateOne = realUpdateOne;
    }
  });

  await t.test('a write that never answers does not hold the request', async () => {
    const user = await fixtures.createUser();
    const token = await fixtures.bearerToken(user);
    const realUpdateOne = Account.updateOne;
    Account.updateOne = function (filter, update) {
      if (update && update.$max) return { exec: () => new Promise(() => {}) };
      return realUpdateOne.apply(this, arguments);
    };
    try {
      const res = await request(app).get('/api/v1/devices').set('Authorization', 'Bearer ' + token).timeout(2000);
      assert.equal(res.status, 200);
    } finally {
      Account.updateOne = realUpdateOne;
    }
  });

  await t.test('the Accounts page shows the latest day, and each source in the open row', async () => {
    const service = await Account.findOne({ username: process.env.MQTT_USER });
    const user = await fixtures.createUser();
    await Account.updateOne(
      { _id: user._id },
      { $set: { 'lastSeen.alexa': new Date('2026-05-01T00:00:00Z'), 'lastSeen.nodeRed': new Date('2026-05-03T00:00:00Z') } }
    );
    assert.equal(lastSeen.latestOf({ alexa: new Date('2026-05-01'), nodeRed: new Date('2026-05-03') }).toISOString(), '2026-05-03T00:00:00.000Z');
    assert.equal(lastSeen.latestOf(undefined), undefined);
    const agent = await fixtures.login(app, service, process.env.MQTT_PASSWORD);
    const html = (await agent.get('/admin/users?q=' + encodeURIComponent(user.username))).text;
    assert.match(html, /aria-sort="descending"><a [^>]*>Last active/);
    const row = html.slice(html.indexOf('>' + user.username + '<'));
    assert.match(row, /<td class="nowrap">3 May( 2026)?<\/td>/);
    const detail = row.slice(row.indexOf('class="detail"'));
    assert.match(detail, /Alexa last seen<\/dt><dd>1 May 2026</);
    assert.match(detail, /Google last seen<\/dt><dd>–</);
    assert.match(detail, /Bridge last seen<\/dt><dd>3 May 2026</);
    assert.match(detail, /Last sign-in<\/dt><dd>–</);
  });
};
