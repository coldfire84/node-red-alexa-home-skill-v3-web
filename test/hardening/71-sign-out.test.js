'use strict';
// Sign-out is POST /logout with the session's CSRF token (src/services/
// csrf.js). A link, image or form on another site cannot sign anyone out;
// GET /logout shows a page with the Sign out button and signs out only
// when it is pressed. Signed-out visitors get no token and no session.
const assert = require('assert/strict');
const request = require('supertest');

module.exports = async (t, { app, fixtures, SRC }) => {
  const { SITE_ORIGIN, OTHER_ORIGIN } = fixtures;
  const tokenOf = (html) => {
    const m = /name="_csrf" value="([^"]+)"/.exec(html);
    return m ? m[1] : undefined;
  };
  const signedIn = async (agent) => (await agent.get('/devices').redirects(0)).status === 200;
  async function session() {
    const user = await fixtures.createUser();
    const agent = await fixtures.login(app, user);
    const token = tokenOf((await agent.get('/my-account')).text);
    return { user, agent, token };
  }
  // The sign-out form on the /logout page (the header's language menu has
  // a "next" field of its own)
  const signOutForm = (html) => {
    const start = html.indexOf('id="logout"');
    return html.slice(start, html.indexOf('</form>', start));
  };
  const post = (agent, fields, origin = SITE_ORIGIN) =>
    agent.post('/logout').set('Origin', origin).type('form').send(fields).redirects(0);

  await t.test('signed-in pages carry a token; it stays the same for the session', async () => {
    const { agent, token } = await session();
    assert.match(token, /^[\w-]{43}$/);
    assert.equal(tokenOf((await agent.get('/devices')).text), token);
  });

  await t.test('signed out: no token, and no session cookie', async () => {
    const res = await request(app).get('/about');
    assert.equal(tokenOf(res.text), undefined);
    assert.equal(res.headers['set-cookie'], undefined);
  });

  await t.test('POST with the token signs out and goes home', async () => {
    const { agent, token } = await session();
    const res = await post(agent, { _csrf: token });
    assert.equal(res.status, 302);
    assert.equal(res.headers.location, '/');
    assert.equal(await signedIn(agent), false);
  });

  await t.test('POST without the token, or with a wrong one, is refused and keeps the session', async () => {
    const { agent, token } = await session();
    for (const fields of [{}, { _csrf: '' }, { _csrf: token.slice(1) + 'x' }, { _csrf: 'short' }]) {
      const res = await post(agent, fields);
      assert.equal(res.status, 403, JSON.stringify(fields));
      // The page with the button, so the owner can still sign out
      assert.match(res.text, /<form method="post" action="\/logout">/);
      assert.equal(await signedIn(agent), true);
    }
  });

  await t.test('a token from another session is refused', async () => {
    const a = await session();
    const b = await session();
    assert.notEqual(a.token, b.token);
    assert.equal((await post(a.agent, { _csrf: b.token })).status, 403);
    assert.equal(await signedIn(a.agent), true);
  });

  await t.test('a form on another site is refused', async () => {
    const { agent, token } = await session();
    assert.equal((await post(agent, { _csrf: token }, OTHER_ORIGIN)).status, 403);
    assert.equal(await signedIn(agent), true);
  });

  await t.test('GET /logout shows the Sign out button and does not sign out', async () => {
    const { agent, token } = await session();
    const res = await agent.get('/logout').redirects(0);
    assert.equal(res.status, 200);
    assert.match(res.text, /<h1>Sign out<\/h1>/);
    assert.equal(tokenOf(res.text.slice(res.text.indexOf('id="logout"'))), token);
    assert.equal(await signedIn(agent), true);
    // An image on another site, say, does nothing
    await agent.get('/logout').set('Referer', OTHER_ORIGIN + '/page');
    assert.equal(await signedIn(agent), true);
  });

  await t.test('next: back to a linking request only', async () => {
    const back = '/auth/start?client_id=abc&response_type=code';
    const { agent, token } = await session();
    const page = await agent.get('/logout?next=' + encodeURIComponent(back));
    assert.match(signOutForm(page.text), /name="next" value="\/auth\/start\?client_id=abc&amp;response_type=code"/);
    const res = await post(agent, { _csrf: token, next: back });
    assert.equal(res.headers.location, back);
    const other = await session();
    for (const next of ['https://evil.example/', '//evil.example/', '/devices']) {
      const page2 = await other.agent.get('/logout?next=' + encodeURIComponent(next));
      assert.doesNotMatch(signOutForm(page2.text), /name="next"/, next);
    }
    assert.equal((await post(other.agent, { _csrf: other.token, next: '//evil.example/' })).headers.location, '/');
  });

  await t.test('signed out already: GET and POST go on to where they pointed', async () => {
    const back = '/auth/start?client_id=abc';
    const get = await request(app).get('/logout?next=' + encodeURIComponent(back)).redirects(0);
    assert.equal(get.status, 302);
    assert.equal(get.headers.location, back);
    const res = await request(app).post('/logout').set('Origin', SITE_ORIGIN).type('form').send({}).redirects(0);
    assert.equal(res.status, 302);
    assert.equal(res.headers.location, '/');
  });

  await t.test('in another language: the form posts to that language\'s address and signs out', async () => {
    const { agent, token } = await session();
    const page = await agent.get('/de/my-account');
    assert.match(page.text, /action="\/de\/logout"/);
    const res = await agent.post('/de/logout').set('Origin', SITE_ORIGIN).type('form').send({ _csrf: token }).redirects(0);
    assert.equal(res.status, 302);
    assert.equal(res.headers.location, '/de/');
    assert.equal(await signedIn(agent), false);
  });

  await t.test('a POST with no body: signed in with the token in X-CSRF-Token signs out; signed out goes home', async () => {
    const { agent, token } = await session();
    const res = await agent.post('/logout').set('Origin', SITE_ORIGIN).set('X-CSRF-Token', token).redirects(0);
    assert.equal(res.status, 302);
    assert.equal(res.headers.location, '/');
    assert.equal(await signedIn(agent), false);
    const out = await request(app).post('/logout').set('Origin', SITE_ORIGIN).redirects(0);
    assert.equal(out.status, 302);
    assert.equal(out.headers.location, '/');
  });

  await t.test('the handler itself copes with req.body left undefined (as Express 5 can)', async () => {
    const router = require(require('path').join(SRC, 'routes', 'default'));
    const layer = router.stack.find((l) => l.route && l.route.path === '/logout' && l.route.methods.post);
    const handler = layer.route.stack.at(-1).handle;
    let location;
    handler(
      { body: undefined, isAuthenticated: () => false, href: (p) => p },
      { redirect: (to) => (location = to) },
      (err) => assert.fail(err)
    );
    assert.equal(location, '/');
  });

  await t.test('the token exists from sign-in: pages opened at once after it all carry the same one', async () => {
    const user = await fixtures.createUser();
    const agent = await fixtures.login(app, user);
    const pages = await Promise.all(['/my-account', '/devices', '/about', '/help', '/my-account'].map((p) => agent.get(p)));
    const tokens = new Set(pages.map((p) => tokenOf(p.text)));
    assert.equal(tokens.size, 1);
    assert.ok([...tokens][0]);
    const res = await post(agent, { _csrf: [...tokens][0] });
    assert.equal(res.status, 302);
    assert.equal(await signedIn(agent), false);
  });

  await t.test('API calls with a token or password start no session', async () => {
    const user = await fixtures.createUser();
    const device = await fixtures.createDevice(user);
    const res = await request(app).get('/api/v1/getstate/' + device.endpointId).set('Authorization', fixtures.basicAuth(user));
    assert.equal(res.status, 200);
    assert.equal(res.headers['set-cookie'], undefined);
    const bearer = await request(app).get('/api/v1/getstate/' + device.endpointId).set('Authorization', 'Bearer ' + (await fixtures.bearerToken(user)));
    assert.equal(bearer.headers['set-cookie'], undefined);
  });

  await t.test('sign-in makes no second session write: it works when that write would fail', async () => {
    const path = require('path');
    const session = require(require.resolve('express-session', { paths: [SRC] }));
    const createApp = require(path.join(SRC, 'server', 'create-app'));
    // A store that refuses a second write to the same session: sign-in
    // must need only Passport's own save of the new session
    class OneWriteStore extends session.MemoryStore {
      constructor() {
        super();
        this.writes = new Map();
      }
      set(sid, sess, cb) {
        const n = (this.writes.get(sid) || 0) + 1;
        this.writes.set(sid, n);
        if (n > 1 && sess.passport && !this.allowMore) return cb(new Error('store unavailable'));
        return super.set(sid, sess, cb);
      }
    }
    const store = new OneWriteStore();
    const small = createApp({ sessionStore: store, cookieSecret: 'one-write-secret' });
    const user = await fixtures.createUser();
    const agent = await fixtures.login(small, user);
    assert.equal((await agent.get('/devices').redirects(0)).status, 200);
    const token = tokenOf((await agent.get('/my-account')).text);
    assert.match(token, /^[\w-]{43}$/);
    // The token is the keyed HMAC of the session ID, not stored in it
    const sid = [...store.writes.keys()].at(-1);
    const expected = require('crypto').createHmac('sha256', 'one-write-secret').update('csrf:' + sid).digest('base64url');
    assert.equal(token, expected);
    const stored = await new Promise((resolve) => store.get(sid, (e, s) => resolve(s)));
    assert.equal(stored.csrf, undefined);
    // And it signs out
    store.allowMore = true;
    const out = await agent.post('/logout').set('Origin', SITE_ORIGIN).type('form').send({ _csrf: token }).redirects(0);
    assert.equal(out.status, 302);
    assert.equal(out.headers.location, '/');
  });

  await t.test('a new token after signing in again', async () => {
    const { user, agent, token } = await session();
    await post(agent, { _csrf: token });
    const again = await fixtures.login(app, user);
    const next = tokenOf((await again.get('/my-account')).text);
    assert.ok(next);
    assert.notEqual(next, token);
  });
};
