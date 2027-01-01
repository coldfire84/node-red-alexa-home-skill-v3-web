#!/usr/bin/env node
// Accessibility check: axe-core (WCAG 2.0, 2.1 and 2.2, levels A and AA) on
// every page and state of a running local copy of the site, in headless
// Chromium. Not part of npm test and not run in CI.
//
// Start a local stack with synthetic data first, then:
//   A11Y_BASE=http://localhost:3000 npm run a11y
//
// Settings (environment):
//   A11Y_BASE        the site to check (default http://localhost:3000)
//   A11Y_USER        an ordinary test account, signed in for My devices and
//                    My account (default samk)
//   A11Y_ADMIN       a superuser test account for the admin pages (default opsadmin)
//   A11Y_PASSWORD    the password of both (synthetic accounts only)
//   A11Y_FINISH_PATH the path of a sign-up link (/new-user/finish/...), for
//                    the finish page's states (skipped when not set)
//   A11Y_LANGS       languages (default en,de,ja)
//   A11Y_THEMES      themes (default light,dark)
//   A11Y_WIDTHS      viewport widths (default 1440,390)
//   A11Y_ONLY        a regular expression: check only the states it matches
//   A11Y_OUT         folder for report.json and report.md (default ./a11y-report)
//   A11Y_ERROR_HEADER  a request header that makes the test stack answer 500,
//                    to check the error page (skipped when not set)
//   CHROME           the Chromium or Chrome binary (default: Playwright's
//                    Chromium in ~/.cache/ms-playwright, then chromium on PATH)
//
// A state can also press keys (keys: focus a selector, press a key, or
// type text, as the keyboard would) before its run, and check what the
// page does (expect: returns '' when it is right, else the problem, which
// fails the check).
//
// The script talks to Chromium over the DevTools protocol, so it needs no
// browser driver; axe-core is loaded from node_modules.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const BASE = (process.env.A11Y_BASE || 'http://localhost:3000').replace(
  /\/$/,
  ''
);
const USER = process.env.A11Y_USER || 'samk';
const ADMIN = process.env.A11Y_ADMIN || 'opsadmin';
const PASSWORD = process.env.A11Y_PASSWORD || 'Correct-Horse-42';
const FINISH_PATH = process.env.A11Y_FINISH_PATH || '';
const LANGS = (process.env.A11Y_LANGS || 'en,de,ja').split(',');
const THEMES = (process.env.A11Y_THEMES || 'light,dark').split(',');
const WIDTHS = (process.env.A11Y_WIDTHS || '1440,390').split(',').map(Number);
const ONLY = process.env.A11Y_ONLY ? new RegExp(process.env.A11Y_ONLY) : null;
const OUT = path.resolve(process.env.A11Y_OUT || 'a11y-report');
const ERROR_HEADER = process.env.A11Y_ERROR_HEADER || '';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const PARALLEL = Number(process.env.A11Y_PARALLEL || 4);
const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const BT = String.fromCharCode(96);

const ALEXA =
  '/auth/start?client_id=1&response_type=code&scope=access_devices&state=a11y&redirect_uri=' +
  encodeURIComponent('https://pitangui.amazon.com/api/skill/link/M2A11Y');
const GOOGLE =
  '/auth/start?client_id=2&response_type=code&scope=access_devices&state=a11y&redirect_uri=' +
  encodeURIComponent(
    'https://oauth-redirect.googleusercontent.com/r/a11y-project'
  );

// What to run in the page before the check, to reach a state
const openModal = (button) =>
  'document.querySelector(' +
  JSON.stringify(button) +
  ').click(); await wait(900);';
// The country field (fragments/country-field.ejs): a native select whose
// flag is decoration. These snippets run in the page, in every language:
// a country's name is read from the select, not written here.
//   COUNTRY_NAME(code)   the option's text, for the keyboard steps to type
//   HOLD_SUBMIT          sends the form, keeping what it would send
//                        (window.__sent) without sending it
//   COUNTRY_AGREES(want) returns the problem when the select, the flag and
//                        what the form sends do not all agree on the code
//                        that the expression want gives ('' for none)
const COUNTRY_NAME = (code) =>
  "[...document.getElementById('country').options].find((o) => o.value === " +
  JSON.stringify(code) +
  ').text';
