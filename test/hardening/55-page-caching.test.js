'use strict';
// Caching: pages in the visitor's language (picked from the account, the lang
// cookie or Accept-Language) must never be kept by a shared cache for other
// visitors, and personal or sign-in pages must not be stored at all. Static
// files keep their own headers.
const assert = require('assert/strict');
const request = require('supertest');

const ALEXA_REDIRECT = 'https://layla.amazon.com/api/skill/link/M2AAAAAAAAAAAA';

module.exports = async (t, { app, fixtures }) => {
  const { SITE_ORIGIN } = fixtures;
  const varies = (res) => (res.headers.vary || '').split(',').map((v) => v.trim().toLowerCase());
  const negotiated = (res, name) => {
    assert.ok(varies(res).includes('accept-language'), name + ': Vary Accept-Language');
    assert.ok(varies(res).includes('cookie'), name + ': Vary Cookie');
  };

  await t.test('public pages, signed out: private and checked on each visit', async () => {
    for (const url of ['/', '/about', '/privacy', '/privacy/', '/privacy?lang=en', '/tos']) {
      const res = await request(app).get(url).set('Accept-Language', 'fi');
      assert.equal(res.status, 200, url);
      assert.equal(res.headers['cache-control'], 'private, no-cache', url);
      negotiated(res, url);
    }
  });

  await t.test('sign-in, registration and other flow pages are never stored', async () => {
    for (const url of ['/login', '/new-user', '/lost-password', '/verify-resend', '/no-such-page']) {
      const res = await request(app).get(url).set('Accept-Language', 'sv');
      assert.equal(res.headers['cache-control'], 'private, no-store', url);
      negotiated(res, url);
    }
    const changed = await request(app).post('/language').set('Origin', SITE_ORIGIN).type('form').send({ lang: 'de', next: '/' });
    assert.equal(changed.headers['cache-control'], 'private, no-store', 'language change');
  });

  await t.test('account linking is never stored, signed in or not', async () => {
    const application = await fixtures.createApplication('layla.amazon.com');
    const start = '/auth/start?client_id=' + application.oauth_id + '&response_type=code&scope=access_devices&state=c1&redirect_uri=' + encodeURIComponent(ALEXA_REDIRECT);
    const signedOut = await request(app).get(start).set('Accept-Language', 'it');
    assert.equal(signedOut.status, 200);
    assert.equal(signedOut.headers['cache-control'], 'private, no-store');
    negotiated(signedOut, 'linking');
    const agent = await fixtures.login(app, await fixtures.createUser());
    const signedIn = await agent.get(start).set('Accept-Language', 'it');
    assert.equal(signedIn.headers['cache-control'], 'private, no-store');
  });

  await t.test('signed in: every page is never stored, the public ones too', async () => {
    const agent = await fixtures.login(app, await fixtures.createUser());
    for (const url of ['/', '/about', '/privacy', '/tos', '/devices', '/my-account']) {
      const res = await agent.get(url).set('Accept-Language', 'ja');
      assert.equal(res.status, 200, url);
      assert.equal(res.headers['cache-control'], 'private, no-store', url);
      negotiated(res, url);
    }
  });

  await t.test('static files keep their own caching', async () => {
    for (const url of ['/static/css/basic.css', '/static/vendor/bootstrap/css/bootstrap.min.css']) {
      const res = await request(app).get(url).set('Accept-Language', 'de');
      assert.equal(res.status, 200, url);
      assert.equal(res.headers['cache-control'], 'public, max-age=0', url);
      assert.equal(res.headers['content-language'], undefined, url);
    }
  });
};
