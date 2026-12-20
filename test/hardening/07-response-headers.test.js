'use strict';
// Response headers and third-party scripts
const assert = require('assert/strict');
const request = require('supertest');

module.exports = async (t, { app }) => {
  await t.test('framework is not advertised', async () => {
    const res = await request(app).get('/');
    assert.equal(res.headers['x-powered-by'], undefined);
  });

  await t.test('content security policy is reported', async () => {
    const res = await request(app).get('/');
    const csp = res.headers['content-security-policy-report-only'];
    assert.ok(csp);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.match(csp, /object-src 'none'/);
  });

  await t.test('referrer is limited to the origin across sites', async () => {
    const res = await request(app).get('/change-password/some-token');
    assert.equal(res.headers['referrer-policy'], 'strict-origin-when-cross-origin');
  });

  await t.test('jQuery and the dark-mode widget are served from this site', async () => {
    const page = await request(app).get('/login');
    assert.ok(page.text.includes('/static/vendor/jquery/jquery.min.js'));
    assert.ok(page.text.includes('/static/vendor/darkmode-js/darkmode-js.min.js'));
    assert.ok(!page.text.includes('ajax.googleapis.com'));
    assert.equal((await request(app).get('/static/vendor/jquery/jquery.min.js')).status, 200);
    assert.equal((await request(app).get('/static/vendor/darkmode-js/darkmode-js.min.js')).status, 200);
  });
};
