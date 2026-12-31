'use strict';
// Small fixes left over from an earlier review: the site's own dialogs in
// place of alert() and confirm(), 4xx answers for requests that are the
// caller's to fix, the help search list staying closed after Escape, an
// old ?lang=en link for someone who chose another language, the p95 across
// both platforms, one sitemap build at a time, and less work for the
// account deletion and the in-memory counters.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const request = require('supertest');

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(ejs|js)$/.test(entry.name)) out.push(full);
  }
  return out;
}
const withoutComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"\\])\/\/.*$/gm, '$1');

module.exports = async (t, { app, fixtures, SRC }) => {
  const { SITE_ORIGIN } = fixtures;
  const STATIC_JS = path.join(SRC, 'interfaces', 'static', 'js');

  await t.test('no page uses the browser\'s alert() or confirm(): the site\'s dialogs instead', () => {
    const files = walk(path.join(SRC, 'interfaces', 'views')).concat(walk(STATIC_JS)).filter((f) => !/countrySelect/.test(f));
    const found = [];
    for (const file of files) {
      let text = withoutComments(fs.readFileSync(file, 'utf8'));
      // The one place they are used: the dialogs' fallback for a browser
      // without showModal()
      if (path.basename(file) === 'site.js') {
        const fallback = /if \(typeof dialog\.showModal !== 'function'\) \{[^}]*\}/.exec(text);
        assert.ok(fallback, 'the fallback in site.js');
        text = text.replace(fallback[0], '');
      }
      if (/(^|[^.\w$])(alert|confirm)\(|window\.(alert|confirm)\(/.test(text)) found.push(path.relative(SRC, file));
    }
    assert.deepEqual(found, []);
    const site = fs.readFileSync(path.join(STATIC_JS, 'site.js'), 'utf8');
    assert.match(site, /window\.siteDialog = \{/);
    assert.match(site, /document\.createElement\('dialog'\)/);
    assert.match(site, /showModal\(\)/);
  });

  await t.test('without showModal() the site\'s dialogs fall back to the browser\'s own', async () => {
    const vm = require('vm');
    const el = (tag) => ({
      tagName: tag, className: '', children: [], style: {},
      setAttribute() {}, getAttribute() { return null; }, hasAttribute() { return false; },
      appendChild(c) { this.children.push(c); return c; }, get firstChild() { return this.children[0]; },
      addEventListener() {}, remove() {}, focus() {}, querySelector() { return null; }, querySelectorAll() { return []; },
      classList: { add() {}, remove() {}, contains() { return false; } },
    });
    const document = { body: el('body'), createElement: el, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, activeElement: null };
    document.body.contains = () => false;
    const calls = [];
    let answer = true;
    const window = {
      addEventListener() {},
      confirm(text) { calls.push(['confirm', text]); return answer; },
      alert(text) { calls.push(['alert', text]); },
    };
    const ctx = vm.createContext({ window, document, setTimeout, clearTimeout });
    vm.runInContext(fs.readFileSync(path.join(STATIC_JS, 'site.js'), 'utf8'), ctx);
    const within = (p) => Promise.race([p, new Promise((resolve, reject) => setTimeout(() => reject(new Error('no answer')), 500))]);
    assert.equal(await within(window.siteDialog.confirm('Delete it?', {})), true);
    answer = false;
    assert.equal(await within(window.siteDialog.confirm('Delete it?', {})), false);
    await within(window.siteDialog.alert('Done', {}));
    assert.deepEqual(calls, [['confirm', 'Delete it?'], ['confirm', 'Delete it?'], ['alert', 'Done']]);
  });

  await t.test('My Account labels its dialogs in the page\'s language', async () => {
    const user = await fixtures.createUser();
    const agent = await fixtures.login(app, user);
    const page = await agent.get('/my-account');
    assert.equal(page.status, 200);
    assert.match(page.text, /var dialogLabels = \{"cancel":"Cancel","save":"Save changes","tokens":"Remove the links","remove":"Delete account","close":"Close"\}/);
    const de = await agent.get('/de/my-account');
    assert.equal(de.status, 200);
    assert.doesNotMatch(de.text, /"cancel":"Cancel"/);
  });

  await t.test('deleting a service says so when the request fails or never reaches the server', () => {
    const js = fs.readFileSync(path.join(STATIC_JS, 'admin-services.js'), 'utf8');
    const del = js.slice(js.indexOf("'DELETE'"), js.indexOf("modalEl.querySelector('[data-service-save]')"));
    assert.match(del, /\.then\(function \(res\) \{[\s\S]*?\}, failed\)/);
  });

  await t.test('a linking request without a scope is shown, not a server error', async () => {
    const application = await fixtures.createApplication('example.test');
    const res = await request(app).get('/auth/start?client_id=' + application.oauth_id + '&response_type=code&redirect_uri=https://example.test/cb&state=s');
    assert.equal(res.status, 200);
    assert.match(res.text, /<input name="scope" value="" hidden>/);
  });

  await t.test('a device named like one already stored is a conflict, not a server error', async () => {
    const user = await fixtures.createUser();
    const agent = await fixtures.login(app, user);
    const body = { friendlyName: 'Hall Lamp', description: 'Lamp in the hall', displayCategories: ['LIGHT'], capabilities: ['PowerController'], reportState: true, attributes: {} };
    const first = await agent.put('/devices').set('Origin', SITE_ORIGIN).send(body);
    assert.equal(first.status, 201, first.text);
    const again = await agent.put('/devices').set('Origin', SITE_ORIGIN).send(body);
    assert.equal(again.status, 409);
    assert.match(again.text, /a different name/i);
  });

  await t.test('a lock for Google Home without a PIN is refused as a bad request', async () => {
    const user = await fixtures.createUser({ activeServices: ['Google'] });
    const agent = await fixtures.login(app, user);
    const res = await agent.put('/devices').set('Origin', SITE_ORIGIN).send({ friendlyName: 'Front Door', description: 'Front door lock', displayCategories: ['SMARTLOCK'], capabilities: ['LockController'], reportState: true, attributes: {} });
    assert.equal(res.status, 400);
  });

  await t.test('Escape or a click elsewhere ends a help search still waiting, so the list stays closed', () => {
    const js = fs.readFileSync(path.join(STATIC_JS, 'help.js'), 'utf8');
    assert.match(js, /function dismiss\(\) \{ clearTimeout\(timer\); turn \+= 1; close\(\); \}/);
    assert.match(js, /if \(mine === turn\) show\(/);
    assert.match(js, /if \(e\.key === 'Escape'\) \{ dismiss\(\); return; \}/);
    assert.match(js, /if \(!form\.contains\(e\.target\)\) dismiss\(\);/);
  });

  await t.test('an old ?lang=en link shows English to someone who chose another language', async () => {
    for (const url of ['/privacy?lang=en', '/de/privacy?lang=en', '/help/start/account?lang=en']) {
      const res = await request(app).get(url).set('Cookie', 'lang=de').set('Accept', 'text/html');
      assert.equal(res.status, 200, url);
      assert.match(res.text, /<html[^>]* lang="en-GB"/, url);
    }
    // Without a choice it still moves to the English address
    const old = await request(app).get('/de/privacy?lang=en');
    assert.equal(old.status, 301);
    assert.equal(old.headers.location, '/privacy');
  });

  await t.test('the p95 places a rank across both platforms\' counts of the same bucket', () => {
    const adminStats = require(path.join(SRC, 'services', 'admin-stats'));
    const latency = { 'alexa.lt1000': 10, 'google.lt1000': 10 };
    assert.deepEqual(adminStats.inTimePercentile(latency, 50, { alexa: 1500, google: 2000 }), { ms: 750 });
    assert.deepEqual(adminStats.inTimePercentile(latency, 95, { alexa: 1500, google: 2000 }), { ms: 975 });
  });

  await t.test('requests for the sitemap at the same time share one build', async () => {
    const help = require(path.join(SRC, 'services', 'help'));
    const real = help.sections;
    let builds = 0;
    help.sections = function () {
      builds += 1;
      return real.apply(this, arguments);
    };
    try {
      const all = await Promise.all([1, 2, 3].map(() => request(app).get('/sitemap.xml').buffer(true)));
      for (const res of all) assert.equal(res.status, 200);
      assert.ok(builds <= 1, 'built ' + builds + ' times');
    } finally {
      help.sections = real;
    }
  });

  await t.test('the help articles are read before the server takes requests', () => {
    const appJs = fs.readFileSync(path.join(SRC, 'app.js'), 'utf8');
    const listen = appJs.slice(appJs.indexOf('const listen = async'));
    assert.ok(listen.indexOf("require('./services/help').load()") > -1);
    assert.ok(listen.indexOf("require('./services/help').load()") < listen.indexOf('app.listen('));
  });

  await t.test('grant codes and tokens are indexed by account', () => {
    const oauth = require(path.join(SRC, 'models', 'oauth'));
    for (const model of [oauth.GrantCode, oauth.AccessToken, oauth.RefreshToken]) {
      assert.ok(model.schema.indexes().some(([keys]) => keys.user === 1 && Object.keys(keys).length === 1), model.modelName);
    }
  });

  await t.test('only the deletion that removed the account record makes the second pass', async () => {
    const accountDeletion = require(path.join(SRC, 'services', 'account-deletion'));
    const alexaGateway = require(path.join(SRC, 'services', 'alexa-gateway'));
    const user = await fixtures.createUser();
    const mark = new Date();
    assert.equal(await accountDeletion.markAsync(user, { reason: 'self', at: mark }), true);
    const real = alexaGateway.unlinkAsync;
    let passes = 0;
    alexaGateway.unlinkAsync = (...args) => {
      passes += 1;
      return real(...args);
    };
    try {
      assert.equal(await accountDeletion.finishAsync(user, mark), true);
      assert.equal(passes, 2, 'before and after the record');
      passes = 0;
      // The record has gone: this call removes nothing, by username or
      // otherwise, as the name may already belong to a new account
      assert.equal(await accountDeletion.finishAsync(user, mark), false);
      assert.equal(passes, 0, 'the record was already gone');
    } finally {
      alexaGateway.unlinkAsync = real;
    }
  });

  await t.test('the add-in counters drop accounts gone quiet, oldest first, and keep ones seen again', () => {
    const { createNodeRedClients } = require(path.join(SRC, 'services', 'node-red-clients'));
    const HOUR = 60 * 60 * 1000;
    let time = 0;
    const counter = createNodeRedClients({ now: () => time, maxAccounts: 2, availabilityRead: () => true });
    const state = (user) => counter.handle('state/' + user + '/1', Buffer.from('{"power":"ON"}'), {});
    state('first');
    time = 1 * HOUR;
    state('second');
    // first is seen again: it is the most recent now
    time = 23 * HOUR;
    state('first');
    // second has gone quiet; a new account takes its place
    time = 25.5 * HOUR;
    state('third');
    assert.equal(counter.summary().activeAccounts24h, 2);
    // first still counts (seen 2.5 hours ago); second does not
    time = 46 * HOUR;
    state('fourth');
    assert.equal(counter.summary().activeAccounts24h, 2);
  });
};