const HOLD_SUBMIT =
  "window.__sent = null; XMLHttpRequest.prototype.send = function (body) { window.__sent = String(body || ''); }; const s = document.getElementById('submit'); s.disabled = false; s.click(); await wait(300);";
// A plain form's answer, drawn in the page: the check stays on one page,
// where a real send would navigate away
const DRAW_ANSWER =
  "const form = document.getElementById('submit').form; const r = await fetch(form.action, { method: 'POST', body: new URLSearchParams(new FormData(form)) }); const html = await r.text(); document.open(); document.write(html); document.close(); await wait(1000);";
// What a plain form would send, without sending it
const FORM_VALUES =
  "window.__sent = new URLSearchParams(new FormData(document.getElementById('country').form)).toString(); await wait(100);";
const COUNTRY_AGREES = (want) =>
  "{ const f = document.getElementById('country'); const flag = document.querySelector('.country-field .country-flag'); const want = " +
  want +
  "; if (f.tagName !== 'SELECT') return 'the country field is not a select'; if (f.value !== want) return 'the select is on ' + JSON.stringify(f.value) + ', not ' + JSON.stringify(want); if (!flag || flag.getAttribute('aria-hidden') !== 'true' || flag.tabIndex >= 0) return 'the flag is not hidden decoration'; if (want && !flag.classList.contains(want.toLowerCase())) return 'the flag shows ' + flag.className; if (window.__sent !== undefined && window.__sent !== null) { const sent = new URLSearchParams(window.__sent).get('country'); if (sent !== want) return 'the form sends ' + JSON.stringify(sent) + ', the field shows ' + want; } }";
