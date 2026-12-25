'use strict';
// The start-up check of client addresses (src/services/proxy-check.js): if
// the first requests all come from one private address (a proxy the app
// does not trust, or Docker's userland proxy, in front of it), every visitor
// shares one rate-limit count, and a warning says so once, with counts only.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

module.exports = async (t, { SRC }) => {
  const express = require(require.resolve('express', { paths: [SRC] }));
  const session = require(require.resolve('express-session', { paths: [SRC] }));
  const { sameAddressCheck, isPrivateAddress } = require(
    path.join(SRC, 'services', 'proxy-check')
  );
  const createApp = require(path.join(SRC, 'server', 'create-app'));
  const logger = require(path.join(SRC, 'loaders', 'logger'));

  /** An app trusting one proxy, with the check after `after` requests. */
  function probe(after) {
    const warnings = [];
    const app = express();
    app.set('trust proxy', 1);
    app.use(sameAddressCheck({ after, warn: (text) => warnings.push(text) }));
    app.get('/', (req, res) => res.send('ok'));
    return { app, warnings };
  }
  const from = (app, address) =>
    request(app).get('/').set('X-Forwarded-For', address);

  await t.test('private, loopback and link-local addresses', () => {
    for (const a of [
      '10.1.2.3',
      '172.17.0.1',
      '172.31.255.254',
      '192.168.1.1',
      '127.0.0.1',
      '::1',
      '::ffff:172.17.0.1',
      'fd00::1',
      'fe80::1',
      '100.64.0.1',
      '169.254.1.1',
    ])
      assert.equal(isPrivateAddress(a), true, a);
    for (const a of [
      '203.0.113.7',
      '172.32.0.1',
      '8.8.8.8',
      '2001:db8::1',
      '::ffff:203.0.113.7',
      '',
      undefined,
      'not-an-address',
    ])
      assert.equal(isPrivateAddress(a), false, String(a));
  });

  await t.test(
    'every request from one private address: one warning, with no address in it',
    async () => {
      const { app, warnings } = probe(5);
      for (let i = 0; i < 4; i++) await from(app, '172.17.0.1');
      assert.equal(warnings.length, 0, 'not before the count is reached');
      for (let i = 0; i < 10; i++) await from(app, '172.17.0.1');
      assert.equal(warnings.length, 1, 'once');
      assert.match(
        warnings[0],
        /first 5 requests all came from one private address/
      );
      assert.match(warnings[0], /TRUST_PROXY/);
      assert.doesNotMatch(warnings[0], /\d+\.\d+\.\d+\.\d+|::/, 'no address');
    }
  );

  await t.test(
    'no warning when the addresses differ, or the one address is public',
    async () => {
      const mixed = probe(5);
      await from(mixed.app, '172.17.0.1');
      await from(mixed.app, '203.0.113.7');
      for (let i = 0; i < 10; i++) await from(mixed.app, '172.17.0.1');
      assert.equal(mixed.warnings.length, 0);
      const two = probe(5);
      for (let i = 0; i < 10; i++)
        await from(two.app, i % 2 ? '10.0.0.2' : '10.0.0.3');
      assert.equal(two.warnings.length, 0);
      const pub = probe(5);
      for (let i = 0; i < 10; i++) await from(pub.app, '203.0.113.7');
      assert.equal(pub.warnings.length, 0);
    }
  );

  await t.test(
    'the production app runs the check (200 requests), other environments do not',
    async () => {
      async function run(env) {
        const saved = {
          NODE_ENV: process.env.NODE_ENV,
          TRUST_PROXY: process.env.TRUST_PROXY,
        };
        const lines = [];
        const original = logger.log;
        logger.log = function (level, message) {
          lines.push({ level, message: String(message) });
        };
        process.env.NODE_ENV = env;
        delete process.env.TRUST_PROXY;
        try {
          const app = createApp({
            sessionStore: new session.MemoryStore(),
            cookieSecret: 'test-cookie-secret',
          });
          for (let i = 0; i < 200; i++)
            await request(app)
              .get('/robots.txt')
              .set('X-Forwarded-For', '172.17.0.1');
          return lines.filter((l) => /one private address/.test(l.message));
        } finally {
          logger.log = original;
          for (const [k, v] of Object.entries(saved)) {
            if (v === undefined) delete process.env[k];
            else process.env[k] = v;
          }
        }
      }
      const production = await run('production');
      assert.equal(production.length, 1);
      assert.equal(production[0].level, 'warn');
      assert.deepEqual(await run('development'), []);
    }
  );
};
