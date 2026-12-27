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

  await t.test('the caches are bounded', async () => {
    const { messages, alerts } = tracker({ maxNegative: 2, maxAccounts: 2 });
    for (const user of ['a', 'b', 'c']) messages.record('unknownDevice', user, 1);
    assert.equal(messages.knownMissing('c', 1), false, 'not cached past the bound');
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