const STATES = [
  { name: 'landing', url: '/' },
  { name: 'about', url: '/about' },
  { name: 'credits', url: '/credits' },
  { name: 'privacy', url: '/privacy' },
  { name: 'terms', url: '/tos' },
  { name: 'help-home', url: '/help' },
  { name: 'help-section', url: '/help/start' },
  { name: 'help-article', url: '/help/start/first-flow' },
  { name: 'help-article-recipe', url: '/help/recipes/lights' },
  { name: 'help-search', url: '/help/search?q=lamp' },
  {
    name: 'help-search-suggestions',
    url: '/help',
    run: "const q = document.querySelector('input[type=search]'); q.focus(); q.value = 'lamp'; q.dispatchEvent(new Event('input', { bubbles: true })); await wait(900);",
  },
  { name: 'sign-in', url: '/login' },
  // The button while the form is sent (busy-button.js)
  {
    name: 'sign-in-busy',
    url: '/login',
    run: "window.siteBusy.start(document.querySelector('[data-busy-label]')); await wait(300);",
  },
  // Sign-up (routes/signup.js): the email address, its problem, the
  // "Check your email" page (it sends an email: a local stack only) and an
  // unknown link
  { name: 'sign-up', url: '/new-user' },
  {
    name: 'sign-up-problem',
    url: '/new-user',
    run: "document.getElementById('email').value = 'not an address'; " + DRAW_ANSWER,
  },
  {
    name: 'sign-up-sent',
    url: '/new-user',
    run: "document.getElementById('email').value = 'a11y-check@example.test'; " + DRAW_ANSWER,
  },
  { name: 'sign-up-link-expired', url: '/new-user/finish/a11y-synthetic-token' },
  // The finish page needs a link from a sign-up email: A11Y_FINISH_PATH,
  // the link's path (/new-user/finish/...). Opening it changes nothing, so
  // every run can use it within its 12 hours. Skipped when not set. The
  // form is never sent (FORM_VALUES): each refused finish counts against
  // the link, which ends after a few
  ...(FINISH_PATH
    ? [
        { name: 'sign-up-finish', url: FINISH_PATH },
        // The country field from the keyboard: from the password, Tab
        // reaches its Show button, then the select (the flag is not a
        // stop); the arrow keys change it, and the form sends what it shows
        {
          name: 'sign-up-finish-country-keyboard',
          url: FINISH_PATH,
          keys: [{ focus: '#password' }, { key: 'Tab' }, { key: 'Tab' }, { key: 'ArrowDown' }, { key: 'ArrowDown' }],
          run:
            "window.__focus = document.activeElement.id; window.__index = document.getElementById('country').selectedIndex; " +
            FORM_VALUES,
          expect:
            "if (window.__focus !== 'country') return 'Tab did not reach the country field (' + window.__focus + ')'; if (window.__index < 1) return 'the arrow keys did not change the country'; " +
            COUNTRY_AGREES("document.getElementById('country').value") +
            " return '';",
        },
        // Typing the start of a country's name chooses it
        {
          name: 'sign-up-finish-country-typed',
          url: FINISH_PATH,
          keys: [{ focus: '#country' }, { typeFrom: COUNTRY_NAME('DE') + '.slice(0, 4)' }, { key: 'Tab' }],
          run: FORM_VALUES,
          expect: COUNTRY_AGREES("'DE'") + " return '';",
        },
        // A browser filling the field in without focus: the flag and the
        // code follow
        {
          name: 'sign-up-finish-country-autofill',
          url: FINISH_PATH,
          run:
            "const f = document.getElementById('country'); f.value = 'DE'; f.dispatchEvent(new Event('input', { bubbles: true })); f.dispatchEvent(new Event('change', { bubbles: true })); await wait(100); " +
            FORM_VALUES,
          expect: COUNTRY_AGREES("'DE'") + " return '';",
        },
      ]
    : []),
  { name: 'verify', url: '/verify/a11y-synthetic-token' },
  { name: 'verify-no-token', url: '/verify' },
  { name: 'verify-resend', url: '/verify-resend' },
  { name: 'lost-password', url: '/lost-password' },
  { name: 'reset-password', url: '/change-password/a11y-synthetic-token' },
  { name: 'alexa-consent', url: ALEXA },
  { name: 'google-consent', url: GOOGLE },
  { name: 'alexa-consent-signed-in', url: ALEXA, as: 'user' },
  {
    name: 'linking-error',
    url: '/auth/start?client_id=99&response_type=code&redirect_uri=https%3A%2F%2Fexample.test%2F',
  },
  { name: 'change-password', url: '/change-password', as: 'user' },
  {
    name: 'my-devices',
    url: '/devices',
    as: 'user',
    run: "const v = document.querySelector('[data-view=cards]'); if (v) v.click(); const s = document.querySelector('[data-device-sort]'); if (s) { s.value = 'room'; s.dispatchEvent(new Event('change')); } await wait(300);",
  },
  {
    name: 'my-devices-list',
    url: '/devices',
    as: 'user',
    run: "document.querySelector('[data-view=list]').click(); await wait(300);",
  },
  {
    name: 'my-devices-list-by-name',
    url: '/devices',
    as: 'user',
    run: "document.querySelector('[data-view=list]').click(); const s = document.querySelector('[data-device-sort]'); s.value = 'name'; s.dispatchEvent(new Event('change')); await wait(300);",
  },
  {
    name: 'my-devices-filtered',
    url: '/devices?type=lights',
    as: 'user',
    run: "const q = document.querySelector('#fq'); q.value = 'living'; q.dispatchEvent(new Event('input')); await wait(300);",
  },
  // Delete from the Edit form: the question in the form's footer
  {
    name: 'my-devices-delete',
    url: '/devices',
    as: 'user',
    run: "document.querySelector('.dev-open[data-device-edit]').click(); await wait(900); document.querySelector('#deviceFormDelete').click(); await wait(300);",
  },
  {
    name: 'device-form',
    url: '/devices',
    as: 'user',
    run: openModal(
      '[data-bs-target="#newDeviceModal"], [data-device-edit], .device-edit, [data-edit]'
    ),
  },
  // The Edit form of a device, with Delete at the bottom
  {
    name: 'device-form-edit',
    url: '/devices',
    as: 'user',
    run: openModal('.dev-open[data-device-edit]'),
  },
  { name: 'my-account', url: '/account', as: 'user' },
  // An admin account: no Delete your account box, one line about the role
  { name: 'my-account-admin', url: '/my-account', as: 'admin' },
  // My Account's country field, changed by typing
  {
    name: 'my-account-country-typed',
    url: '/my-account',
    as: 'user',
    keys: [{ focus: '#country' }, { typeFrom: COUNTRY_NAME('DE') + '.slice(0, 4)' }],
    expect: COUNTRY_AGREES("'DE'") + " return '';",
  },
  // The site's own dialog (site.js siteDialog), asking before a deletion
  {
    name: 'my-account-dialog',
    url: '/my-account',
    as: 'user',
    run: "document.querySelector('#delete').click(); await wait(300);",
  },
  { name: 'admin-services', url: '/admin/services', as: 'admin' },
  {
    name: 'admin-services-dialog',
    url: '/admin/services',
    as: 'admin',
    run: openModal('[data-service-edit]'),
  },
  { name: 'admin-users', url: '/admin/users', as: 'admin' },
  {
    name: 'admin-users-dialog',
    url: '/admin/users',
    as: 'admin',
    run: openModal('[data-user-edit], button[onclick^="editAccount"]'),
    // The dialog's country select, its flag on the account's country
    expect: COUNTRY_AGREES("document.getElementById('country').value") + " return '';",
  },
  { name: 'admin-user-devices', url: '/admin/user-devices', as: 'admin' },
  // The site's dialog asking before a device is deleted (the page's only
  // dialog since the View state window was removed)
  {
    name: 'admin-user-devices-dialog',
    url: '/admin/user-devices',
    as: 'admin',
    run: "document.querySelector('button[onclick^=\"deleteDevice\"]').click(); await wait(300); if (!document.querySelector('dialog[open]')) throw new Error('no dialog');",
  },
  { name: 'admin-stats', url: '/admin/stats', as: 'admin' },
  {
    name: 'admin-stats-expanded',
    url: '/admin/stats',
    as: 'admin',
    run: "document.querySelectorAll('details').forEach((d) => { if (!d.closest('header, nav, footer')) d.open = true; }); await wait(300);",
  },
  { name: 'admin-resend', url: '/admin/resend', as: 'admin' },
  { name: 'admin-tasks', url: '/admin/tasks', as: 'admin' },
  { name: 'admin-mail', url: '/admin/mail', as: 'admin' },
  { name: 'admin-task', url: '/admin/tasks/inactive-accounts', as: 'admin' },
  {
    name: 'admin-task-refresh-analytics',
    url: '/admin/tasks/refresh-analytics',
    as: 'admin',
  },
  // Find unused accounts replaces the Unused accounts page: its figures are
  // on Delete unused accounts (admin-task)
  {
    name: 'admin-task-find-unused-accounts',
    url: '/admin/tasks/find-unused-accounts',
    as: 'admin',
  },
  // The page's dialog asking before a task is turned on or off
  {
    name: 'admin-task-switch-dialog',
    url: '/admin/tasks/find-unused-accounts',
    as: 'admin',
    run: "document.querySelector('input[role=switch][data-action=enabled]').click(); await wait(300); if (!document.querySelector('dialog[open]')) throw new Error('no dialog');",
  },
  // Run now on Find unused accounts (the count Unused accounts had): asks
  // the local stack for a run; the page loads again and says it is running.
  // Once a run is under way the button is off and the page already says so
  {
    name: 'admin-unused-accounts-count-again',
    url: '/admin/tasks/find-unused-accounts',
    as: 'admin',
    reloads: true,
    run: "const b = document.querySelector('button[data-action=run][data-value=apply]'); if (!b.disabled) b.click();",
  },
  { name: 'not-found', url: '/a11y-no-such-page' },
  // A page in English (UK) opened by a browser in another language: the
  // link to that language's page, in that language
  { name: 'language-notice', url: '/help/start', notice: true },
  { name: 'server-error', url: '/about', error: true },
];

