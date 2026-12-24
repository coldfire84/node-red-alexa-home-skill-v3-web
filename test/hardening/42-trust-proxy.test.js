'use strict';
// Which proxies Express believes about the client's address (the
// "trust proxy" setting, src/server/create-app.js). It sets req.ip, which
// the rate limiters (src/loaders/limiter.js) count by. Production used to
// trust every proxy, so any client could send its own X-Forwarded-For and
// get a fresh rate-limit count on each request, and express-rate-limit
// logged a ValidationError (ERR_ERL_PERMISSIVE_TRUST_PROXY). Now TRUST_PROXY
// sets it, with one hop (the reverse proxy on the same host) by default in
// production.
//
// The rate limiters are stubbed in the test runner, so each check builds
// the production app, copies its setting to a small app with a real
// express-rate-limit limiter (default key: req.ip, as the site's limiters)
// and sends requests the way the reverse proxy forwards them: the client's
// X-Forwarded-For with the client's real address appended.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

const REAL_CLIENT = '203.0.113.7';

module.exports = async (t, { SRC, fixtures }) => {
  const fromSrc = (id) => require(require.resolve(id, { paths: [SRC] }));
  const express = fromSrc('express');
  const session = fromSrc('express-session');
  const { rateLimit } = fromSrc('express-rate-limit');
  const createApp = require(path.join(SRC, 'server', 'create-app'));
  const logger = require(path.join(SRC, 'loaders', 'logger'));

  /** The production app's trust proxy setting with TRUST_PROXY = value, and what it logged. */
  function productionSetting(value, env = 'production') {
    const saved = {
      NODE_ENV: process.env.NODE_ENV,
      TRUST_PROXY: process.env.TRUST_PROXY,
    };
    const lines = [];
    const original = logger.log;
    logger.log = function (level, message) {
      lines.push({ level, message: String(message) });
      return original.apply(this, arguments);
    };
    process.env.NODE_ENV = env;
    if (value === undefined) delete process.env.TRUST_PROXY;
    else process.env.TRUST_PROXY = value;
    try {
      const app = createApp({
        sessionStore: new session.MemoryStore(),
        cookieSecret: 'test-cookie-secret',
      });
      return { setting: app.get('trust proxy'), lines, app };
    } finally {
      logger.log = original;
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  }

  /** An app with that setting and a limiter of 3 requests; reports what it logged. */
  function probe(setting) {
    const app = express();
    app.set('trust proxy', setting);
    app.use(
      rateLimit({
        windowMs: 60 * 1000,
        limit: 3,
        standardHeaders: true,
        legacyHeaders: false,
      })
    );
    app.get('/ip', (req, res) => res.json({ ip: req.ip }));
    return app;
  }
  async function withConsole(fn) {
    const seen = [];
    const { error, warn } = console;
    console.error = (...args) => seen.push(args.map(String).join(' '));
    console.warn = console.error;
    try {
      await fn();
    } finally {
      console.error = error;
      console.warn = warn;
    }
    return seen;
  }

  await t.test(
    'by default production trusts one proxy, and a spoofed X-Forwarded-For does not change the rate-limit key',
    async () => {
      const { setting } = productionSetting(undefined);
      assert.equal(setting, 1);
      const app = probe(setting);
      const answers = [];
      const logged = await withConsole(async () => {
        for (let i = 0; i < 5; i++) {
          answers.push(
            await request(app)
              .get('/ip')
              .set(
                'X-Forwarded-For',
                '198.51.100.' + (i + 1) + ', ' + REAL_CLIENT
              )
          );
        }
      });
      assert.deepEqual(
        answers.slice(0, 3).map((r) => r.body.ip),
        [REAL_CLIENT, REAL_CLIENT, REAL_CLIENT],
        'req.ip is the address the proxy saw'
      );
      assert.deepEqual(
        answers.map((r) => r.status),
        [200, 200, 200, 429, 429],
        'one count for the client'
      );
      assert.deepEqual(
        logged.filter((l) => /ValidationError|ERR_ERL_/.test(l)),
        [],
        'no ValidationError'
      );
    }
  );

  await t.test(
    'the old setting (trust every proxy) is what let a spoofed header through',
    async () => {
      const app = probe(true);
      const statuses = [];
      const logged = await withConsole(async () => {
        for (let i = 0; i < 5; i++) {
          const res = await request(app)
            .get('/ip')
            .set(
              'X-Forwarded-For',
              '198.51.100.' + (i + 1) + ', ' + REAL_CLIENT
            );
          statuses.push(res.status);
        }
      });
      assert.deepEqual(statuses, [200, 200, 200, 200, 200]);
      assert.ok(
        logged.some((l) => /ERR_ERL_PERMISSIVE_TRUST_PROXY/.test(l)),
        'express-rate-limit warns about it'
      );
    }
  );

  await t.test(
    'TRUST_PROXY sets a number of proxies or a list of addresses and subnets',
    async () => {
      assert.equal(productionSetting('2').setting, 2);
      assert.equal(productionSetting('10').setting, 10);
      assert.equal(productionSetting(' 0 ').setting, 0);
      assert.equal(productionSetting('false').setting, false);
      assert.deepEqual(
        productionSetting('loopback, 10.0.0.0/8,192.0.2.1').setting,
        ['loopback', '10.0.0.0/8', '192.0.2.1']
      );
      // Two proxies: the address the second one saw
      const res = await request(probe(2))
        .get('/ip')
        .set(
          'X-Forwarded-For',
          '198.51.100.1, ' + REAL_CLIENT + ', 192.0.2.10'
        );
      assert.equal(res.body.ip, REAL_CLIENT);
      // A list: every address in it is skipped (supertest connects from loopback)
      const listed = await request(probe(['loopback', '192.0.2.10']))
        .get('/ip')
        .set(
          'X-Forwarded-For',
          '198.51.100.1, ' + REAL_CLIENT + ', 192.0.2.10'
        );
      assert.equal(listed.body.ip, REAL_CLIENT);
    }
  );

  await t.test(
    'TRUST_PROXY=true or an invalid value is refused with an error in the log, and the default used',
    async () => {
      for (const value of [
        'true',
        'TRUE',
        'not-an-address',
        '10.0.0.0/99',
        ',',
        ' , , ',
        '11',
        '9'.repeat(400),
      ]) {
        const { setting, lines } = productionSetting(value);
        assert.equal(setting, 1, value);
        assert.ok(
          lines.some(
            (l) => l.level === 'error' && /TRUST_PROXY/.test(l.message)
          ),
          value + ' is logged'
        );
        // Values long enough to recognise; true is named in the message
        if (/^[\w./-]{3,}$/.test(value) && !/^true$/i.test(value)) {
          assert.ok(
            !lines.some((l) => l.message.includes(value)),
            'the value itself is not logged'
          );
        }
      }
    }
  );

  await t.test(
    'outside production no proxy is trusted unless TRUST_PROXY says so',
    async () => {
      assert.equal(productionSetting(undefined, 'test').setting, false);
      assert.equal(productionSetting('1', 'test').setting, 1);
      assert.equal(productionSetting('true', 'test').setting, false);
      assert.equal(productionSetting(',', 'test').setting, false);
    }
  );

  await t.test('a list stops at the first address not in it', async () => {
    const res = await request(probe(['loopback']))
      .get('/ip')
      .set('X-Forwarded-For', '198.51.100.1, ' + REAL_CLIENT + ', 192.0.2.10');
    assert.equal(res.body.ip, '192.0.2.10');
  });

  // A CDN in front of nginx: nginx appends the CDN's address to what the
  // CDN sent (the visitor's X-Forwarded-For plus the visitor's address).
  // 192.0.2.0/24 stands for the CDN's published ranges.
  await t.test(
    'behind a CDN, one hop sees the CDN; listing the CDN or two hops sees each visitor',
    async () => {
      const CDN = '192.0.2.10';
      const visitors = ['203.0.113.21', '203.0.113.22'];
      const ips = async (setting) => {
        const app = probe(setting);
        const seen = [];
        for (const visitor of visitors) {
          const res = await request(app)
            .get('/ip')
            .set('X-Forwarded-For', '198.51.100.9, ' + visitor + ', ' + CDN);
          seen.push(res.body.ip);
        }
        return seen;
      };
      assert.deepEqual(
        await ips(1),
        [CDN, CDN],
        'visitors share the CDN address'
      );
      assert.deepEqual(await ips(['loopback', '192.0.2.0/24']), visitors);
      assert.deepEqual(await ips(2), visitors);
    }
  );

  await t.test(
    'production session cookies are Secure behind the trusted proxy, and need one',
    async () => {
      const user = await fixtures.createUser();
      const login = (app) =>
        request(app)
          .post('/login')
          .set('Origin', fixtures.SITE_ORIGIN)
          .set('X-Forwarded-Proto', 'https')
          .set('X-Forwarded-For', REAL_CLIENT)
          .type('form')
          .send({ username: user.username, password: fixtures.PASSWORD });
      const res = await login(productionSetting(undefined).app);
      assert.equal(res.status, 302);
      assert.notEqual(res.headers.location, '/login');
      const cookie = (res.headers['set-cookie'] || []).join(';');
      assert.match(cookie, /connect\.sid=/);
      assert.match(cookie, /Secure/i);
      // No trusted proxy: the request does not count as HTTPS, so no cookie
      const none = await login(productionSetting('false').app);
      assert.equal(none.headers['set-cookie'], undefined);
    }
  );
};
