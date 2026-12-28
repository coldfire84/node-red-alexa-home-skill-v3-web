'use strict';
// State from Node-RED for a device the account does not have
// (src/services/state-messages.js): counted per account and day instead of
// a warning for each message; at most one alert a day for the account, on
// the existing alert topic; repeats within a few minutes skip the device
// lookup; one info line an hour with the counts of every outcome.
const assert = require('assert/strict');
const path = require('path');

const tick = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));
const HOUR = 60 * 60 * 1000;

module.exports = async (t, { SRC, broker, fixtures }) => {
  const { createStateMessages } = require(path.join(SRC, 'services', 'state-messages'));

  function tracker(extra = {}) {
    let time = Date.UTC(2026, 0, 10, 12, 0, 0);
    const alerts = [];
    const lines = [];
    const messages = createStateMessages(
      Object.assign(
        {
          now: () => time,
          alert: (username, endpointId, message) => alerts.push({ username, endpointId, message }),
          log: (level, text, meta) => lines.push({ level, text, meta }),
        },
        extra
      )
    );
    return { messages, alerts, lines, advance: (ms) => (time += ms) };
  }

  await t.test('one alert a day for an account, whatever the number of devices or messages', async () => {
    const { messages, alerts, advance } = tracker();
    messages.record('unknownDevice', 'ann', 7);
    messages.record('unknownDevice', 'ann', 7);
    messages.record('unknownDevice', 'ann', 8);
    messages.record('unknownDevice', 'bob', 7);
    assert.equal(messages.unknownToday('ann'), 3);
    assert.equal(messages.unknownToday('bob'), 1);
    assert.deepEqual(alerts.map((a) => [a.username, a.endpointId]), [['ann', 7], ['bob', 7]]);
    assert.match(alerts[0].message, /^State received for a device that is not in your account \(endpoint 7\)\. Add the device to your account, or remove it from the flow\./);
    // The next UTC day: counted afresh, one more alert
    advance(24 * HOUR);
    messages.record('unknownDevice', 'ann', 8);
    assert.equal(messages.unknownToday('ann'), 1);
    assert.equal(alerts.length, 3);
  });

  await t.test('a device found missing is skipped for a few minutes only', async () => {
    const { messages, advance } = tracker({ negativeTtlMs: 5 * 60 * 1000 });
    assert.equal(messages.knownMissing('ann', 7), false);
    messages.record('unknownDevice', 'ann', 7);
    assert.equal(messages.knownMissing('ann', 7), true);
    assert.equal(messages.knownMissing('ann', 8), false, 'that device only');
    assert.equal(messages.knownMissing('bob', 7), false, 'that account only');
    advance(5 * 60 * 1000 + 1);
    assert.equal(messages.knownMissing('ann', 7), false);
  });

  await t.test('a cache hit does not renew the time: a flow sending more often than it still sees a restored device', async () => {
    const { messages, advance } = tracker({ negativeTtlMs: 60 * 1000 });
    messages.record('unknownDevice', 'ann', 7);
    for (let i = 0; i < 5; i++) {
      advance(20 * 1000);
      if (!messages.knownMissing('ann', 7)) break;
      messages.record('unknownDevice', 'ann', 7, true);
    }
    assert.equal(messages.knownMissing('ann', 7), false, 'looked up again once the minute is up');
  });

  await t.test('expired entries are reclaimed when the cache is full', async () => {
    const { messages, advance } = tracker({ maxNegative: 2, negativeTtlMs: 1000 });
    messages.record('unknownDevice', 'a', 1);
    messages.record('unknownDevice', 'b', 1);
    advance(1001);
    messages.record('unknownDevice', 'c', 1);
    assert.equal(messages.knownMissing('c', 1), true);
  });

  await t.test("saving one of the account's devices clears its entries", async () => {
    const { messages } = tracker();
    messages.record('unknownDevice', 'ann', 7);
    messages.record('unknownDevice', 'bob', 7);
    require(path.join(SRC, 'services', 'state-messages')).forgetAccount('ann');
    assert.equal(messages.knownMissing('ann', 7), false);
    assert.equal(messages.knownMissing('bob', 7), true, 'other accounts kept');
  });

  await t.test('over MQTT: a device added after state was refused is updated at once', async () => {
    const { stateMessages } = require(path.join(SRC, 'loaders', 'mqtt'));
    const user = await fixtures.createUser();
    const gone = await fixtures.createDevice(user);
    await fixtures.Devices.deleteOne({ _id: gone._id });
    broker.emit('message', 'state/' + user.username + '/' + gone.endpointId, Buffer.from(JSON.stringify({ payload: { state: { power: 'ON' } } })));
    for (let i = 0; i < 50 && !stateMessages.knownMissing(user.username, gone.endpointId); i++) await tick();
    assert.equal(stateMessages.knownMissing(user.username, gone.endpointId), true);
    await fixtures.createDevice(user);
    assert.equal(stateMessages.knownMissing(user.username, gone.endpointId), false);
  });

  await t.test('over MQTT: state that is not JSON, or a JSON null, is counted as invalid and handled', async () => {
    const { stateMessages } = require(path.join(SRC, 'loaders', 'mqtt'));
    const user = await fixtures.createUser();
    const device = await fixtures.createDevice(user);
    const topic = 'state/' + user.username + '/' + device.endpointId;
    const before = stateMessages.hourCounts().invalid;
    for (const body of ['not json', 'null', '[1]', '"ON"'])
      assert.doesNotThrow(() => broker.emit('message', topic, Buffer.from(body)), body);
    // Empty: clearing a retained message, not counted
    broker.emit('message', topic, Buffer.from(''));
    assert.equal(stateMessages.hourCounts().invalid, before + 4);
    // A JSON object without a payload, or with a null one: invalid, with
    // an alert for that device
    const alertTopic = 'message/' + user.username + '/' + device.endpointId;
    const sent = () => broker.published.filter((p) => p.topic === alertTopic).length;
    for (const body of ['{}', '{"payload":null}']) {
      const alerts = sent();
      broker.emit('message', topic, Buffer.from(body));
      for (let i = 0; i < 50 && sent() === alerts; i++) await tick();
      assert.equal(sent(), alerts + 1, body);
    }
    assert.equal(stateMessages.hourCounts().invalid, before + 6);
  });

  await t.test('a full cache admits each new entry without a scan of the others', async () => {
    const { messages, advance } = tracker({ maxNegative: 20000, negativeTtlMs: 60 * 60 * 1000 });
    for (let i = 0; i < 20000; i++) messages.record('unknownDevice', 'u' + (i % 50), i);
    advance(1000);
    const started = Date.now();
    for (let i = 20000; i < 40000; i++) messages.record('unknownDevice', 'u' + (i % 50), i);
    // A scan of 20,000 entries for each of 20,000 misses takes many seconds
    assert.ok(Date.now() - started < 1000, 'admission took ' + (Date.now() - started) + ' ms');
    assert.equal(messages.knownMissing('u0', 0), false, 'oldest gone');
    assert.equal(messages.knownMissing('u0', 39950), true, 'newest kept');
  });

  await t.test('a renewed entry moves to the back, so the front stays the first to expire', async () => {
    const { messages, advance } = tracker({ maxNegative: 2, negativeTtlMs: 1000 });
    messages.record('unknownDevice', 'a', 1);
    advance(100);
    messages.record('unknownDevice', 'b', 1);
    advance(950); // a expired, b live
    messages.record('unknownDevice', 'c', 1); // the expired one makes room
    assert.equal(messages.knownMissing('b', 1), true);
    assert.equal(messages.knownMissing('c', 1), true);
    messages.record('unknownDevice', 'b', 1); // a miss again after a lookup: renewed, to the back
    messages.record('unknownDevice', 'd', 1); // full: c is now the oldest
    assert.equal(messages.knownMissing('c', 1), false);
    assert.equal(messages.knownMissing('b', 1), true);
    assert.equal(messages.knownMissing('d', 1), true);
  });

  await t.test('the caches are bounded', async () => {
    const { messages, alerts } = tracker({ maxNegative: 2, maxAccounts: 2 });
    for (const user of ['a', 'b', 'c']) messages.record('unknownDevice', user, 1);
    // Cache full of live entries: the oldest makes room
    assert.equal(messages.knownMissing('a', 1), false, 'oldest evicted');
    assert.equal(messages.knownMissing('b', 1), true);
    assert.equal(messages.knownMissing('c', 1), true);
    assert.equal(messages.unknownToday('c'), 0);
    assert.equal(alerts.length, 2, 'no alert for an account past the bound');
  });

  await t.test('one info line an hour with the counts, and no usernames', async () => {
    const { messages, lines, advance } = tracker();
    messages.record('updated', 'ann', 1);
    messages.record('unchanged', 'ann', 1);
    messages.record('invalid', 'ann', 1);
    messages.record('unknownDevice', 'ann', 9);
    messages.record('unknownDevice', 'ann', 9, true);
    assert.equal(lines.length, 0);
    advance(HOUR);
    messages.record('updated', 'ann', 1);
    assert.equal(lines.length, 1);
    assert.equal(lines[0].level, 'info');
    assert.deepEqual(lines[0].meta, {
      skipped: 1,
      updated: 1,
      unchanged: 1,
      invalid: 1,
      unknownDevice: 2,
      error: 0,
      busy: 0,
      accountsWithUnknownDevicesToday: 1,
    });
    assert.doesNotMatch(JSON.stringify(lines), /ann/);
  });

  await t.test('over MQTT: one alert for the account, on the device topic, and no warning per message', async () => {
    const user = await fixtures.createUser();
    const send = (id) =>
      broker.emit('message', 'state/' + user.username + '/' + id, Buffer.from(JSON.stringify({ payload: { state: { power: 'ON' } } })));
    const mine = () => broker.published.filter((p) => p.topic.startsWith('message/' + user.username + '/'));
    send(987654);
    for (let i = 0; i < 50 && !mine().length; i++) await tick();
    send(987654);
    send(987655);
    await tick(100);
    assert.equal(mine().length, 1);
    assert.equal(mine()[0].topic, 'message/' + user.username + '/987654');
    const alert = JSON.parse(mine()[0].message);
    assert.equal(alert.severity, 'warn');
    assert.match(alert.message, /not in your account/);
  });
};
