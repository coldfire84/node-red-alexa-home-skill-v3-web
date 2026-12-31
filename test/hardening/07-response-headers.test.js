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

  await t.test('jQuery is served from this site; the page follows the device\'s light or dark setting, with no dark-mode widget', async () => {
    const page = await request(app).get('/login');
    assert.ok(page.text.includes('/static/vendor/jquery/jquery.min.js'));
    assert.ok(!page.text.includes('ajax.googleapis.com'));
    assert.equal((await request(app).get('/static/vendor/jquery/jquery.min.js')).status, 200);
    // Bootstrap 5.3 colour modes, set in the head before the styles load
    const head = page.text.slice(0, page.text.indexOf('</head>'));
    assert.ok(head.indexOf('prefers-color-scheme: dark') > -1 && head.indexOf('prefers-color-scheme: dark') < head.indexOf('bootstrap.min.css'));
    assert.match(head, /data-bs-theme/);
    assert.match(head, /<meta name="color-scheme" content="light dark">/);
    // Bootstrap 5.3.9, served by the app (no other site on sign-in pages)
    assert.match(page.text, /href="\/static\/vendor\/bootstrap\/css\/bootstrap\.min\.css\?v=[0-9a-f]{12}" rel="stylesheet"/);
    assert.match(page.text, /src="\/static\/vendor\/bootstrap\/js\/bootstrap\.bundle\.min\.js(?:\?v=[0-9a-f]{12})?"/);
    const css = await request(app).get('/static/vendor/bootstrap/css/bootstrap.min.css');
    assert.match(css.text.slice(0, 200), /Bootstrap\s+v5\.3\.9/);
    assert.doesNotMatch(page.text, /darkmode|Darkmode|bootstrap@5\.2/);
    assert.equal((await request(app).get('/static/vendor/darkmode-js/darkmode-js.min.js')).status, 404);
  });
};
