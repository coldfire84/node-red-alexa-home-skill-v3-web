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

const A = '11111111-1111-4111-8111-111111111111';
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;
// UTC midnight of the day of time, minus days
const midnight = (time, days = 0) => {
  const d = new Date(time);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - days * DAY;
};

module.exports = async (t, { SRC }) => {
  const fastAnswers = require(path.join(SRC, 'services', 'fast-answers'));
  const { createFastAnswers, STALE_BRIDGE_DAYS } = fastAnswers;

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

};
