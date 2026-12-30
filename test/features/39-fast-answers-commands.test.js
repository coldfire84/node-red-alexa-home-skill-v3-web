'use strict';
// Early answers through the app (services/fast-answers.js): Alexa
// /command2 answers 503 with the error the Lambda maps (SERVICE,
// BRIDGE_UNREACHABLE, ENDPOINT_UNREACHABLE) and still publishes the command
// (not for rule 1); Google EXECUTE gives the device its ERROR at once in a
// single HTTP 200 answer, mixed with the other devices' results; outcomes
// are counted (bridgeOffline, deviceOffline, notAnswering, failed) and left
// out of the latency histograms; log mode answers as before; an answer to a
// command answered early is counted as contradicted; timeouts reach rule 7;
// QUERY and ReportState are unchanged.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const MINUTE = 60 * 1000;
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

module.exports = async (t, { app, broker, fixtures, SRC }) => {
  const fa = require(path.join(SRC, 'services', 'fast-answers'));
  const usage = require(path.join(SRC, 'services', 'usage'));
  const { ongoingCommands } = require(path.join(SRC, 'loaders', 'mqtt'));
  const saved = Object.assign({}, fa.settings);
  const savedTimedOut = fa.timedOut;
  const s = { fast: 'on', silent: 'off', offset: 0 };
  const legacy = [];
  Object.assign(fa.settings, {
    fastMode: () => s.fast,
    silentMode: () => s.silent,
    now: () => Date.now() + s.offset,
    installRecords: { enabled: () => true, loadAsync: async () => [], noteLegacy: (u) => legacy.push(u) },
    recentIncident: () => false,
    subscriptionState: () => ({ 'availability/+/+': { state: 'granted' } }),
  });
  const send = (topic, payload, retain = false) =>
    broker.emit('message', topic, payload === null ? Buffer.alloc(0) : Buffer.from(typeof payload === 'string' ? payload : JSON.stringify(payload)), { retain });
  const online = (user, id, devices) => send('availability/' + user.username + '/' + id, { status: 'online', schema: 1, version: '0.5.0', devices: devices.map(String) });
  const offline = (user, id) => send('availability/' + user.username + '/' + id, null);
  const day = () => usage.pendingCounts()[usage.dayOf(new Date())] || {};
  const count = (key) => day()[key] || 0;
  const latency = () => JSON.stringify(Object.entries(day()).filter(([k]) => k.startsWith('latency.')).sort());
  const earlyCount = (rule, mode, result) => (fa.summary().earlyAnswers.find((r) => r.rule === rule && r.mode === mode && r.result === result) || { n: 0 }).n;

  async function account(name) {
    const user = await fixtures.createUser();
    const plug = await fixtures.createDevice(user, { friendlyName: name + ' Plug', capabilities: ['PowerController'], displayCategories: ['SMARTPLUG'] });
    const lamp = await fixtures.createDevice(user, { friendlyName: name + ' Lamp', capabilities: ['PowerController'], displayCategories: ['LIGHT'] });
    const token = await fixtures.bearerToken(user);
    return { user, plug, lamp, token };
  }
  const alexa = (a, device, messageId) =>
    request(app)
      .post('/api/v1/command2')
      .set('Authorization', 'Bearer ' + a.token)
      .send({
        directive: {
          header: { namespace: 'Alexa.PowerController', name: 'TurnOn', payloadVersion: '3', messageId, correlationToken: 'c' },
          endpoint: { scope: { type: 'BearerToken', token: a.token }, endpointId: String(device.endpointId), cookie: {} },
          payload: {},
        },
      })
      .then((res) => res);
  const execute = (a, devices, requestId) =>
    request(app)
      .post('/api/ghome/action')
      .set('Authorization', 'Bearer ' + a.token)
      .send({
        requestId,
        inputs: [{ intent: 'action.devices.EXECUTE', payload: { commands: [{ devices: devices.map((d) => ({ id: String(d.endpointId) })), execution: [{ command: 'action.devices.commands.OnOff', params: { on: true } }] }] } }],
      })
      .then((res) => res);
  const publishedTo = (a, device) => broker.published.filter((p) => p.topic === 'command/' + a.user.username + '/' + device.endpointId);
  async function answer(a, device, before, success = true, extra = {}) {
    while (publishedTo(a, device).length === before) await tick();
    const message = JSON.parse(publishedTo(a, device).pop().message);
    const messageId = message.requestId || message.directive.header.messageId;
    send('response/' + a.user.username + '/' + device.endpointId, Object.assign({ messageId, success }, extra));
  }

  try {
    await fa.loadRecordsAsync();
    fa.connected();
    send('$SYS/broker/uptime', '3600 seconds', true);
    send('availability/platform', { schema: 1, status: 'online', since: new Date().toISOString() }, true);
    assert.equal(fa.summary().settled, true);

    await t.test('Alexa: every install offline answers BRIDGE_UNREACHABLE at once, and the command is still sent', async () => {
      const a = await account('Offline');
      online(a.user, A, [a.plug.endpointId]);
      offline(a.user, A);
      s.offset += 16000;
      const before = publishedTo(a, a.plug).length;
      const latencyBefore = latency();
      const started = Date.now();
      const res = await alexa(a, a.plug, 'fa-offline-1');
      assert.equal(res.status, 503);
      assert.deepEqual(res.body, { error: 'BRIDGE_UNREACHABLE' });
      assert.ok(Date.now() - started < 1000, 'at once');
      assert.equal(publishedTo(a, a.plug).length, before + 1, 'still published');
      assert.equal(ongoingCommands.values().filter((w) => w.user === a.user.username).length, 0, 'not waited for');
      assert.equal(count('commands.alexa.PowerController:TurnOn.bridgeOffline'), 1);
      assert.equal(latency(), latencyBefore, 'not in the latency histograms');
      // Node-RED answers after all: contradicted, and the account waits from
      // now on (it may run an older add-in)
      // (with the marker add-in 0.5 sends, so only the contradiction marks it)
      send('response/' + a.user.username + '/' + a.plug.endpointId, { messageId: 'fa-offline-1', success: true, installId: A });
      assert.equal(earlyCount('bridge_offline', 'on', 'contradicted'), 1);
      assert.ok(legacy.includes(a.user.username));
      const waited = alexa(a, a.plug, 'fa-offline-2');
      await answer(a, a.plug, before + 1);
      assert.equal((await waited).status, 200);
    });

    await t.test('Alexa: a device no online install lists answers ENDPOINT_UNREACHABLE', async () => {
      const a = await account('Unlisted');
      online(a.user, A, [a.lamp.endpointId]);
      const before = publishedTo(a, a.plug).length;
      const res = await alexa(a, a.plug, 'fa-unlisted-1');
      assert.equal(res.status, 503);
      assert.deepEqual(res.body, { error: 'ENDPOINT_UNREACHABLE' });
      assert.equal(publishedTo(a, a.plug).length, before + 1);
      assert.equal(count('commands.alexa.PowerController:TurnOn.deviceOffline'), 1);
      // The listed device waits for Node-RED as before
      const lampBefore = publishedTo(a, a.lamp).length;
      const listed = alexa(a, a.lamp, 'fa-listed-1');
      await answer(a, a.lamp, lampBefore);
      assert.equal((await listed).status, 200);
    });

    await t.test('Alexa and Google: not connected to the broker answers at once and sends nothing', async () => {
      const a = await account('Disconnected');
      const before = broker.published.length;
      broker.connected = false;
      try {
        const res = await alexa(a, a.plug, 'fa-down-1');
        assert.equal(res.status, 503);
        assert.deepEqual(res.body, { error: 'SERVICE' });
        const g = await execute(a, [a.plug, a.lamp], 'fa-down-g');
        assert.equal(g.status, 200);
        assert.deepEqual(g.body, { requestId: 'fa-down-g', payload: { commands: [{ ids: [String(a.plug.endpointId), String(a.lamp.endpointId)], status: 'ERROR', errorCode: 'transientError' }] } });
      } finally {
        broker.connected = true;
      }
      assert.equal(broker.published.length, before, 'nothing published');
      assert.equal(count('commands.alexa.PowerController:TurnOn.failed') >= 1, true);
      assert.equal(count('commands.google.OnOff.failed') >= 2, true);
      // Log mode: published and waited for, as before
      s.fast = 'log';
      broker.connected = false;
      let pending;
      try {
        pending = alexa(a, a.plug, 'fa-down-log');
        while (publishedTo(a, a.plug).length === 0) await tick();
      } finally {
        broker.connected = true;
      }
      await answer(a, a.plug, 0);
      assert.equal((await pending).status, 200);
      assert.equal(earlyCount('not_connected', 'log', 'would_answer'), 1);
      assert.equal(earlyCount('not_connected', 'log', 'contradicted'), 1);
      s.fast = 'on';
    });

    await t.test('log mode: decided and counted, answered as before', async () => {
      s.fast = 'log';
      try {
        const a = await account('Logged');
        online(a.user, A, [a.lamp.endpointId]);
        offline(a.user, A);
        s.offset += 16000;
        const would = earlyCount('bridge_offline', 'log', 'would_answer');
        const pending = alexa(a, a.plug, 'fa-log-1');
        await answer(a, a.plug, 0, true, { installId: A });
        const res = await pending;
        assert.equal(res.status, 200);
        assert.equal(earlyCount('bridge_offline', 'log', 'would_answer'), would + 1);
        assert.equal(earlyCount('bridge_offline', 'log', 'contradicted'), 1);
        assert.ok(!legacy.includes(a.user.username), 'log mode does not mark the account');
        // An unanswered one times out as before (504)
        const timedOut = await alexa(a, a.plug, 'fa-log-2');
        assert.equal(timedOut.status, 504);
        assert.equal(timedOut.text, '{"error": "timeout"}');
      } finally {
        s.fast = 'on';
      }
    });

    await t.test('Google: one device not listed and one acknowledged answer once, with both results', async () => {
      const a = await account('Mixed');
      online(a.user, A, [a.lamp.endpointId]);
      const pending = execute(a, [a.plug, a.lamp], 'fa-mixed');
      await answer(a, a.lamp, 0);
      const res = await pending;
      assert.equal(res.status, 200);
      assert.equal(res.body.requestId, 'fa-mixed');
      const byStatus = Object.fromEntries(res.body.payload.commands.map((c) => [c.errorCode || c.status, c]));
      assert.deepEqual(byStatus.deviceOffline, { ids: [String(a.plug.endpointId)], status: 'ERROR', errorCode: 'deviceOffline' });
      assert.deepEqual(byStatus.SUCCESS.ids, [String(a.lamp.endpointId)]);
      assert.equal(res.body.payload.commands.length, 2);
      assert.equal(publishedTo(a, a.plug).length, 1, 'the device answered at once is still sent its command');
      assert.equal(count('commands.google.OnOff.deviceOffline'), 1);
      // Its answer is not waited for, and counts as contradicted
      const sent = JSON.parse(publishedTo(a, a.plug)[0].message);
      assert.equal(sent.id, String(a.plug.endpointId));
      send('response/' + a.user.username + '/' + a.plug.endpointId, { messageId: sent.requestId, success: true });
      assert.equal(earlyCount('device_not_listed', 'on', 'contradicted'), 1);
    });

    await t.test('Google: every install offline answers deviceOffline for each device at once', async () => {
      const a = await account('GoogleOffline');
      online(a.user, A, [a.plug.endpointId]);
      online(a.user, B, [a.lamp.endpointId]);
      offline(a.user, A);
      offline(a.user, B);
      s.offset += 16000;
      const before = count('commands.google.OnOff.bridgeOffline');
      const started = Date.now();
      const res = await execute(a, [a.plug, a.lamp], 'fa-goff');
      assert.ok(Date.now() - started < 1000);
      assert.deepEqual(res.body, { requestId: 'fa-goff', payload: { commands: [{ ids: [String(a.plug.endpointId), String(a.lamp.endpointId)], status: 'ERROR', errorCode: 'deviceOffline' }] } });
      assert.equal(publishedTo(a, a.plug).length + publishedTo(a, a.lamp).length, 2, 'both sent');
      assert.equal(count('commands.google.OnOff.bridgeOffline'), before + 2, 'counted per device');
    });

    await t.test('rule 7: timeouts open the circuit; answers at once until Node-RED is heard', async () => {
      s.silent = 'on';
      const calls = [];
      fa.timedOut = (username) => {
        calls.push(username);
        return savedTimedOut(username);
      };
      try {
        const a = await account('Silent');
        // A real Alexa and Google timeout each reach rule 7 once
        assert.equal((await alexa(a, a.plug, 'fa-silent-1')).status, 504);
        assert.equal((await execute(a, [a.plug, a.lamp], 'fa-silent-g')).body.payload.commands[0].errorCode, 'transientError');
        assert.deepEqual(calls, [a.user.username, a.user.username]);
        // Connected over 10 minutes ago, nothing heard: the third timeout,
        // 30 s after the first, opens it
        s.offset += 11 * MINUTE;
        fa.timedOut(a.user.username);
        s.offset += 31000;
        fa.timedOut(a.user.username);
        const before = publishedTo(a, a.plug).length;
        const res = await alexa(a, a.plug, 'fa-silent-2');
        assert.equal(res.status, 503);
        assert.deepEqual(res.body, { error: 'ENDPOINT_UNREACHABLE' });
        assert.equal(publishedTo(a, a.plug).length, before + 1, 'still published');
        assert.equal(count('commands.alexa.PowerController:TurnOn.notAnswering'), 1);
        const g = await execute(a, [a.plug], 'fa-silent-g2');
        assert.equal(g.body.payload.commands[0].errorCode, 'deviceOffline');
        assert.equal(count('commands.google.OnOff.notAnswering'), 1);
        // Node-RED is heard: back to waiting
        send('state/' + a.user.username + '/' + a.plug.endpointId, { payload: { state: { power: 'ON' } } });
        const waited = alexa(a, a.plug, 'fa-silent-3');
        await answer(a, a.plug, before + 2);
        assert.equal((await waited).status, 200);
      } finally {
        fa.timedOut = savedTimedOut;
        s.silent = 'off';
      }
    });

    await t.test('QUERY and ReportState are unchanged by an offline view', async () => {
      const a = await account('Query');
      const read = async () => ({
        query: (
          await request(app)
            .post('/api/ghome/action')
            .set('Authorization', 'Bearer ' + a.token)
            .send({ requestId: 'fa-q', inputs: [{ intent: 'action.devices.QUERY', payload: { devices: [{ id: String(a.plug.endpointId) }] } }] })
        ).body,
        state: await request(app).get('/api/v1/getstate/' + a.plug.endpointId).set('Authorization', 'Bearer ' + a.token).then((r) => [r.status, r.body]),
      });
      s.fast = 'off';
      const before = await read();
      s.fast = 'on';
      online(a.user, A, [a.lamp.endpointId]);
      offline(a.user, A);
      s.offset += 16000;
      assert.deepEqual(await read(), before);
    });
  } finally {
    Object.assign(fa.settings, saved);
    fa.timedOut = savedTimedOut;
    broker.connected = true;
  }
};
