'use strict';
// Bridges gone quiet (services/fast-answers.js rule 7): for an account
// with no known 0.5 bridge whose Node-RED was last seen (lastSeen.nodeRed)
// before UTC midnight STALE_BRIDGE_DAYS days ago, or never, the first
// timeout opens the circuit when nothing was heard from it in the last 10
// minutes. The Google request that timed out then gets deviceOffline for
// those devices, later commands are answered at once and still published,
// and Google QUERY says online: false while the circuit acts. A timeout for
// a command sent before the latest message from the account's Node-RED is
// not counted. One log line per Google device that timed out, in every
// mode, with no username, device id or parameters.
const assert = require('assert/strict');
const path = require('path');
const { EventEmitter } = require('events');
const { Writable } = require('stream');
const request = require('supertest');

const A = '11111111-1111-4111-8111-111111111111';
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
// Waits for check() to hold, for at most WAIT_MS
const WAIT_MS = 3000;
async function waitFor(check, what) {
  const until = Date.now() + WAIT_MS;
  while (!check()) {
    if (Date.now() > until) throw new Error('timed out waiting for ' + what);
    await tick();
  }
}
// UTC midnight of the day of time, minus days
const midnight = (time, days = 0) => {
  const d = new Date(time);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - days * DAY;
};

module.exports = async (t, { app, broker, fixtures, SRC }) => {
  const fastAnswers = require(path.join(SRC, 'services', 'fast-answers'));
  const { createFastAnswers, STALE_BRIDGE_DAYS } = fastAnswers;
  const { userRef } = require(path.join(SRC, 'services', 'platform-http'));
  const gHome = require(path.join(SRC, 'services', 'func-ghome'));
  const googleTypes = require(path.join(SRC, 'services', 'google-types'));
  const { DISPLAY_CATEGORIES } = require(path.join(SRC, 'services', 'device-rules'));
  const usage = require(path.join(SRC, 'services', 'usage'));

  // A view of its own with a fake clock, connected and settled; no bridge
  // records (rule 7 works without them)
  function setup({ fast = 'off', silent = 'on', records = false } = {}) {
    const s = { time: 1e12, fast, silent };
    const client = new EventEmitter();
    client.connected = true;
    client.subscribe = (filter, options, cb) => cb && cb(null, [{ topic: filter, qos: 0 }]);
    client.unsubscribe = () => {};
    const fa = createFastAnswers({
      now: () => s.time,
      fastMode: () => s.fast,
      silentMode: () => s.silent,
      bridgeRecords: { enabled: () => records, loadAsync: async () => [], noteLegacy: () => {} },
      recentIncident: () => false,
      subscriptionState: () => ({ 'availability/+/+': { state: 'granted' } }),
      serviceUser: () => 'service-account',
    });
    fa.attach(client);
    const send = (topic, payload) =>
      client.emit('message', topic, payload === null ? Buffer.alloc(0) : Buffer.from(JSON.stringify(payload)), { retain: false });
    send('$SYS/broker/uptime', '3600 seconds');
    send('availability/platform', { schema: 1, status: 'online', since: 'x' });
    const v = {
      s,
      fa,
      advance: (ms) => (s.time += ms),
      state: (user) => send('state/' + user + '/1', { payload: { state: { power: 'ON' } } }),
      online: (user, id, devices) => send('availability/' + user + '/' + id, { status: 'online', schema: 1, version: '0.5.0', devices }),
      daysAgo: (days) => new Date(midnight(s.time, days)),
      rule: (user, endpointId = 1) => {
        const d = fa.decide({ platform: 'alexa', username: user, endpointId, messageIds: ['m-' + Math.random()], connected: true });
        return d ? d.rule + (d.act ? '' : ' (log)') : 'wait';
      },
      count: (rule, mode, result) => (fa.summary().earlyAnswers.find((r) => r.rule === rule && r.mode === mode && r.result === result) || { n: 0 }).n,
    };
    return v;
  }
  async function ready(options) {
    const v = setup(options);
    await v.fa.loadRecordsAsync();
    // Connected for longer than the quiet period
    v.advance(11 * MINUTE);
    return v;
  }

  await t.test('a stale bridge: the first timeout opens the circuit', async () => {
    assert.equal(STALE_BRIDGE_DAYS, 2);
    const v = await ready();
    assert.equal(v.fa.timedOut('alice', { nodeRedSeen: v.daysAgo(3) }), true, 'seen 3 days ago');
    assert.equal(v.rule('alice'), 'not_answering');
    assert.equal(v.fa.notAnswering('alice'), true);
    assert.equal(v.fa.timedOut('bob', { nodeRedSeen: null }), true, 'never seen');
    assert.equal(v.rule('bob'), 'not_answering');
    // Just before UTC midnight STALE_BRIDGE_DAYS days ago: stale
    const before = new Date(midnight(v.s.time, STALE_BRIDGE_DAYS) - 1);
    assert.equal(v.fa.timedOut('carol', { nodeRedSeen: before }), true);
  });

  await t.test('not stale, heard lately or just connected: 3 timeouts over 30 s, as before', async () => {
    const v = await ready();
    // Seen 2 days ago (UTC midnight) or 1 day ago: not stale
    assert.equal(v.fa.timedOut('alice', { nodeRedSeen: v.daysAgo(STALE_BRIDGE_DAYS) }), false);
    assert.equal(v.fa.timedOut('bob', { nodeRedSeen: v.daysAgo(1) }), false);
    assert.equal(v.rule('bob'), 'wait');
    v.advance(15 * SECOND);
    v.fa.timedOut('bob', { nodeRedSeen: v.daysAgo(1) });
    v.advance(15 * SECOND);
    assert.equal(v.fa.timedOut('bob', { nodeRedSeen: v.daysAgo(1) }), true, 'the third, 30 s after the first');
    assert.equal(v.rule('bob'), 'not_answering');
    // Never seen by the record, but heard in the last 10 minutes
    v.state('carol');
    v.advance(5 * MINUTE);
    assert.equal(v.fa.timedOut('carol', { nodeRedSeen: null }), false);
    assert.equal(v.rule('carol'), 'wait');
    // Not known (no record given): as before
    assert.equal(v.fa.timedOut('dave'), false);
    // Connected less than 10 minutes ago (a restart): as before
    const w = setup();
    await w.fa.loadRecordsAsync();
    w.advance(MINUTE);
    assert.equal(w.fa.timedOut('erin', { nodeRedSeen: null }), false);
    assert.equal(w.rule('erin'), 'wait');
  });

  await t.test('a timeout for a command sent before the latest message is not counted', async () => {
    const v = await ready();
    const sentAt = v.s.time;
    v.advance(SECOND);
    v.state('alice');
    v.advance(SECOND);
    assert.equal(v.fa.timedOut('alice', { nodeRedSeen: v.daysAgo(1), sentAt }), false);
    // Quiet for 10 minutes since: two more timeouts are not enough
    v.advance(10 * MINUTE);
    v.fa.timedOut('alice', { nodeRedSeen: v.daysAgo(1), sentAt: v.s.time - 2 * SECOND });
    v.advance(31 * SECOND);
    assert.equal(v.fa.timedOut('alice', { nodeRedSeen: v.daysAgo(1), sentAt: v.s.time - 2 * SECOND }), false, 'only two counted');
    assert.equal(v.rule('alice'), 'wait');
    assert.equal(v.fa.timedOut('alice', { nodeRedSeen: v.daysAgo(1), sentAt: v.s.time - 2 * SECOND }), true, 'the third');
    // A stale account: a timeout for a command sent before the message
    // neither opens nor renews
    const w = await ready();
    const early = w.s.time;
    w.advance(SECOND);
    w.state('bob');
    w.advance(11 * MINUTE);
    assert.equal(w.fa.timedOut('bob', { nodeRedSeen: null, sentAt: early }), false);
    assert.equal(w.rule('bob'), 'wait');
    assert.equal(w.fa.timedOut('bob', { nodeRedSeen: null, sentAt: w.s.time - 2 * SECOND }), true);
  });

  await t.test('timeouts in one tick open the circuit once, later ones renew it', async () => {
    const v = await ready();
    const seen = { nodeRedSeen: v.daysAgo(3) };
    assert.deepEqual([v.fa.timedOut('alice', seen), v.fa.timedOut('alice', seen), v.fa.timedOut('alice', seen)], [true, true, true]);
    assert.equal(v.fa.summary().circuitsOpen, 1);
    v.advance(4 * MINUTE);
    v.fa.timedOut('alice', seen);
    v.advance(4 * MINUTE);
    assert.equal(v.fa.notAnswering('alice'), true, 'renewed');
    v.advance(MINUTE + 1);
    assert.equal(v.fa.notAnswering('alice'), false, '5 minutes after the last timeout');
    // Any message closes it
    v.fa.timedOut('alice', seen);
    v.advance(11 * MINUTE);
    v.fa.timedOut('alice', seen);
    assert.equal(v.fa.notAnswering('alice'), true);
    v.state('alice');
    assert.equal(v.fa.notAnswering('alice'), false);
    assert.equal(v.rule('alice'), 'wait');
  });

  await t.test('modes: log counts and changes nothing, off does nothing', async () => {
    const v = await ready({ silent: 'log' });
    assert.equal(v.fa.timedOut('alice', { nodeRedSeen: v.daysAgo(3) }), false, 'not answered in log mode');
    assert.equal(v.fa.notAnswering('alice'), false, 'QUERY unchanged');
    assert.equal(v.rule('alice'), 'not_answering (log)');
    assert.equal(v.count('not_answering', 'log', 'would_answer'), 1);
    const w = await ready({ silent: 'off' });
    assert.equal(w.fa.timedOut('alice', { nodeRedSeen: w.daysAgo(3) }), false);
    w.s.silent = 'on';
    assert.equal(w.rule('alice'), 'wait', 'nothing was opened while off');
  });

  await t.test('an account with a known 0.5 bridge: rules 4 and 5, as before', async () => {
    const v = setup({ fast: 'on', records: true });
    await v.fa.loadRecordsAsync();
    v.online('alice', A, ['1']);
    v.advance(11 * MINUTE);
    assert.equal(v.fa.timedOut('alice', { nodeRedSeen: null }), false);
    assert.equal(v.fa.notAnswering('alice'), false);
    assert.equal(v.rule('alice', 1), 'wait', 'listed');
    assert.equal(v.rule('alice', 2), 'device_not_listed');
  });

  await t.test('the log line lists only Google types the SYNC map can give', async () => {
    for (const category of DISPLAY_CATEGORIES) {
      const type = await gHome.gHomeReplaceType([category]);
      if (type !== 'NA') assert.ok(googleTypes.ALL_TYPES.includes(type), type);
    }
    assert.ok(googleTypes.ALL_TYPES.includes('action.devices.types.CURTAIN'));
    assert.equal(googleTypes.typeForLog('action.devices.types.LIGHT'), 'action.devices.types.LIGHT');
    assert.equal(googleTypes.typeForLog('action.devices.types.ROBOT'), 'other');
    assert.equal(googleTypes.typeForLog(undefined), 'other');
  });

  // ------------------------------------------------------------ the app
  const saved = Object.assign({}, fastAnswers.settings);
  const s = { fast: 'off', silent: 'on', offset: 0 };
  Object.assign(fastAnswers.settings, {
    fastMode: () => s.fast,
    silentMode: () => s.silent,
    now: () => Date.now() + s.offset,
    bridgeRecords: { enabled: () => true, loadAsync: async () => [], noteLegacy: () => {} },
    recentIncident: () => false,
    subscriptionState: () => ({ 'availability/+/+': { state: 'granted' } }),
  });
  const send = (topic, payload) => broker.emit('message', topic, Buffer.from(JSON.stringify(payload)), { retain: false });
  const day = () => usage.pendingCounts()[usage.dayOf(new Date())] || {};
  const count = (key) => day()[key] || 0;
  async function account(name, nodeRedSeen) {
    const user = await fixtures.createUser(nodeRedSeen === undefined ? {} : { lastSeen: { nodeRed: nodeRedSeen } });
    const plug = await fixtures.createDevice(user, { friendlyName: name + ' Plug', capabilities: ['PowerController'], displayCategories: ['SMARTPLUG'] });
    const lamp = await fixtures.createDevice(user, { friendlyName: name + ' Lamp', capabilities: ['PowerController'], displayCategories: ['LIGHT'] });
    const token = await fixtures.bearerToken(user);
    return { user, plug, lamp, token };
  }
  const stale = () => new Date(midnight(Date.now(), STALE_BRIDGE_DAYS + 1));
  const google = (a, body) => request(app).post('/api/ghome/action').set('Authorization', 'Bearer ' + a.token).send(body).then((r) => r);
  const execute = (a, devices, requestId) =>
    google(a, {
      requestId,
      inputs: [{ intent: 'action.devices.EXECUTE', payload: { commands: [{ devices: devices.map((d) => ({ id: String(d.endpointId) })), execution: [{ command: 'action.devices.commands.OnOff', params: { on: true } }] }] } }],
    });
  const online = async (a, device) =>
    (await google(a, { requestId: 'q', inputs: [{ intent: 'action.devices.QUERY', payload: { devices: [{ id: String(device.endpointId) }] } }] })).body.payload.devices[String(device.endpointId)].online;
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
      .then((r) => r);
  const publishedTo = (a, device) => broker.published.filter((p) => p.topic === 'command/' + a.user.username + '/' + device.endpointId);
  const lastId = (a, device) => {
    const message = JSON.parse(publishedTo(a, device).slice(-1)[0].message);
    return message.requestId || message.directive.header.messageId;
  };
  const respond = (a, device, messageId) => send('response/' + a.user.username + '/' + device.endpointId, { messageId, success: true });
  function captureLogs() {
    const winston = require(require.resolve('winston', { paths: [SRC] }));
    const logger = require(path.join(SRC, 'loaders', 'logger'));
    const lines = [];
    const capture = new winston.transports.Stream({
      level: 'silly',
      format: winston.format.json(),
      stream: new Writable({
        write(chunk, encoding, done) {
          lines.push(JSON.parse(chunk.toString()));
          done();
        },
      }),
    });
    logger.add(capture);
    return { lines, stop: () => logger.remove(capture) };
  }
  const offline = (ids) => ({ ids: ids.map((d) => String(d.endpointId)), status: 'ERROR', errorCode: 'deviceOffline' });

  try {
    await fastAnswers.loadRecordsAsync();
    fastAnswers.connected();
    send('$SYS/broker/uptime', '3600 seconds');
    send('availability/platform', { schema: 1, status: 'online', since: new Date().toISOString() });
    // Connected for longer than the quiet period
    s.offset += 11 * MINUTE;

    await t.test('Google: the timeout that opens the circuit answers deviceOffline; so does the next EXECUTE, still sent', async () => {
      const a = await account('StaleGoogle', stale());
      assert.equal(await online(a, a.plug), true, 'stale, but no timeout yet');
      const first = await execute(a, [a.plug], 'st-g1');
      assert.deepEqual(first.body, { requestId: 'st-g1', payload: { commands: [offline([a.plug])] } });
      assert.equal(count('commands.google.OnOff.timeout') >= 1, true, 'it did time out');
      assert.equal(await online(a, a.plug), false, 'QUERY while the circuit is open');
      const queried = await google(a, { requestId: 'q', inputs: [{ intent: 'action.devices.QUERY', payload: { devices: [{ id: String(a.plug.endpointId) }] } }] });
      assert.deepEqual(queried.body.payload.devices[String(a.plug.endpointId)], { status: 'OFFLINE', online: false }, 'offline, with no states');
      const firstId = lastId(a, a.plug);
      const before = publishedTo(a, a.plug).length + publishedTo(a, a.lamp).length;
      const notAnswering = count('commands.google.OnOff.notAnswering');
      const started = Date.now();
      const next = await execute(a, [a.plug, a.lamp], 'st-g2');
      assert.ok(Date.now() - started < SECOND, 'at once');
      assert.deepEqual(next.body, { requestId: 'st-g2', payload: { commands: [offline([a.plug, a.lamp])] } });
      assert.equal(publishedTo(a, a.plug).length + publishedTo(a, a.lamp).length, before + 2, 'still published');
      assert.equal(count('commands.google.OnOff.notAnswering'), notAnswering + 2);
      // The late answer to the first command closes it: QUERY online again,
      // and the next command waits for Node-RED
      respond(a, a.plug, firstId);
      assert.equal(await online(a, a.plug), true);
      const waiting = execute(a, [a.plug], 'st-g3');
      const sent = publishedTo(a, a.plug).length;
      await waitFor(() => publishedTo(a, a.plug).length > sent, 'the command');
      respond(a, a.plug, lastId(a, a.plug));
      assert.equal((await waiting).body.payload.commands[0].status, 'SUCCESS');
    });

    await t.test('Alexa: the first timeout opens the circuit; the next command is answered ENDPOINT_UNREACHABLE and still sent', async () => {
      const a = await account('StaleAlexa', stale());
      assert.equal((await alexa(a, a.plug, 'st-a1')).status, 504);
      const before = publishedTo(a, a.plug).length;
      const res = await alexa(a, a.plug, 'st-a2');
      assert.equal(res.status, 503);
      assert.deepEqual(res.body, { error: 'ENDPOINT_UNREACHABLE' });
      assert.equal(publishedTo(a, a.plug).length, before + 1);
    });

    await t.test('seen yesterday: one timeout answers transientError and opens nothing', async () => {
      const a = await account('Recent', new Date(midnight(Date.now(), 1)));
      const res = await execute(a, [a.plug], 'st-r1');
      assert.equal(res.body.payload.commands[0].errorCode, 'transientError');
      assert.equal(await online(a, a.plug), true);
    });

    await t.test('log mode: transientError, QUERY online, would_answer counted; a log line per device in every mode', async () => {
      const logs = captureLogs();
      try {
        s.silent = 'log';
        const a = await account('StaleLog', stale());
        const res = await execute(a, [a.plug, a.lamp], 'st-l1');
        assert.equal(res.body.payload.commands[0].errorCode, 'transientError');
        assert.equal(await online(a, a.plug), true);
        const would = (fastAnswers.summary().earlyAnswers.find((r) => r.rule === 'not_answering' && r.mode === 'log' && r.result === 'would_answer') || { n: 0 }).n;
        const waiting = execute(a, [a.plug], 'st-l2');
        const sent = publishedTo(a, a.plug).length;
        await waitFor(() => publishedTo(a, a.plug).length > sent, 'the command');
        respond(a, a.plug, lastId(a, a.plug));
        assert.equal((await waiting).body.payload.commands[0].status, 'SUCCESS', 'answered as before');
        assert.equal((fastAnswers.summary().earlyAnswers.find((r) => r.rule === 'not_answering' && r.mode === 'log' && r.result === 'would_answer') || { n: 0 }).n, would + 1);
        const lines = logs.lines.filter((l) => l.message === '[GHome Exec API] Device timed out');
        assert.equal(lines.length, 2, 'one per device');
        const types = lines.map((l) => l.deviceType).sort();
        assert.deepEqual(types, ['action.devices.types.LIGHT', 'action.devices.types.OUTLET']);
        for (const line of lines) {
          assert.deepEqual(Object.keys(line).filter((k) => !['level', 'message', 'timestamp'].includes(k)).sort(), ['command', 'deviceType', 'stale', 'user']);
          assert.match(line.user, /^u-[0-9a-f]{12}$/);
          assert.equal(line.user, userRef(a.user));
          assert.equal(line.command, 'OnOff');
          assert.equal(line.stale, true);
          const text = JSON.stringify(line);
          for (const secret of [a.user.username, String(a.plug.endpointId) + '"', 'params', 'Plug', 'Lamp']) assert.ok(!text.includes(secret), secret);
        }
        // Off: the line still, nothing else
        s.silent = 'off';
        const b = await account('Off', undefined);
        const off = await execute(b, [b.plug], 'st-o1');
        assert.equal(off.body.payload.commands[0].errorCode, 'transientError');
        const offLines = logs.lines.filter((l) => l.message === '[GHome Exec API] Device timed out' && l.user === userRef(b.user));
        assert.equal(offLines.length, 1);
        assert.equal(offLines[0].stale, true, 'never seen');
      } finally {
        logs.stop();
        s.silent = 'on';
      }
    });
  } finally {
    Object.assign(fastAnswers.settings, saved);
  }

  await t.test('the command name in the timeout line is a known name or "other", never the input', () => {
    const usage = require(path.join(SRC, 'services', 'usage'));
    assert.equal(usage.googleName('action.devices.commands.OnOff'), 'OnOff');
    for (const hostile of ['action.devices.commands.OnOff\nuser=admin', 'action.devices.commands.' + 'x'.repeat(41), 'action.devices.commands.Secret123', '<script>', { toString: () => 'action.devices.commands.OnOff' }, undefined, 'action.devices.commands.__proto__'])
      assert.equal(usage.googleName(hostile), 'other', String(hostile));
  });
};
