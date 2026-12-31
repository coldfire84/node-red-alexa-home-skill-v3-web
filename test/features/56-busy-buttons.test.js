'use strict';
// The busy button (static/js/busy-button.js): once a sign-in or account
// form passes its own checks and is sent, its button shows a short label
// in the page's language and a small spinner, a second click does not send
// the form again, and a status region that is on the page from the start
// says the label to screen readers. The button stays focusable
// (aria-disabled, not disabled). It gets its own label back when the page
// comes back from the back-forward cache or when the page script ends the
// wait, never on a timer, so a slow answer is not sent twice.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const request = require('supertest');

// A small stand-in for the page: just what the script uses
function fakePage() {
  class Node {
    constructor(tag) {
      this.tagName = tag;
      this.childNodes = [];
      this.parentNode = null;
      this.attrs = {};
      this.listeners = {};
      this._text = '';
      const classes = new Set();
      this.classList = {
        add: (c) => classes.add(c),
        remove: (c) => classes.delete(c),
        contains: (c) => classes.has(c),
      };
      Object.defineProperty(this, 'className', { set: (v) => v.split(' ').forEach((c) => classes.add(c)), get: () => [...classes].join(' ') });
    }
    get firstChild() { return this.childNodes[0] || null; }
    get nextSibling() { const s = this.parentNode.childNodes; return s[s.indexOf(this) + 1] || null; }
    appendChild(n) {
      if (n.tagName === '#fragment') { n.childNodes.slice().forEach((c) => this.appendChild(c)); n.childNodes = []; return n; }
      if (n.parentNode) n.parentNode.removeChild(n);
      n.parentNode = this; this.childNodes.push(n); return n;
    }
    removeChild(n) { this.childNodes.splice(this.childNodes.indexOf(n), 1); n.parentNode = null; return n; }
    insertBefore(n, ref) {
      if (!ref) return this.appendChild(n);
      n.parentNode = this; this.childNodes.splice(this.childNodes.indexOf(ref), 0, n); return n;
    }
    set textContent(v) { this.childNodes = []; this._text = v; }
    get textContent() { return this._text + this.childNodes.map((c) => c.textContent).join(''); }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
    hasAttribute(k) { return k in this.attrs; }
    removeAttribute(k) { delete this.attrs[k]; }
    matches(sel) { return sel === 'button[data-busy-label]' && this.tagName === 'button' && this.hasAttribute('data-busy-label'); }
    querySelector() { return null; }
  }
  const form = new Node('form');
  const actions = form.appendChild(new Node('div'));
  const button = actions.appendChild(new Node('button'));
  button.form = form;
  button.setAttribute('data-busy-label', 'Signing in…');
  const label = new Node('#text');
  label.textContent = 'Sign in';
  button.appendChild(label);
  form.querySelector = () => button;
  const docListeners = {};
  const winListeners = {};
  const timers = [];
  const document = {
    querySelectorAll: () => [button],
    createElement: (tag) => new Node(tag),
    createDocumentFragment: () => new Node('#fragment'),
    addEventListener: (type, fn) => { docListeners[type] = fn; },
  };
  const window = { addEventListener: (type, fn) => { winListeners[type] = fn; } };
  const context = {
    window, document,
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: (id) => { if (timers[id - 1]) timers[id - 1].fn = null; },
  };
  return {
    context, button, form, actions, timers,
    // A submit event as the browser sends it, after its own checks
    submit(prevented = false) {
      const e = { target: form, submitter: button, defaultPrevented: prevented, preventDefault() { this.defaultPrevented = true; } };
      docListeners.submit(e);
      return e.defaultPrevented;
    },
    pageshow: (persisted) => winListeners.pageshow({ persisted }),
  };
}

