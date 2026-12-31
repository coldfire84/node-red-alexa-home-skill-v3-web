'use strict';
// Every change on the Admin pages needs the session's CSRF token: each
// POST, PUT, PATCH and DELETE route of the Admin routers, found by walking
// the routers, refuses a signed-in admin's request with no token or a
// wrong one (403, before the route runs), and lets the right one through
// to the route. A new Admin route is covered without editing this test.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { app, fixtures, SRC }) => {
  const { SITE_ORIGIN } = fixtures;
  const csrf = require(path.join(SRC, 'services', 'csrf'));
  const ROUTERS = ['admin-tasks', 'admin-data-requests', 'admin'];
  const routes = [];
  for (const name of ROUTERS) {
    const router = require(path.join(SRC, 'routes', name));
    for (const layer of router.stack) {
      if (!layer.route) continue;
      for (const one of [].concat(layer.route.path)) {
        assert.equal(typeof one, 'string', name + ': a route path the walk can call');
        for (const method of Object.keys(layer.route.methods)) {
          if (!csrf.CHANGES.includes(method.toUpperCase())) continue;
          routes.push({ method, url: '/admin' + one.replace(/:[A-Za-z]+/g, '000000000000000000000000') });
        }
      }
    }
  }
  const admin = await fixtures.createUser({ admin: true });
  const agent = await fixtures.login(app, admin);
  const token = await fixtures.csrfToken(agent);
  // The right token is tried as an ordinary account, which every Admin
  // route refuses after the check, so the walk changes nothing
  const member = await fixtures.createUser();
  const plain = await fixtures.login(app, member);
  const plainToken = await fixtures.csrfToken(plain);

  await t.test('the walk finds the Admin changes', () => {
    // 18 in 0.62: fewer means a router is no longer walked
    assert.ok(routes.length >= 18, 'found ' + routes.length);
    for (const m of ['post', 'put', 'delete']) assert.ok(routes.some((r) => r.method === m), m);
  });

  await t.test('each one refuses a missing or wrong token, and lets the right one through to the route', async () => {
    agent.csrf = false;
    try {
      for (const { method, url } of routes) {
        const send = (value) => {
          const req = agent[method](url).set('Origin', SITE_ORIGIN).set('Accept', 'application/json');
          if (value !== undefined) req.set('X-CSRF-Token', value);
          return req.send({});
        };
        for (const [label, value] of [['no token', undefined], ['a wrong token', token.slice(0, -2) + 'xx'], ['an empty token', '']]) {
          const res = await send(value);
          assert.equal(res.status, 403, method + ' ' + url + ' with ' + label);
          assert.equal(res.headers['x-csrf-refused'], '1', method + ' ' + url + ' with ' + label + ': refused by the token check');
        }
        plain.csrf = false;
        const ok = await plain[method](url).set('Origin', SITE_ORIGIN).set('Accept', 'application/json').set('X-CSRF-Token', plainToken).send({});
        assert.equal(ok.headers['x-csrf-refused'], undefined, method + ' ' + url + ' with the token');
        assert.notEqual(ok.status, 200, method + ' ' + url + ': refused to an ordinary account');
      }
    } finally {
      agent.csrf = undefined;
    }
  });

  await t.test('signed out, a change is sent to sign in, and reads need no token', async () => {
    const request = require('supertest');
    const res = await request(app).post('/admin/user/000000000000000000000000/false').set('Origin', SITE_ORIGIN);
    assert.equal(res.status, 302);
    assert.equal(res.headers.location, '/login');
    assert.equal((await agent.get('/admin/users')).status, 200);
  });

  await t.test('the pages carry the token for their scripts and forms', async () => {
    const page = (await agent.get('/admin/users')).text;
    assert.ok(page.includes('<meta name="csrf-token" content="' + token + '">'));
    assert.ok(page.includes('<input type="hidden" name="_csrf" value="' + token + '">'));
  });
};
