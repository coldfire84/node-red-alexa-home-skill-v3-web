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
    closest(sel) { return this.matches(sel) ? this : this.parentNode && this.parentNode.closest ? this.parentNode.closest(sel) : null; }
    matches(sel) { return sel === 'button[data-busy-label]' && this.tagName === 'button' && this.hasAttribute('data-busy-label'); }
    querySelector() { return null; }
  }
  const form = new Node('form');
  const actions = form.appendChild(new Node('div'));
  const button = actions.appendChild(new Node('button'));
  button.form = form;
  button.type = 'submit';
  form.valid = true;
  form.checkValidity = () => form.valid;
  const field = form.appendChild(new Node('input'));
  field.form = form;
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
    addEventListener: (type, fn, capture) => { (docListeners[type] = docListeners[type] || []).push({ fn, capture: Boolean(capture) }); },
  };
  const window = { addEventListener: (type, fn) => { winListeners[type] = fn; } };
  const context = {
    window, document,
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: (id) => { if (timers[id - 1]) timers[id - 1].fn = null; },
  };
  const dispatch = (type, e) => {
    for (const l of (docListeners[type] || []).filter((l) => l.capture)) l.fn(e);
    if (e.atTarget) e.atTarget(e);
    if (e.stopped) return;
    for (const l of (docListeners[type] || []).filter((l) => !l.capture)) l.fn(e);
  };
  const event = (target, extra = {}) => Object.assign({ target, defaultPrevented: false, stopped: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; } }, extra);
  return {
    context, button, form, actions, timers, field,
    // A submit event as the browser sends it, after its own checks.
    // prevented: a page script on the form stops it; held: it arrives
    // stopped already (a listener outside the page ran first)
    // late: a listener after this script's stops it
    // stopped: a listener on the form stops it going further
    submit(prevented = false, { held = false, page, late = false, stopped = false } = {}) {
      const e = event(form, {
        submitter: button,
        defaultPrevented: held,
        atTarget: (ev) => { if (page) page(ev); if (prevented) ev.preventDefault(); if (stopped) ev.stopPropagation(); },
      });
      dispatch('submit', e);
      if (late) e.preventDefault();
      return e.defaultPrevented;
    },
    // A click on the button (or Enter in a field); unless the click is
    // stopped, the browser checks the form and sends the submit event in
    // the same task (then: what happens to that submit)
    click({ then = 'submit', prevented = false } = {}) {
      const e = event(button, { defaultPrevented: prevented });
      dispatch('click', e);
      const result = { clickStopped: e.defaultPrevented };
      if (!e.defaultPrevented && form.valid && then !== 'none') result.submitStopped = then === 'submit' ? this.submit() : then();
      return result;
    },
    // The end of the task: timers set for 0 ms run
    endTask() { timers.splice(0).forEach((t) => t.fn && t.fn()); },
    input: () => dispatch('input', event(field)),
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
    page.endTask();
    assert.equal(page.button.textContent, 'Signing in…', 'the end-of-task check keeps a submit that went ahead');
    assert.equal(page.timers.length, 0, 'no timer is left');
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
    page.endTask();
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

  await t.test('no timer ends a wait: only end-of-task checks after a click and a submit', () => {
    assert.doesNotMatch(script, /setInterval/);
    const timers = script.match(/setTimeout\([\s\S]*?\}, (\d+)\)/g) || [];
    assert.equal(timers.length, 3);
    for (const timer of timers) assert.match(timer, /\}, 0\)$/);
  });

  await t.test('a click shows the busy label at once, before the submit event, and the form is sent once', () => {
    const page = load();
    let busyAtSubmit = null;
    const r = page.click({ then: () => page.submit(false, { page: () => { busyAtSubmit = page.button.textContent; } }) });
    assert.equal(r.clickStopped, false);
    assert.equal(r.submitStopped, false, 'the submit goes ahead');
    assert.equal(busyAtSubmit, 'Signing in…', 'busy before the submit event');
    assert.equal(page.region.textContent, 'Signing in…');
    page.endTask();
    assert.equal(page.button.textContent, 'Signing in…', 'still busy once the task ends');
    const again = page.click();
    assert.equal(again.clickStopped, true, 'a second click is stopped');
    assert.equal(page.submit(), true, 'and so is a second submit');
  });

  await t.test('Enter or a click on a form that fails its own checks shows nothing', () => {
    const page = load();
    page.form.valid = false;
    page.click();
    assert.equal(page.button.textContent, 'Sign in');
    assert.equal(page.timers.length, 0);
  });

  await t.test('a click stopped before it reaches the button shows nothing', () => {
    const page = load();
    page.click({ prevented: true });
    assert.equal(page.button.textContent, 'Sign in');
  });

  await t.test('a click with no submit event in the same task: the button as it was', () => {
    const page = load();
    page.click({ then: 'none' });
    assert.equal(page.button.textContent, 'Signing in…');
    page.endTask();
    assert.equal(page.button.textContent, 'Sign in');
    assert.equal(page.button.getAttribute('aria-disabled'), null);
    assert.equal(page.region.textContent, '');
  });

  await t.test('a page script that finds a problem and sends nothing: the button as it was', () => {
    const page = load();
    page.click({ then: () => page.submit(true) });
    assert.equal(page.button.textContent, 'Sign in');
    page.endTask();
    assert.equal(page.button.textContent, 'Sign in');
  });

  await t.test('a page script that sends the form after a click: start takes the busy state over once', () => {
    const page = load();
    const busy = page.context.window.siteBusy;
    const answers = [];
    page.click({ then: () => page.submit(true, { page: () => { answers.push(busy.start(page.button)); answers.push(busy.start(page.button)); } }) });
    assert.deepEqual(answers, [true, false], 'one send, then no second');
    page.endTask();
    assert.equal(page.button.textContent, 'Signing in…');
    assert.equal(page.click().clickStopped, true);
    busy.stop(page.button);
    assert.equal(page.button.textContent, 'Sign in');
  });

  await t.test('a submit stopped outside the page (a password manager, say): the button is released, and busy again when sent', () => {
    const page = load();
    const r = page.click({ then: () => page.submit(false, { held: true }) });
    assert.equal(r.submitStopped, true);
    assert.equal(page.button.textContent, 'Sign in', 'released: clicks and Enter work again');
    assert.equal(page.button.getAttribute('aria-disabled'), null);
    page.endTask();
    // The listener sends the form later: a new submit event
    assert.equal(page.submit(), false, 'sent');
    assert.equal(page.button.textContent, 'Signing in…');
    assert.equal(page.submit(), true, 'once');
    page.pageshow(true);
    assert.equal(page.button.textContent, 'Sign in');
  });

  await t.test('a submit stopped by a listener after this script: released at the end of the task', () => {
    const page = load();
    page.click({ then: () => page.submit(false, { late: true }) });
    assert.equal(page.button.textContent, 'Signing in…');
    page.endTask();
    assert.equal(page.button.textContent, 'Sign in');
    assert.equal(page.click({ then: () => page.submit() }).submitStopped, false, 'it can be sent again');
    page.endTask();
    assert.equal(page.button.textContent, 'Signing in…', 'a submit that goes ahead stays busy');
  });

  await t.test('a listener that stops the submit and its propagation: released at the end of the task', () => {
    const page = load();
    page.click({ then: () => page.submit(true, { stopped: true }) });
    assert.equal(page.button.textContent, 'Signing in…', 'this script never saw the submit after the listener');
    page.endTask();
    assert.equal(page.button.textContent, 'Sign in');
    assert.equal(page.button.getAttribute('aria-disabled'), null);
    assert.equal(page.click({ then: () => page.submit() }).submitStopped, false, 'it can be sent again');
  });

  await t.test('stopped propagation only (the browser still sends it): stays busy', () => {
    const page = load();
    page.click({ then: () => page.submit(false, { stopped: true }) });
    page.endTask();
    assert.equal(page.button.textContent, 'Signing in…');
  });

  await t.test('a page script that takes the form over keeps it busy until its own stop', () => {
    const page = load();
    const busy = page.context.window.siteBusy;
    // Without a click (Enter handled by the page): the page starts, then stops the event late
    page.submit(false, { page: () => busy.start(page.button), late: true });
    page.endTask();
    assert.equal(page.button.textContent, 'Signing in…', 'the page owns the wait');
    busy.stop(page.button);
    assert.equal(page.button.textContent, 'Sign in');
  });

  await t.test('busy from a click, back from the back-forward cache: the button as it was', () => {
    const page = load();
    page.click();
    page.endTask();
    page.pageshow(true);
    assert.equal(page.button.textContent, 'Sign in');
    assert.equal(page.click().clickStopped, false);
  });

  await t.test('the scripts that send their own forms use it, and never send twice', () => {
    for (const name of ['register.js', 'lost-password.js', 'account-forms.js']) {
      const js = fs.readFileSync(path.join(SRC, 'interfaces', 'static', 'js', name), 'utf8');
      assert.match(js, /if \(busy && !busy\.start\(button\)\) return;/, name);
      assert.match(js, /if \(busy\) busy\.stop\(button\);/, name);
      // Disabled only when it is not shown busy (no busy label, or no
      // busy-button.js): a busy button keeps its focus
      assert.match(js, /button\.disabled = !\(busy && busy\.isBusy\(button\)\);/, name);
      assert.doesNotMatch(js, /button\.disabled = !busy;/, name);
    }
  });

  await t.test('the spinner stands still with reduced motion', () => {
    const css = fs.readFileSync(path.join(SRC, 'interfaces', 'static', 'css', 'site.css'), 'utf8');
    assert.match(css, /\.busy-spinner\{[^}]*animation:busy-spin/);
    assert.match(css, /@media \(prefers-reduced-motion:reduce\)\{[^@]*\.busy-spinner\{animation:none\}/);
  });

  const LABELS = {
    '/login': 'Signing in…',
    // Email-first sign-up sends a link; its finish page says "Creating your
    // account…" (63-email-first-sign-up)
    '/new-user': 'Sending the link…',
    '/lost-password': 'Sending the link…',
    '/change-password/abc': 'Saving your password…',
  };

  await t.test('the sign-in, sign-up and password forms have a busy label and load the script', async () => {
    for (const [page, label] of Object.entries(LABELS)) {
      const res = await request(app).get(page);
      assert.equal(res.status, 200, page);
      assert.ok(res.text.includes('data-busy-label="' + label + '"'), page);
      assert.match(res.text, /<script src="\/static\/js\/busy-button\.js\?v=[0-9a-f]{12}"><\/script>/, page);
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
