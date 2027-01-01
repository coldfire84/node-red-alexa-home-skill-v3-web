'use strict';
// Lock PINs and credentials never reach a log line, whatever their form:
// numbers, nested metadata, JSON inside JSON, a Google two-factor challenge
// and error messages. Checked on what the winston transport writes.
const assert = require('assert/strict');
const path = require('path');
const { Writable } = require('stream');
const request = require('supertest');

const tick = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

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
  const logged = () => lines.join('\n');
  try {
    await t.test('a Google two-factor challenge: the PIN is in no log line', async () => {
      lines.length = 0;
      const user = await fixtures.createUser();
      const lock = await fixtures.createDevice(user, {
        friendlyName: 'Shed',
        capabilities: ['LockController'],
        displayCategories: ['SMARTLOCK'],
        state: { lock: 'LOCKED', time: new Date().toISOString() },
        attributes: { require2FA: true, pin: '739104', type2FA: 'pin' },
      });
      const token = await fixtures.bearerToken(user);
      const unlock = (requestId, challenge) =>
        request(app)
          .post('/api/ghome/action')
          .set('Authorization', 'Bearer ' + token)
          .send({
            requestId,
            inputs: [{
              intent: 'action.devices.EXECUTE',
              payload: { commands: [{ devices: [{ id: String(lock.endpointId) }], execution: [{ command: 'action.devices.commands.LockUnlock', params: { lock: false }, challenge }] }] },
            }],
          })
          .timeout(5000)
          .then((res) => res);
      // Wrong PINs, as a number and as a string, then the right one (a PIN
      // sent as a number is a wrong PIN: services/lock-pin.js)
      assert.equal((await unlock('redact-1', { pin: 562781 })).body.payload.commands[0].challengeNeeded.type, 'challengeFailedPinNeeded');
      assert.equal((await unlock('redact-2', { pin: '562782' })).body.payload.commands[0].challengeNeeded.type, 'challengeFailedPinNeeded');
      const from = broker.published.length;
      const pending = unlock('redact-3', { pin: '739104' });
      const topic = 'command/' + user.username + '/' + lock.endpointId;
      const mine = () => broker.published.slice(from).find((p) => p.topic === topic);
      for (let i = 0; i < 100 && !mine(); i++) await tick();
      // Node-RED echoes the message's own id
      broker.emit('message', 'response/' + user.username + '/' + lock.endpointId, Buffer.from(JSON.stringify({ messageId: JSON.parse(mine().message).requestId, success: true })));
      assert.equal((await pending).body.payload.commands[0].status, 'SUCCESS');
      const text = logged();
      assert.ok(/GHome/.test(text), 'the requests were logged');
      for (const pin of ['739104', '562781', '562782']) assert.ok(!text.includes(pin), 'PIN found in the logs: ' + pin);
    });

    await t.test('PINs as strings, numbers, nested metadata and JSON inside JSON', async () => {
      lines.length = 0;
      const meta = { device: { attributes: { pin: 481516, type2FA: 'pin' } }, challenge: { pin: '234201' } };
      logger.log('info', '[Test] body: ' + JSON.stringify({ challenge: { pin: 918273 } }));
      logger.log('info', '[Test] body: ' + JSON.stringify({ challenge: { pin: '918274' } }));
      logger.log('info', '[Test] metadata', meta);
      logger.log('info', '[Test] top-level', { pin: 77665544 });
      logger.log('debug', '[Test] nested: ' + JSON.stringify({ a: JSON.stringify({ b: JSON.stringify({ pin: '55443322', keep: 'visible-1' }) }) }));
      logger.log('debug', '[Test] nested', { message2: JSON.stringify({ body: JSON.stringify({ challenge: { PIN: 66554433 } }) }) });
      logger.log('verbose', '[Test] printed object: { pin: 1029384, name: ' + "'visible-2' }");
      // A PIN sent as a list, in JSON and as printed
      logger.log('info', '[Test] body: ' + JSON.stringify({ challenge: { pin: ['918275'] }, keep: 'visible-3' }));
      logger.log('info', "[Test] printed list: { pin: [ '1029385' ] }");
      const text = logged();
      for (const pin of ['918273', '918274', '481516', '234201', '77665544', '55443322', '66554433', '1029384', '918275', '1029385']) {
        assert.ok(!text.includes(pin), 'PIN found in the logs: ' + pin);
      }
      assert.ok(text.includes('visible-1') && text.includes('visible-2') && text.includes('visible-3'), 'other values stay readable');
      assert.equal((text.match(/\[Test\]/g) || []).length, 9, 'every line is still logged');
      // The logged objects themselves are not changed
      assert.equal(meta.device.attributes.pin, 481516);
      assert.equal(meta.challenge.pin, '234201');
    });

    await t.test('errors whose message contains a credential', async () => {
      lines.length = 0;
      const duplicate = new Error('E11000 duplicate key error collection: users.grantcodes index: code_1 dup key: { code: "GrantDup0987abc" }');
      const cast = new Error('Cast to ObjectId failed for value "CastTok-5566" (type string) at path "_id" for model "AccessToken"');
      const json = new Error('request failed: {"access_token":"ErrTok-7788","token":"ErrTok-8899"}');
      logger.log('error', '[Test] grant: ' + duplicate.message);
      logger.log('error', '[Test] cast: ' + cast.message);
      logger.log('error', '[Test] error object', json);
      logger.log('error', json);
      logger.log('warn', '[Test] nested error', { error: json, attempt: 1 });
      logger.log('error', '[Test] stack: ' + json.stack);
      const text = logged();
      for (const secret of ['GrantDup0987abc', 'CastTok-5566', 'ErrTok-7788', 'ErrTok-8899']) {
        assert.ok(!text.includes(secret), 'found in the logs: ' + secret);
      }
      assert.ok(text.includes('E11000 duplicate key error'), 'the error stays readable');
    });
  } finally {
    logger.remove(capture);
  }
};
