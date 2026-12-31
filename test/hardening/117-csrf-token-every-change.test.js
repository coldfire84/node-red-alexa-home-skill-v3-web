'use strict';
// Every change from a signed-in session needs the session's CSRF token
// (services/csrf.js requireForChanges), on every route of the app except
// the exemptions, listed here as the code has them. The test walks the
// whole app's router stack: each POST, PUT, PATCH and DELETE route that is
// not exempt refuses a signed-in request with no token, an empty one or a
// wrong one (403 from the check, before the route runs), and lets the
// right one through to the route. A route added later is covered without
// editing this test, and a new exemption fails it until it is listed.
const assert = require('assert/strict');
const path = require('path');

const EXPECTED_EXEMPT = [
  'POST /login',
  'POST /new-user',
  'POST /verify',
  'POST /verify-resend',
  'POST /lost-password',
  'POST /logout',
  'POST /privacy/notice',
  'POST /auth/exchange',
  'POST /api/v1/command2',
  'POST /api/v1/authorization',
  'POST /api/v1/devices',
  'POST /api/ghome/action',
];

module.exports = async (t, { app, fixtures, SRC }) => {
  const { SITE_ORIGIN } = fixtures;
  const csrf = require(path.join(SRC, 'services', 'csrf'));

  // Every route of the app, with its full path, from the router stack
  function walk(stack, prefix, out) {
    for (const layer of stack) {
      if (layer.route) {
        for (const one of [].concat(layer.route.path)) {
          assert.equal(typeof one, 'string', 'a route path the walk can call: ' + prefix + String(one));
          for (const method of Object.keys(layer.route.methods)) {
            if (method === '_all') assert.fail('a route for every method: ' + prefix + one);
            out.push({ method: method.toUpperCase(), path: (prefix + one).replace(/\/+$/, '') || '/' });
          }
        }
      } else if (layer.handle && Array.isArray(layer.handle.stack)) {
        const mount = typeof layer.rawPath === 'string' ? layer.rawPath : '';
        walk(layer.handle.stack, prefix + (mount === '/' ? '' : mount), out);
      }
    }
    return out;
  }
  const all = walk((app.router || app._router).stack, '', []);
  const changes = all.filter((r) => csrf.CHANGES.includes(r.method));
  const isExempt = (r) => csrf.EXEMPT.some((e) => e.method === r.method && e.path === r.path);
  const checked = changes.filter((r) => !isExempt(r));

  await t.test('the exemptions are exactly the routes that cannot carry the token, and each exists', () => {
    assert.deepEqual(csrf.EXEMPT.map((e) => e.method + ' ' + e.path).sort(), [...EXPECTED_EXEMPT].sort());
    for (const e of csrf.EXEMPT) {
      assert.ok(changes.some((r) => r.method === e.method && r.path === e.path), 'no such route: ' + e.method + ' ' + e.path);
      assert.ok(typeof e.why === 'string' && e.why.length > 5, e.path);
    }
  });

  await t.test('the walk finds the changes of the whole app', () => {
    for (const must of ['POST /account/:user_id', 'DELETE /tokens/:user_id', 'DELETE /device/:dev_id', 'POST /admin/user/:id/:state', 'POST /language', 'POST /auth/finish', 'PUT /devices'])
      assert.ok(checked.some((r) => r.method + ' ' + r.path === must), must);
    // 27 in 0.62: fewer means part of the app is no longer walked
    assert.ok(checked.length >= 27, 'found ' + checked.length);
  });

  const member = await fixtures.createUser();
  const agent = await fixtures.login(app, member);
  const token = await fixtures.csrfToken(agent);
  const url = (p) => p.replace(/:[A-Za-z_]+/g, '000000000000000000000000');

  await t.test('each change that is not exempt refuses a missing, empty or wrong token, and lets the right one through', async () => {
    agent.csrf = false;
    try {
      for (const r of checked) {
        const send = (value) => {
          const req = agent[r.method.toLowerCase()](url(r.path)).set('Origin', SITE_ORIGIN).set('Accept', 'application/json');
          if (value !== undefined) req.set('X-CSRF-Token', value);
          return req.send({});
        };
        for (const [label, value] of [['no token', undefined], ['an empty token', ''], ['a wrong token', token.slice(0, -2) + 'xx']]) {
          const res = await send(value);
          assert.equal(res.status, 403, r.method + ' ' + r.path + ' with ' + label);
          assert.equal(res.headers['x-csrf-refused'], '1', r.method + ' ' + r.path + ' with ' + label + ': refused by the token check');
        }
        const ok = await send(token);
        assert.equal(ok.headers['x-csrf-refused'], undefined, r.method + ' ' + r.path + ' with the token');
      }
    } finally {
      agent.csrf = undefined;
    }
  });

  await t.test('in a form, as the _csrf field, the token is taken too; a language prefix changes nothing', async () => {
    agent.csrf = false;
    try {
      const form = await agent.post('/language').set('Origin', SITE_ORIGIN).type('form').send({ lang: 'de', next: '/', _csrf: token });
      assert.equal(form.headers['x-csrf-refused'], undefined);
      const prefixed = await agent.post('/de/language').set('Origin', SITE_ORIGIN).type('form').send({ lang: 'de', next: '/' });
      assert.equal(prefixed.status, 403);
    } finally {
      agent.csrf = undefined;
    }
  });

  await t.test('signed out, a change is not refused by the check: the route answers', async () => {
    const request = require('supertest');
    const res = await request(app).post('/admin/user/000000000000000000000000/false').set('Origin', SITE_ORIGIN);
    assert.equal(res.status, 302);
    assert.equal(res.headers.location, '/login');
    assert.equal(res.headers['x-csrf-refused'], undefined);
  });

  await t.test('signed-in pages carry the token for their scripts and forms', async () => {
    const res = await agent.get('/devices').set('Accept', 'text/html').redirects(2);
    assert.equal(res.status, 200, res.headers.location);
    const page = res.text;
    assert.ok(page.includes('<meta name="csrf-token" content="' + token + '">'));
    assert.ok(page.includes('<input type="hidden" name="_csrf" value="' + token + '">'), 'the language menu');
  });
};
