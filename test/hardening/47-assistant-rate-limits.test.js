'use strict';
// Rate limits on the assistant routes. Google's fulfilment
// (POST /api/ghome/action) and the Alexa skill's AcceptGrant
// (POST /api/v1/authorization) come from Google's and Amazon's servers, each
// sending for many customers. They used to be limited by address (100 an
// hour), so every customer one of those servers sent for shared one count.
// Now each account has its own count, taken after bearer authentication,
// and the address count before authentication counts only requests that
// fail it.
//
// The test runner stubs the rate limiters, so these checks load the real
// limiters (src/loaders/limiter.js) and fresh copies of the two route files
// that use them, and mount the routes on a small app that trusts one proxy,
// so each request can say which server address it comes from.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

module.exports = async (t, { SRC, fixtures }) => {
  const fromSrc = (id) => require(require.resolve(id, { paths: [SRC] }));
  const express = fromSrc('express');
  const passport = fromSrc('passport');
  const files = ['loaders/limiter', 'routes/ghome', 'routes/alexa'].map((f) =>
    require.resolve(path.join(SRC, f))
  );

  /** The real limiters and fresh route files, on a small app; the runner's stubs are put back. */
  function realRoutes() {
    const saved = files.map((f) => require.cache[f]);
    try {
      files.forEach((f) => delete require.cache[f]);
      const limiter = require(files[0]);
      const app = express();
      app.set('trust proxy', 1);
      app.use(passport.initialize());
      // A browser session's account, as passport.session() restores it
      app.use((req, res, next) => {
        if (sessions.has(req.get('X-Test-Session')))
          req.user = sessions.get(req.get('X-Test-Session'));
        next();
      });
      app.use('/api/ghome', require(files[1]));
      app.use('/api/v1', require(files[2]));
      return { app, limits: limiter.ASSISTANT_LIMITS };
    } finally {
      files.forEach((f, i) => {
        if (saved[i]) require.cache[f] = saved[i];
        else delete require.cache[f];
      });
    }
  }
  const sessions = new Map();
  let address = 0;
  const newAddress = () => '198.51.100.' + ((address++ % 250) + 1);
  // A malformed Google request: authenticated, then refused (400) at once
  const google = (app, token, from) =>
    request(app)
      .post('/api/ghome/action')
      .set('X-Forwarded-For', from)
      .set('Authorization', 'Bearer ' + token)
      .send({ requestId: 'r', inputs: [] });
  // An AcceptGrant with an unsupported grant: answered 200 at once
  const grant = (app, token, from) =>
    request(app)
      .post('/api/v1/authorization')
      .set('X-Forwarded-For', from)
      .set('Authorization', 'Bearer ' + token)
      .send({ directive: { header: { messageId: 'm' }, payload: {} } });
  async function statuses(n, send) {
    const seen = {};
    for (let i = 0; i < n; i++) {
      const s = (await send(i)).status;
      seen[s] = (seen[s] || 0) + 1;
    }
    return seen;
  }

  await t.test(
    'Google: one server sending for many accounts is not limited by its address',
    async () => {
      const { app } = realRoutes();
      const server = newAddress();
      const tokens = [];
      for (let i = 0; i < 3; i++)
        tokens.push(await fixtures.bearerToken(await fixtures.createUser()));
      // More than the old limit of 100 an hour for the address
      const seen = await statuses(150, (i) =>
        google(app, tokens[i % 3], server)
      );
      assert.deepEqual(seen, { 400: 150 });
    }
  );

  await t.test(
    'Google: each account has its own limit, whichever servers its requests come from',
    async () => {
      const { app, limits } = realRoutes();
      const busy = await fixtures.bearerToken(await fixtures.createUser());
      const server = newAddress();
      const other = await fixtures.bearerToken(await fixtures.createUser());
      const seen = await statuses(limits.googlePerAccount, () =>
        google(app, busy, server)
      );
      assert.deepEqual(seen, { 400: limits.googlePerAccount });
      const over = await google(app, busy, server);
      assert.equal(over.status, 429);
      assert.ok(over.headers['ratelimit-limit'], 'says the limit');
      // Another account through the same server is not affected
      assert.equal((await google(app, other, server)).status, 400);
      // The busy account stays refused from another server too
      assert.equal((await google(app, busy, newAddress())).status, 429);
    }
  );

  await t.test(
    'Google: requests that fail authentication are limited by address, before authentication',
    async () => {
      const { app, limits } = realRoutes();
      const flood = newAddress();
      const seen = await statuses(limits.failedAuthPerAddress, () =>
        google(app, 'not-a-token', flood)
      );
      assert.deepEqual(seen, { 401: limits.failedAuthPerAddress });
      assert.equal((await google(app, 'not-a-token', flood)).status, 429);
      // Without a token at all, too
      const bare = await request(app)
        .post('/api/ghome/action')
        .set('X-Forwarded-For', flood)
        .send({});
      assert.equal(bare.status, 429);
      // Another address is still answered
      assert.equal(
        (await google(app, 'not-a-token', newAddress())).status,
        401
      );
    }
  );

  await t.test(
    'Alexa AcceptGrant: limited per account, not by the Lambda address',
    async () => {
      const { app, limits } = realRoutes();
      const lambda = newAddress();
      const accounts = [];
      for (let i = 0; i < 6; i++)
        accounts.push(await fixtures.bearerToken(await fixtures.createUser()));
      // Six accounts through one address: 6 x the per-account limit, more
      // than the old limit of 100 an hour for the address
      const total = accounts.length * limits.alexaGrantPerAccount;
      assert.ok(total > 100);
      const seen = await statuses(total, (i) =>
        grant(app, accounts[i % accounts.length], lambda)
      );
      assert.deepEqual(seen, { 200: total });
      assert.equal((await grant(app, accounts[0], lambda)).status, 429);
      const fresh = await fixtures.bearerToken(await fixtures.createUser());
      assert.equal((await grant(app, fresh, lambda)).status, 200);
    }
  );

  await t.test(
    'Alexa AcceptGrant: failed authentications are limited by address',
    async () => {
      const { app, limits } = realRoutes();
      const flood = newAddress();
      const seen = await statuses(limits.failedAuthPerAddress, () =>
        grant(app, 'not-a-token', flood)
      );
      assert.deepEqual(seen, { 401: limits.failedAuthPerAddress });
      assert.equal((await grant(app, 'not-a-token', flood)).status, 429);
    }
  );

  await t.test(
    'a browser session on the request does not make a failed authentication count as a success',
    async () => {
      const { app, limits } = realRoutes();
      const sessionUser = await fixtures.createUser();
      sessions.set('s1', sessionUser);
      const flood = newAddress();
      const withSession = (token) => {
        const r = request(app)
          .post('/api/ghome/action')
          .set('X-Forwarded-For', flood)
          .set('X-Test-Session', 's1');
        return (token ? r.set('Authorization', 'Bearer ' + token) : r).send({});
      };
      const seen = await statuses(limits.failedAuthPerAddress, (i) =>
        withSession(i % 2 ? 'not-a-token' : undefined)
      );
      assert.deepEqual(seen, { 401: limits.failedAuthPerAddress });
      assert.equal((await withSession('not-a-token')).status, 429);
    }
  );

  await t.test(
    "with a browser session and another account's token, the token's account is counted",
    async () => {
      const { app, limits } = realRoutes();
      const sessionUser = await fixtures.createUser();
      sessions.set('s2', sessionUser);
      const sessionToken = await fixtures.bearerToken(sessionUser);
      const other = await fixtures.bearerToken(await fixtures.createUser());
      const server = newAddress();
      const seen = await statuses(limits.googlePerAccount, () =>
        google(app, other, server).set('X-Test-Session', 's2')
      );
      assert.deepEqual(seen, { 400: limits.googlePerAccount });
      assert.equal((await google(app, other, server)).status, 429);
      assert.equal(
        (await google(app, sessionToken, server)).status,
        400,
        "the session's own account was not counted"
      );
    }
  );

  await t.test(
    'the address limit counts failures only once answered: requests in progress and authenticated ones never count; over the limit an address waits for the window',
    async () => {
      // The real limiter file, loaded fresh (the runner's stub is put back)
      const real = (() => {
        const saved = require.cache[files[0]];
        try {
          delete require.cache[files[0]];
          return require(files[0]);
        } finally {
          require.cache[files[0]] = saved;
        }
      })();
      const WINDOW_MS = 600;
      const app = express();
      app.set('trust proxy', 1);
      app.post(
        '/x',
        real.failedAuthLimiter(3, WINDOW_MS),
        (req, res, next) => {
          if (req.get('Authorization') === 'slow-bad')
            return setTimeout(() => res.sendStatus(401), 150);
          if (req.get('Authorization') !== 'good') return res.sendStatus(401);
          res.locals.assistantAuthenticated = true;
          next();
        },
        // Authenticated requests take a while, and some fail afterwards
        (req, res) =>
          setTimeout(
            () => res.sendStatus(req.get('X-Then') === '401' ? 401 : 200),
            150
          )
      );
      const send = (auth, from, extra = {}) => {
        const r = request(app).post('/x').set('X-Forwarded-For', from);
        for (const [k, v] of Object.entries(extra)) r.set(k, v);
        return auth ? r.set('Authorization', auth) : r;
      };
      // Many authenticated requests in progress at once from one address
      const busy = await Promise.all(
        Array.from({ length: 20 }, () => send('good', '203.0.113.9'))
      );
      assert.deepEqual([...new Set(busy.map((r) => r.status))], [200]);
      // An authenticated request answered 401 by the route is not a failed authentication
      for (let i = 0; i < 5; i++)
        assert.equal(
          (await send('good', '203.0.113.9', { 'X-Then': '401' })).status,
          401
        );
      assert.equal((await send('good', '203.0.113.9')).status, 200);
      // A caller that gives up before its failed authentication is answered
      // does not count
      for (let i = 0; i < 4; i++)
        await send('slow-bad', '203.0.113.11')
          .timeout(40)
          .catch(() => {});
      await new Promise((r) => setTimeout(r, 250));
      assert.equal((await send('good', '203.0.113.11')).status, 200);
      // Three failures: the address is refused, even with good credentials,
      // until the window that the first failure started ends
      const started = Date.now();
      for (let i = 0; i < 3; i++)
        assert.equal((await send('bad', '203.0.113.10')).status, 401);
      const refused = await send('good', '203.0.113.10');
      assert.equal(refused.status, 429);
      assert.ok(
        Number(refused.headers['retry-after']) >= 1,
        'says when to retry'
      );
      // Refused requests half way through the window do not extend it
      await new Promise((r) => setTimeout(r, WINDOW_MS / 2));
      for (let i = 0; i < 5; i++)
        assert.equal((await send('bad', '203.0.113.10')).status, 429);
      await new Promise((r) =>
        setTimeout(r, started + WINDOW_MS + 60 - Date.now())
      );
      assert.equal((await send('good', '203.0.113.10')).status, 200);
      // IPv6: one /56 is one address for the count
      for (let i = 0; i < 3; i++)
        assert.equal(
          (await send('bad', '2001:db8:0:1' + i + '::1')).status,
          401
        );
      assert.equal((await send('good', '2001:db8:0:aa::9')).status, 429);
      assert.equal((await send('good', '2001:db8:1::9')).status, 200);
    }
  );

  await t.test(
    'the app mounts the account limits after authentication on both routes',
    async () => {
      // The stubbed limiters are the runner's pass-through functions; the
      // order of the handlers in the app's own routes is what matters
      const limiter = require(files[0]);
      const order = (router, routePath) => {
        const layer = router.stack.find(
          (l) => l.route && l.route.path === routePath
        );
        return layer.route.stack.map((l) => l.handle);
      };
      const ghome = order(require(files[1]), '/action');
      const alexa = order(require(files[2]), '/authorization');
      for (const [stack, account] of [
        [ghome, limiter.googleAccountLimiter],
        [alexa, limiter.alexaGrantAccountLimiter],
      ]) {
        const auth = stack.findIndex((h) => h.name === 'authenticate');
        assert.ok(auth > 0, 'authenticates');
        assert.equal(stack.indexOf(limiter.assistantAddressLimiter), 0);
        assert.ok(stack.lastIndexOf(account) > auth, 'account limit after');
      }
    }
  );
};
