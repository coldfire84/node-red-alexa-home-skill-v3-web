'use strict';
// Credentials never reach the logs, at any level
const assert = require('assert/strict');
const path = require('path');
const { Writable } = require('stream');
const request = require('supertest');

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
    const plug = await fixtures.createDevice(user, { friendlyName: 'Plug', capabilities: ['PowerController'], displayCategories: ['SMARTPLUG'] });
    const accessToken = await fixtures.bearerToken(user);

    await t.test('an Alexa command logs no bearer token', async () => {
      lines.length = 0;
      const messageId = 'msg-logs-' + Date.now();
      const pending = request(app)
        .post('/api/v1/command2')
        .set('Authorization', 'Bearer ' + accessToken)
        .send({
          directive: {
            header: { namespace: 'Alexa.PowerController', name: 'TurnOff', payloadVersion: '3', messageId, correlationToken: 'corr' },
            endpoint: { scope: { type: 'BearerToken', token: accessToken }, endpointId: String(plug.endpointId), cookie: {} },
            payload: {},
          },
        })
        .then((res) => res);
      const topic = 'command/' + user.username + '/' + plug.endpointId;
      for (let i = 0; i < 100 && !broker.published.find((p) => p.topic === topic && p.message.includes(messageId)); i++) await tick();
      broker.emit('message', 'response/' + user.username + '/' + plug.endpointId, Buffer.from(JSON.stringify({ messageId, success: true })));
      const res = await pending;
      assert.equal(res.status, 200);
      const text = lines.join('\n');
      assert.ok(/Alexa/.test(text), 'the command was logged');
      assert.ok(!text.includes(accessToken), 'bearer token found in logs');
    });

    await t.test('messages containing credentials are redacted at every level', async () => {
      lines.length = 0;
      const amazon = 'Atza|IwEBIExampleExampleExample-ExampleExample';
      for (const level of ['error', 'warn', 'info', 'verbose', 'debug']) {
        logger.log(
          level,
          '[Test] body: ' +
            JSON.stringify({
              directive: { payload: { grant: { type: 'OAuth2.AuthorizationCode', code: 'RHGKfKkKSEcyEtSxOeRO' }, grantee: { type: 'BearerToken', token: accessToken } } },
              access_token: amazon,
              refresh_token: 'Atzr|IwEBIRefreshExample',
              client_secret: 'very-secret-value',
            }) +
            ' header: Bearer ' + accessToken
        );
      }
      const text = lines.join('\n');
      for (const secret of [accessToken, amazon, 'Atzr|IwEBIRefreshExample', 'RHGKfKkKSEcyEtSxOeRO', 'very-secret-value']) {
        assert.ok(!text.includes(secret), 'found in logs: ' + secret.slice(0, 6) + '...');
      }
      assert.equal((text.match(/\[Test\] body/g) || []).length, 5, 'every level still logs the message');
    });

    await t.test('credentials in other forms are redacted too', async () => {
      const { redact } = require(path.join(SRC, 'services', 'log-redact'));
      const cases = [
        ['a database URL', 'mongodb://user:p%40ss%2Fw%3Ard@db:27017/users', 'p%40ss%2Fw%3Ard'],
        ['a verification link', '"GET /verify/0f1e2d3c4b5a HTTP/1.1"', '0f1e2d3c4b5a'],
        ['a password-reset link', '"GET /change-password/9a8b7c6d5e4f HTTP/1.1"', '9a8b7c6d5e4f'],
        ['a Google access token', 'token: "ya29.a0AfBexampleexample"', 'ya29.a0AfBexampleexample'],
        ['JSON encoded twice', JSON.stringify({ body: JSON.stringify({ access_token: 'Twice-Encoded-1' }) }), 'Twice-Encoded-1'],
        ['JSON encoded twice, with a quote', JSON.stringify({ body: JSON.stringify({ password: 'Quote"Inside-2' }) }), 'Inside-2'],
        ['an upper-case grant code', '{"code":"ABCDEFGHIJ0123456789"}', 'ABCDEFGHIJ0123456789'],
      ];
      for (const [name, text, secret] of cases) {
        assert.ok(!redact(text).includes(secret), name + ' was not redacted');
      }
    });

    await t.test('nested and malformed PIN values are redacted whole', async () => {
      const { redact, redactValue } = require(path.join(SRC, 'services', 'log-redact'));
      const util = require('util');
      const cases = [
        ['a bracket inside a quoted value', '{"pin":["1]2","Pin-Nested-1"],"after":"kept"}', ['Pin-Nested-1']],
        ['a nested array', '{"challenge":[["a"],["Pin-Nested-2"]]}', ['Pin-Nested-2']],
        ['an object value', '{"challenge":{"pin":"Pin-Nested-3","ack":true}}', ['Pin-Nested-3']],
        ['an object value, encoded twice', JSON.stringify({ body: JSON.stringify({ challenge: { pin: 'Pin-Nested-4', note: 'a } b' } }) }), ['Pin-Nested-4']],
        ['an unterminated value', '{"challenge":{"pin":"Pin-Nested-5', ['Pin-Nested-5']],
        ['an unclosed array', '{"pin":["Pin-Nested-6", "x"', ['Pin-Nested-6']],
        ['util.inspect of an object value', util.inspect({ challenge: { pin: 'Pin-Nested-7', other: ['x', '}'] } }), ['Pin-Nested-7']],
        ['util.inspect of a nested array', util.inspect({ pin: [['a'], ['Pin-Nested-8']] }), ['Pin-Nested-8']],
        ['util.inspect, unclosed', "{ challenge: { pin: 'Pin-Nested-9'", ['Pin-Nested-9']],
      ];
      for (const [name, text, secrets] of cases) {
        const out = redact(text);
        for (const secret of secrets) assert.ok(!out.includes(secret), name + ' was not redacted: ' + out);
      }
      assert.ok(redact('{"pin":["1]2","x"],"after":"kept"}').includes('"after":"kept"'), 'what follows the value stays');
      const copy = redactValue({ inputs: [{ payload: { commands: [{ execution: [{ challenge: { pin: 'Pin-Value-1' } }] }] } }] });
      assert.ok(!JSON.stringify(copy).includes('Pin-Value-1'), 'structured values are redacted before they are text');
    });

    await t.test('ordinary words and error codes stay readable', async () => {
      const { redact } = require(path.join(SRC, 'services', 'log-redact'));
      for (const text of [
        '[Auth] Passport Basic Strategy, authentication called for user: someone',
        'a bearer token was missing',
        '{"code":"ENDPOINT_UNREACHABLE"}',
      ]) {
        assert.equal(redact(text), text);
      }
    });

    await t.test('the stack trace of a logged error is redacted', async () => {
      lines.length = 0;
      logger.log({ level: 'error', message: 'uncaughtException: failed', stack: 'Error: failed with {"token":"Stack-Secret-3"}\n    at x (y.js:1:1)' });
      const text = lines.join('\n');
      assert.ok(/uncaughtException/.test(text), 'the error was logged');
      assert.ok(!text.includes('Stack-Secret-3'), 'stack trace not redacted');
    });

  } finally {
    logger.remove(capture);
  }
};
