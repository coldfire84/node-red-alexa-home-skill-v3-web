'use strict';
// Error pages: a browser asking for a page that does not exist, or meeting
// an error, gets a page in the site's layout with a way back and the right
// status code; API callers get a short text. Neither shows the error's
// message or stack.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

module.exports = async (t, { app, SRC, fixtures }) => {
  const fromSrc = (id) => require(require.resolve(id, { paths: [SRC] }));
  const session = fromSrc('express-session');
  const signature = fromSrc('cookie-signature');
  const createApp = require(path.join(SRC, 'server', 'create-app'));

  await t.test('404: a page in the site layout, with a way back', async () => {
    const res = await request(app).get('/no-such-page').set('Accept', 'text/html');
    assert.equal(res.status, 404);
    assert.match(res.headers['content-type'], /text\/html/);
    assert.match(res.text, /<nav[^>]*navbar/, 'the site header');
    assert.match(res.text, /<title>Page not found \| /);
    assert.match(res.text, /<h1[^>]*>Page not found<\/h1>/);
    assert.match(res.text, /href="\/"[^>]*>Go to the home page/);
    assert.match(res.text, /href="\/login"/, 'logged out: log in');
  });

  await t.test('404 when logged in: a link to My Devices', async () => {
    const user = await fixtures.createUser();
    const agent = request.agent(app);
    await agent.post('/login').type('form').send({ username: user.username, password: fixtures.PASSWORD });
    const res = await agent.get('/devices/no-such-page').set('Accept', 'text/html');
    assert.equal(res.status, 404);
    assert.match(res.text, /class="btn[^"]*" href="\/devices">My Devices/);
  });

  await t.test('API paths and non-browser callers get a short text, not a page', async () => {
    for (const [url, accept] of [
      ['/api/v1/no-such-route', 'text/html'],
      ['/api/ghome/no-such-route', '*/*'],
      ['/no-such-page', 'application/json'],
    ]) {
      const res = await request(app).get(url).set('Accept', accept);
      assert.equal(res.status, 404, url);
      assert.match(res.headers['content-type'], /text\/plain/, url);
      assert.equal(res.text, 'Not Found', url);
    }
  });

  await t.test('a request error (bad JSON) keeps its 400, with the standard text only', async () => {
    const res = await request(app)
      .post('/api/v1/command2')
      .set('Content-Type', 'application/json')
      .send('{"broken":');
    assert.equal(res.status, 400);
    assert.equal(res.text, 'Bad Request', 'no parser message or stack');
  });

  await t.test('500: a page in the site layout, without the error or its stack', async () => {
    // A session store that fails: express-session passes its error on
    const secret = 'test-cookie-secret';
    class BrokenStore extends session.MemoryStore {
      get(sid, cb) {
        cb(new Error('store failed: internal detail 7f3a'));
      }
    }
    const broken = createApp({ sessionStore: new BrokenStore(), cookieSecret: secret });
    const cookie = 'connect.sid=' + encodeURIComponent('s:' + signature.sign('some-session', secret));
    const page = await request(broken).get('/about').set('Cookie', cookie).set('Accept', 'text/html');
    assert.equal(page.status, 500);
    assert.match(page.text, /<nav[^>]*navbar/, 'the site header');
    assert.match(page.text, /<h1[^>]*>Something went wrong<\/h1>/);
    assert.match(page.text, /href="\/"[^>]*>Go to the home page/);
    assert.doesNotMatch(page.text, /internal detail|store failed|\bat .*\.js:\d+/);
    const api = await request(broken).get('/api/v1/devices').set('Cookie', cookie);
    assert.equal(api.status, 500);
    assert.equal(api.text, 'Internal Server Error');
  });
};
