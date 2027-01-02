'use strict';
// Refresh now on Service analytics, Accounts and Devices
// (fragments/count-refresh.ejs, static/js/admin-count.js): Run now of
// Refresh analytics through the existing route, so the admin role, the
// CSRF token, the origin check and the task's lock apply, with one request
// a minute (scheduled-tasks.js manualCooldownMs). The status the page
// reads is for admins only.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

module.exports = async (t, { app, fixtures, SRC }) => {
  const tasks = require(path.join(SRC, 'services', 'scheduled-tasks'));
  const ScheduledTask = require(path.join(SRC, 'models', 'scheduled-task'));
  const { SITE_ORIGIN, OTHER_ORIGIN } = fixtures;
  const URL = '/admin/tasks/refresh-analytics/run';
  const clear = async () => {
    tasks.forgetManualRuns();
    await ScheduledTask.updateOne({ _id: 'refresh-analytics' }, { $set: { request: null } });
  };
  const admin = await fixtures.createUser({ admin: true });
  const user = await fixtures.createUser();
  const asAdmin = await fixtures.login(app, admin);
  const asUser = await fixtures.login(app, user);
  const post = (agent) => agent.post(URL).set('Origin', SITE_ORIGIN).send({ mode: 'apply' });

  await t.test('the button: on the three pages for admins, with the script, once figures are stored', async () => {
    await clear();
    await require(path.join(SRC, 'services', 'admin-stats')).countAndSaveAsync();
    for (const page of ['/admin/analytics', '/admin/users', '/admin/user-devices']) {
      const res = await asAdmin.get(page);
      assert.equal(res.status, 200, page);
      assert.match(res.text, /data-count-task="refresh-analytics" data-count-page="[^"]+" data-count-poll>/, page);
      assert.equal(res.text.split('data-count-task=').length - 1, 1, page + ': one button');
      assert.match(res.text, />Refresh now<\/button>/, page);
      assert.match(res.text, /\/static\/js\/admin-count\.js/, page);
    }
  });

  await t.test('admins only: POST and the status it reads; signed out to the sign-in page', async () => {
    await clear();
    assert.equal((await post(asUser)).status, 403);
    assert.equal((await asUser.get('/admin/tasks/status')).status, 403);
    const anon = await request(app).get('/admin/tasks/status');
    assert.equal(anon.status, 302);
    assert.equal(anon.headers.location, '/login');
    assert.equal((await request(app).post(URL).set('Origin', SITE_ORIGIN).send({ mode: 'apply' })).status, 302);
  });

  await t.test('origin and CSRF: each bad request refused, beside a valid one', async () => {
    const asked = async () => {
      const doc = await ScheduledTask.findById('refresh-analytics').lean();
      return Boolean(doc && doc.request);
    };
    await clear();
    // No Origin and no Referer
    assert.equal((await asAdmin.post(URL).send({ mode: 'apply' })).status, 403, 'no origin');
    // Another site
    assert.equal((await asAdmin.post(URL).set('Origin', OTHER_ORIGIN).send({ mode: 'apply' })).status, 403, 'another site');
    // A form post, not JSON
    assert.notEqual((await asAdmin.post(URL).type('form').set('Origin', SITE_ORIGIN).send({ mode: 'apply' })).status, 200, 'a form post');
    // A wrong CSRF token
    assert.equal((await asAdmin.post(URL).set('Origin', SITE_ORIGIN).set('X-CSRF-Token', 'not-the-token').send({ mode: 'apply' })).status, 403, 'wrong token');
    // No CSRF token
    asAdmin.csrf = false;
    try {
      assert.equal((await asAdmin.post(URL).set('Origin', SITE_ORIGIN).send({ mode: 'apply' })).status, 403, 'no token');
    } finally {
      asAdmin.csrf = true;
    }
    assert.equal(await asked(), false, 'none of them asked for a run');
    // The valid request: same origin, JSON, the token
    const ok = await post(asAdmin);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.requested, true);
    assert.equal(await asked(), true);
    await clear();
  });

  await t.test('one run: presses at once ask for one; another within a minute is refused', async () => {
    await clear();
    const [a, b] = await Promise.all([post(asAdmin), post(asAdmin)]);
    const codes = [a.status, b.status].sort();
    assert.deepEqual(codes, [200, 429], JSON.stringify([a.body, b.body]));
    const ok = a.status === 200 ? a : b;
    assert.equal(ok.body.requested, true);
    const again = await post(asAdmin);
    assert.equal(again.status, 429);
    assert.match(again.body.error, /less than a minute ago/);
    const doc = await ScheduledTask.findById('refresh-analytics').lean();
    assert.equal(doc.request.mode, 'apply');
    // After the minute, while the first still waits: no second run
    tasks.forgetManualRuns();
    const waiting = await post(asAdmin);
    assert.equal(waiting.status, 200);
    assert.equal(waiting.body.waiting, true, 'the run asked for earlier is the one');
    const status = await asAdmin.get('/admin/tasks/status');
    const task = status.body.status.tasks.find((x) => x.name === 'refresh-analytics');
    assert.ok(task.request, 'the page sees it waiting');
    await clear();
  });

  await t.test('the script: asks for Run now, then reloads once the run has ended', async () => {
    const vm = require('vm');
    const fs = require('fs');
    const js = fs.readFileSync(path.join(SRC, 'interfaces', 'static', 'js', 'admin-count.js'), 'utf8');
    const node = (attrs = {}) => ({
      attrs, children: [], textContent: '', className: '', disabled: false, listeners: {},
      getAttribute(n) { return this.attrs[n]; },
      hasAttribute(n) { return Object.hasOwn(this.attrs, n); },
      setAttribute(n, v) { this.attrs[n] = v; },
      addEventListener(type, fn) { this.listeners[type] = fn; },
      appendChild(c) { this.children.push(c); this.textContent += c.textContent; return c; },
      querySelector(sel) { return sel === '[data-count-start]' ? button : message; },
    });
    const button = node();
    const message = node();
    const box = node({ 'data-count-task': 'refresh-analytics', 'data-count-page': '/admin/analytics', 'data-count-poll': '' });
    const sent = [];
    const states = [{ request: { mode: 'apply' }, lease: null }, { request: null, lease: {} }, { request: null, lease: null }];
    let reloaded = 0;
    const reply = (body) => Promise.resolve({ ok: true, status: 200, redirected: false, json: () => Promise.resolve(body) });
    const sandbox = {
      window: { location: { reload: () => (reloaded += 1) } },
      setTimeout: (fn) => setImmediate(fn),
      document: {
        querySelector: () => null,
        querySelectorAll: () => [box],
        createTextNode: (text) => ({ textContent: text }),
        createElement: () => ({ textContent: '', href: '' }),
      },
      fetch: (url, options = {}) => {
        sent.push([url, options.method || 'GET']);
        if (url.endsWith('/run')) return reply({ ok: true, requested: true });
        return reply({ status: { tasks: [Object.assign({ name: 'refresh-analytics' }, states.shift())] } });
      },
    };
    vm.runInNewContext(js, sandbox);
    await button.listeners.click();
    for (let i = 0; i < 50 && !reloaded; i++) await new Promise((r) => setImmediate(r));
    assert.equal(sent[0][0], '/admin/tasks/refresh-analytics/run');
    assert.equal(sent.filter((s) => s[0] === '/admin/tasks/status').length, 3);
    assert.equal(reloaded, 1);
  });
};
