'use strict';
// Linking the Alexa skill sends the account's device list. Alexa no longer
// sends a Discover directive when the person asks it to discover devices,
// so after a successful AcceptGrant (first link or relink) the account's
// whole Alexa inventory goes out as AddOrUpdateReport (notify.js linked),
// through the same path as the superuser's resend, after the AcceptGrant
// answer and never holding it up. The same code again (a replay) sends
// nothing more; an account without devices sends nothing.
// Amazon is replaced by fakes (test/platform-fakes.js).
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');
const { Writable } = require('stream');
const platformFakes = require('../platform-fakes');

module.exports = async (t, { app, fixtures, SRC }) => {
  const fakes = platformFakes(SRC);
  const notify = require(path.join(SRC, 'services', 'notify'));
  const alexaDiscovery = require(path.join(SRC, 'services', 'alexa-discovery'));
  const AlexaAuth = fixtures.model('alexa-auth');
  const { Account, Devices } = fixtures;

  // Sends left by earlier suites go first
  await notify.whenIdle();
  const saved = Object.assign({}, notify.options);

  const reports = () =>
    fakes.calls.filter((c) => c.url === fakes.GATEWAY.EU && c.data.event.header.name === 'AddOrUpdateReport');
  const lwaCalls = () => fakes.calls.filter((c) => c.url === fakes.LWA);
  const accessToken = async (user) => (await AlexaAuth.AlexaAuthAccessToken.findOne({ user: user._id })).token;
  const gateway = require(path.join(SRC, 'services', 'alexa-gateway'));
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  /** Answer gateway events by name (AddOrUpdateReport, DeleteReport). */
  const byName = (answers) => (call) => answers[call.data.event.header.name] || { status: 202, data: '' };
  const deleteReports = () =>
    fakes.calls.filter((c) => c.url === fakes.GATEWAY.EU && c.data.event.header.name === 'DeleteReport');

  async function scenario(fn, options) {
    // Grant codes are unique (as Amazon's are)
    await AlexaAuth.AlexaAuthGrantCode.deleteMany({ code: /^link-/ });
    fakes.install(options);
    notify.options.debounceMs = 20;
    notify.options.maxWaitMs = 200;
    notify.options.linkDelayMs = 30;
    fakes.on(fakes.GATEWAY.EU, { status: 202, data: '' });
    try {
      await fn();
    } finally {
      await notify.whenIdle();
      fakes.restore();
      Object.assign(notify.options, saved);
    }
  }

  async function acceptGrant(user, code) {
    const token = await fixtures.bearerToken(user);
    return request(app)
      .post('/api/v1/authorization')
      .set('Authorization', 'Bearer ' + token)
      .send({
        directive: {
          header: { namespace: 'Alexa.Authorization', name: 'AcceptGrant', messageId: 'ag-' + code, payloadVersion: '3' },
          payload: { grant: { type: 'OAuth2.AuthorizationCode', code }, grantee: { type: 'BearerToken', token } },
        },
        awsRegion: 'eu-west-1',
      });
  }
  const answered = (res) => res.body.event.header.name;

  function captureLogs() {
    const winston = require(require.resolve('winston', { paths: [SRC] }));
    const logger = require(path.join(SRC, 'loaders', 'logger'));
    const lines = [];
    const capture = new winston.transports.Stream({
      level: 'silly',
      format: winston.format.simple(),
      stream: new Writable({
        write(chunk, encoding, done) {
          lines.push(chunk.toString());
          done();
        },
      }),
    });
    logger.add(capture);
    return { lines, stop: () => logger.remove(capture) };
  }

  await t.test('first link: one AddOrUpdateReport with every device, after the answer, with the new token; counts only in the log', async () => {
    await scenario(async () => {
      const user = await fixtures.createUser();
      const lamp = await fixtures.createDevice(user, { friendlyName: 'Hall Lamp' });
      const plug = await fixtures.createDevice(user, { friendlyName: 'Desk Plug' });
      const tokens = fakes.lwaTokens();
      fakes.on(fakes.LWA, tokens);
      notify.options.linkDelayMs = 300;
      const logs = captureLogs();
      try {
        const res = await acceptGrant(user, 'link-first');
        assert.equal(answered(res), 'AcceptGrant.Response');
        assert.equal(reports().length, 0, 'nothing sent before the answer');
        await notify.whenIdle();
      } finally {
        logs.stop();
      }
      assert.equal(reports().length, 1, 'one AddOrUpdateReport');
      const event = reports()[0].data.event;
      assert.deepEqual(
        event.payload.endpoints.map((e) => e.endpointId).sort(),
        [String(lamp.endpointId), String(plug.endpointId)].sort()
      );
      assert.equal(event.payload.scope.token, tokens.data.access_token);
      const line = logs.lines.find((l) => l.includes('Alexa device list after link'));
      assert.ok(line, 'logged');
      assert.match(line, /endpoints.*2/);
      // The lines of the exchange and the send (request logging elsewhere
      // is not part of this change)
      const sending = logs.lines.filter((l) => l.includes('[Notify]') || l.includes('[Alexa Gateway]'));
      assert.ok(sending.length >= 2);
      for (const secret of [user.username, user.email, 'Hall Lamp', tokens.data.access_token, tokens.data.refresh_token, 'link-first']) {
        assert.ok(!sending.some((l) => l.includes(secret)), 'not in the log: ' + secret);
      }
    });
  });

  await t.test('relink: the device list is sent again with the new link\'s token', async () => {
    await scenario(async () => {
      const user = await fixtures.createUser();
      const lamp = await fixtures.createDevice(user);
      fakes.on(fakes.LWA, fakes.lwaTokens());
      assert.equal(answered(await acceptGrant(user, 'link-relink-1')), 'AcceptGrant.Response');
      await notify.whenIdle();
      const relinked = fakes.lwaTokens();
      fakes.on(fakes.LWA, relinked);
      assert.equal(answered(await acceptGrant(user, 'link-relink-2')), 'AcceptGrant.Response');
      await notify.whenIdle();
      assert.equal(lwaCalls().length, 2);
      assert.equal(reports().length, 2, 'one AddOrUpdateReport per link');
      const last = reports()[1].data.event;
      assert.deepEqual(last.payload.endpoints.map((e) => e.endpointId), [String(lamp.endpointId)]);
      assert.equal(last.payload.scope.token, relinked.data.access_token);
      assert.equal(await accessToken(user), relinked.data.access_token);
    });
  });

  await t.test('the same AcceptGrant again (a replay) sends nothing more', async () => {
    await scenario(async () => {
      const user = await fixtures.createUser();
      await fixtures.createDevice(user);
      fakes.on(fakes.LWA, fakes.lwaTokens());
      const links = notify.stats.links;
      assert.equal(answered(await acceptGrant(user, 'link-replay')), 'AcceptGrant.Response');
      await notify.whenIdle();
      assert.equal(answered(await acceptGrant(user, 'link-replay')), 'AcceptGrant.Response');
      await notify.whenIdle();
      assert.equal(lwaCalls().length, 1, 'exchanged once');
      assert.equal(notify.stats.links - links, 1, 'one link recorded');
      assert.equal(reports().length, 1, 'one AddOrUpdateReport');
    });
  });

  await t.test('an account with no devices sends nothing', async () => {
    await scenario(async () => {
      const user = await fixtures.createUser();
      fakes.on(fakes.LWA, fakes.lwaTokens());
      assert.equal(answered(await acceptGrant(user, 'link-empty')), 'AcceptGrant.Response');
      await notify.whenIdle();
      assert.ok((await Account.findById(user._id)).activeServices.includes('Amazon'));
      assert.equal(fakes.calls.filter((c) => c.url.endsWith('/v3/events')).length, 0);
    });
  });

  await t.test('a send Alexa refuses, or one with no answer, is logged; AcceptGrant still answers success', async () => {
    await scenario(async () => {
      for (const [code, answer] of [
        ['link-refused', { status: 400, data: { payload: { code: 'INVALID_REQUEST_EXCEPTION', description: 'bad' } } }],
        ['link-down', { reject: 'ETIMEDOUT' }],
      ]) {
        fakes.calls.length = 0;
        const user = await fixtures.createUser();
        await fixtures.createDevice(user);
        fakes.on(fakes.LWA, fakes.lwaTokens());
        fakes.on(fakes.GATEWAY.EU, answer);
        const failed = notify.stats.alexa.failed;
        const logs = captureLogs();
        try {
          const res = await acceptGrant(user, code);
          assert.equal(answered(res), 'AcceptGrant.Response', code);
          assert.ok((await Account.findById(user._id)).activeServices.includes('Amazon'), code);
          await notify.whenIdle();
        } finally {
          logs.stop();
        }
        const sending = logs.lines.filter((l) => l.includes('[Notify]') || l.includes('[Alexa Gateway]'));
        assert.ok(sending.some((l) => l.includes('Alexa device list after link')), code + ': outcome logged');
        const device = await Devices.findOne({ username: user.username });
        for (const secret of [user.username, device.friendlyName, code, await accessToken(user)]) {
          assert.ok(!sending.some((l) => l.includes(secret)), code + ': not in the log: ' + secret);
        }
        assert.ok(reports().length >= 1, code + ': sent');
        assert.equal(notify.stats.alexa.failed - failed, 1, code + ': counted as failed');
        // The link is kept (our own mistake or an outage unlinks nobody)
        assert.ok(await AlexaAuth.AlexaAuthGrantCode.exists({ user: user._id, code }), code);
      }
    });
  });

  await t.test('a failed AcceptGrant, or one without Login with Amazon credentials, sends nothing', async () => {
    await scenario(async () => {
      const user = await fixtures.createUser();
      await fixtures.createDevice(user);
      fakes.on(fakes.LWA, { status: 400, data: { error: 'invalid_grant' } });
      assert.equal((await acceptGrant(user, 'link-refused-code')).body.event.payload.type, 'ACCEPT_GRANT_FAILED');
      await notify.whenIdle();
      assert.equal(reports().length, 0);
    });
    await scenario(async () => {
      const user = await fixtures.createUser();
      await fixtures.createDevice(user);
      assert.equal(answered(await acceptGrant(user, 'link-no-credentials')), 'AcceptGrant.Response');
      await notify.whenIdle();
      assert.equal(fakes.calls.length, 0, 'no call to Amazon');
    }, { alexaCredentials: false });
  });

  await t.test('within the limits the sender applies: at most 300 devices, split by payload size', async () => {
    await scenario(async () => {
      const user = await fixtures.createUser();
      const docs = [];
      for (let i = 1; i <= 302; i++) {
        docs.push({
          username: user.username,
          endpointId: 950000 + i,
          friendlyName: ('Living room ceiling lamp ' + i + ' ').padEnd(128, 'x'),
          description: 'D'.repeat(128),
          capabilities: ['PowerController'],
          displayCategories: ['LIGHT'],
          reportState: false,
          attributes: {},
        });
      }
      await Devices.insertMany(docs);
      fakes.on(fakes.LWA, fakes.lwaTokens());
      assert.equal(answered(await acceptGrant(user, 'link-many')), 'AcceptGrant.Response');
      await notify.whenIdle();
      const sent = reports().flatMap((c) => c.data.event.payload.endpoints.map((e) => e.endpointId));
      assert.deepEqual(sent, docs.slice(0, 300).map((d) => String(d.endpointId)), 'the first 300 by endpointId');
      assert.ok(reports().length > 1, 'split by size');
      for (const c of reports()) {
        assert.ok(c.data.event.payload.endpoints.length <= alexaDiscovery.MAX_ENDPOINTS);
        assert.ok(Buffer.byteLength(JSON.stringify(c.data)) <= alexaDiscovery.MAX_EVENT_BYTES);
      }
    });
  });

  await t.test('a device change during the wait is sent at its own time, and the list still waits for the link delay', async () => {
    for (const debounceMs of [20, 0]) {
      await scenario(async () => {
        const user = await fixtures.createUser();
        const lamp = await fixtures.createDevice(user);
        fakes.on(fakes.LWA, fakes.lwaTokens());
        notify.options.linkDelayMs = 400;
        notify.options.debounceMs = debounceMs;
        assert.equal(answered(await acceptGrant(user, 'link-change-' + debounceMs)), 'AcceptGrant.Response');
        const added = await fixtures.createDevice(user);
        notify.changed(await Account.findById(user._id), added.endpointId);
        await sleep(200);
        assert.equal(reports().length, 1, debounceMs + ': the change, not held for the link');
        assert.deepEqual(reports()[0].data.event.payload.endpoints.map((e) => e.endpointId), [String(added.endpointId)]);
        await notify.whenIdle();
        assert.equal(reports().length, 2, debounceMs + ': then the list');
        assert.deepEqual(
          reports()[1].data.event.payload.endpoints.map((e) => e.endpointId).sort(),
          [String(lamp.endpointId), String(added.endpointId)].sort()
        );
      });
    }
  });

  await t.test('two links in the wait are one send, with the newest link\'s token', async () => {
    await scenario(async () => {
      const user = await fixtures.createUser();
      await fixtures.createDevice(user);
      notify.options.linkDelayMs = 150;
      fakes.on(fakes.LWA, fakes.lwaTokens());
      assert.equal(answered(await acceptGrant(user, 'link-quick-1')), 'AcceptGrant.Response');
      const newest = fakes.lwaTokens();
      fakes.on(fakes.LWA, newest);
      assert.equal(answered(await acceptGrant(user, 'link-quick-2')), 'AcceptGrant.Response');
      await notify.whenIdle();
      assert.equal(reports().length, 1);
      assert.equal(reports()[0].data.event.payload.scope.token, newest.data.access_token);
    });
  });

  await t.test('the same AcceptGrant twice at once: one exchange and one send', async () => {
    await scenario(async () => {
      const user = await fixtures.createUser();
      await fixtures.createDevice(user);
      const exchange = fakes.held();
      fakes.on(fakes.LWA, exchange.reply);
      const both = Promise.all([acceptGrant(user, 'link-twice'), acceptGrant(user, 'link-twice')]);
      await exchange.arrived;
      exchange.release(fakes.lwaTokens());
      const answers = await both;
      assert.deepEqual(answers.map(answered), ['AcceptGrant.Response', 'AcceptGrant.Response']);
      await notify.whenIdle();
      assert.equal(lwaCalls().length, 1, 'one exchange');
      assert.equal(reports().length, 1, 'one AddOrUpdateReport');
    });
  });

  await t.test('a link while a change is being sent: the list follows once that send is answered', async () => {
    await scenario(async () => {
      const user = await fixtures.createUser();
      const lamp = await fixtures.createDevice(user);
      fakes.on(fakes.LWA, fakes.lwaTokens());
      assert.equal(answered(await acceptGrant(user, 'link-busy-1')), 'AcceptGrant.Response');
      await notify.whenIdle();
      // A change whose send is held at the gateway
      const held = fakes.held();
      fakes.on(fakes.GATEWAY.EU, [held.reply, { status: 202, data: '' }]);
      notify.changed(await Account.findById(user._id), lamp.endpointId);
      await held.arrived;
      fakes.on(fakes.LWA, fakes.lwaTokens());
      assert.equal(answered(await acceptGrant(user, 'link-busy-2')), 'AcceptGrant.Response');
      try {
        await sleep(100);
        assert.equal(reports().length, 2, 'the first list and the held change only');
      } finally {
        held.release({ status: 202, data: '' });
      }
      await notify.whenIdle();
      assert.equal(reports().length, 3, 'then the list');
      assert.equal(reports()[2].data.event.payload.scope.token, await accessToken(user));
    });
  });

  await t.test('a delete in the wait is sent first, and a refused delete does not hold back the list', async () => {
    await scenario(async () => {
      const user = await fixtures.createUser();
      const kept = await fixtures.createDevice(user);
      const gone = await fixtures.createDevice(user);
      fakes.on(fakes.LWA, fakes.lwaTokens());
      fakes.on(fakes.GATEWAY.EU, byName({ DeleteReport: { status: 400, data: { payload: { code: 'INVALID_REQUEST_EXCEPTION', description: 'bad' } } } }));
      notify.options.linkDelayMs = 150;
      assert.equal(answered(await acceptGrant(user, 'link-delete')), 'AcceptGrant.Response');
      // Deleted during the wait, before the delete's own send
      notify.options.debounceMs = 1000;
      await Devices.deleteOne({ _id: gone._id });
      notify.deleted(await Account.findById(user._id), gone.endpointId);
      const failed = notify.stats.alexa.failed;
      await notify.whenIdle();
      assert.equal(deleteReports().length, 1);
      assert.deepEqual(deleteReports()[0].data.event.payload.endpoints, [{ endpointId: String(gone.endpointId) }]);
      assert.equal(reports().length, 1, 'the list is still sent');
      assert.deepEqual(reports()[0].data.event.payload.endpoints.map((e) => e.endpointId), [String(kept.endpointId)]);
      assert.ok(fakes.calls.indexOf(deleteReports()[0]) < fakes.calls.indexOf(reports()[0]), 'delete first');
      assert.equal(notify.stats.alexa.failed - failed, 1, 'counted as failed');
    });
  });

  await t.test('a delete send that throws: logged by its category only, and the list is still sent', async () => {
    await scenario(async () => {
      const user = await fixtures.createUser();
      const kept = await fixtures.createDevice(user);
      const gone = await fixtures.createDevice(user);
      fakes.on(fakes.LWA, fakes.lwaTokens());
      notify.options.linkDelayMs = 150;
      notify.options.debounceMs = 1000;
      assert.equal(answered(await acceptGrant(user, 'link-throws')), 'AcceptGrant.Response');
      await Devices.deleteOne({ _id: gone._id });
      notify.deleted(await Account.findById(user._id), gone.endpointId);
      const original = alexaDiscovery.sendDiscoveryReportsAsync;
      alexaDiscovery.sendDiscoveryReportsAsync = function (account, what) {
        if (what.deleted && what.deleted.length) {
          return Promise.reject(new Error('failed for ' + user.username + ' ' + kept.friendlyName));
        }
        return original.apply(this, arguments);
      };
      const failed = notify.stats.alexa.failed;
      const logs = captureLogs();
      try {
        await notify.whenIdle();
      } finally {
        logs.stop();
        alexaDiscovery.sendDiscoveryReportsAsync = original;
      }
      assert.equal(reports().length, 1, 'the list is still sent');
      assert.deepEqual(reports()[0].data.event.payload.endpoints.map((e) => e.endpointId), [String(kept.endpointId)]);
      assert.equal(notify.stats.alexa.failed - failed, 1, 'counted as failed');
      const line = logs.lines.find((l) => l.includes('Alexa device list after link'));
      assert.match(line, /DeleteReport:error Error/);
      assert.ok(!logs.lines.some((l) => l.includes(user.username) || l.includes(kept.friendlyName)), 'no message in the log');
    });
  });

  await t.test('the last device deleted in the wait: a DeleteReport and no AddOrUpdateReport', async () => {
    await scenario(async () => {
      const user = await fixtures.createUser();
      const only = await fixtures.createDevice(user);
      fakes.on(fakes.LWA, fakes.lwaTokens());
      notify.options.linkDelayMs = 150;
      notify.options.debounceMs = 1000;
      assert.equal(answered(await acceptGrant(user, 'link-last')), 'AcceptGrant.Response');
      await Devices.deleteOne({ _id: only._id });
      notify.deleted(await Account.findById(user._id), only.endpointId);
      await notify.whenIdle();
      assert.equal(deleteReports().length, 1);
      assert.equal(reports().length, 0);
    });
  });

  await t.test('a relink while the list is being sent: sent again once that send is answered, with the new token', async () => {
    await scenario(async () => {
      const user = await fixtures.createUser();
      await fixtures.createDevice(user);
      const held = fakes.held();
      fakes.on(fakes.GATEWAY.EU, [held.reply, { status: 202, data: '' }]);
      fakes.on(fakes.LWA, fakes.lwaTokens());
      assert.equal(answered(await acceptGrant(user, 'link-held-1')), 'AcceptGrant.Response');
      await held.arrived;
      const relinked = fakes.lwaTokens();
      fakes.on(fakes.LWA, relinked);
      assert.equal(answered(await acceptGrant(user, 'link-held-2')), 'AcceptGrant.Response');
      try {
        await sleep(100);
        assert.equal(reports().length, 1, 'waits for the send in flight');
      } finally {
        held.release({ status: 202, data: '' });
      }
      await notify.whenIdle();
      assert.equal(reports().length, 2);
      assert.equal(reports()[1].data.event.payload.scope.token, relinked.data.access_token);
    });
  });

  await t.test('a database error while planning the list: tried again, and sent once', async () => {
    await scenario(async () => {
      notify.options.retryBaseMs = 10;
      const user = await fixtures.createUser();
      await fixtures.createDevice(user);
      fakes.on(fakes.LWA, fakes.lwaTokens());
      assert.equal(answered(await acceptGrant(user, 'link-db')), 'AcceptGrant.Response');
      // The account lookup of the plan fails twice, then works
      const original = Account.findById;
      let failures = 2;
      Account.findById = function (...args) {
        if (failures > 0 && String(args[0]) === String(user._id)) {
          failures -= 1;
          return Promise.reject(new Error('lookup failed for ' + user.username));
        }
        return original.apply(this, args);
      };
      const retried = notify.stats.retried;
      const logs = captureLogs();
      try {
        await notify.whenIdle();
      } finally {
        logs.stop();
        Account.findById = original;
      }
      assert.equal(failures, 0);
      assert.equal(notify.stats.retried - retried, 2);
      assert.equal(reports().length, 1, 'sent once');
      assert.ok(!logs.lines.some((l) => l.includes(user.username)), 'the error message is not logged');
    });
  });

  await t.test('unlinked during the wait: nothing is sent, and the skip is logged', async () => {
    await scenario(async () => {
      const user = await fixtures.createUser();
      await fixtures.createDevice(user);
      fakes.on(fakes.LWA, fakes.lwaTokens());
      notify.options.linkDelayMs = 100;
      assert.equal(answered(await acceptGrant(user, 'link-unlinked')), 'AcceptGrant.Response');
      await gateway.unlinkAsync(user);
      const logs = captureLogs();
      try {
        await notify.whenIdle();
      } finally {
        logs.stop();
      }
      assert.equal(fakes.calls.filter((c) => c.url.endsWith('/v3/events')).length, 0);
      assert.ok(logs.lines.some((l) => l.includes('Alexa device list after link') && l.includes('not linked')));
    });
  });

  await t.test('a shutdown in the wait sends the list at once', async () => {
    await scenario(async () => {
      const user = await fixtures.createUser();
      await fixtures.createDevice(user);
      fakes.on(fakes.LWA, fakes.lwaTokens());
      notify.options.linkDelayMs = 60000;
      assert.equal(answered(await acceptGrant(user, 'link-drain')), 'AcceptGrant.Response');
      const started = Date.now();
      await notify.drainAsync();
      assert.ok(Date.now() - started < 5000);
      assert.equal(reports().length, 1);
    });
  });
};
