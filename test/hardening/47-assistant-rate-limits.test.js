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
      const other = await fixtures.bearerToken(await fixtures.createUser());
      const seen = await statuses(limits.googlePerAccount, () =>
        google(app, busy, newAddress())
      );
      assert.deepEqual(seen, { 400: limits.googlePerAccount });
      const over = await google(app, busy, newAddress());
      assert.equal(over.status, 429);
      assert.ok(over.headers['ratelimit-limit'], 'says the limit');
      // Another account through the same server is not affected
      assert.equal((await google(app, other, newAddress())).status, 400);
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
