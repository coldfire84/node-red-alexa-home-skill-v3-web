'use strict';
// Requests from the site's scripts end: XMLHttpRequest calls have a time
// limit and show a message when no answer comes, fetch calls go through
// siteFetch (site.js) with the same limit, and the pages' $.ajax calls get
// a default limit and an error message of their own.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

module.exports = async (t, { SRC }) => {
  const JS = path.join(SRC, 'interfaces', 'static', 'js');
  const read = (name) => fs.readFileSync(path.join(JS, name), 'utf8');
  const own = fs.readdirSync(JS).filter((f) => f.endsWith('.js') && !f.endsWith('.min.js'));

  await t.test('every XMLHttpRequest has a time limit and handles no answer', () => {
    let found = 0;
    for (const name of own) {
      const js = read(name);
      const opened = (js.match(/new XMLHttpRequest\(\)/g) || []).length;
      if (!opened) continue;
      found += opened;
      assert.equal((js.match(/xhr\.timeout = /g) || []).length, opened, name);
      assert.match(js, /status === 0/, name + ' handles no answer');
    }
    assert.ok(found >= 3, 'the sign-up, reset and account forms');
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
    const el = () => ({ setAttribute() {}, appendChild() {}, addEventListener() {}, style: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false } });
    const ajax = {};
    const window = {
      jQuery: Object.assign(() => ({ on() {}, ready() {} }), { ajaxSetup: (o) => Object.assign(ajax, o), ajaxPrefilter() {} }),
      siteText: { t: (key, values, fallback) => (key === 'client.noAnswer' ? 'No answer (translated)' : fallback) },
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
    const context = { window, document, fetch: fetchImpl, AbortSignal, Object, Promise, setTimeout, clearTimeout, location: { origin: 'https://example.test' }, navigator: {} };
    context.self = window;
    vm.createContext(context);
    try {
      vm.runInContext(read('site.js'), context);
    } catch (e) {
      // The rest of site.js wants a fuller page; the request helpers come first
    }
    return { window, ajax };
  }

  await t.test('siteFetch: a 30 second limit, the caller\'s own signal kept, and a message when no answer comes', async () => {
    let seen;
    const { window, ajax } = loadSite({ fetchImpl: async (url, options) => { seen = options; return { ok: true }; } });
    assert.equal(window.siteRequestTimeoutMs, 30000);
    assert.equal(ajax.timeout, 30000, '$.ajax default');
    await window.siteFetch('/x', { method: 'POST' });
    assert.ok(seen.signal, 'a signal');
    assert.equal(seen.method, 'POST');
    const mine = new AbortController();
    await window.siteFetch('/x', { signal: mine.signal });
    mine.abort();
    assert.equal(seen.signal.aborted, true, "the caller's stop still stops it");

    for (const name of ['TimeoutError', 'TypeError']) {
      const failing = loadSite({ fetchImpl: async () => { const e = new Error('x'); e.name = name; throw e; } });
      await assert.rejects(failing.window.siteFetch('/x'), { message: 'No answer (translated)' }, name);
    }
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
