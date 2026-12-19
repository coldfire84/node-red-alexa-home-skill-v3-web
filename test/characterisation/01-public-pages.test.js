'use strict';
// Public pages render for anonymous visitors
const assert = require('assert/strict');
const request = require('supertest');

module.exports = async (t, { app }) => {
  for (const page of ['/', '/about', '/privacy', '/tos', '/login', '/new-user', '/lost-password', '/verify', '/verify-resend', '/change-password']) {
    await t.test('GET ' + page + ' renders', async () => {
      const res = await request(app).get(page);
      assert.equal(res.status, 200);
      assert.match(res.text, /<html/);
      assert.match(res.text, /Test Brand/);
    });
  }
  await t.test('GET /docs redirects to the documentation site', async () => {
    const res = await request(app).get('/docs');
    // The route asks for 301 but res.redirect() sends 302; recorded as-is
    assert.equal(res.status, 302);
    assert.equal(res.headers.location, 'https://docs.cb-net.co.uk');
  });
  await t.test('GET /robots.txt and /sitemap.xml are served', async () => {
    assert.equal((await request(app).get('/robots.txt')).status, 200);
    assert.equal((await request(app).get('/sitemap.xml')).status, 200);
  });
  await t.test('unknown path returns 404', async () => {
    assert.equal((await request(app).get('/no-such-page')).status, 404);
  });
  await t.test('protected pages redirect anonymous visitors to /login', async () => {
    for (const page of ['/devices', '/my-account', '/admin/users']) {
      const res = await request(app).get(page);
      assert.equal(res.status, 302, page);
      assert.equal(res.headers.location, '/login', page);
    }
  });
};
