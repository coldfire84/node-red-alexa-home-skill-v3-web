'use strict';
// A lock's PIN stays on our side. Google SYNC carries no PIN or two-factor
// settings: Google asks for the PIN at EXECUTE time with challengeNeeded
// (developers.home.google.com/cloud-to-cloud/integration/secondary-user-verification),
// and we check it there. No log line, at any level, contains the PIN.
const assert = require('assert/strict');
const path = require('path');
const { Writable } = require('stream');
const request = require('supertest');

const PIN = '908172';
const tick = () => new Promise((resolve) => setTimeout(resolve, 20));

module.exports = async (t, { app, broker, fixtures, SRC }) => {
  const winston = require(require.resolve('winston', { paths: [SRC] }));
  const logger = require(path.join(SRC, 'loaders', 'logger'));
  const lines = [];
  const capture = new winston.transports.Stream({
    level: 'silly',
    format: winston.format.simple(),
    stream: new Writable({
      write(chunk, encoding, done) {
        lines.push(chunk.toString());
        done();
      },
    }),
  });
  logger.add(capture);
  try {
    const user = await fixtures.createUser();
    const lock = await fixtures.createDevice(user, {
      friendlyName: 'Front Door',
      capabilities: ['LockController'],
      displayCategories: ['SMARTLOCK'],
      state: { lock: 'LOCKED', time: new Date().toISOString() },
      attributes: {
        require2FA: true,
        pin: PIN,
        type2FA: 'pin',
        roomHint: 'Hall',
      },
    });
    const token = await fixtures.bearerToken(user);
    const action = (body) =>
      request(app)
        .post('/api/ghome/action')
        .set('Authorization', 'Bearer ' + token)
        .send(body);
    const execute = (requestId, challenge) =>
      action({
        requestId,
        inputs: [
          {
            intent: 'action.devices.EXECUTE',
            payload: {
              commands: [
                {
                  devices: [{ id: String(lock.endpointId) }],
                  execution: [
                    Object.assign(
                      {
                        command: 'action.devices.commands.LockUnlock',
                        params: { lock: false },
                      },
                      challenge ? { challenge } : {}
                    ),
                  ],
                },
              ],
            },
          },
        ],
      });

    await t.test('SYNC sends no PIN and no two-factor settings', async () => {
      lines.length = 0;
      const res = await action({
        requestId: 'pin-sync',
        inputs: [{ intent: 'action.devices.SYNC' }],
      });
      assert.equal(res.status, 200);
      const device = res.body.payload.devices.find(
        (d) => d.id === String(lock.endpointId)
      );
      assert.ok(device, 'the lock is synced');
      assert.deepEqual(device.traits, ['action.devices.traits.LockUnlock']);
      for (const key of ['pin', 'require2FA', 'type2FA'])
        assert.ok(!(key in device.attributes), key + ' sent to Google');
      assert.ok(
        !JSON.stringify(res.body).includes(PIN),
        'PIN in the SYNC response'
      );
      assert.equal(device.roomHint, 'Hall');
      const stored = await fixtures.Devices.findById(lock._id);
      assert.equal(stored.attributes.pin, PIN, 'the stored PIN is unchanged');
    });

    await t.test('EXECUTE still asks for the PIN and checks it', async () => {
      const missing = await execute('pin-1');
      assert.equal(missing.status, 200);
      assert.equal(
        missing.body.payload.commands[0].errorCode,
        'challengeNeeded'
      );
      assert.deepEqual(missing.body.payload.commands[0].challengeNeeded, {
        type: 'pinNeeded',
      });
      const wrong = await execute('pin-2', { pin: '000000' });
      assert.deepEqual(wrong.body.payload.commands[0].challengeNeeded, {
        type: 'challengeFailedPinNeeded',
      });
      const topic = 'command/' + user.username + '/' + lock.endpointId;
      const before = broker.published.filter((p) => p.topic === topic).length;
      const pending = execute('pin-3', { pin: PIN }).then((res) => res);
      for (
        let i = 0;
        i < 100 &&
        broker.published.filter((p) => p.topic === topic).length === before;
        i++
      )
        await tick();
      assert.equal(
        broker.published.filter((p) => p.topic === topic).length,
        before + 1,
        'the right PIN sends the command'
      );
      broker.emit(
        'message',
        'response/' + user.username + '/' + lock.endpointId,
        Buffer.from(
          JSON.stringify({
            // Node-RED echoes the message's own id
            messageId: JSON.parse(
              broker.published.filter((p) => p.topic === topic).pop().message
            ).requestId,
            success: true,
          })
        )
      );
      const ok = await pending;
      assert.equal(ok.status, 200);
      assert.equal(ok.body.payload.commands[0].status, 'SUCCESS');
    });

    await t.test('the PIN appears in no log line, at any level', async () => {
      const agent = await fixtures.login(app, user);
      const doc = (await fixtures.Devices.findById(lock._id)).toJSON();
      const res = await agent
        .post('/device/' + lock._id)
        .set('Origin', fixtures.SITE_ORIGIN)
        .send(Object.assign(doc, { friendlyName: 'Front Door 2' }));
      assert.equal(res.status, 201);
      const created = await agent
        .put('/devices')
        .set('Origin', fixtures.SITE_ORIGIN)
        .send({
          friendlyName: 'Back Door',
          description: 'Lock',
          capabilities: ['LockController'],
          displayCategories: ['SMARTLOCK'],
          reportState: true,
          attributes: { require2FA: true, pin: PIN, type2FA: 'pin' },
        });
      assert.equal(created.status, 201);
      const text = lines.join('\n');
      assert.ok(/GHome/.test(text), 'Google requests were logged');
      assert.ok(!text.includes(PIN), 'PIN found in the logs');
    });
  } finally {
    logger.remove(capture);
  }
};
