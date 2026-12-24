'use strict';
// Google EXECUTE for several devices, commands and executions
// (developers.home.google.com/cloud-to-cloud/intents/execute): every device
// and execution is checked before anything is sent, each device gets its own
// result, and Google gets exactly one answer per request. Each execution is
// sent with its own message id, which Node-RED echoes in its
// acknowledgement (add-in 0.4.x: alexa.js acknowledge(), from requestId).
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

const tick = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));
// Past the service's 2 s acknowledgement limit and its 500 ms timer
const PAST_TIME_LIMIT_MS = 2800;

module.exports = async (t, { app, broker, fixtures, SRC }) => {
  const express = require(require.resolve('express', { paths: [SRC] }));
  const google = require(path.join(__dirname, '..', 'specs', 'google-checker'));
  // Every answer the route starts, per requestId (res.json or res.send called
  // from outside Express), including a failing second answer
  const answers = {};
  const real = { json: express.response.json, send: express.response.send };
  const INSIDE = Symbol('inside');
  for (const name of ['json', 'send']) {
    express.response[name] = function (...args) {
      if (this[INSIDE]) return real[name].apply(this, args);
      const id = this.req && this.req.body && this.req.body.requestId;
      if (this.req && this.req.originalUrl === '/api/ghome/action' && typeof id === 'string') {
        answers[id] = (answers[id] || 0) + 1;
      }
      this[INSIDE] = true;
      try {
        return real[name].apply(this, args);
      } finally {
        this[INSIDE] = false;
      }
    };
  }
  try {
    const user = await fixtures.createUser();
    const light = () =>
      fixtures.createDevice(user, {
        capabilities: ['PowerController', 'BrightnessController'],
        displayCategories: ['LIGHT'],
        state: { power: 'OFF', brightness: 10, time: new Date().toISOString() },
      });
    const lamp1 = await light();
    const lamp2 = await light();
    const lock = await fixtures.createDevice(user, {
      friendlyName: 'Gate',
      capabilities: ['LockController'],
      displayCategories: ['SMARTLOCK'],
      state: { lock: 'LOCKED', time: new Date().toISOString() },
      attributes: { require2FA: true, pin: '4826', type2FA: 'pin' },
    });
    const thermostat = await fixtures.createDevice(user, {
      friendlyName: 'Heating',
      capabilities: ['ThermostatController', 'TemperatureSensor'],
      displayCategories: ['THERMOSTAT'],
      state: { thermostatSetPoint: 20, thermostatMode: 'HEAT', temperature: 19, time: new Date().toISOString() },
      attributes: {
        temperatureRange: { temperatureMin: 10, temperatureMax: 30 },
        temperatureScale: 'CELSIUS',
        thermostatModes: ['HEAT', 'OFF'],
      },
    });
    const token = await fixtures.bearerToken(user);
    const action = (body) =>
      request(app).post('/api/ghome/action').set('Authorization', 'Bearer ' + token).send(body).timeout(8000);
    const syncDevices = {};
    for (const d of (await action({ requestId: 'many-sync', inputs: [{ intent: 'action.devices.SYNC' }] })).body.payload.devices)
      syncDevices[d.id] = d;
    const id = (device) => String(device.endpointId);
    const on = { command: 'action.devices.commands.OnOff', params: { on: true } };
    const brightness = (level) => ({ command: 'action.devices.commands.BrightnessAbsolute', params: { brightness: level } });
    // Requests: each remembers where its messages start in broker.published
    const requests = {};
    const execute = (requestId, commands) => {
      const from = broker.published.length;
      const pending = action({ requestId, inputs: [{ intent: 'action.devices.EXECUTE', payload: { commands } }] });
      let answered = false;
      const done = pending.then((res) => {
        answered = true;
        return res;
      });
      const req = { done, isAnswered: () => answered, from };
      requests[requestId] = req;
      return req;
    };
    // Messages sent for the request started last under requestId (and none
    // carries Google's requestId: each has its own message id)
    const sent = (requestId) =>
      broker.published
        .slice(requests[requestId].from)
        .filter((p) => p.topic.startsWith('command/' + user.username + '/'))
        .map((p) => Object.assign({ topic: p.topic }, JSON.parse(p.message)));
    const waitForSent = async (requestId, n) => {
      for (let i = 0; i < 150 && sent(requestId).length < n; i++) await tick();
      await tick(50);
      const messages = sent(requestId);
      for (const m of messages) assert.notEqual(m.requestId, requestId, 'a message id of its own');
      return messages;
    };
    // Node-RED's acknowledgement of a message (or of the only one for device)
    const messageFor = (device, requestId) => {
      const found = sent(requestId).filter((m) => m.id === id(device));
      assert.equal(found.length, 1, 'one message for ' + id(device));
      return found[0];
    };
    const ack = (topicUser, endpointId, messageId, success = true) =>
      broker.emit('message', 'response/' + topicUser + '/' + endpointId, Buffer.from(JSON.stringify({ messageId, success })));
    const answer = (device, requestId, success = true) => ack(user.username, id(device), messageFor(device, requestId).requestId, success);
    const { ongoingCommands } = require(path.join(SRC, 'loaders', 'mqtt'));
    const waitingFor = (requestId) => ongoingCommands.values().filter((w) => w.requestId === requestId);
    const resultFor = (body, device) => {
      const found = body.payload.commands.filter((c) => c.ids.includes(id(device)));
      assert.equal(found.length, 1, 'one result for device ' + id(device) + ': ' + JSON.stringify(body));
      const result = Object.assign({}, found[0]);
      delete result.ids;
      return result;
    };
    // Waits past the time limit, then checks the request was answered once
    const answeredOnce = async (requestId) => {
      await tick(PAST_TIME_LIMIT_MS);
      assert.equal(answers[requestId], 1, 'answers for ' + requestId);
    };

    await t.test('several devices in one command: one message each, one answer once all acknowledge', async () => {
      const req = execute('many-1', [{ devices: [{ id: id(lamp1) }, { id: id(lamp2), customData: { a: 1 } }], execution: [on] }]);
      const messages = await waitForSent('many-1', 2);
      assert.equal(messages.length, 2);
      for (const [device, target] of [[lamp1, { id: id(lamp1) }], [lamp2, { id: id(lamp2), customData: { a: 1 } }]]) {
        const message = messages.find((m) => m.id === id(device));
        assert.ok(message, 'a message for ' + id(device));
        assert.equal(message.topic, 'command/' + user.username + '/' + id(device));
        // What add-ins read: 0.4.x takes the device from execution.devices[0]
        // and the command from execution.execution[0]
        assert.deepEqual(message.execution, { devices: [target], execution: [on] });
      }
      answer(lamp1, 'many-1');
      await tick(100);
      assert.equal(req.isAnswered(), false, 'answered before every device acknowledged');
      answer(lamp2, 'many-1');
      const res = await req.done;
      assert.equal(res.status, 200);
      assert.deepEqual(google.checkExecute(res.body, syncDevices), []);
      assert.deepEqual(res.body.payload.commands, [
        { ids: [id(lamp1), id(lamp2)], status: 'SUCCESS', states: { online: true, on: true } },
      ]);
      await answeredOnce('many-1');
    });

    await t.test('several commands: each device gets the states of its own command', async () => {
      const req = execute('many-2', [
        { devices: [{ id: id(lamp1) }], execution: [on] },
        { devices: [{ id: id(lamp2) }], execution: [brightness(30)] },
      ]);
      await waitForSent('many-2', 2);
      answer(lamp2, 'many-2');
      answer(lamp1, 'many-2');
      const res = await req.done;
      assert.deepEqual(google.checkExecute(res.body, syncDevices), []);
      assert.deepEqual(resultFor(res.body, lamp1), { status: 'SUCCESS', states: { online: true, on: true } });
      assert.deepEqual(resultFor(res.body, lamp2), { status: 'SUCCESS', states: { online: true, brightness: 30 } });
      await answeredOnce('many-2');
    });

    await t.test('several executions for a device: one message per execution, states merged, every one acknowledged', async () => {
      const req = execute('many-3', [{ devices: [{ id: id(lamp1) }], execution: [on, brightness(40)] }]);
      const messages = await waitForSent('many-3', 2);
      assert.deepEqual(
        messages.map((m) => m.execution),
        [
          { devices: [{ id: id(lamp1) }], execution: [on] },
          { devices: [{ id: id(lamp1) }], execution: [brightness(40)] },
        ],
        'each execution in its own message, in order'
      );
      assert.notEqual(messages[0].requestId, messages[1].requestId, 'each execution has its own id');
      ack(user.username, id(lamp1), messages[0].requestId);
      // The same acknowledgement again (a duplicate, or a second Node-RED) counts once
      ack(user.username, id(lamp1), messages[0].requestId);
      await tick(100);
      assert.equal(req.isAnswered(), false, 'answered before the second execution was acknowledged');
      ack(user.username, id(lamp1), messages[1].requestId);
      const res = await req.done;
      assert.deepEqual(res.body.payload.commands, [
        { ids: [id(lamp1)], status: 'SUCCESS', states: { online: true, on: true, brightness: 40 } },
      ]);
      await answeredOnce('many-3');
    });

    await t.test('devices refused by their checks are sent nothing; the others are sent and answered, once', async () => {
      const req = execute('many-4', [
        { devices: [{ id: id(lamp1) }], execution: [on] },
        { devices: [{ id: id(lock) }], execution: [{ command: 'action.devices.commands.LockUnlock', params: { lock: false } }] },
        { devices: [{ id: id(thermostat) }], execution: [{ command: 'action.devices.commands.ThermostatTemperatureSetpoint', params: { thermostatTemperatureSetpoint: 99 } }] },
        { devices: [{ id: 'not-a-device' }], execution: [on] },
      ]);
      const messages = await waitForSent('many-4', 1);
      assert.deepEqual(messages.map((m) => m.id), [id(lamp1)], 'only the device that passed its checks');
      answer(lamp1, 'many-4');
      const res = await req.done;
      assert.equal(res.status, 200);
      assert.deepEqual(google.checkExecute(res.body, syncDevices), []);
      assert.deepEqual(resultFor(res.body, lamp1), { status: 'SUCCESS', states: { online: true, on: true } });
      // Google's two-factor form, for this device only
      assert.deepEqual(resultFor(res.body, lock), { status: 'ERROR', errorCode: 'challengeNeeded', challengeNeeded: { type: 'pinNeeded' } });
      assert.deepEqual(resultFor(res.body, thermostat), { status: 'ERROR', errorCode: 'valueOutOfRange' });
      assert.deepEqual(
        res.body.payload.commands.find((c) => c.ids.includes('not-a-device')),
        { ids: ['not-a-device'], status: 'ERROR', errorCode: 'deviceNotFound' }
      );
      await answeredOnce('many-4');
    });

    await t.test('every device refused: answered at once, nothing sent', async () => {
      const before = broker.published.length;
      const res = await execute('many-5', [
        { devices: [{ id: id(lock) }], execution: [{ command: 'action.devices.commands.LockUnlock', params: { lock: false }, challenge: { pin: '0000' } }] },
      ]).done;
      assert.equal(broker.published.length, before);
      assert.deepEqual(res.body.payload.commands, [
        { ids: [id(lock)], status: 'ERROR', errorCode: 'challengeNeeded', challengeNeeded: { type: 'challengeFailedPinNeeded' } },
      ]);
      await answeredOnce('many-5');
    });

    await t.test('Node-RED acknowledges one device and not the other: one answer when the time is up', async () => {
      const req = execute('many-6', [{ devices: [{ id: id(lamp1) }, { id: id(lamp2) }], execution: [on] }]);
      await waitForSent('many-6', 2);
      answer(lamp1, 'many-6');
      const res = await req.done;
      assert.equal(res.status, 200);
      assert.deepEqual(google.checkExecute(res.body, syncDevices), []);
      assert.deepEqual(resultFor(res.body, lamp1), { status: 'SUCCESS', states: { online: true, on: true } });
      // No acknowledgement in time: Google's transientError (its error list
      // has no timeout code; deviceOffline is for a device known offline)
      assert.deepEqual(resultFor(res.body, lamp2), { status: 'ERROR', errorCode: 'transientError' });
      // A late acknowledgement changes nothing
      answer(lamp2, 'many-6');
      await answeredOnce('many-6');
    });

    await t.test('Node-RED reports one device failed: ERROR for it, SUCCESS for the other, one answer', async () => {
      const req = execute('many-7', [{ devices: [{ id: id(lamp1) }, { id: id(lamp2) }], execution: [on] }]);
      await waitForSent('many-7', 2);
      answer(lamp1, 'many-7', false);
      await tick(100);
      assert.equal(req.isAnswered(), false, 'answered before the other device');
      answer(lamp2, 'many-7');
      const res = await req.done;
      assert.deepEqual(google.checkExecute(res.body, syncDevices), []);
      assert.deepEqual(resultFor(res.body, lamp1), { status: 'ERROR', errorCode: 'transientError' });
      assert.deepEqual(resultFor(res.body, lamp2), { status: 'SUCCESS', states: { online: true, on: true } });
      await answeredOnce('many-7');
    });

    await t.test('no answer from Node-RED: HTTP 200 with transientError, not an HTTP error', async () => {
      const res = await execute('many-8', [{ devices: [{ id: id(lamp1) }], execution: [on] }]).done;
      assert.equal(res.status, 200);
      assert.deepEqual(res.body.payload.commands, [{ ids: [id(lamp1)], status: 'ERROR', errorCode: 'transientError' }]);
      await answeredOnce('many-8');
    });

    await t.test('two executions for a device, the second unacknowledged: ERROR, not SUCCESS', async () => {
      const req = execute('many-9', [{ devices: [{ id: id(lamp1) }], execution: [on, brightness(40)] }]);
      const messages = await waitForSent('many-9', 2);
      // Two Node-RED clients both acknowledge the first execution only
      ack(user.username, id(lamp1), messages[0].requestId);
      ack(user.username, id(lamp1), messages[0].requestId);
      const res = await req.done;
      assert.deepEqual(res.body.payload.commands, [{ ids: [id(lamp1)], status: 'ERROR', errorCode: 'transientError' }]);
      await answeredOnce('many-9');
    });

    await t.test('two executions for a device, the second refused by Node-RED: ERROR at once', async () => {
      const req = execute('many-10', [{ devices: [{ id: id(lamp1) }, { id: id(lamp2) }], execution: [on, brightness(40)] }]);
      const messages = await waitForSent('many-10', 4);
      const lamp1Messages = messages.filter((m) => m.id === id(lamp1));
      ack(user.username, id(lamp1), lamp1Messages[0].requestId);
      ack(user.username, id(lamp1), lamp1Messages[1].requestId, false);
      for (const m of messages.filter((m) => m.id === id(lamp2))) ack(user.username, id(lamp2), m.requestId);
      const res = await req.done;
      assert.deepEqual(resultFor(res.body, lamp1), { status: 'ERROR', errorCode: 'transientError' });
      assert.deepEqual(resultFor(res.body, lamp2), { status: 'SUCCESS', states: { online: true, on: true, brightness: 40 } });
      await answeredOnce('many-10');
    });

    await t.test('two Node-RED clients acknowledge every message: one answer, counted once', async () => {
      const req = execute('many-11', [{ devices: [{ id: id(lamp1) }, { id: id(lamp2) }], execution: [on] }]);
      const messages = await waitForSent('many-11', 2);
      for (const client of [1, 2]) {
        for (const m of messages) ack(user.username, m.id, m.requestId, client === 1);
      }
      const res = await req.done;
      assert.deepEqual(res.body.payload.commands, [
        { ids: [id(lamp1), id(lamp2)], status: 'SUCCESS', states: { online: true, on: true } },
      ], 'the second client\'s refusals came after the first one\'s acknowledgements');
      assert.deepEqual(waitingFor('many-11'), []);
      await answeredOnce('many-11');
    });

    await t.test('two concurrent requests with the same Google requestId: each its own messages and its own answer', async () => {
      const first = execute('many-12', [{ devices: [{ id: id(lamp1) }], execution: [on] }]);
      const firstMessages = await waitForSent('many-12', 1);
      const second = execute('many-12', [{ devices: [{ id: id(lamp1) }], execution: [on] }]);
      const secondMessages = await waitForSent('many-12', 1);
      assert.notEqual(firstMessages[0].requestId, secondMessages[0].requestId);
      assert.equal(waitingFor('many-12').length, 2, 'both requests wait');
      // Only the second (Google's retry) is acknowledged
      ack(user.username, id(lamp1), secondMessages[0].requestId);
      const secondRes = await second.done;
      assert.equal(first.isAnswered(), false);
      assert.deepEqual(secondRes.body.payload.commands, [{ ids: [id(lamp1)], status: 'SUCCESS', states: { online: true, on: true } }]);
      const firstRes = await first.done;
      assert.deepEqual(firstRes.body.payload.commands, [{ ids: [id(lamp1)], status: 'ERROR', errorCode: 'transientError' }]);
      await tick(PAST_TIME_LIMIT_MS);
      assert.equal(answers['many-12'], 2, 'one answer each');
      assert.deepEqual(waitingFor('many-12'), []);
    });

    await t.test('an acknowledgement from another account, or for another device, is ignored', async () => {
      const other = await fixtures.createUser();
      const req = execute('many-13', [{ devices: [{ id: id(lamp1) }], execution: [on] }]);
      const [message] = await waitForSent('many-13', 1);
      ack(other.username, id(lamp1), message.requestId);
      ack(user.username, id(lamp2), message.requestId);
      await tick(100);
      assert.equal(req.isAnswered(), false, 'answered by an acknowledgement that does not match');
      ack(user.username, id(lamp1), message.requestId);
      const res = await req.done;
      assert.deepEqual(res.body.payload.commands, [{ ids: [id(lamp1)], status: 'SUCCESS', states: { online: true, on: true } }]);
      await answeredOnce('many-13');
    });

    for (const how of ['throws', 'calls back with an error']) {
      const rid = 'many-14-' + (how === 'throws' ? 'a' : 'b');
      await t.test('publishing fails part way (' + how + '): that device ERROR, the others answered, once, nothing left waiting', async () => {
        const original = broker.publish;
        let calls = 0;
        broker.publish = (topic, message, callback) => {
          calls += 1;
          if (calls === 2) {
            if (how === 'throws') throw new Error('not connected');
            original(topic, message);
            setImmediate(() => callback && callback(new Error('not connected')));
            return;
          }
          return original(topic, message, callback);
        };
        const lamp3 = await light();
        let req;
        const started = Date.now();
        try {
          req = execute(rid, [{ devices: [{ id: id(lamp1) }, { id: id(lamp2) }, { id: id(lamp3) }], execution: [on] }]);
          await waitForSent(rid, how === 'throws' ? 2 : 3);
        } finally {
          broker.publish = original;
        }
        for (const m of sent(rid)) {
          if (m.id !== id(lamp2)) ack(user.username, m.id, m.requestId);
        }
        const res = await req.done;
        // Answered as soon as the others acknowledge: the failed publish
        // settles its device at once instead of waiting for the time limit
        assert.ok(Date.now() - started < PAST_TIME_LIMIT_MS / 2, 'answered before the time limit');
        assert.equal(res.status, 200);
        assert.deepEqual(resultFor(res.body, lamp2), { status: 'ERROR', errorCode: 'transientError' });
        assert.deepEqual(resultFor(res.body, lamp1), { status: 'SUCCESS', states: { online: true, on: true } });
        assert.deepEqual(resultFor(res.body, lamp3), { status: 'SUCCESS', states: { online: true, on: true } });
        assert.deepEqual(waitingFor(rid), []);
        await answeredOnce(rid);
      });
    }

    await t.test('a device listed twice in one command is sent its execution once', async () => {
      const req = execute('twice-1', [{ devices: [{ id: id(lamp1) }, { id: id(lamp1) }], execution: [brightness(40)] }]);
      assert.equal((await waitForSent('twice-1', 1)).length, 1);
      answer(lamp1, 'twice-1');
      const res = await req.done;
      assert.equal(res.status, 200);
      assert.equal(resultFor(res.body, lamp1).status, 'SUCCESS');
    });

    await t.test('a request that would send more than 500 device commands is refused before anything is checked or sent', async () => {
      const ids = (n) => Array.from({ length: n }, (_, i) => ({ id: 'bulk-' + i }));
      const from = broker.published.length;
      // 250 devices × 2 executions: allowed (none of them exists)
      const allowed = await action({ requestId: 'bulk-500', inputs: [{ intent: 'action.devices.EXECUTE', payload: { commands: [{ devices: ids(250), execution: [on, brightness(5)] }] } }] });
      assert.equal(allowed.status, 200);
      assert.equal(allowed.body.payload.commands[0].errorCode, 'deviceNotFound');
      const refused = await action({ requestId: 'bulk-502', inputs: [{ intent: 'action.devices.EXECUTE', payload: { commands: [{ devices: [...ids(251), { id: id(lamp1) }], execution: [on, brightness(5)] }] } }] });
      assert.equal(refused.status, 400);
      assert.equal(broker.published.length, from, 'nothing sent');
      // Repeats count once: 300 entries for one device is one device command
      const repeats = execute('bulk-repeats', [{ devices: Array.from({ length: 300 }, () => ({ id: id(lamp2) })), execution: [on] }]);
      assert.equal((await waitForSent('bulk-repeats', 1)).length, 1);
      answer(lamp2, 'bulk-repeats');
      assert.equal((await repeats.done).status, 200);
    });

    await t.test('nothing is left waiting after the answers', async () => {
      const left = ongoingCommands.values().filter((w) => String(w.requestId).startsWith('many-'));
      assert.deepEqual(left, []);
    });
  } finally {
    express.response.json = real.json;
    express.response.send = real.send;
  }
};