function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const cache = path.join(os.homedir(), '.cache', 'ms-playwright');
  if (fs.existsSync(cache)) {
    const dirs = fs
      .readdirSync(cache)
      .filter((d) => /^chromium-\d+$/.test(d))
      .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
    for (const d of dirs) {
      const p = path.join(cache, d, 'chrome-linux64', 'chrome');
      if (fs.existsSync(p)) return p;
    }
  }
  for (const name of ['chromium', 'chromium-browser', 'google-chrome']) {
    try {
      return execFileSync('which', [name], { encoding: 'utf8' }).trim();
    } catch (e) {
      // not on PATH
    }
  }
  throw new Error('No Chromium found: set CHROME');
}

// A small DevTools protocol client over the browser's WebSocket
async function launch() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'a11y-chrome-'));
  const proc = spawn(
    findChrome(),
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--no-first-run',
      '--hide-scrollbars',
      '--remote-debugging-port=0',
      '--user-data-dir=' + profile,
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] }
  );
  const wsUrl = await new Promise((resolve, reject) => {
    let buf = '';
    proc.stderr.on('data', (d) => {
      buf += d;
      const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) resolve(m[1]);
    });
    proc.on('exit', (code) =>
      reject(new Error('Chromium exited: ' + code + '\n' + buf))
    );
  });
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  let id = 0;
  const pending = new Map();
  const listeners = new Set();
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    } else if (msg.method) {
      for (const l of listeners) l(msg);
    }
  };
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const n = ++id;
      pending.set(n, { resolve, reject });
      ws.send(JSON.stringify({ id: n, method, params, sessionId }));
    });
  const close = async () => {
    try {
      await send('Browser.close');
    } catch (e) {
      // already gone
    }
    proc.kill();
    fs.rmSync(profile, { recursive: true, force: true });
  };
  return { send, listeners, close };
}

