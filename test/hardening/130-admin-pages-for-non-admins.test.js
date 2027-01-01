'use strict';
// A signed-in account without the admin role that opens an admin page (say
// after signing in as another account in one tab and reloading an admin
// page in another) gets the site's own error page: status 403, fixed text
// naming the account it is signed in as, and links to My Devices and Sign
// out. Before, it got a bare "Forbidden", or a 403 with a Location header
// browsers do not follow. No error is hidden in a redirect (OWASP Error
// Handling Cheat Sheet); each refusal is logged (OWASP Authorization Cheat
// Sheet). Not a 404: the admin paths are public in the source. Admin JSON
// and form requests get a JSON or plain-text 403, never a redirect. A
// visitor who is not signed in goes to the sign-in page, as before.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

const PAGES = [
  '/admin',
  '/admin/stats',
  '/admin/analytics',
  '/admin/users',
  '/admin/user-devices',
  '/admin/services',
  '/admin/resend',
  '/admin/tasks',
  '/admin/data-requests',
  '/admin/settings',
];
const BROWSER =
  'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';

module.exports = async (t, { app, fixtures, SRC }) => {
  const user = await fixtures.createUser();
  const agent = await fixtures.login(app, user);
  const page = (url) => agent.get(url).set('Accept', BROWSER);

  await t.test(
    'every admin page: 403, the styled page, no Location header',
    async () => {
      const target = await fixtures.createUser();
      for (const url of PAGES.concat(['/admin/user/' + target._id + '/edit'])) {
        const res = await page(url);
        assert.equal(res.status, 403, url);
        assert.equal(res.headers.location, undefined, url);
        assert.equal(res.headers['cache-control'], 'private, no-store', url);
        assert.match(res.headers['content-type'], /text\/html/, url);
        assert.match(
          res.text,
          /<h1 id="error-heading">For administrators only<\/h1>/,
          url
        );
        assert.ok(
          res.text.includes(
            'This page is only for administrators. You are signed in as ' +
              user.username +
              '.'
          ),
          url
        );
        assert.match(res.text, /href="\/devices"/, url + ': My Devices');
        assert.match(
          res.text,
          /<form class="sign-out-form error-sign-out" method="post" action="\/logout">/,
          url + ': Sign out'
        );
        assert.doesNotMatch(res.text, /Forbidden/, url);
      }
    }
  );

  await t.test(
    'a refusal is logged with the route as the code names it, not the path asked for',
    async () => {
      const logger = require(path.join(SRC, 'loaders', 'logger'));
      const target = await fixtures.createUser();
      const metas = [];
      const real = logger.log;
      logger.log = function (level, message, meta) {
        if (/Admin request refused/.test(message)) metas.push(meta);
        return real.apply(this, arguments);
      };
      try {
        await page('/admin/user/' + target._id + '/edit?note=private');
      } finally {
        logger.log = real;
      }
      assert.equal(metas.length, 1);
      assert.equal(metas[0].route, '/admin/user/:id/edit');
      assert.equal(metas[0].path, undefined);
      assert.ok(!JSON.stringify(metas[0]).includes(String(target._id)));
    }
  );

  await t.test("the page is in the account's language", async () => {
    const german = await fixtures.createUser();
    await fixtures.Account.updateOne(
      { _id: german._id },
      { $set: { language: 'de' } }
    );
    const res = await (
      await fixtures.login(app, german)
    )
      .get('/admin/users')
      .set('Accept', BROWSER);
    assert.equal(res.status, 403);
    assert.ok(
      res.text.includes(
        'Diese Seite ist nur für Administratoren. Sie sind als ' +
          german.username +
          ' angemeldet.'
      )
    );
  });

  await t.test(
    'admin JSON and form requests: a 403 without a redirect',
    async () => {
      const json = await agent.get('/admin/resend/status').set('Accept', '*/*');
      assert.equal(json.status, 403);
      assert.equal(json.headers.location, undefined);
      assert.deepEqual(json.body, {
        error: 'Only administrators can do this.',
      });
      const tasks = await agent.get('/admin/tasks/status').set('Accept', '*/*');
      assert.equal(tasks.status, 403);
      assert.equal(tasks.body.error, 'Only administrators can do this.');
      const posted = await agent
        .post('/admin/resend/dry-run')
        .set('Origin', fixtures.SITE_ORIGIN)
        .set('Content-Type', 'application/json')
        .send({ kind: 'all' });
      assert.equal(posted.status, 403);
      assert.equal(posted.body.error, 'Only administrators can do this.');
      for (const [method, url] of [
        ['post', '/admin/user/' + user._id + '/false'],
        ['put', '/admin/services'],
        ['delete', '/admin/service/000000000000000000000000'],
      ]) {
        const res = await agent[method](url)
          .set('Origin', fixtures.SITE_ORIGIN)
          .type('form')
          .send({});
        assert.equal(res.status, 403, method + ' ' + url);
        assert.equal(res.headers.location, undefined, method + ' ' + url);
        assert.equal(
          res.text,
          'Only administrators can do this.',
          method + ' ' + url
        );
      }
    }
  );

  await t.test('a visitor not signed in goes to the sign-in page', async () => {
    for (const url of [
      '/admin/users',
      '/admin/tasks',
      '/admin/data-requests',
    ]) {
      const res = await request(app).get(url).set('Accept', BROWSER);
      assert.equal(res.status, 302, url);
      assert.match(res.headers.location, /\/login$/, url);
    }
  });

  await t.test('an admin still gets the pages', async () => {
    const admin = await fixtures.createUser({ admin: true });
    const adminAgent = await fixtures.login(app, admin);
    for (const url of [
      '/admin/users',
      '/admin/tasks',
      '/admin/data-requests',
      '/admin/resend',
    ]) {
      const res = await adminAgent.get(url).set('Accept', BROWSER);
      assert.equal(res.status, 200, url);
    }
  });
};
