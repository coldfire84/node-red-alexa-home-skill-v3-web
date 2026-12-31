'use strict';
// Service metrics (services/metrics.js, usage.js): each figure and where it
// is counted, the same buckets in the stored daily totals and the metrics
// registry (one instrument, two readers), command times from the request
// reaching the app to the reply (points B to E on a fake clock), the skill
// relay header and its clock check, the add-in's handledMs, the service
// and user-side split, minutes up and offline, Request Sync calls, commands
// per hour, the label allow-list, and counting that never breaks a command.
const assert = require('assert/strict');
const path = require('path');
const { EventEmitter } = require('events');
const request = require('supertest');

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

module.exports = async (t, { app, broker, fixtures, SRC }) => {
  const metrics = require(path.join(SRC, 'services', 'metrics'));
  const usage = require(path.join(SRC, 'services', 'usage'));
  const activity = require(path.join(SRC, 'services', 'activity'));
  const mongoose = require(require.resolve('mongoose', { paths: [SRC] }));
  const db = mongoose.connection;

  // A usage counter of its own, on a fake monotonic clock
  function isolated(name) {
    const clock = { t: 1000 };
    const counter = usage.createUsage({
      collection: () => db.collection(name),
      now: () => new Date('2026-03-01T12:30:00Z'),
      clock: () => clock.t,
    });
    return { counter, clock };
  }
  const finished = () => {
    const res = new EventEmitter();
    res.writableFinished = false;
    return res;
  };
  const values = async (registry, name) =>
    ((await registry.getMetricsAsJSON()).find((m) => m.name === name) || { values: [] }).values;
  // Cumulative bucket counts { le: count } for one label set
  async function buckets(registry, name, match) {
    const out = {};
    for (const v of await values(registry, name)) {
      if (v.metricName !== name + '_bucket') continue;
      if (Object.entries(match).some(([k, x]) => v.labels[k] !== x)) continue;
      out[v.labels.le] = v.value;
    }
    return out;
  }
  const day = (counter) => counter.pendingCounts()['2026-03-01'] || {};

  await t.test('bucket bounds are inclusive and the same for stored fields and the histogram', () => {
    assert.equal(metrics.bucketField(0), 'le5');
    assert.equal(metrics.bucketField(5), 'le5');
    assert.equal(metrics.bucketField(5.001), 'le10');
    assert.equal(metrics.bucketField(1500), 'le1500');
    assert.equal(metrics.bucketField(1500.01), 'le2000');
    assert.equal(metrics.bucketField(2000), 'le2000');
    assert.equal(metrics.bucketField(2000.5), 'inf');
    assert.deepEqual(metrics.BUCKET_FIELDS.length, 16);
    // Every value lands in the same bucket in seconds as in ms
    for (let ms = 0; ms <= 2100; ms += 0.25) {
      const i = metrics.bucketIndex(ms);
      const s = metrics.secondsOf(ms);
      const j = metrics.BUCKETS_S.findIndex((b) => s <= b);
      assert.equal(j === -1 ? metrics.BUCKETS_S.length : j, i, String(ms));
    }
  });

  await t.test('one set of events gives the same counts and buckets in the stored totals and the registry', async () => {
    const { counter, clock } = isolated('usagedays_test_agree');
    const registry = metrics.register;
    const before = await buckets(registry, 'smarthome_command_duration_seconds', { platform: 'google' });
    const beforeCount = (await values(registry, 'smarthome_commands_total')).filter((v) => v.labels.platform === 'google' && v.labels.outcome === 'success').reduce((a, v) => a + v.value, 0);
    const times = [0, 5, 7, 20, 35, 35.0001, 100, 1500, 1999, 2000, 2000.01, 4000];
    times.forEach((ms, i) => {
      const res = finished();
      clock.t = 0;
      const timing = { b: clock.t, c: clock.t + 1 };
      counter.command('google', 'OnOff', 'success', undefined, 'agree-' + i, { timing, res });
      timing.d = clock.t + 1;
      clock.t += ms;
      res.emit('finish');
    });
    const stored = day(counter);
    const after = await buckets(registry, 'smarthome_command_duration_seconds', { platform: 'google' });
    // Stored fields are per bucket; the histogram is cumulative
    let cumulative = 0;
    metrics.BUCKETS_S.forEach((bound, i) => {
      cumulative += stored['lat.google.total.' + metrics.BUCKET_FIELDS[i]] || 0;
      assert.equal(after[String(bound)] - (before[String(bound)] || 0), cumulative, 'le ' + bound);
    });
    cumulative += stored['lat.google.total.inf'] || 0;
    assert.equal(after['+Inf'] - (before['+Inf'] || 0), cumulative);
    assert.equal(cumulative, times.length);
    const afterCount = (await values(registry, 'smarthome_commands_total')).filter((v) => v.labels.platform === 'google' && v.labels.outcome === 'success').reduce((a, v) => a + v.value, 0);
    assert.equal(afterCount - beforeCount, stored['commands.google.OnOff.success']);
    assert.equal(stored['lat.google.total.le5'], 2, '0 and 5 ms');
    assert.equal(stored['lat.google.total.le35'], 1);
    assert.equal(stored['lat.google.total.le50'], 1, '35.0001 ms');
    assert.equal(stored['lat.google.total.le2000'], 2, '1999 and 2000 ms');
    assert.equal(stored['lat.google.total.inf'], 2);
  });

  await t.test('points B to E: service, Node-RED and relay parts, and the averages cohort', async () => {
    const { counter, clock } = isolated('usagedays_test_parts');
    // B at 1000, C (publish) at 1012, D (answer handled) at 1212, E at 1220
    const res = finished();
    clock.t = 1000;
    const timing = counter.timing({ receivedAt: 1000, receivedWall: Date.now() }, { relayHeader: String(Date.now() - 150) });
    timing.c = 1012;
    const tracker = counter.forUser({ _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', username: 'parts', active: true }).tracker('alexa', 'PowerController:TurnOn', 'p1', { timing, res, endpointId: '7' });
    clock.t = 1212;
    counter.settle({ timestamp: counter.settings.now().getTime() - 200, usage: tracker }, 'success', { handledMs: 50 });
    clock.t = 1220;
    res.emit('finish');
    const d = day(counter);
    assert.equal(d['lat.alexa.total.le300'], 1, 'total 220 ms');
    assert.equal(d['lat.alexa.node_red.le200'], 1, 'node_red 200 ms');
    assert.equal(d['lat.alexa.service.le20'], 1, 'service 12 + 8 ms');
    assert.equal(d['lat.alexa.relay.le150'], 1, 'relay about 150 ms');
    assert.equal(d['lat.alexa.avg.r.n'], 1);
    assert.equal(d['lat.alexa.avg.r.total'], 220);
    assert.equal(d['lat.alexa.avg.r.service'], 20);
    assert.equal(d['lat.alexa.avg.r.node_red'], 200);
    assert.ok(d['lat.alexa.avg.r.relay'] >= 140 && d['lat.alexa.avg.r.relay'] <= 160);
    // The parts of the cohort add up to its total (relay is outside it)
    assert.equal(d['lat.alexa.avg.r.service'] + d['lat.alexa.avg.r.node_red'], d['lat.alexa.avg.r.total']);
    assert.equal(d['lat.alexa.flow.n'], 1);
    assert.equal(d['lat.alexa.flow.ms'], 50);
  });

  await t.test('timeouts are in the top buckets and out of the averages; late answers are timed but not averaged', async () => {
    const { counter, clock } = isolated('usagedays_test_timeouts');
    const user = { _id: 'bbbbbbbbbbbbbbbbbbbbbbbb', username: 't', active: true };
    const run = (key, outcome, answeredAt, endAt, answer) => {
      const res = finished();
      clock.t = 0;
      const timing = counter.timing({ receivedAt: 0 });
      timing.c = 5;
      const tracker = counter.forUser(user).tracker('alexa', 'PowerController:TurnOn', key, { timing, res });
      clock.t = answeredAt;
      counter.settle({ timestamp: counter.settings.now().getTime() - answeredAt, usage: tracker }, outcome, answer);
      clock.t = endAt;
      res.emit('finish');
    };
    run('t1', 'timeout', 2100, 2105);
    run('t2', 'success', 1700, 1702); // late: answered after 1.5 s
    run('t3', 'success', 100, 101, { handledMs: 'x' }); // handledMs not a number: ignored
    run('t4', 'success', 100, 101, { handledMs: 5000 }); // longer than the round trip: ignored
    const d = day(counter);
    assert.equal(d['commands.alexa.PowerController:TurnOn.timeout'], 1);
    assert.equal(d['commands.alexa.PowerController:TurnOn.late'], 1);
    assert.equal(d['lat.alexa.total.inf'], 1, 'the timeout');
    assert.equal(d['lat.alexa.total.le2000'], 1, 'the late answer');
    assert.equal(d['lat.alexa.node_red.le2000'], 1, 'late answers have their parts');
    assert.equal(d['lat.alexa.node_red.inf'], undefined, 'a timeout has no Node-RED part');
    assert.equal(d['lat.alexa.avg.n.n'], 2, 'only the two answered in time');
    assert.equal(d['lat.alexa.flow.n'], undefined);
    assert.equal(d['lat.alexa.relay.le5'], undefined, 'no header, no relay part');
  });

  await t.test('the skill relay header: whole ms only, between 50 ms early and 3 s late, rounded to 10 ms', () => {
    const now = 1767000000000;
    assert.equal(usage.relayMs(String(now - 154), now), 150);
    assert.equal(usage.relayMs(String(now + 40), now), 0, 'small skew is kept, as 0');
    assert.equal(usage.relayMs(String(now + 60), now), null, 'more than 50 ms ahead');
    assert.equal(usage.relayMs(String(now - 3001), now), null, 'more than 3 s');
    for (const bad of ['', 'abc', '12.5', '-5', '1e12', ' ', '1'.repeat(16)]) assert.equal(usage.relayMs(bad, now), null, bad);
    assert.equal(usage.relayMs(undefined, now), null);
    const { counter } = isolated('usagedays_test_relay');
    const registry = metrics.register;
    return (async () => {
      const before = (await values(registry, 'smarthome_relay_header_rejected_total'))[0].value;
      const timing = counter.timing({ receivedAt: 1, receivedWall: now }, { relayHeader: 'abc' });
      assert.equal(timing.relayMs, undefined);
      assert.equal(day(counter)['lat.alexa.relayDropped'], 1);
      assert.equal((await values(registry, 'smarthome_relay_header_rejected_total'))[0].value, before + 1);
      // No header at all is not a dropped one
      counter.timing({ receivedAt: 1, receivedWall: now }, { relayHeader: undefined });
      assert.equal(day(counter)['lat.alexa.relayDropped'], 1);
    })();
  });

  await t.test('answers at once and refusals before sending are counted but not timed', async () => {
    const { counter, clock } = isolated('usagedays_test_untimed');
    const user = { _id: 'cccccccccccccccccccccccc', username: 'u', active: true };
    for (const outcome of ['bridgeOffline', 'deviceOffline', 'notAnswering']) {
      const res = finished();
      const timing = counter.timing({ receivedAt: 0 });
      timing.c = 1;
      counter.forUser(user).command('google', 'OnOff', outcome, outcome, { timing, res });
      clock.t += 3;
      res.emit('finish');
    }
    // Refused before sending: no publish time
    const res = finished();
    counter.forUser(user).command('google', 'OnOff', 'invalidValue', 'iv', { timing: counter.timing({ receivedAt: 0 }), res });
    res.emit('finish');
    const d = day(counter);
    assert.deepEqual(Object.keys(d).filter((k) => k.startsWith('lat.')), []);
    assert.equal(d['commands.google.OnOff.bridgeOffline'], 1);
    assert.equal(d['commands.google.OnOff.invalidValue'], 1);
    assert.equal(d['hours.google.12'], 4, 'commands per UTC hour');
  });

  await t.test('service and user-side failures are labelled apart', async () => {
    const own = metrics.createMetrics();
    for (const outcome of usage.OUTCOMES) own.commandEnded('alexa', outcome);
    own.commandEnded('alexa', 'made-up');
    const rows = await values(own.register, 'smarthome_commands_total');
    const side = (outcome) => rows.find((r) => r.labels.outcome === outcome).labels.side;
    assert.equal(side('failed'), 'service');
    for (const o of ['nodeRedError', 'timeout', 'late', 'bridgeOffline', 'deviceOffline', 'notAnswering']) assert.equal(side(o), 'user', o);
    for (const o of ['success', 'invalidValue', 'challenge']) assert.equal(side(o), 'none', o);
    assert.equal(side('other'), 'other');
    for (const o of usage.OUTCOMES) assert.ok(o in metrics.SIDE, o + ' has a side');
  });

  await t.test('early answers come from the fast-answers counts, once each', async () => {
    const own = metrics.createMetrics();
    own.providers.earlyAnswers = () => [
      { rule: 'bridge_offline', mode: 'on', result: 'answered', n: 3 },
      { rule: 'not_answering', mode: 'log', result: 'would_answer', n: 2 },
      { rule: 'made_up', mode: 'on', result: 'answered', n: 1 },
    ];
    const read = async () => Object.fromEntries((await values(own.register, 'smarthome_early_answers_total')).map((v) => [v.labels.rule + '|' + v.labels.mode + '|' + v.labels.result, v.value]));
    assert.deepEqual(await read(), { 'bridge_offline|on|answered': 3, 'not_answering|log|would_answer': 2, 'other|on|answered': 1 });
    // A second scrape gives the same figures, not twice them
    assert.deepEqual(await read(), { 'bridge_offline|on|answered': 3, 'not_answering|log|would_answer': 2, 'other|on|answered': 1 });
    own.providers.earlyAnswers = () => {
      throw new Error('no');
    };
    assert.deepEqual(await read(), {}, 'a failing reader leaves the scrape working');
  });

  await t.test('minutes up and offline, Request Sync calls', () => {
    const { counter } = isolated('usagedays_test_minutes');
    let online = true;
    counter.settings.online = () => online;
    counter.minute();
    online = false;
    counter.minute();
    counter.settings.online = () => {
      throw new Error('no');
    };
    counter.minute();
    counter.requestSync(true);
    counter.requestSync(false);
    const d = day(counter);
    assert.equal(d['avail.upMinutes'], 3);
    assert.equal(d['avail.offlineMinutes'], 2);
    assert.equal(d['gsync.calls'], 2);
    assert.equal(d['gsync.failed'], 1);
  });

  // Through the app ----------------------------------------------------
  const send = (topic, payload) => broker.emit('message', topic, Buffer.from(JSON.stringify(payload)), { retain: false });
  const today = () => usage.pendingCounts()[usage.dayOf(new Date())] || {};
  const sum = (prefix) => Object.entries(today()).filter(([k]) => k.startsWith(prefix)).reduce((a, [, n]) => a + n, 0);
  async function setup() {
    const user = await fixtures.createUser();
    const lamp = await fixtures.createDevice(user);
    const plug = await fixtures.createDevice(user);
    const token = await fixtures.bearerToken(user);
    return { user, lamp, plug, token };
  }
  const alexa = (a, device, messageId, headers = {}) =>
    request(app)
      .post('/api/v1/command2')
      .set('Authorization', 'Bearer ' + a.token)
      .set(headers)
      .send({
        directive: {
          header: { namespace: 'Alexa.PowerController', name: 'TurnOn', payloadVersion: '3', messageId, correlationToken: 'c' },
          endpoint: { scope: { type: 'BearerToken', token: a.token }, endpointId: String(device.endpointId), cookie: {} },
          payload: {},
        },
      })
      .then((r) => r);
  const publishedTo = (a, device) => broker.published.filter((p) => p.topic === 'command/' + a.user.username + '/' + device.endpointId);
  async function answer(a, device, before, extra = {}) {
    while (publishedTo(a, device).length === before) await tick();
    const message = JSON.parse(publishedTo(a, device).pop().message);
    const messageId = message.requestId || message.directive.header.messageId;
    send('response/' + a.user.username + '/' + device.endpointId, Object.assign({ messageId, success: true }, extra));
  }

  await t.test('an Alexa command through the app is timed in every part, with a valid relay header', async () => {
    const a = await setup();
    const total = sum('lat.alexa.total.');
    const relay = sum('lat.alexa.relay.');
    const cohort = today()['lat.alexa.avg.r.n'] || 0;
    const before = publishedTo(a, a.lamp).length;
    const pending = alexa(a, a.lamp, 'm-timed-1', { 'X-Relay-Start': String(Date.now() - 120) });
    await answer(a, a.lamp, before, { handledMs: 1 });
    assert.equal((await pending).status, 200);
    await tick(20);
    assert.equal(sum('lat.alexa.total.'), total + 1);
    assert.equal(sum('lat.alexa.relay.'), relay + 1);
    assert.equal(today()['lat.alexa.avg.r.n'], cohort + 1);
    assert.ok(sum('lat.alexa.node_red.') >= 1 && sum('lat.alexa.service.') >= 1);
    // A broken header is dropped and counted, and the command still works
    const dropped = today()['lat.alexa.relayDropped'] || 0;
    const b2 = publishedTo(a, a.lamp).length;
    const second = alexa(a, a.lamp, 'm-timed-2', { 'X-Relay-Start': 'soon' });
    await answer(a, a.lamp, b2);
    assert.equal((await second).status, 200);
    assert.equal(today()['lat.alexa.relayDropped'], dropped + 1);
    // An unknown device is refused at once and not timed
    const t2 = sum('lat.alexa.total.');
    const missing = await alexa(a, { endpointId: 999999 }, 'm-timed-3');
    assert.equal(missing.status, 404);
    await tick(20);
    assert.equal(sum('lat.alexa.total.'), t2);
  });

  await t.test('a Google request with two devices times each to the last answer, with one listener', async () => {
    const a = await setup();
    const total = sum('lat.google.total.');
    const nodeRed = sum('lat.google.node_red.');
    const b1 = publishedTo(a, a.lamp).length;
    const b2 = publishedTo(a, a.plug).length;
    const pending = request(app)
      .post('/api/ghome/action')
      .set('Authorization', 'Bearer ' + a.token)
      .send({ requestId: 'g-timed', inputs: [{ intent: 'action.devices.EXECUTE', payload: { commands: [{ devices: [{ id: String(a.lamp.endpointId) }, { id: String(a.plug.endpointId) }], execution: [{ command: 'action.devices.commands.OnOff', params: { on: true } }] }] } }] })
      .then((r) => r);
    await answer(a, a.lamp, b1);
    await answer(a, a.plug, b2);
    const res = await pending;
    assert.equal(res.status, 200);
    await tick(20);
    assert.equal(sum('lat.google.total.'), total + 2);
    assert.equal(sum('lat.google.node_red.'), nodeRed + 2);
  });

  await t.test('a failure in the counting never fails the command', async () => {
    const a = await setup();
    const saved = { command: activity.command, timed: activity.timed };
    activity.command = () => {
      throw new Error('counting broke');
    };
    activity.timed = () => {
      throw new Error('counting broke');
    };
    try {
      const before = publishedTo(a, a.lamp).length;
      const pending = alexa(a, a.lamp, 'm-broken-1');
      await answer(a, a.lamp, before);
      assert.equal((await pending).status, 200);
    } finally {
      Object.assign(activity, saved);
    }
  });

  await t.test('HTTP requests are counted by route template, and the public app has no /metrics', async () => {
    const read = async () => (await values(metrics.register, 'smarthome_http_requests_total')).filter((v) => v.labels.route === '/api/v1/getstate/:dev_id' && v.labels.status_class === '4xx').reduce((n, v) => n + v.value, 0);
    const before = await read();
    await request(app).get('/api/v1/getstate/12345');
    await tick(10);
    assert.equal(await read(), before + 1);
    const res = await request(app).get('/metrics');
    assert.equal(res.status, 404);
    assert.ok(!String(res.text).includes('smarthome_'), 'no metrics on the public app');
  });

  await t.test('every label value in the registry is on its list (no account, device or raw path)', async () => {
    const user = await fixtures.createUser();
    metrics.httpRequest({ method: 'BREW', route: '/account/' + user._id, status: 999, seconds: 0.1 });
    metrics.mqttMessage(user.username);
    metrics.commandEnded(user.username, 'success');
    const all = await metrics.register.getMetricsAsJSON();
    const builtIn = new Set(['le', 'quantile', 'version', 'kind', 'major', 'minor', 'patch', 'space', 'type']);
    let seen = 0;
    for (const m of all) {
      for (const v of m.values) {
        for (const [k, value] of Object.entries(v.labels || {})) {
          seen += 1;
          if (m.name.startsWith('smarthome_')) {
            if (k === 'le') continue;
            assert.ok(k in metrics.LABELS, m.name + ': label ' + k);
            assert.ok(metrics.LABELS[k].includes(String(value)) || value === 'other', m.name + ' ' + k + '=' + value);
          } else assert.ok(builtIn.has(k), m.name + ': library label ' + k);
          for (const secret of [user.username, String(user._id)]) assert.ok(!String(value).includes(secret));
        }
      }
    }
    assert.ok(seen > 0);
  });
};
