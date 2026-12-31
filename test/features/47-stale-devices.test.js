'use strict';
// Devices Alexa or Google still lists after they were deleted here
// (services/stale-devices.js): Alexa gets a 404 (NO_SUCH_ENDPOINT in the
// skill) and a DeleteReport is queued for that endpoint; Google gets
// deviceNotFound and one Request Sync is queued; both rate-limited per
// account and counted as unknownDevice, on the user's side.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

module.exports = async (t, { app, fixtures, SRC }) => {
  const stale = require(path.join(SRC, 'services', 'stale-devices'));
  const { createStaleDevices, WINDOW_MS, MAX_IDS } = stale;
  const notify = require(path.join(SRC, 'services', 'notify'));
  const usage = require(path.join(SRC, 'services', 'usage'));
  const metrics = require(path.join(SRC, 'services', 'metrics'));
  const day = () => usage.pendingCounts()[usage.dayOf(new Date())] || {};
  const count = (key) => day()[key] || 0;

  function setup() {
    const s = { time: 1e12, alexa: [], google: [] };
    s.d = createStaleDevices({
      now: () => s.time,
      notify: () => ({
        staleAlexa: (user, ids) => s.alexa.push(...ids),
        resyncGoogle: (user) => s.google.push(String(user._id)),
      }),
    });
    return s;
  }

  await t.test(
    'Alexa: each endpoint once an hour, at most 20 an hour per account',
    () => {
      const s = setup();
      const user = { _id: 'a1' };
      assert.equal(s.d.alexa(user, '7'), true);
      assert.equal(s.d.alexa(user, 7), false, 'the same endpoint');
      assert.equal(s.d.alexa(user, 'not-a-device'), false);
      for (let i = 100; i < 140; i += 1) s.d.alexa(user, i);
      assert.equal(s.alexa.length, MAX_IDS);
      assert.ok(s.d.summary().alexaLimited > 0);
      // Another account has its own limit
      assert.equal(s.d.alexa({ _id: 'a2' }, '7'), true);
      s.time += WINDOW_MS;
      assert.equal(s.d.alexa(user, '7'), true, 'a new hour');
    }
  );

  await t.test('Google: one Request Sync an hour per account', () => {
    const s = setup();
    const user = { _id: 'g1' };
    assert.equal(s.d.google(user), true);
    assert.equal(s.d.google(user), false);
    s.time += WINDOW_MS - 1;
    assert.equal(s.d.google(user), false);
    s.time += 1;
    assert.equal(s.d.google(user), true);
    assert.deepEqual(s.google, ['g1', 'g1']);
  });

  await t.test('memory is bounded and an account can be forgotten', () => {
    const s = { time: 1e12 };
    const d = createStaleDevices({
      now: () => s.time,
      maxAccounts: 3,
      notify: () => ({ staleAlexa() {}, resyncGoogle() {} }),
    });
    for (let i = 0; i < 10; i += 1) d.alexa({ _id: 'x' + i }, '1');
    assert.equal(d.summary().accounts, 3);
    d.forget('x9');
    assert.equal(d.summary().accounts, 2);
  });

  await t.test(
    'unknownDevice is a user-side outcome answered without Node-RED',
    () => {
      assert.ok(usage.OUTCOMES.includes('unknownDevice'));
      assert.ok(metrics.EARLY_OUTCOMES.has('unknownDevice'));
    }
  );

  // Through the app, with notify's two calls recorded
  const saved = {
    staleAlexa: notify.staleAlexa,
    resyncGoogle: notify.resyncGoogle,
  };
  const calls = { alexa: [], google: [] };
  notify.staleAlexa = (user, ids) =>
    calls.alexa.push([String(user._id), ids.map(String)]);
  notify.resyncGoogle = (user) => calls.google.push(String(user._id));
  try {
    const user = await fixtures.createUser();
    const plug = await fixtures.createDevice(user, {
      friendlyName: 'Stale Plug',
      capabilities: ['PowerController'],
      displayCategories: ['SMARTPLUG'],
    });
    const token = await fixtures.bearerToken(user);
    const gone = String(Number(plug.endpointId) + 1000);

    await t.test(
      'Alexa: a command to a deleted device answers 404 and queues a DeleteReport once',
      async () => {
        const before = count(
          'commands.alexa.PowerController:TurnOn.unknownDevice'
        );
        const command = (messageId) =>
          request(app)
            .post('/api/v1/command2')
            .set('Authorization', 'Bearer ' + token)
            .send({
              directive: {
                header: {
                  namespace: 'Alexa.PowerController',
                  name: 'TurnOn',
                  payloadVersion: '3',
                  messageId,
                  correlationToken: 'c',
                },
                endpoint: {
                  scope: { type: 'BearerToken', token },
                  endpointId: gone,
                  cookie: {},
                },
                payload: {},
              },
            });
        assert.equal((await command('stale-1')).status, 404);
        assert.equal((await command('stale-2')).status, 404);
        assert.deepEqual(calls.alexa, [[String(user._id), [gone]]]);
        assert.equal(
          count('commands.alexa.PowerController:TurnOn.unknownDevice'),
          before + 2
        );
      }
    );

    await t.test(
      'Alexa: a ReportState for a deleted device answers 404; the add-in reading one does not report',
      async () => {
        const other = String(Number(plug.endpointId) + 2000);
        const res = await request(app)
          .get('/api/v1/getstate/' + other)
          .set('Authorization', 'Bearer ' + token);
        assert.equal(res.status, 404);
        assert.deepEqual(calls.alexa.at(-1), [String(user._id), [other]]);
        const n = calls.alexa.length;
        const basic = await request(app)
          .get('/api/v1/getstate/' + String(Number(plug.endpointId) + 3000))
          .set('Authorization', fixtures.basicAuth(user));
        assert.equal(basic.status, 404);
        assert.equal(calls.alexa.length, n);
      }
    );

    await t.test(
      'Google: EXECUTE and QUERY for a deleted device answer deviceNotFound and queue one Request Sync',
      async () => {
        const execute = await request(app)
          .post('/api/ghome/action')
          .set('Authorization', 'Bearer ' + token)
          .send({
            requestId: 'stale-g1',
            inputs: [
              {
                intent: 'action.devices.EXECUTE',
                payload: {
                  commands: [
                    {
                      devices: [{ id: gone }],
                      execution: [
                        {
                          command: 'action.devices.commands.OnOff',
                          params: { on: true },
                        },
                      ],
                    },
                  ],
                },
              },
            ],
          });
        assert.equal(execute.status, 200);
        assert.deepEqual(execute.body.payload.commands, [
          { ids: [gone], status: 'ERROR', errorCode: 'deviceNotFound' },
        ]);
        const query = await request(app)
          .post('/api/ghome/action')
          .set('Authorization', 'Bearer ' + token)
          .send({
            requestId: 'stale-g2',
            inputs: [
              {
                intent: 'action.devices.QUERY',
                payload: { devices: [{ id: gone }] },
              },
            ],
          });
        assert.equal(
          query.body.payload.devices[gone].errorCode,
          'deviceNotFound'
        );
        assert.deepEqual(calls.google, [String(user._id)], 'once an hour');
        assert.ok(
          count('commands.google.OnOff.unknownDevice') +
            count('commands.google.other.unknownDevice') >=
            1
        );
      }
    );
  } finally {
    Object.assign(notify, saved);
  }

  await t.test(
    'notify: a stale Alexa endpoint sends only a DeleteReport; a resync only a Request Sync',
    async () => {
      const user = await fixtures.createUser();
      notify.staleAlexa(user, [5]);
      notify.resyncGoogle(user);
      await notify.whenIdle();
      // Neither platform is linked: both skipped, and Node-RED gets nothing
      assert.ok(notify.stats.alexa.skipped + notify.stats.google.skipped >= 2);
    }
  );
};