let ipCount = 1;
async function openTab(cdp, { width, theme, lang, cookies, error, notice }) {
  const { browserContextId } = await cdp.send('Target.createBrowserContext', {
    disposeOnDetach: true,
  });
  const { targetId } = await cdp.send('Target.createTarget', {
    url: 'about:blank',
    browserContextId,
  });
  const { sessionId } = await cdp.send('Target.attachToTarget', {
    targetId,
    flatten: true,
  });
  const s = (m, p) => cdp.send(m, p, sessionId);
  await s('Page.enable');
  await s('Runtime.enable');
  await s('Network.enable');
  const phone = width < 600;
  await s('Emulation.setDeviceMetricsOverride', {
    width,
    height: phone ? 844 : 900,
    deviceScaleFactor: 1,
    mobile: phone,
  });
  if (phone) await s('Emulation.setTouchEmulationEnabled', { enabled: true });
  await s('Emulation.setEmulatedMedia', {
    features: [
      { name: 'prefers-color-scheme', value: theme },
      { name: 'prefers-reduced-motion', value: 'reduce' },
    ],
  });
  const headers = {
    'X-Forwarded-For': '198.51.100.' + (1 + (ipCount++ % 250)),
    'Accept-Language': lang,
  };
  if (error && ERROR_HEADER) headers[ERROR_HEADER] = '500';
  await s('Network.setExtraHTTPHeaders', { headers });
  await s('Page.addScriptToEvaluateOnNewDocument', {
    source:
      'try { localStorage.setItem("site-theme", ' +
      JSON.stringify(theme) +
      '); } catch (e) {}',
  });
  // The language notice shows only when no language has been chosen: the
  // browser's language alone, on a page in English (UK)
  await s('Network.setCookies', {
    cookies: [...(notice ? [] : [{ name: 'lang', value: lang, url: BASE }]), ...(cookies || [])],
  });
  const tab = {
    s,
    // Resolves when the page next fires load, or after ms
    nextLoad(ms) {
      return new Promise((resolve) => {
        const l = (msg) => {
          if (
            msg.sessionId === sessionId &&
            msg.method === 'Page.loadEventFired'
          ) {
            cdp.listeners.delete(l);
            resolve();
          }
        };
        cdp.listeners.add(l);
        setTimeout(() => {
          cdp.listeners.delete(l);
          resolve();
        }, ms);
      });
    },
    async goto(url) {
      const loaded = tab.nextLoad(15000);
      await s('Page.navigate', { url: BASE + url });
      await loaded;
      await tab.eval('document.fonts.ready.then(() => true)');
    },
    async eval(expression) {
      const r = await s('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      if (r.exceptionDetails)
        throw new Error(
          (r.exceptionDetails.exception &&
            r.exceptionDetails.exception.description) ||
            r.exceptionDetails.text
        );
      return r.result.value;
    },
    async close() {
      await cdp.send('Target.disposeBrowserContext', { browserContextId });
    },
  };
  return tab;
}

async function signIn(cdp, username) {
  const tab = await openTab(cdp, { width: 1440, theme: 'light', lang: 'en' });
  await tab.goto('/login');
  await tab.eval(
    '(() => { document.querySelector("#username").value = ' +
      JSON.stringify(username) +
      '; document.querySelector("#password").value = ' +
      JSON.stringify(PASSWORD) +
      '; document.querySelector("#username").form.submit(); return true; })()'
  );
  await new Promise((r) => setTimeout(r, 1500));
  const { cookies } = await tab.s('Network.getCookies', { urls: [BASE] });
  await tab.close();
  const session = cookies
    .filter((c) => c.name !== 'lang')
    .map((c) => ({ name: c.name, value: c.value, url: BASE }));
  if (!session.length) throw new Error('Could not sign in as ' + username);
  return session;
}

const RUN_AXE =
  'axe.run(document, { runOnly: { type: "tag", values: ' +
  JSON.stringify(TAGS) +
  ' }, resultTypes: ["violations", "incomplete"] }).then((r) => ({ url: location.pathname + location.search, lang: document.documentElement.lang, dialog: (document.querySelector(".modal.show, dialog[open]") || {}).id || null, violations: r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, tags: v.tags.filter((t) => /^wcag\\d/.test(t)), nodes: v.nodes.map((n) => ({ target: n.target.join(" "), html: n.html.slice(0, 200), summary: n.failureSummary })) })), incomplete: r.incomplete.map((v) => ({ id: v.id, count: v.nodes.length })) }))';

// One keyboard step: { focus: selector }, { key: 'Tab' } or { type: text }
// or { typeFrom: an expression in the page that gives the text }
const KEYS = { Tab: 9, Enter: 13, Escape: 27, ' ': 32, ArrowUp: 38, ArrowDown: 40 };
async function keyStep(tab, step) {
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  if (step.focus) {
    await tab.eval('document.querySelector(' + JSON.stringify(step.focus) + ').focus(); true');
    return;
  }
  const press = async (key, text) => {
    const code = KEYS[key] || key.toUpperCase().charCodeAt(0);
    await tab.s('Input.dispatchKeyEvent', { type: 'keyDown', key, windowsVirtualKeyCode: code, text });
    await tab.s('Input.dispatchKeyEvent', { type: 'keyUp', key, windowsVirtualKeyCode: code });
    await pause(80);
  };
  if (step.key) return press(step.key, step.key.length === 1 ? step.key : undefined);
  const text = step.typeFrom ? await tab.eval(step.typeFrom) : step.type;
  for (const ch of text) await press(ch, ch);
}

async function check(cdp, sessions, state, variant) {
  const tab = await openTab(cdp, {
    ...variant,
    cookies: state.as ? sessions[state.as] : null,
    error: state.error,
    notice: state.notice,
  });
  try {
    await tab.goto(state.url);
    // Scroll through once, so lazy images load and reveal effects finish
    await tab.eval(
      '(async () => { for (let y = 0; y < document.body.scrollHeight; y += 700) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 30)); } window.scrollTo(0, 0); return true; })()'
    );
    for (const step of state.keys || []) await keyStep(tab, step);
    if (state.run) {
      // A state that loads the page again (reloads) is checked once the
      // new page has loaded, or after 5 s when it does not load again
      const loaded = state.reloads ? tab.nextLoad(5000) : null;
      await tab.eval(
        '(async () => { const wait = (ms) => new Promise((r) => setTimeout(r, ms)); ' +
          state.run +
          ' return true; })()'
      );
      if (loaded) {
        await loaded;
        await tab.eval('document.fonts.ready.then(() => true)');
      }
    }
    if (state.expect) {
      const problem = await tab.eval(
        '(async () => { const wait = (ms) => new Promise((r) => setTimeout(r, ms)); ' +
          state.expect +
          ' })()'
      );
      if (problem) throw new Error('not as expected: ' + problem);
    }
    await tab.eval(AXE + ';true');
    return await tab.eval(RUN_AXE);
  } finally {
    await tab.close();
  }
}

function markdown(summary, results) {
  const md = [
    '# Accessibility check (axe-core ' + summary.axe + ')',
    '',
    'Site: ' + summary.base + '  ',
    'Rules: ' + summary.tags.join(', ') + '  ',
    'Run: ' + summary.when,
    '',
    '| Checks | With violations | Errors | Violations (elements) |',
    '|---|---|---|---|',
    '| ' +
      summary.checks +
      ' | ' +
      summary.failedChecks +
      ' | ' +
      summary.errors +
      ' | ' +
      summary.violations +
      ' |',
    '',
  ];
  if (summary.rules.length) {
    md.push(
      '## Rules that failed',
      '',
      '| Rule | Impact | WCAG | Elements | Checks |',
      '|---|---|---|---|---|'
    );
    for (const e of summary.rules)
      md.push(
        '| ' +
          e.id +
          ' | ' +
          e.impact +
          ' | ' +
          e.tags.join(' ') +
          ' | ' +
          e.nodes +
          ' | ' +
          e.checks.length +
          ' |'
      );
    md.push('');
    for (const e of summary.rules) {
      md.push('### ' + e.id + ': ' + e.help, '');
      for (const x of e.examples)
        md.push('- ' + x.check + ': ' + BT + x.target.split(BT).join("'") + BT);
      md.push('');
    }
  }
  md.push(
    '## Every check',
    '',
    '| State | Language | Theme | Width | Result |',
    '|---|---|---|---|---|'
  );
  for (const r of results)
    md.push(
      '| ' +
        r.state +
        ' | ' +
        r.lang +
        ' | ' +
        r.theme +
        ' | ' +
        r.width +
        ' | ' +
        (r.error
          ? 'error: ' + r.error
          : r.violations.length
            ? r.violations
                .map((v) => v.id + ' (' + v.nodes.length + ')')
                .join(', ')
            : 'pass') +
        ' |'
    );
  return md.join('\n') + '\n';
}

(async () => {
  const cdp = await launch();
  const sessions = {};
  for (const [role, name] of [
    ['user', USER],
    ['admin', ADMIN],
  ]) {
    try {
      sessions[role] = await signIn(cdp, name);
    } catch (e) {
      console.error(e.message + ': its pages will fail');
    }
  }
  const jobs = [];
  for (const state of STATES) {
    if (state.error && !ERROR_HEADER) continue;
    for (const lang of LANGS)
      for (const theme of THEMES)
        for (const width of WIDTHS) {
          const key = [state.name, lang, theme, width].join(' ');
          if (!ONLY || ONLY.test(key))
            jobs.push({ state, variant: { lang, theme, width }, key });
        }
  }
  const results = [];
  let next = 0;
  async function worker() {
    while (next < jobs.length) {
      const job = jobs[next++];
      let r;
      try {
        r = await check(cdp, sessions, job.state, job.variant);
      } catch (e) {
        r = { error: e.message.split('\n')[0], violations: [] };
      }
      results.push({
        key: job.key,
        state: job.state.name,
        ...job.variant,
        ...r,
      });
      const n = r.violations.reduce((s, v) => s + v.nodes.length, 0);
      console.log(
        (r.error
          ? 'ERROR ' + r.error
          : n
            ? n + ' issue(s): ' + r.violations.map((v) => v.id).join(', ')
            : 'ok') +
          '  ' +
          job.key
      );
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(PARALLEL, jobs.length) }, worker)
  );
  await cdp.close();
  const order = new Map(jobs.map((j, i) => [j.key, i]));
  results.sort((a, b) => order.get(a.key) - order.get(b.key));

  // Totals by rule, and where each rule failed
  const byRule = {};
  for (const r of results)
    for (const v of r.violations) {
      const e = (byRule[v.id] = byRule[v.id] || {
        id: v.id,
        impact: v.impact,
        help: v.help,
        tags: v.tags,
        nodes: 0,
        checks: [],
        examples: [],
      });
      e.nodes += v.nodes.length;
      e.checks.push(r.key);
      for (const n of v.nodes)
        if (
          e.examples.length < 5 &&
          !e.examples.some((x) => x.target === n.target)
        )
          e.examples.push({ check: r.key, target: n.target, html: n.html });
    }
  const failed = results.filter((r) => r.violations.length || r.error);
  const summary = {
    base: BASE,
    axe: require('axe-core/package.json').version,
    tags: TAGS,
    when: new Date().toISOString(),
    checks: results.length,
    failedChecks: failed.length,
    errors: results.filter((r) => r.error).length,
    violations: Object.values(byRule).reduce((s, e) => s + e.nodes, 0),
    rules: Object.values(byRule),
  };
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(
    path.join(OUT, 'report.json'),
    JSON.stringify({ summary, results }, null, 1)
  );
  fs.writeFileSync(path.join(OUT, 'report.md'), markdown(summary, results));
  console.log(
    '\n' +
      summary.checks +
      ' checks, ' +
      summary.failedChecks +
      ' with violations, ' +
      summary.violations +
      ' elements; report in ' +
      OUT
  );
  process.exitCode = failed.length ? 1 : 0;
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
