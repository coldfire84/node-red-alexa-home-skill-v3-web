'use strict';
// Commands waiting for Node-RED's acknowledgement (src/services/
// command-tracker.js): an acknowledgement counts only for the account and
// device on its topic and the message id it carries; Alexa and Google never
// share an entry; ids cannot run into each other.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

const tick = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

module.exports = async (t, { app, broker, fixtures, SRC }) => {
  const { createCommandTracker, newMessageId } = require(path.join(SRC, 'services', 'command-tracker'));

  await t.test('ids that would join to the same string stay apart ("ab1" + "23" and "ab12" + "3")', async () => {
    const tracker = createCommandTracker();
    const a = tracker.add({ platform: 'google', user: 'u1', messageId: 'ab1', endpointId: '23' });
    const b = tracker.add({ platform: 'google', user: 'u1', messageId: 'ab12', endpointId: '3' });
    assert.deepEqual(tracker.find('google', 'u1', 'ab1', '23'), [a]);
    assert.deepEqual(tracker.find('google', 'u1', 'ab12', '3'), [b]);
    assert.deepEqual(tracker.find('google', 'u1', 'ab123', ''), []);
    assert.deepEqual(tracker.find('google', 'u1/ab1', '', '23'), []);
    assert.equal(tracker.size, 2);
  });

  await t.test('Alexa and Google, accounts and endpoints are separate; non-string ids match nothing', async () => {
    const tracker = createCommandTracker();
    const alexa = tracker.add({ platform: 'alexa', user: 'u1', messageId: 'm', endpointId: '7' });
    const google = tracker.add({ platform: 'google', user: 'u1', messageId: 'm', endpointId: '7' });
    assert.deepEqual(tracker.find('alexa', 'u1', 'm', '7'), [alexa]);
    assert.deepEqual(tracker.find('google', 'u1', 'm', '7'), [google]);
    assert.deepEqual(tracker.find('alexa', 'u2', 'm', '7'), []);
    assert.deepEqual(tracker.find('alexa', 'u1', 'm', '8'), []);
    assert.deepEqual(tracker.find('alexa', 'u1', { toString: () => 'm' }, '7'), []);
    assert.equal(tracker.remove(alexa), true);
    assert.equal(tracker.remove(alexa), false, 'removed once');
    assert.deepEqual(tracker.values(), [google]);
    assert.notEqual(newMessageId(), newMessageId());
  });

  const user = await fixtures.createUser();
  const other = await fixtures.createUser();
  const plug = await fixtures.createDevice(user);
  const lamp = await fixtures.createDevice(user);
  const token = await fixtures.bearerToken(user);
  const { ongoingCommands } = require(path.join(SRC, 'loaders', 'mqtt'));
  const command = (device, messageId) => {
    let answered = false;
    const done = request(app)
      .post('/api/v1/command2')
      .set('Authorization', 'Bearer ' + token)
      .send({
        directive: {
          header: { namespace: 'Alexa.PowerController', name: 'TurnOn', payloadVersion: '3', messageId, correlationToken: 'corr' },
          endpoint: { scope: { type: 'BearerToken', token }, endpointId: String(device.endpointId), cookie: {} },
          payload: {},
        },
      })
      .then((res) => {
        answered = true;
        return res;
      });
    return { done, isAnswered: () => answered };
  };
  const ack = (topicUser, device, messageId, success = true) =>
    broker.emit('message', 'response/' + topicUser + '/' + device.endpointId, Buffer.from(JSON.stringify({ messageId, success })));
  const waiting = (messageId) => ongoingCommands.values().filter((w) => w.messageId === messageId);
  const untilWaiting = async (messageId, n) => {
    for (let i = 0; i < 100 && waiting(messageId).length < n; i++) await tick();
    assert.equal(waiting(messageId).length, n);
  };

  await t.test('Alexa: an acknowledgement from another account or for another device is ignored', async () => {
    const req = command(plug, 'ack-alexa-1');
    await untilWaiting('ack-alexa-1', 1);
    ack(other.username, plug, 'ack-alexa-1');
    ack(user.username, lamp, 'ack-alexa-1');
    await tick(100);
    assert.equal(req.isAnswered(), false);
    ack(user.username, plug, 'ack-alexa-1');
    assert.equal((await req.done).status, 200);
    assert.deepEqual(waiting('ack-alexa-1'), []);
  });

  await t.test('Alexa: a retry with the same messageId is answered too, not lost', async () => {
    const first = command(plug, 'ack-alexa-2');
    await untilWaiting('ack-alexa-2', 1);
    const second = command(plug, 'ack-alexa-2');
    await untilWaiting('ack-alexa-2', 2);
    ack(user.username, plug, 'ack-alexa-2');
    assert.equal((await first.done).status, 200);
    assert.equal((await second.done).status, 200);
    assert.deepEqual(waiting('ack-alexa-2'), []);
  });

  await t.test('Alexa: only a JSON true is success', async () => {
    const req = command(plug, 'ack-alexa-3');
    await untilWaiting('ack-alexa-3', 1);
    ack(user.username, plug, 'ack-alexa-3', 'false');
    assert.equal((await req.done).status, 503);
  });

  await t.test('Alexa and Google waiting on the same message id (an Alexa messageId chosen to match): one acknowledgement through MQTT answers both', async () => {
    const google = request(app)
      .post('/api/ghome/action')
      .set('Authorization', 'Bearer ' + token)
      .send({ requestId: 'same-id-g', inputs: [{ intent: 'action.devices.EXECUTE', payload: { commands: [{ devices: [{ id: String(plug.endpointId) }], execution: [{ command: 'action.devices.commands.OnOff', params: { on: true } }] }] } }] })
      .then((res) => res);
    let entry;
    for (let i = 0; i < 100 && !entry; i++) {
      entry = ongoingCommands.values().find((w) => w.platform === 'google' && w.requestId === 'same-id-g');
      if (!entry) await tick();
    }
    assert.ok(entry, 'the Google execution waits');
    const alexa = command(plug, entry.messageId);
    await untilWaiting(entry.messageId, 2);
    const started = Date.now();
    ack(user.username, plug, entry.messageId);
    assert.equal((await alexa.done).status, 200);
    const res = await google;
    assert.equal(res.body.payload.commands[0].status, 'SUCCESS');
    assert.ok(Date.now() - started < 1000, 'both answered by the acknowledgement, not by a time limit');
    assert.deepEqual(waiting(entry.messageId), []);
  });
};
