'use strict';
// Requests from the site's scripts are never given up on, so a change the
// server makes late is neither lost nor sent twice: after 30 seconds a
// notice says the answer is slow, the form stays locked, and the answer is
// handled when it comes. Only a failed request (no connection) unlocks the
// form, with a message to check whether the change was made first.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

module.exports = async (t, { SRC }) => {
  const JS = path.join(SRC, 'interfaces', 'static', 'js');
  const read = (name) => fs.readFileSync(path.join(JS, name), 'utf8');
  const own = fs.readdirSync(JS).filter((f) => f.endsWith('.js') && !f.endsWith('.min.js'));

  await t.test('no request is given up on: no time limit, a slow notice, and a failed request handled', () => {
    let found = 0;
    for (const name of own) {
      const js = read(name);
      assert.doesNotMatch(js, /xhr\.timeout|AbortSignal\.timeout|ajaxSetup\(\{ ?timeout/, name);
      const opened = (js.match(/new XMLHttpRequest\(\)/g) || []).length;
      if (!opened) continue;
      found += opened;
      assert.equal((js.match(/window\.siteSlow\(\)/g) || []).length, opened, name + ': a slow notice for each');
      assert.match(js, /status === 0/, name + ' handles a failed request');
    }
    assert.ok(found >= 3, 'the sign-up, reset and account forms');
  });

  await t.test('a slow sign-up answer: the notice, the form still locked, and the late answer shown', async () => {
    // register.js's post(), run with a stand-in request that answers late
    const js = read('register.js');
    const post = js.match(/function post\(url, params, then\) \{[\s\S]*?\n  \}\n/);
    assert.ok(post, 'post() in register.js');
    const xhrs = [];
    const timers = [];
    let slowShown = false;
    let slowDone = false;
    const ctx = {
      window: {
        siteSlow: () => { const id = timers.push(() => { slowShown = true; }); return () => { slowDone = true; timers[id - 1] = null; }; },
      },
      XMLHttpRequest: function () { this.headers = {}; xhrs.push(this); },
      noAnswer: () => 'failed',
      out: [],
    };
    ctx.XMLHttpRequest.prototype.open = function () {};
    ctx.XMLHttpRequest.prototype.setRequestHeader = function () {};
    ctx.XMLHttpRequest.prototype.send = function () {};
    vm.runInNewContext(post[0] + '; post("/new-user", "a=1", function (status, text) { out.push([status, text]); });', ctx);
    const xhr = xhrs[0];
    assert.equal(xhr.timeout, undefined, 'no time limit');
    // 30 seconds pass: the notice, nothing ends
    timers.forEach((fn) => fn && fn());
    assert.equal(slowShown, true);
    assert.equal(ctx.out.length, 0, 'still waiting: the form stays locked');
    // The late answer is handled
    xhr.readyState = 4; xhr.status = 200; xhr.responseText = 'ok';
    xhr.onreadystatechange();
    assert.equal(JSON.stringify(ctx.out), JSON.stringify([[200, 'ok']]));
    assert.equal(slowDone, true, 'the notice goes');
    // A failed request: the message to check first
    ctx.out.length = 0;
    vm.runInNewContext('post("/new-user", "a=1", function (status, text) { out.push([status, text]); });', ctx);
    const failed = xhrs[1];
    failed.readyState = 4; failed.status = 0;
    failed.onreadystatechange();
    assert.equal(JSON.stringify(ctx.out), JSON.stringify([[0, 'failed']]));
  });

  await t.test('every fetch goes through siteFetch', () => {
    for (const name of own) {
      if (name === 'site.js') continue;
      const js = read(name);
      const bare = js.replace(/\(window\.siteFetch \|\| fetch\)\(/g, '');
      assert.doesNotMatch(bare, /(?<![\w.])fetch\(/, name);
    }
  });

  function loadSite({ fetchImpl }) {
    const el = () => ({ attrs: {}, textContent: '', setAttribute(k, v) { this.attrs[k] = v; }, appendChild(c) { if (c && c.className === 'site-slow') this.slow = c; }, addEventListener() {}, style: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false } });
    const ajax = {};
    const timers = [];
    const chain = { ajaxSend() { return chain; }, ajaxComplete() { return chain; }, on() { return chain; }, ready() { return chain; } };
    const window = {
      jQuery: Object.assign(() => chain, { ajaxSetup: (o) => Object.assign(ajax, o), ajaxPrefilter() {} }),
      siteText: { t: (key, values, fallback) => (key === 'client.noAnswer' ? 'Check first (translated)' : key === 'client.slowAnswer' ? 'Slow (translated)' : fallback) },
    };
    const document = {
      createElement: el,
      body: el(),
      querySelector: () => null,
      querySelectorAll: () => [],
      getElementById: () => null,
      addEventListener() {},
      documentElement: el(),
    };
    window.document = document;
    const context = { window, document, fetch: fetchImpl, AbortSignal, Object, Promise, setTimeout: (fn, ms) => timers.push({ fn, ms }), clearTimeout: (id) => { if (timers[id - 1]) timers[id - 1].fn = () => {}; }, location: { origin: 'https://example.test' }, navigator: {} };
    context.self = window;
    vm.createContext(context);
    try {
      vm.runInContext(read('site.js'), context);
    } catch (e) {
      // The rest of site.js wants a fuller page; the request helpers come first
    }
    return { window, ajax, timers, body: document.body };
  }

  await t.test('siteFetch: no time limit, a slow notice after 30 seconds, and a message to check first when it fails', async () => {
    let seen;
    let answer;
    const { window, timers, body } = loadSite({ fetchImpl: (url, options) => { seen = options; return new Promise((resolve) => { answer = resolve; }); } });
    assert.equal(window.siteRequestSlowMs, 30000);
    const pending = window.siteFetch('/x', { method: 'POST' });
    assert.equal(seen.method, 'POST');
    assert.equal(seen.signal, undefined, 'no time limit');
    const slow = timers.find((x) => x.ms === 30000);
    assert.ok(slow, 'a 30 second notice timer');
    slow.fn();
    assert.equal(body.slow.textContent, 'Slow (translated)');
    assert.equal(body.slow.attrs.role, 'status');
    answer({ ok: true, late: true });
    assert.deepEqual(await pending, { ok: true, late: true }, 'the late answer is handled');
    assert.equal(body.slow.textContent, '', 'the notice goes');

    const failing = loadSite({ fetchImpl: async () => { const e = new Error('x'); e.name = 'TypeError'; throw e; } });
    await assert.rejects(failing.window.siteFetch('/x'), { message: 'Check first (translated)' });
    const stopped = loadSite({ fetchImpl: async () => { const e = new Error('stopped'); e.name = 'AbortError'; throw e; } });
    await assert.rejects(stopped.window.siteFetch('/x'), { name: 'AbortError' });
  });

  await t.test('the pages\' $.ajax changes say what went wrong, no answer included', () => {
    const VIEWS = path.join(SRC, 'interfaces', 'views', 'pages');
    for (const name of ['account.ejs', 'users.ejs', 'devices.ejs', 'user-devices.ejs']) {
      const html = fs.readFileSync(path.join(VIEWS, name), 'utf8');
      const calls = html.split('$.ajax({').slice(1);
      assert.ok(calls.length > 0, name);
      for (const call of calls) {
        const body = call.slice(0, 900);
        assert.match(body, /error: function|\.fail\(/, name + ': ' + body.slice(0, 60));
      }
    }
  });
};
