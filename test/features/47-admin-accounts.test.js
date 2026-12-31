'use strict';
// Admin, Accounts: admins only; views with their counts, search,
// filters, sorting with aria-sort, emails masked, the open row with the
// last 30 days from accountdays, and no actions for the service account.
// Synthetic accounts only.
const assert = require('assert/strict');
const path = require('path');
const mongoose = require('mongoose');

module.exports = async (t, { app, fixtures, SRC }) => {
  const accountDays = require(path.join(SRC, 'services', 'account-days'));
  const { Account } = fixtures;
  const admin = await fixtures.createUser({ admin: true });
  const plain = await fixtures.createUser();
  const zed = await fixtures.createUser({ username: 'zz-acct-one', email: 'zz-acct-one@example.test' });
  const zee = await fixtures.createUser({ username: 'zz-acct-two', email: 'zz-acct-two@example.test' });
  await Account.updateOne({ _id: zed._id }, { $set: { isVerified: false, activeServices: ['Amazon'], 'lastSeen.alexa': new Date() } });
  await Account.updateOne({ _id: zee._id }, { $set: { activeServices: ['Google'] } });
  const agent = await fixtures.login(app, admin);
  const page = async (q) => (await agent.get('/admin/users' + q)).text;
  const rowOf = (html, name) => {
    const at = html.indexOf('>' + name + '<');
    if (at < 0) return '';
    const start = html.lastIndexOf('<tr', at);
    return html.slice(start, html.indexOf('</tr>', html.indexOf('class="detail"', at)));
  };

  await t.test('only admins see the page', async () => {
    const user = await fixtures.login(app, plain);
    const res = await user.get('/admin/users');
    assert.equal(res.status, 403);
    assert.doesNotMatch(res.text, /zz-acct-one/);
  });

  await t.test('views have counts, and search and filters narrow the list', async () => {
    const all = await page('');
    assert.match(all, /<nav class="tabs" aria-label="Views">/);
    assert.match(all, /aria-current="page">All <span class="ct">\d+<\/span>/);
    const unverified = await Account.countDocuments({ isVerified: { $ne: true } });
    assert.match(all, new RegExp('Not verified <span class="ct">' + unverified + '</span>'));
    const found = await page('?q=zz-acct');
    assert.ok(found.includes('>zz-acct-one<') && found.includes('>zz-acct-two<'));
    assert.ok(!found.includes('>' + plain.username + '<'));
    const alexa = await page('?q=zz-acct&linked=alexa');
    assert.ok(alexa.includes('>zz-acct-one<') && !alexa.includes('>zz-acct-two<'));
    const view = await page('?q=zz-acct&view=unverified');
    assert.ok(view.includes('>zz-acct-one<') && !view.includes('>zz-acct-two<'));
    // Search is a prefix, not a pattern
    assert.match(await page('?q=' + encodeURIComponent('.*')), /No accounts match\./);
    assert.equal((await agent.get('/admin/users?q=' + encodeURIComponent('(') + '&page=x&view=nope&sort=nope')).status, 200);
  });

  await t.test('the search form posts the term, and the page links carry an id, never the address', async () => {
    const res = await agent.post('/admin/users').type('form').send({ q: 'zz-acct-one@example.test', linked: 'alexa', sort: 'account', dir: 'asc' });
    assert.equal(res.status, 303);
    const to = res.headers.location;
    assert.match(to, /^\/admin\/users\?linked=alexa&sort=account&dir=asc&s=[0-9a-f]{16}$/);
    assert.ok(!to.includes('example.test'));
    const html = await page(to.slice('/admin/users'.length));
    assert.ok(html.includes('>zz-acct-one<') && !html.includes('>zz-acct-two<'));
    assert.match(html, /<form class="filters" method="post" action="\/admin\/users"/);
    const links = html.match(/href="\/admin\/users\?[^"]*"/g) || [];
    assert.ok(links.length > 0 && links.every((l) => !l.includes('example.test') && !/[?&]q=/.test(l)), links.join(' '));
    // An id from another session, or made up, is no search
    const other = await fixtures.login(app, admin);
    const id = to.slice(to.indexOf('s=') + 2);
    const noSearch = /id="acct-q" type="search" name="q" value=""/;
    assert.match((await other.get('/admin/users?s=' + id)).text, noSearch);
    assert.match((await agent.get('/admin/users?s=0123456789abcdef')).text, noSearch);
    assert.match((await agent.get('/admin/users?s=' + id)).text, /id="acct-q" type="search" name="q" value="zz-acct-one@example.test"/);
    // The devices page the same way
    const dev = await agent.post('/admin/user-devices').type('form').send({ q: 'zz-acct' });
    assert.equal(dev.status, 303);
    assert.match(dev.headers.location, /^\/admin\/user-devices\?s=[0-9a-f]{16}$/);
    // A q= typed in the address bar is used, and a GET writes nothing to
    // the session: 21 of them leave the posted search's id in place
    for (let i = 0; i < 21; i += 1) {
      const typed = await page('?q=' + encodeURIComponent('zz-acct-' + i));
      if (i === 0) assert.match(typed, /id="acct-q" type="search" name="q" value="zz-acct-0"/);
    }
    assert.match((await agent.get('/admin/users?s=' + id)).text, /id="acct-q" type="search" name="q" value="zz-acct-one@example.test"/);
    const plainUser = await fixtures.login(app, plain);
    assert.equal((await plainUser.post('/admin/users').type('form').send({ q: 'x' })).status, 403);
  });

  await t.test('sortable headers carry aria-sort and link to the other order', async () => {
    let html = await page('?q=zz-acct&sort=account&dir=asc');
    assert.match(html, /<th scope="col" aria-sort="ascending"><a href="[^"]*sort=account&amp;dir=desc[^"]*">Account/);
    assert.equal((html.match(/aria-sort=/g) || []).length, 1, 'one sorted column');
    assert.ok(html.indexOf('>zz-acct-one<') < html.indexOf('>zz-acct-two<'));
    html = await page('?q=zz-acct&sort=account&dir=desc');
    assert.ok(html.indexOf('>zz-acct-two<') < html.indexOf('>zz-acct-one<'));
  });

  await t.test('emails are masked; no credential fields reach the page', async () => {
    const html = await page('?q=zz-acct-one');
    const row = rowOf(html, 'zz-acct-one');
    assert.match(row, /z•••@example\.test/);
    assert.ok(!row.includes('zz-acct-one@example.test'), 'no full email in the table or the open row');
    assert.doesNotMatch(html, /"(password|salt|hash)"/);
    assert.ok(!html.includes('zz-acct-one@example.test'), 'no full email anywhere in the page, scripts included');
  });

  await t.test('Edit reads one account\'s fields, admins only', async () => {
    const res = await agent.get('/admin/user/' + zed._id + '/edit');
    assert.equal(res.status, 200);
    assert.equal(res.body.email, 'zz-acct-one@example.test');
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.deepEqual(Object.keys(res.body).sort(), ['_id', 'country', 'email', 'role', 'username']);
    const user = await fixtures.login(app, plain);
    assert.equal((await user.get('/admin/user/' + zed._id + '/edit')).status, 403);
    assert.equal((await agent.get('/admin/user/nope/edit')).status, 404);
  });

  await t.test('a sort or view name that is not one of the page\'s own falls back', async () => {
    for (const q of ['?sort=constructor', '?sort=__proto__', '?sort[]=account', '?view=constructor', '?density[]=compact'])
      assert.equal((await agent.get('/admin/users' + q)).status, 200, q);
    assert.equal((await agent.get('/admin/user-devices?sort=constructor')).status, 200);
    assert.equal((await agent.get('/admin/analytics?range=constructor&sort=toString')).status, 200);
  });

  await t.test('the open row shows the last 30 days from accountdays', async () => {
    const days = mongoose.connection.collection('accountdays');
    const today = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
    await days.insertMany([
      // a as activity.js writes it: the account's ObjectId
      { a: zed._id, d: today, c: { a: { ok: 7, timeout: 2 }, g: { ok: 1 } }, l: { a: { t: { le300: 9 } } } },
      { a: zed._id, d: new Date(today - 40 * 864e5), c: { a: { ok: 500 } } },
    ]);
    try {
      const map = await accountDays.pageAsync([String(zed._id)], new Date());
      const row = map.get(String(zed._id));
      assert.equal(row.days.length, 30);
      assert.deepEqual([row.n, row.failed, row.timeouts], [10, 2, 2], 'older days left out');
      assert.deepEqual(row.days[29], { day: today.toISOString().slice(0, 10), alexa: 9, google: 1 });
      const html = rowOf(await page('?q=zz-acct-one'), 'zz-acct-one');
      assert.match(html, /<td class="n opt">10<\/td>/);
      assert.match(html, /10 in all · p95 \d+ ms · 2 timeouts · 2 failures/);
      assert.match(html, /<svg[^>]*role="img"/);
      assert.match(html, /aria-expanded="false" aria-controls="acct-[0-9a-f]+-detail"/);
    } finally {
      await days.deleteMany({ a: String(zed._id) });
    }
  });

  await t.test('the open row lists the account\'s bridges once RECORD_BRIDGES is on', async () => {
    const bridges = mongoose.connection.collection('bridges');
    const before = process.env.RECORD_BRIDGES;
    const expireAt = new Date(Date.now() + 864e5);
    await bridges.insertMany([
      { username: zed.username, accountId: zed._id, bridgeId: '7f3a91c2', status: 'online', since: new Date(), version: '0.5.2', devices: 3, firstSeen: new Date(Date.now() - 5 * 864e5), expireAt },
      { username: zed.username, accountId: zed._id, bridgeId: 'legacy', status: 'unknown', lastTrafficAt: new Date(), firstSeen: new Date(), expireAt },
    ]);
    try {
      delete process.env.RECORD_BRIDGES;
      let html = rowOf(await page('?q=zz-acct-one'), 'zz-acct-one');
      assert.doesNotMatch(html, /<h3 class="sub-h">Bridges/);
      process.env.RECORD_BRIDGES = '1';
      html = rowOf(await page('?q=zz-acct-one'), 'zz-acct-one');
      assert.match(html, /<dt translate="no">Bridge 7f3a<\/dt><dd><span class="sp ok">Online<\/span> since [^<]+ · add-in 0\.5\.2 · 3 devices/);
      assert.match(html, /<dt translate="no">Add-in before 0\.5<\/dt><dd>Last answered /);
      html = rowOf(await page('?q=zz-acct-two'), 'zz-acct-two');
      assert.match(html, /No bridge recorded\./);
    } finally {
      if (before === undefined) delete process.env.RECORD_BRIDGES;
      else process.env.RECORD_BRIDGES = before;
      await bridges.deleteMany({ accountId: zed._id });
    }
  });

  await t.test('the service account has no actions; admin rows have no actions on themselves', async () => {
    const html = await page('?view=operators');
    const service = process.env.MQTT_USER;
    const row = rowOf(html, service);
    assert.match(row, /The service account has no actions here\./);
    assert.doesNotMatch(row, /editAccount|toggleActive|Data requests/);
    const own = rowOf(html, admin.username);
    assert.doesNotMatch(own, /toggleActive/);
  });

  await t.test('the account figures from Refresh analytics sit under the list', async () => {
    const adminStats = require(path.join(SRC, 'services', 'admin-stats'));
    let html = await page('?q=no-such-account');
    if (!html.includes('id="accounts-figures"')) {
      await adminStats.countAndSaveAsync();
      html = await page('?q=no-such-account');
    }
    assert.match(html, /<section class="pnl" id="accounts-figures" aria-labelledby="accounts-figures-h">/);
    assert.match(html, /<caption>Active accounts<\/caption>/);
    assert.match(html, /<svg class="viz [^"]*"[^>]*role="img"/);
    assert.match(html, /Counts from Refresh analytics, /);
  });

  await Account.deleteMany({ _id: { $in: [admin._id, plain._id, zed._id, zee._id] } });
};
