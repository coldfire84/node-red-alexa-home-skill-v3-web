'use strict';
// The service's admin, signed in, is not rate limited on pages: the Admin
// pages poll status routes while they are open, and those polls used to
// share the address's page limit (100 an hour), so an open Scheduled tasks
// page made My Account and My Devices answer 429. The admin's requests are
// skipped by the limiter, not counted, so an ordinary account signed in on
// the same address afterwards starts from the count of its own requests.
// Everyone else keeps the limit, and the routes that check a password or
// send mail (sign-in among them) keep it for the admin too.
//
// The test runner stubs the rate limiters, so these checks build the app
// with the real limiters and fresh copies of the route files that use them;
// the runner's stubs are put back. Each app has its own counts. Every
// request comes from the same address.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

module.exports = async (t, { SRC, fixtures }) => {
  const fromSrc = (id) => require(require.resolve(id, { paths: [SRC] }));
  const session = fromSrc('express-session');
  const createApp = require(path.join(SRC, 'server', 'create-app'));
  const files = [
    'loaders/limiter',
    'routes/admin-tasks',
    'routes/admin',
    'routes/default',
    'routes/help',
    'routes/language',
  ].map((f) => require.resolve(path.join(SRC, f)));
  const { SITE_ORIGIN, Account } = fixtures;
  const LIMIT = 100;

  /** The app with the real limiters, and its session store. */
  function realApp() {
    const saved = files.map((f) => require.cache[f]);
    try {
      files.forEach((f) => delete require.cache[f]);
      const store = new session.MemoryStore();
      const app = createApp({
        sessionStore: store,
        cookieSecret: 'test-cookie-secret',
      });
      return { app, store };
    } finally {
      files.forEach((f, i) => {
        if (saved[i]) require.cache[f] = saved[i];
        else delete require.cache[f];
      });
    }
  }
  const admin = await fixtures.createUser();
  await Account.updateOne({ _id: admin._id }, { $set: { superuser: true } });
  const user = await fixtures.createUser();
  // Admin pages, their status checks, and the admin's own account page
  const ADMIN_PAGES = [
    '/admin/tasks',
    '/admin/tasks/status',
    '/admin/resend/status',
    '/admin/users',
    '/my-account',
  ];

  /** Signed in on a new browser (its own cookies), from the same address. */
  async function signIn(app, account) {
    const agent = request.agent(app);
    const res = await agent
      .post('/login')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .send({ username: account.username, password: fixtures.PASSWORD });
    assert.equal(res.status, 302, 'sign-in of ' + account.username);
    assert.notEqual(res.headers.location, '/login');
    return agent;
  }
  /** The admin's requests across the Admin pages: none is refused. */
  async function adminRun(agent, count) {
    for (let i = 0; i < count; i++) {
      const url = ADMIN_PAGES[i % ADMIN_PAGES.length];
      const res = await agent
        .get(url)
        .set(
          'Accept',
          url.endsWith('/status') ? 'application/json' : 'text/html'
        );
      assert.notEqual(res.status, 429, 'admin request ' + (i + 1) + ' ' + url);
      assert.ok(res.status === 200, url + ' answered ' + res.status);
    }
  }
  /** How many GETs of url pass before the first 429 (stops there). */
  async function untilRefused(send, max = LIMIT + 5) {
    for (let i = 0; i < max; i++) {
      const res = await send();
      if (res.status === 429) return i;
    }
    return max;
  }

  await t.test(
    'a signed-in admin makes 300 requests across Admin pages and My Account with no 429',
    async () => {
      const { app } = realApp();
      await adminRun(await signIn(app, admin), 300);
    }
  );

  await t.test(
    'an ordinary signed-in user is still refused after 100 requests',
    async () => {
      const { app } = realApp();
      const agent = await signIn(app, user);
      // The sign-in was the first request of this address
      assert.equal(
        await untilRefused(() => agent.get('/my-account')),
        LIMIT - 1
      );
    }
  );

  await t.test(
    'a visitor who is not signed in is still refused after 100 requests',
    async () => {
      const { app } = realApp();
      assert.equal(await untilRefused(() => request(app).get('/about')), LIMIT);
    }
  );

  await t.test(
    'the admin is not counted: an ordinary user signed in afterwards on the same address starts from its own count',
    async () => {
      const { app } = realApp();
      await adminRun(await signIn(app, admin), 300);
      // Signed out (a new browser, no session), then signed in as the user.
      // Counted so far: the admin's sign-in and the user's
      const agent = await signIn(app, user);
      assert.equal(
        await untilRefused(() => agent.get('/my-account')),
        LIMIT - 2
      );
    }
  );

  await t.test(
    'an ordinary user who has used 90 of the 100 then signs in as the admin and is not refused',
    async () => {
      const { app } = realApp();
      const agent = await signIn(app, user);
      for (let i = 0; i < 89; i++)
        assert.equal((await agent.get('/my-account')).status, 200);
      await adminRun(await signIn(app, admin), 300);
      // The user's count is where it was: 91 with the admin's sign-in
      assert.equal(
        await untilRefused(() => agent.get('/my-account')),
        LIMIT - 91
      );
    }
  );

  await t.test(
    'sign-in keeps its limit for everyone, the signed-in admin too',
    async () => {
      const { app } = realApp();
      const agent = await signIn(app, admin);
      // Wrong passwords for another account, from the admin's session
      const refusedAfter = await untilRefused(() =>
        agent
          .post('/login')
          .set('Origin', SITE_ORIGIN)
          .type('form')
          .send({ username: user.username, password: 'not-the-password' })
      );
      assert.equal(refusedAfter, LIMIT - 1);
      // Password reset requests are limited the same way
      const reset = await agent
        .post('/lost-password')
        .set('Origin', SITE_ORIGIN)
        .type('form')
        .send({ email: user.email });
      assert.equal(reset.status, 429);
    }
  );

  await t.test('a forged session cookie counts as not signed in', async () => {
    const { app } = realApp();
    const forged = 'connect.sid=s%3Aforged-session.' + 'A'.repeat(43);
    assert.equal(
      await untilRefused(() =>
        request(app).get('/admin/tasks/status').set('Cookie', forged)
      ),
      LIMIT
    );
  });

  await t.test('an expired session counts as not signed in', async () => {
    const { app, store } = realApp();
    const agent = await signIn(app, admin);
    await adminRun(agent, 5);
    // The session is gone from the server's store, as when it expires
    await new Promise((resolve, reject) =>
      store.clear((e) => (e ? reject(e) : resolve()))
    );
    // Counted so far: the sign-in
    assert.equal(
      await untilRefused(() => agent.get('/admin/tasks/status')),
      LIMIT - 1
    );
  });

  await t.test(
    'an account that is no longer a superuser is limited at once',
    async () => {
      const other = await fixtures.createUser();
      await Account.updateOne(
        { _id: other._id },
        { $set: { superuser: true } }
      );
      const { app } = realApp();
      const agent = await signIn(app, other);
      await adminRun(agent, 120);
      // The account is read from the database on each request
      await Account.updateOne(
        { _id: other._id },
        { $set: { superuser: false } }
      );
      assert.equal(
        await untilRefused(() => agent.get('/my-account')),
        LIMIT - 1
      );
    }
  );
};
