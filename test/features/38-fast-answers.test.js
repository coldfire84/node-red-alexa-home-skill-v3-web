'use strict';
// Early answers (services/fast-answers.js): each rule and each case that
// waits, the settled view after a broker connect, the broker's start, the
// older add-in mark (the installId marker and the fallback), install
// records loaded at start, duplicate-install incidents, the circuit for
// Node-RED not answering (rule 7), early-answer records (contradicted and
// noAnswer), caps, forgetting an account and the counted label sets.
// Through a fake MQTT client and a fake clock; the commands through the
// app are in 39-fast-answers-commands.test.js.
const assert = require('assert/strict');
const path = require('path');
const { EventEmitter } = require('events');

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';
const RUN = '44444444-4444-4444-8444-444444444444';
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

module.exports = async (t, { SRC }) => {
  const fastAnswers = require(path.join(SRC, 'services', 'fast-answers'));
  const { createFastAnswers, RULES, RESULTS } = fastAnswers;
  const { createSubscriptions } = require(path.join(SRC, 'services', 'broker-subscriptions'));
  const topics = require(path.join(SRC, 'services', 'mqtt-topics'));

  // One view with its own clock, client, install records and switches
  function setup({ fast = 'on', silent = 'off', records = true, list = [], incident = () => false, maxAccounts, maxRecords, maxReplay } = {}) {
    const s = { time: 1e12, fast, silent, granted: true, legacyWrites: [], list };
    const client = new EventEmitter();
    client.connected = false;
    client.subscribed = [];
    client.unsubscribed = [];
    client.subscribe = (filter, options, cb) => {
      client.subscribed.push(filter);
      if (cb) cb(null, [{ topic: filter, qos: 0 }]);
    };
    client.unsubscribe = (filter) => client.unsubscribed.push(filter);
    const store = {
      enabled: () => records,
      loadAsync: async () => s.list,
      noteLegacy: (username, at) => s.legacyWrites.push([username, at.getTime()]),
    };
    const fa = createFastAnswers({
      now: () => s.time,
      fastMode: () => s.fast,
      silentMode: () => s.silent,
      installRecords: store,
      recentIncident: (u, id) => incident(u, id),
      subscriptionState: () => ({ 'availability/+/+': { state: s.granted ? 'granted' : 'pending' } }),
      serviceUser: () => 'service-account',
      ...(maxAccounts ? { maxAccounts } : {}),
      ...(maxRecords ? { maxRecords } : {}),
      ...(maxReplay ? { maxReplay } : {}),
    });
    fa.attach(client);
    const send = (topic, payload, retain = false) =>
      client.emit('message', topic, payload === null ? Buffer.alloc(0) : Buffer.from(typeof payload === 'string' ? payload : JSON.stringify(payload)), { retain });
    const v = {
      s,
      fa,
      client,
      advance: (ms) => (s.time += ms),
      connect() {
        client.connected = true;
        client.emit('connect');
      },
      close() {
        client.connected = false;
        client.emit('close');
      },
      marker: () => send('availability/platform', { schema: 1, status: 'online', since: 'x' }, true),
      uptime: (seconds) => send('$SYS/broker/uptime', seconds + ' seconds', true),
      online: (user, id, devices, { retain = false, extra = {} } = {}) =>
        send('availability/' + user + '/' + id, Object.assign({ status: 'online', schema: 1, version: '0.5.0', runId: RUN }, devices === undefined ? {} : { devices }, extra), retain),
      offline: (user, id) => send('availability/' + user + '/' + id, null),
      state: (user, endpointId, extra = {}) => send('state/' + user + '/' + endpointId, Object.assign({ payload: { state: { power: 'ON' } } }, extra)),
      response: (user, endpointId, messageId, extra = {}) => send('response/' + user + '/' + endpointId, Object.assign({ messageId, success: true }, extra)),
      decide: (user, endpointId, { ids = ['m-' + Math.random()], connected = true } = {}) =>
        fa.decide({ platform: 'alexa', username: user, endpointId, messageIds: ids, connected }),
      rule: (user, endpointId, options) => {
        const d = v.decide(user, endpointId, options);
        return d ? d.rule + (d.act ? '' : ' (log)') : 'wait';
      },
      count: (rule, mode, result) => (fa.summary().earlyAnswers.find((r) => r.rule === rule && r.mode === mode && r.result === result) || { n: 0 }).n,
      unanswered: (rule, mode) => (fa.summary().noAnswer.find((r) => r.rule === rule && r.mode === mode) || { n: 0 }).n,
    };
    return v;
  }
  // Connected, uptime read (broker up for an hour) and settled by the marker
  async function ready(options) {
    const v = setup(options);
    await v.fa.loadRecordsAsync();
    v.connect();
    v.uptime(3600);
    v.marker();
    return v;
  }
  const tick = () => new Promise((r) => setImmediate(r));

  await t.test('off: nothing is decided, read or subscribed', async () => {
    const v = setup({ fast: 'off', silent: 'off' });
    v.connect();
    v.marker();
    v.offline('alice', A);
    v.advance(MINUTE);
    assert.equal(v.decide('alice', 1, { connected: false }), null);
    assert.equal(v.decide('alice', 1), null);
    assert.deepEqual(v.client.subscribed, [], 'not even the broker uptime');
    assert.equal(v.fa.summary().accounts, 0);
    assert.deepEqual(v.fa.summary().earlyAnswers, []);
  });

  await t.test('rule 1: not connected to the broker answers at once in on mode only', async () => {
    const v = await ready();
    const on = v.decide('alice', 1, { ids: ['r1'], connected: false });
    assert.deepEqual(on, { rule: 'not_connected', mode: 'on', act: true, outcome: 'failed', alexa: 'SERVICE', google: 'transientError' });
    // Nothing is published, so no answer can contradict it: no record
    v.response('alice', 1, 'r1');
    assert.equal(v.count('not_connected', 'on', 'contradicted'), 0);
    assert.equal(v.count('not_connected', 'on', 'answered'), 1);
    v.s.fast = 'log';
    const log = v.decide('alice', 1, { ids: ['r2'], connected: false });
    assert.equal(log.act, false);
    assert.equal(v.count('not_connected', 'log', 'would_answer'), 1);
    // Log mode publishes as before; an answer contradicts it
    v.response('alice', 1, 'r2');
    assert.equal(v.count('not_connected', 'log', 'contradicted'), 1);
    // Works without install records and before the view is settled
    const bare = setup({ records: false });
    assert.equal(bare.rule('bob', 1, { connected: false }), 'not_connected');
    // FAST_ANSWERS off: rule 1 is off too, whatever FAST_ANSWERS_SILENT says
    const silentOnly = setup({ fast: 'off', silent: 'on' });
    assert.equal(silentOnly.decide('bob', 1, { connected: false }), null);
  });

  await t.test('rule 4: every known install offline for 15 s answers BRIDGE_UNREACHABLE', async () => {
    const v = await ready();
    v.online('alice', A, ['1']);
    v.offline('alice', A);
    assert.equal(v.rule('alice', 1), 'wait', 'inside the 15 s grace');
    v.advance(14999);
    assert.equal(v.rule('alice', 1), 'wait');
    v.advance(1);
    const d = v.decide('alice', 1);
    assert.deepEqual(d, { rule: 'bridge_offline', mode: 'on', act: true, outcome: 'bridgeOffline', alexa: 'BRIDGE_UNREACHABLE', google: 'deviceOffline' });
    // An online message since: waits again
    v.online('alice', A, ['1']);
    assert.equal(v.rule('alice', 1), 'wait');
    // A reconnect inside the grace period (Will, then online at once)
    v.offline('alice', A);
    v.advance(3000);
    v.online('alice', A, ['1']);
    v.advance(20000);
    assert.equal(v.rule('alice', 1), 'wait');
    // Two installs: one offline, one unknown (not reconfirmed): wait
    v.online('alice', B, ['1']);
    v.offline('alice', A);
    v.advance(20000);
    v.connect();
    v.uptime(3600);
    v.marker();
    assert.equal(v.rule('alice', 1), 'wait', 'B is unknown after the reconnect');
    // Log mode: would answer, changes nothing
    const w = await ready({ fast: 'log' });
    w.online('carol', A, ['1']);
    w.offline('carol', A);
    w.advance(16000);
    assert.equal(w.rule('carol', 1), 'bridge_offline (log)');
    assert.equal(w.count('bridge_offline', 'log', 'would_answer'), 1);
  });

  await t.test('waits with no install records, one unknown install, or the view not settled', async () => {
    // No install records stored: rules 3 to 5 are off
    const none = await ready({ records: false });
    none.online('alice', A, ['1']);
    none.offline('alice', A);
    none.advance(MINUTE);
    assert.equal(none.rule('alice', 1), 'wait');
    assert.equal(none.rule('alice', 2), 'wait');
    // An account the view has no install for (an older add-in, or nothing
    // connected) is rule 7's, which is off here
    const v = await ready();
    assert.equal(v.rule('nobody', 1), 'wait');
    // Unknown: an online message that is not "online"
    v.online('dave', A, ['1'], { extra: { status: 'starting' } });
    v.advance(MINUTE);
    assert.equal(v.rule('dave', 2), 'wait');
    // Not settled: connected, the marker not yet seen
    const u = setup();
    await u.fa.loadRecordsAsync();
    u.connect();
    u.uptime(3600);
    u.online('erin', A, ['1'], { retain: true });
    u.offline('erin', A);
    u.advance(20000);
    assert.equal(u.rule('erin', 1), 'wait');
    u.marker();
    assert.equal(u.rule('erin', 1), 'bridge_offline');
    // Not connected at all
    u.close();
    assert.equal(u.rule('erin', 1), 'wait');
  });

  await t.test('rule 5: no online install lists the device answers ENDPOINT_UNREACHABLE', async () => {
    const v = await ready();
    v.online('alice', A, ['1', '2']);
    assert.equal(v.rule('alice', 1), 'wait', 'listed');
    const d = v.decide('alice', 3);
    assert.deepEqual(d, { rule: 'device_not_listed', mode: 'on', act: true, outcome: 'deviceOffline', alexa: 'ENDPOINT_UNREACHABLE', google: 'deviceOffline' });
    // Ids compare as device ids: "007" is device 7
    v.online('alice', A, ['007']);
    assert.equal(v.rule('alice', 7), 'wait');
    assert.equal(v.rule('alice', '7'), 'wait');
    // A second install that left its list out: wait
    v.online('alice', B);
    assert.equal(v.rule('alice', 3), 'wait');
    // The second install lists it
    v.online('alice', B, ['3']);
    assert.equal(v.rule('alice', 3), 'wait');
    assert.equal(v.rule('alice', 4), 'device_not_listed');
    // One install offline inside its grace period: wait
    v.offline('alice', B);
    assert.equal(v.rule('alice', 4), 'wait');
    v.advance(16000);
    assert.equal(v.rule('alice', 4), 'device_not_listed');
    // A list that did not read (unknown field): no list, wait
    v.online('alice', A, ['1'], { extra: { surprise: 1 } });
    assert.equal(v.rule('alice', 4), 'wait');
    // A deploy that adds the device: the new list counts at once
    v.online('alice', A, ['1']);
    assert.equal(v.rule('alice', 9), 'device_not_listed');
    v.online('alice', A, ['1', '9']);
    assert.equal(v.rule('alice', 9), 'wait');
  });

  await t.test('after a broker start, replayed device lists are trusted only after 10 minutes', async () => {
    // The broker started a minute ago: a replayed list may be older than
    // what the install last sent
    const v = setup();
    await v.fa.loadRecordsAsync();
    v.connect();
    assert.ok(v.client.subscribed.includes('$SYS/broker/uptime'));
    v.uptime(60);
    assert.ok(v.client.unsubscribed.includes('$SYS/broker/uptime'), 'read once');
    v.online('alice', A, ['1'], { retain: true });
    v.marker();
    assert.equal(v.rule('alice', 2), 'wait', 'replayed list');
    v.advance(9 * MINUTE - 1);
    assert.equal(v.rule('alice', 2), 'wait');
    v.advance(1);
    assert.equal(v.rule('alice', 2), 'device_not_listed', '10 minutes after the broker start');
    // A live list is trusted at once
    const w = setup();
    await w.fa.loadRecordsAsync();
    w.connect();
    w.uptime(5);
    w.online('bob', A, ['1'], { retain: true });
    w.marker();
    assert.equal(w.rule('bob', 2), 'wait');
    w.online('bob', A, ['1']);
    assert.equal(w.rule('bob', 2), 'device_not_listed');
    // Uptime not read within 10 s: taken as a broker that just started
    const x = setup();
    await x.fa.loadRecordsAsync();
    x.connect();
    x.online('carol', A, ['1'], { retain: true });
    x.marker();
    assert.equal(x.rule('carol', 2), 'wait');
    await new Promise((r) => setTimeout(r, 10)); // the 10 s timer is real time
    x.advance(10 * MINUTE);
    assert.equal(x.rule('carol', 2), 'wait', 'uptime still unknown: not trusted');
    // The broker up for an hour: the replay is trusted
    const y = await ready();
    y.online('dave', A, ['1'], { retain: true });
    assert.equal(y.rule('dave', 2), 'device_not_listed');
  });

  await t.test('settling: the marker, or a quiet period once availability is granted', async () => {
    // Replay in any order, interleaved with live messages
    const v = setup();
    await v.fa.loadRecordsAsync();
    v.connect();
    v.uptime(3600);
    v.online('alice', B, ['1'], { retain: true });
    v.online('alice', A, ['1']); // live
    v.online('alice', C, ['1'], { retain: true });
    v.offline('alice', C); // live: went while the replay ran
    assert.equal(v.rule('alice', 2), 'wait', 'not settled');
    v.marker();
    v.advance(16000);
    assert.equal(v.rule('alice', 2), 'device_not_listed', 'A and B online, C offline past its grace');
    // A slow replay without the marker stays unsettled
    const w = setup();
    await w.fa.loadRecordsAsync();
    w.connect();
    w.uptime(3600);
    for (let i = 0; i < 20; i += 1) {
      w.online('u' + i, A, ['1'], { retain: true });
      w.advance(2000);
    }
    assert.equal(w.rule('u0', 2), 'wait', '40 s, but a retained message 2 s ago');
    w.advance(3000);
    assert.equal(w.rule('u0', 2), 'device_not_listed', '5 s quiet after 30 s');
    // A grant first seen late is quiet for 5 s from then
    const late = setup();
    await late.fa.loadRecordsAsync();
    late.s.granted = false;
    late.connect();
    late.uptime(3600);
    late.advance(MINUTE);
    assert.equal(late.rule('bob', 2), 'wait');
    late.s.granted = true;
    assert.equal(late.rule('bob', 2), 'wait', 'granted just now');
    late.online('bob', A, ['1'], { retain: true });
    late.advance(4999);
    assert.equal(late.rule('bob', 2), 'wait');
    late.advance(1);
    assert.equal(late.rule('bob', 2), 'device_not_listed');
    // Under 30 s: not settled however quiet
    const x = setup();
    await x.fa.loadRecordsAsync();
    x.connect();
    x.uptime(3600);
    x.online('bob', A, ['1'], { retain: true });
    x.advance(29999);
    assert.equal(x.rule('bob', 2), 'wait');
    x.advance(1);
    assert.equal(x.rule('bob', 2), 'device_not_listed');
    // Availability not granted: never settled, not even by the marker
    const y = setup();
    await y.fa.loadRecordsAsync();
    y.s.granted = false;
    y.connect();
    y.uptime(3600);
    y.online('carol', A, ['1'], { retain: true });
    y.marker();
    y.advance(MINUTE);
    assert.equal(y.rule('carol', 2), 'wait');
    // A reconnect resets it; a same-client-ID takeover (Will, then online)
    // is an offline inside the grace period
    v.close();
    assert.equal(v.rule('alice', 2), 'wait');
    v.connect();
    v.uptime(3600);
    v.online('alice', A, ['1'], { retain: true });
    v.online('alice', B, ['1'], { retain: true });
    assert.equal(v.rule('alice', 2), 'wait');
    v.marker();
    assert.equal(v.rule('alice', 2), 'device_not_listed');
    v.offline('alice', A);
    v.online('alice', A, ['1']);
    assert.equal(v.rule('alice', 2), 'device_not_listed', 'A back online at once');
  });

  await t.test('a replay long enough to have been cut by the broker keeps rules 3 to 5 waiting', async () => {
    const v = setup({ maxReplay: 3 });
    await v.fa.loadRecordsAsync();
    v.connect();
    v.uptime(3600);
    v.online('alice', A, ['1'], { retain: true });
    v.online('bob', A, ['1'], { retain: true });
    v.online('carol', A, ['1'], { retain: true });
    v.marker();
    assert.equal(v.fa.summary().replayCut, true);
    assert.equal(v.rule('alice', 2), 'wait', 'installs past the cut are not known');
    // Rule 1 still applies
    assert.equal(v.rule('alice', 2, { connected: false }), 'not_connected');
    // The next connect with a shorter replay: usable again
    v.connect();
    v.uptime(3600);
    v.online('alice', A, ['1'], { retain: true });
    v.online('bob', A, ['1'], { retain: true });
    v.marker();
    assert.equal(v.fa.summary().replayCut, false);
    assert.equal(v.rule('alice', 2), 'device_not_listed');
    assert.equal(fastAnswers.MAX_REPLAY, 100, 'under the 120 Mosquitto 1.6 keeps by default');
  });

  await t.test('older add-ins: unmarked traffic marks the account for 90 days', async () => {
    const v = await ready();
    v.online('alice', A, ['1']);
    v.offline('alice', A);
    v.advance(16000);
    assert.equal(v.rule('alice', 1), 'bridge_offline');
    // A state message while no install is online, without the marker:
    // an older add-in answers for the account
    v.state('alice', 1);
    assert.equal(v.rule('alice', 1), 'wait');
    assert.deepEqual(v.s.legacyWrites.map((w) => w[0]), ['alice'], 'written to the install records');
    v.advance(6 * DAY);
    assert.equal(v.rule('alice', 1), 'wait', 'legacy traffic in the last 7 days');
    v.state('alice', 1);
    assert.equal(v.s.legacyWrites.length, 2, 'a day later: written again');
    v.state('alice', 1);
    assert.equal(v.s.legacyWrites.length, 2, 'at most once an hour');
    v.advance(90 * DAY);
    assert.equal(v.rule('alice', 1), 'bridge_offline', 'after 90 days');

    // Marked traffic (add-in 0.5 adds its installId) does not mark it
    const w = await ready();
    w.online('bob', A, ['1']);
    w.state('bob', 1, { installId: A });
    w.response('bob', 1, 'x', { installId: A });
    w.offline('bob', A);
    w.advance(16000);
    assert.equal(w.rule('bob', 1), 'bridge_offline');
    // The marker of an install the view does not know is still a marker
    w.state('bob', 1, { installId: B });
    assert.equal(w.rule('bob', 1), 'bridge_offline');

    // Fallback (a 0.5 pre-release without the marker): unmarked traffic
    // while an install is online is taken to be that install's
    const x = await ready();
    x.online('carol', A, ['1']);
    x.state('carol', 1);
    assert.equal(x.rule('carol', 2), 'device_not_listed', 'not marked');
    // Once that install has sent the marker, unmarked traffic is another
    // add-in's
    x.state('carol', 1, { installId: A });
    x.state('carol', 1);
    assert.equal(x.rule('carol', 2), 'wait', 'marked as older add-in');
    // Fallback marks only traffic with no install online
    const y = await ready();
    y.online('dave', A, ['1']);
    y.response('dave', 1, 'y');
    y.offline('dave', A);
    y.advance(16000);
    assert.equal(y.rule('dave', 1), 'bridge_offline');
    y.response('dave', 1, 'z');
    assert.equal(y.rule('dave', 1), 'wait');
    // Not while the view is not settled: an online install may not be
    // replayed yet
    const z = setup();
    await z.fa.loadRecordsAsync();
    z.connect();
    z.uptime(3600);
    z.state('erin', 1);
    z.online('erin', A, ['1'], { retain: true });
    z.marker();
    assert.equal(z.rule('erin', 2), 'device_not_listed');
  });

  await t.test('fixes: traffic during the replay, rule 7 evidence and records not loaded', async () => {
    // Unmarked traffic while not settled is judged when the view settles
    const v = setup();
    await v.fa.loadRecordsAsync();
    v.connect();
    v.uptime(3600);
    v.state('alice', 1);
    v.online('bob', A, ['1'], { retain: true });
    v.state('bob', 1);
    v.marker();
    v.online('alice', A, ['1']);
    assert.equal(v.rule('alice', 2), 'wait', 'alice had no install online: older add-in');
    assert.equal(v.rule('bob', 2), 'device_not_listed', 'bob: taken to be the install');
    // Timeouts before a reconnect do not count for rule 7
    const w = await ready({ fast: 'off', silent: 'on' });
    w.advance(10 * MINUTE);
    w.fa.timedOut('carol');
    w.advance(15000);
    w.fa.timedOut('carol');
    w.connect();
    w.uptime(3600);
    w.marker();
    w.advance(10 * MINUTE);
    w.fa.timedOut('carol');
    assert.equal(w.rule('carol', 1), 'wait', 'one timeout on this connection');
    // Rule 7 waits until the install records are loaded
    const x = setup({ fast: 'off', silent: 'on' });
    x.connect();
    x.uptime(3600);
    x.marker();
    x.advance(10 * MINUTE);
    for (let i = 0; i < 3; i += 1) {
      x.fa.timedOut('dave');
      x.advance(15000);
    }
    assert.equal(x.rule('dave', 1), 'wait');
    await x.fa.loadRecordsAsync();
    assert.equal(x.rule('dave', 1), 'not_answering');
    // A cut replay: rule 7 waits too (an install past the cut is not known)
    const y = await ready({ fast: 'off', silent: 'on', maxReplay: 2 });
    y.connect();
    y.uptime(3600);
    y.online('u1', A, ['1'], { retain: true });
    y.online('u2', A, ['1'], { retain: true });
    y.marker();
    y.advance(10 * MINUTE);
    for (let i = 0; i < 3; i += 1) {
      y.fa.timedOut('erin');
      y.advance(15000);
    }
    assert.equal(y.rule('erin', 1), 'wait');
  });

  await t.test('restart: offline and older add-in records are loaded, online ones are not', async () => {
    const v = setup({
      list: [
        { username: 'alice', installId: A, status: 'offline', since: new Date(1e12 - 10 * MINUTE) },
        { username: 'bob', installId: A, status: 'online', since: new Date(1e12 - 10 * MINUTE) },
        { username: 'carol', installId: 'legacy', status: 'unknown', lastTrafficAt: new Date(1e12 - DAY) },
        { username: 'carol', installId: A, status: 'offline', since: new Date(1e12 - DAY) },
        { username: 'dave', installId: A, status: 'offline', since: new Date(1e12 - DAY) },
        { username: 'erin', installId: A, status: 'unknown', since: new Date(1e12 - DAY) },
      ],
    });
    await v.fa.loadRecordsAsync();
    v.connect();
    v.uptime(3600);
    // Offline records are usable only once the replay is complete
    assert.equal(v.rule('alice', 1), 'wait');
    v.online('dave', A, ['1'], { retain: true }); // dave's install came back
    v.marker();
    assert.equal(v.rule('alice', 1), 'bridge_offline', 'loaded offline');
    assert.equal(v.rule('bob', 1), 'wait', 'online records are not loaded as online');
    assert.equal(v.rule('carol', 1), 'wait', 'older add-in record loaded');
    assert.equal(v.rule('dave', 1), 'wait', 'replayed online: listed');
    assert.equal(v.rule('dave', 2), 'device_not_listed');
    assert.equal(v.rule('erin', 1), 'wait', 'unknown records are not loaded');
    // Before the records are loaded, rules 3 to 5 wait
    const w = setup({ list: [{ username: 'alice', installId: A, status: 'offline', since: new Date(1e12 - 10 * MINUTE) }] });
    w.connect();
    w.uptime(3600);
    w.marker();
    w.online('bob', A, ['1']);
    assert.equal(w.rule('bob', 2), 'wait', 'records not loaded yet');
    await w.fa.loadRecordsAsync();
    assert.equal(w.rule('bob', 2), 'device_not_listed');
    // Reconciliation: an online install not replayed after a reconnect is
    // unknown, never offline
    const x = await ready();
    x.online('carol', A, ['1']);
    x.connect();
    x.uptime(3600);
    x.marker();
    x.advance(MINUTE);
    assert.equal(x.rule('carol', 1), 'wait');
    assert.equal(x.rule('carol', 2), 'wait');
  });

  await t.test('duplicate installs: an empty message during an open incident does not set offline', async () => {
    let open = false;
    let recent = false;
    const v = await ready({ incident: () => open || recent });
    v.online('alice', A, ['1']);
    open = true;
    v.offline('alice', A);
    v.advance(MINUTE);
    assert.equal(v.rule('alice', 2), 'wait', 'two copies: status and list are ambiguous');
    open = false;
    assert.equal(v.rule('alice', 2), 'device_not_listed', 'still online, list still read');
    v.offline('alice', A);
    recent = true;
    v.advance(MINUTE);
    assert.equal(v.rule('alice', 1), 'wait', 'an incident in the last 30 minutes');
    recent = false;
    assert.equal(v.rule('alice', 1), 'bridge_offline');
    // duplicate-installs.js keeps the incident for 30 minutes after it closes
    const di = require(path.join(SRC, 'services', 'duplicate-installs'));
    let time = 1e12;
    const dup = di.createDuplicateInstalls({ now: () => new Date(time), emailEnabled: () => false });
    const R1 = '55555555-5555-4555-8555-555555555555';
    const R2 = '66666666-6666-4666-8666-666666666666';
    const say = (run) => dup.handle('availability/alice/' + A, Buffer.from(JSON.stringify({ status: 'online', schema: 1, version: '0.5.0', runId: run })), { retain: false });
    assert.equal(dup.recentIncident('alice', A), false);
    say(R1);
    say(R2);
    say(R1);
    assert.equal(dup.recentIncident('alice', A), true, 'open');
    assert.equal(dup.recentIncident('alice', B), false, 'another install');
    time += di.QUIET_MS;
    assert.equal(dup.recentIncident('alice', A), true, 'closed just now');
    time += di.WINDOW_MS - 1;
    dup.sweep(time);
    assert.equal(dup.recentIncident('alice', A), true);
    time += 1;
    dup.sweep(time);
    assert.equal(dup.recentIncident('alice', A), false, '30 minutes after it closed');
  });

  await t.test('early-answer records: an answer from Node-RED is counted as contradicted', async () => {
    const v = await ready({ fast: 'log' });
    v.online('alice', A, ['1']);
    assert.equal(v.rule('alice', 2, { ids: ['L1'] }), 'device_not_listed (log)');
    v.response('alice', 2, 'L1');
    assert.equal(v.count('device_not_listed', 'log', 'contradicted'), 1);
    // A second answer for it is not counted again
    v.response('alice', 2, 'L1');
    assert.equal(v.count('device_not_listed', 'log', 'contradicted'), 1);
    // Log mode does not mark the account
    assert.equal(v.rule('alice', 2, { ids: ['L2'] }), 'device_not_listed (log)');
    // An answer for another device or account is not this record's
    v.response('alice', 3, 'L2');
    v.response('bob', 2, 'L2');
    assert.equal(v.count('device_not_listed', 'log', 'contradicted'), 1);
    // No answer within 5 s: counted as noAnswer
    v.advance(5001);
    v.fa.summary();
    assert.equal(v.unanswered('device_not_listed', 'log'), 1);
    v.response('alice', 2, 'L2');
    assert.equal(v.count('device_not_listed', 'log', 'contradicted'), 1, 'too late to be its answer');
    // On mode: contradicted, and the account is marked (rule 3)
    v.s.fast = 'on';
    v.online('alice', A, ['1'], { extra: {} });
    v.state('alice', 1, { installId: A });
    assert.equal(v.rule('alice', 2, { ids: ['O1'] }), 'device_not_listed');
    v.response('alice', 2, 'O1', { installId: A });
    assert.equal(v.count('device_not_listed', 'on', 'contradicted'), 1);
    assert.equal(v.rule('alice', 2), 'wait', 'marked as possibly running an older add-in');
    // At most maxRecords records, the oldest dropped
    const w = await ready({ fast: 'log', maxRecords: 3 });
    w.online('bob', A, ['1']);
    for (const id of ['a', 'b', 'c', 'd']) w.decide('bob', 2, { ids: [id] });
    w.response('bob', 2, 'a');
    w.response('bob', 2, 'd');
    assert.equal(w.count('device_not_listed', 'log', 'contradicted'), 1, 'the oldest record was dropped');
    // A Google request publishes one message per execution: one record each
    w.decide('bob', 5, { ids: ['g1', 'g2'] });
    w.response('bob', 5, 'g2');
    assert.equal(w.count('device_not_listed', 'log', 'contradicted'), 2);
  });

  await t.test('rule 7: 3 timeouts and 10 silent minutes answer ENDPOINT_UNREACHABLE', async () => {
    const v = await ready({ fast: 'off', silent: 'on' });
    v.advance(10 * MINUTE); // connected for 10 minutes, nothing heard
    v.fa.timedOut('alice');
    v.advance(15000);
    v.fa.timedOut('alice');
    v.advance(14999);
    v.fa.timedOut('alice');
    assert.equal(v.rule('alice', 1), 'wait', '3 timeouts, but over less than 30 s');
    v.advance(1);
    v.fa.timedOut('alice');
    const d = v.decide('alice', 1);
    assert.deepEqual(d, { rule: 'not_answering', mode: 'on', act: true, outcome: 'notAnswering', alexa: 'ENDPOINT_UNREACHABLE', google: 'deviceOffline' });
    // One command a minute goes the normal way (the probe)
    v.advance(MINUTE - 1);
    assert.equal(v.rule('alice', 1), 'not_answering');
    v.advance(1);
    assert.equal(v.rule('alice', 1), 'wait', 'the probe');
    assert.equal(v.rule('alice', 1), 'not_answering');
    // Open for 5 minutes, renewed by each further timeout (the probe's)
    v.advance(3 * MINUTE);
    v.fa.timedOut('alice');
    v.advance(4 * MINUTE + 59000);
    assert.equal(v.rule('alice', 2), 'wait', 'a probe');
    assert.equal(v.rule('alice', 2), 'not_answering', 'still open after 7 minutes');
    v.advance(1000);
    assert.equal(v.rule('alice', 2), 'wait', '5 minutes after the last timeout');
    // Another timeout opens it again at once (no answer came)
    v.fa.timedOut('alice');
    assert.equal(v.rule('alice', 2), 'not_answering');
    // Any message from the account's Node-RED closes it
    v.state('alice', 1);
    assert.equal(v.rule('alice', 2), 'wait');
    // A late answer is an answer: the count starts again, and 10 minutes
    // of silence are needed again
    for (let i = 0; i < 3; i += 1) {
      v.fa.timedOut('alice');
      v.advance(20000);
    }
    assert.equal(v.rule('alice', 2), 'wait', 'heard a minute ago');
    v.response('alice', 1, 'late');
    v.advance(10 * MINUTE);
    v.fa.timedOut('alice');
    v.fa.timedOut('alice');
    assert.equal(v.rule('alice', 2), 'wait', '2 timeouts since the answer');
    v.advance(30000);
    v.fa.timedOut('alice');
    assert.equal(v.rule('alice', 2), 'not_answering');
    // An availability message closes it too
    v.online('alice', A, ['1']);
    assert.equal(v.rule('alice', 2), 'wait');
  });

  await t.test('rule 7: only accounts with no 0.5 install, not right after a connect, and its own switch', async () => {
    const open = (v, user) => {
      for (let i = 0; i < 3; i += 1) {
        v.fa.timedOut(user);
        v.advance(15000);
      }
    };
    const v = await ready({ fast: 'off', silent: 'on' });
    // An account with an install record never uses rule 7
    v.online('alice', A, ['1']);
    v.offline('alice', A);
    v.advance(11 * MINUTE);
    open(v, 'alice');
    assert.equal(v.rule('alice', 1), 'wait');
    // An older add-in only: rule 7 applies
    v.state('bob', 1);
    v.advance(11 * MINUTE);
    open(v, 'bob');
    assert.equal(v.rule('bob', 1), 'not_answering');
    // Silence counts from the connect: the web may have missed messages
    v.connect();
    v.uptime(3600);
    v.marker();
    open(v, 'carol');
    assert.equal(v.rule('carol', 1), 'wait', 'connected under 10 minutes ago');
    // Log mode: would answer, counted
    const w = await ready({ fast: 'on', silent: 'log' });
    w.advance(10 * MINUTE);
    open(w, 'dave');
    assert.equal(w.rule('dave', 1), 'not_answering (log)');
    assert.equal(w.count('not_answering', 'log', 'would_answer'), 1);
    // Off: timeouts are not even counted
    const x = await ready({ fast: 'on', silent: 'off' });
    x.advance(10 * MINUTE);
    open(x, 'erin');
    x.s.silent = 'on';
    assert.equal(x.rule('erin', 1), 'wait');
    // Not settled: wait
    const y = setup({ silent: 'on' });
    y.connect();
    y.advance(10 * MINUTE);
    y.s.granted = false;
    open(y, 'frank');
    assert.equal(y.rule('frank', 1), 'wait');
  });

  await t.test('caps: 20 installs per account, the account cap, and forgetting an account', async () => {
    const id = (i) => '00000000-0000-4000-8000-' + String(i).padStart(12, '0');
    const v = await ready();
    for (let i = 0; i < 20; i += 1) v.online('alice', id(i), ['1']);
    assert.equal(v.rule('alice', 2), 'device_not_listed');
    v.online('alice', id(20), ['1']);
    assert.equal(v.rule('alice', 2), 'wait', 'past the cap the account waits');
    // The account cap: a new account is not tracked, and rule 7 is off
    const w = await ready({ silent: 'on', maxAccounts: 2 });
    w.online('a1', A, ['1']);
    w.online('a2', A, ['1']);
    w.online('a3', A, ['1']);
    assert.equal(w.rule('a3', 2), 'wait');
    w.advance(10 * MINUTE);
    for (let i = 0; i < 3; i += 1) {
      w.fa.timedOut('a4');
      w.advance(15000);
    }
    assert.equal(w.rule('a4', 1), 'wait', 'the view is full');
    // forgetAccount: nothing about the account stays
    const x = await ready({ fast: 'log', silent: 'on' });
    x.online('alice', A, ['1']);
    x.decide('alice', 2, { ids: ['f1'] });
    x.fa.timedOut('bob');
    x.fa.forgetAccount('alice');
    x.fa.forgetAccount('bob');
    assert.equal(x.fa.summary().accounts, 0);
    assert.equal(x.fa.summary().records, 0);
    x.response('alice', 2, 'f1');
    assert.equal(x.count('device_not_listed', 'log', 'contradicted'), 0);
    // The service account's own messages are not an account's Node-RED
    const accounts = x.fa.summary().accounts;
    x.online('service-account', A, ['1']);
    x.state('service-account', 1);
    assert.equal(x.fa.summary().accounts, accounts);
  });

  await t.test('counted label sets are bounded; switches read off, log or on', async () => {
    const v = await ready({ fast: 'log', silent: 'log' });
    v.decide('alice', 1, { connected: false });
    v.online('bob', A, ['1']);
    v.decide('bob', 2);
    for (const row of v.fa.summary().earlyAnswers) {
      assert.ok(Object.keys(RULES).includes(row.rule), row.rule);
      assert.ok(['log', 'on'].includes(row.mode), row.mode);
      assert.ok(RESULTS.includes(row.result), row.result);
    }
    assert.deepEqual(Object.keys(RULES), ['not_connected', 'bridge_offline', 'device_not_listed', 'not_answering']);
    assert.deepEqual(RESULTS, ['answered', 'would_answer', 'contradicted']);
    // Nothing about an account in the summary
    const text = JSON.stringify(v.fa.summary());
    for (const secret of ['alice', 'bob', A]) assert.ok(!text.includes(secret), secret);
    const before = { f: process.env.FAST_ANSWERS };
    try {
      for (const [value, mode] of [[undefined, 'off'], ['', 'off'], ['log', 'log'], [' ON ', 'on'], ['yes', 'off'], ['1', 'off']]) {
        if (value === undefined) delete process.env.FAST_ANSWERS;
        else process.env.FAST_ANSWERS = value;
        assert.equal(fastAnswers.modeFromEnv('FAST_ANSWERS'), mode, String(value));
      }
    } finally {
      if (before.f === undefined) delete process.env.FAST_ANSWERS;
      else process.env.FAST_ANSWERS = before.f;
    }
  });

  await t.test('subscriptions: availability/platform only after availability/+/+ is answered', async () => {
    const asked = [];
    const client = { subscribe: (filter, options, cb) => asked.push({ filter, cb }) };
    const subs = createSubscriptions(topics.SUBSCRIPTIONS, topics.qosOf, { after: topics.SUBSCRIBE_AFTER, retry: { firstMs: 5, maxMs: 10 } });
    subs.subscribe(client);
    assert.deepEqual(asked.map((a) => a.filter), ['state/#', 'response/#', 'availability/+/+']);
    asked[2].cb(null, [{ topic: 'availability/+/+', qos: 128 }]);
    assert.deepEqual(asked.slice(3).map((a) => a.filter), ['availability/platform'], 'refused: still sent');
    // Its retry does not send availability/platform again
    await new Promise((r) => setTimeout(r, 20));
    const retry = asked.find((a, i) => i > 3 && a.filter === 'availability/+/+');
    assert.ok(retry, 'retried');
    retry.cb(null, [{ topic: 'availability/+/+', qos: 1 }]);
    assert.equal(asked.filter((a) => a.filter === 'availability/platform').length, 1);
    // A new connection starts again
    asked.length = 0;
    subs.subscribe(client);
    assert.deepEqual(asked.map((a) => a.filter), ['state/#', 'response/#', 'availability/+/+']);
    asked[2].cb(null, [{ topic: 'availability/+/+', qos: 1 }]);
    assert.deepEqual(asked.slice(3).map((a) => a.filter), ['availability/platform']);
    assert.equal(subs.state()['availability/platform'].state, 'pending');
    asked[3].cb(null, [{ topic: 'availability/platform', qos: 1 }]);
    assert.equal(subs.state()['availability/platform'].state, 'granted');
    // Without after: every filter at once, as before
    const plain = [];
    createSubscriptions(topics.SUBSCRIPTIONS, topics.qosOf).subscribe({ subscribe: (f) => plain.push(f) });
    assert.deepEqual(plain, topics.SUBSCRIPTIONS);
    await tick();
  });
};