module.exports = async (t, { app, SRC, fixtures }) => {
  const script = fs.readFileSync(path.join(SRC, 'interfaces', 'static', 'js', 'busy-button.js'), 'utf8');
  const load = () => {
    const page = fakePage();
    vm.runInNewContext(script, page.context);
    page.region = page.button.nextSibling;
    return page;
  };

  await t.test('the status region is on the page before the form is sent', () => {
    const page = load();
    assert.equal(page.region.getAttribute('role'), 'status');
    assert.match(page.region.className, /visually-hidden/);
    assert.equal(page.region.textContent, '');
  });

  await t.test('sent once: the busy label, a hidden spinner, aria-disabled; a second click is stopped', () => {
    const page = load();
    assert.equal(page.submit(), false, 'the first submit goes ahead');
    const b = page.button;
    assert.equal(b.textContent, 'Signing in…');
    assert.equal(b.childNodes[0].getAttribute('aria-hidden'), 'true');
    assert.match(b.childNodes[0].className, /busy-spinner/);
    assert.equal(b.getAttribute('aria-disabled'), 'true');
    assert.equal(b.disabled, undefined, 'not disabled, so it keeps the focus');
    assert.equal(page.region.textContent, 'Signing in…');
    assert.equal(page.submit(), true, 'the second submit is stopped');
  });

  await t.test('no timer: clicks over more than 10 seconds send once; back from the back-forward cache, the button as it was', () => {
    const page = load();
    assert.equal(page.submit(), false, 'the first submit goes ahead');
    assert.equal(page.timers.length, 0, 'no timer is set');
    // However long the answer takes, later clicks and Enter send nothing
    assert.equal(page.submit(), true, 'a click after 5 seconds');
    assert.equal(page.submit(), true, 'a click after 11 seconds');
    assert.equal(page.button.textContent, 'Signing in…');
    page.pageshow(false);
    assert.equal(page.button.textContent, 'Signing in…', 'an ordinary load changes nothing');
    page.pageshow(true);
    assert.equal(page.button.textContent, 'Sign in');
    assert.equal(page.button.getAttribute('aria-disabled'), null);
    assert.equal(page.region.textContent, '');
    assert.equal(page.submit(), false, 'it can be sent again');
    assert.equal(page.timers.length, 0);
  });

  await t.test('a form its page script sends: start and stop, and start answers false while busy', () => {
    const page = load();
    assert.equal(page.submit(true), true, 'a stopped submit is left to the page script');
    assert.equal(page.button.textContent, 'Sign in');
    const busy = page.context.window.siteBusy;
    assert.equal(busy.start(page.button), true);
    assert.equal(busy.isBusy(page.button), true);
    assert.equal(busy.start(page.button), false);
    assert.equal(page.timers.length, 0, 'no timer: the answer ends the wait');
    busy.stop(page.button);
    assert.equal(page.button.textContent, 'Sign in');
    assert.equal(busy.isBusy(page.button), false);
  });

  await t.test('the script sets no timer', () => {
    assert.doesNotMatch(script, /setTimeout|setInterval/);
  });

  await t.test('the scripts that send their own forms use it, and never send twice', () => {
    for (const name of ['register.js', 'lost-password.js', 'account-forms.js']) {
      const js = fs.readFileSync(path.join(SRC, 'interfaces', 'static', 'js', name), 'utf8');
      assert.match(js, /if \(busy && !busy\.start\(button\)\) return;/, name);
      assert.match(js, /if \(busy\) busy\.stop\(button\);/, name);
    }
  });

  await t.test('the spinner stands still with reduced motion', () => {
    const css = fs.readFileSync(path.join(SRC, 'interfaces', 'static', 'css', 'site.css'), 'utf8');
    assert.match(css, /\.busy-spinner\{[^}]*animation:busy-spin/);
    assert.match(css, /@media \(prefers-reduced-motion:reduce\)\{[^@]*\.busy-spinner\{animation:none\}/);
  });

  const LABELS = {
    '/login': 'Signing in…',
    '/new-user': 'Creating your account…',
    '/lost-password': 'Sending the link…',
    '/change-password/abc': 'Saving your password…',
  };

  await t.test('the sign-in, sign-up and password forms have a busy label and load the script', async () => {
    for (const [page, label] of Object.entries(LABELS)) {
      const res = await request(app).get(page);
      assert.equal(res.status, 200, page);
      assert.ok(res.text.includes('data-busy-label="' + label + '"'), page);
      assert.match(res.text, /<script src="\/static\/js\/busy-button\.js"><\/script>/, page);
    }
    const session = await fixtures.login(app, await fixtures.createUser());
    const signedIn = await session.get('/change-password');
    assert.ok(signedIn.text.includes('data-busy-label="Saving your password…"'));
    const js = await request(app).get('/static/js/busy-button.js');
    assert.equal(js.status, 200);
  });

  await t.test('the busy labels in every language', () => {
    const i18n = require(path.join(SRC, 'services', 'i18n'));
    const keys = ['login.busy', 'register.busy', 'changePassword.busy', 'lostPassword.busy'];
    const en = require(path.join(SRC, 'locales', 'en.json'));
    for (const { code } of i18n.LANGUAGES) {
      if (code.startsWith('en')) continue;
      const file = i18n.BASE_FILES.includes(code) ? code : code.split('-')[0];
      const own = require(path.join(SRC, 'locales', file + '.json'));
      for (const key of keys) {
        const [g, k] = key.split('.');
        assert.ok(own[g] && own[g][k], code + ' ' + key);
        assert.notEqual(own[g][k], en[g][k], code + ' ' + key);
        assert.match(own[g][k], /…$/, code + ' ' + key);
      }
    }
  });
};
