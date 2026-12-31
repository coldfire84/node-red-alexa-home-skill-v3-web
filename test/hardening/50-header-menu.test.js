'use strict';
// The header (fragments/header.ejs): the language and theme menus (System, Light, Dark),
// set before the page is drawn; the menu that collapses below 1200 px; the
// current page marked; account and admin items grouped. The behaviour in a
// browser (keyboard, the device setting changing, the choice kept) is
// checked with a browser outside this suite; these check the page sent.
const assert = require('assert/strict');
const request = require('supertest');

module.exports = async (t, { app, fixtures }) => {
  const page = async (agent, url) =>
    (await agent.get(url).set('Accept', 'text/html')).text;
  const loggedIn = async (overrides) => {
    const user = await fixtures.createUser(overrides);
    if (overrides && overrides.admin)
      await fixtures.Account.updateOne(
        { _id: user._id },
        { $set: { admin: true } }
      );
    const agent = request.agent(app);
    await agent
      .post('/login')
      .type('form')
      .send({ username: user.username, password: fixtures.PASSWORD });
    return agent;
  };

  await t.test(
    'the theme is set in the head, before the stylesheets',
    async () => {
      const html = await page(request(app), '/about');
      const head = html.slice(0, html.indexOf('</head>'));
      const script = head.indexOf("var KEY = 'site-theme'");
      assert.ok(script > 0, 'the theme script');
      assert.ok(script < head.indexOf('bootstrap.min.css'), 'before Bootstrap');
      assert.match(head, /prefers-color-scheme: dark/);
      assert.match(head, /addEventListener\('storage'/);
    }
  );

  await t.test(
    'the theme button and its menu: named, a menu of three radio items, System chosen',
    async () => {
      const html = await page(request(app), '/about');
      assert.match(
        html,
        /<button id="theme-menu"[^>]*aria-haspopup="true"[^>]*aria-expanded="false"/
      );
      assert.match(
        html,
        /<span class="visually-hidden">Theme: <span data-theme-current>System<\/span><\/span>/
      );
      assert.match(
        html,
        /<ul[^>]*id="theme-menu-list"[^>]*role="menu"[^>]*aria-labelledby="theme-menu"/
      );
      const items = [
        ...html.matchAll(
          /role="menuitemradio" tabindex="-1" aria-checked="(true|false)" data-theme-value="(\w+)"/g
        ),
      ].map((m) => m[2] + ':' + m[1]);
      assert.deepEqual(items, ['system:true', 'light:false', 'dark:false']);
      assert.match(
        html,
        /<script src="\/static\/js\/theme-menu.js(?:\?v=[0-9a-f]{12})?"><\/script>/
      );
      // The icons are inline and hidden from screen readers
      assert.match(
        html,
        /data-theme-icon="system"><svg[^>]*aria-hidden="true"/
      );
    }
  );

  await t.test(
    'the menu collapses below 1200 px; the language and theme buttons stay on the bar',
    async () => {
      const html = await page(request(app), '/about');
      assert.match(html, /class="navbar navbar-expand-xl/);
      const tools = html.indexOf('site-nav-tools');
      assert.ok(
        tools > 0 && tools < html.indexOf('id="navbar"'),
        'outside the collapsing part'
      );
      assert.match(html, /<a class="navbar-brand" translate="no" href="\/">/);
      const language = html.indexOf('<details class="lang-menu"');
      assert.ok(
        language > tools && language < html.indexOf('id="navbar"'),
        'the language menu is on the bar too'
      );
      assert.doesNotMatch(html, /google_translate_element|translate\.google/);
    }
  );

  await t.test('the current page is marked, once', async () => {
    const html = await page(request(app), '/about');
    const current = [
      ...html.matchAll(/aria-current="page" href="([^"]+)"/g),
    ].map((m) => m[1]);
    assert.deepEqual(current, ['/about']);
    assert.match(
      html,
      /class="nav-link active" aria-current="page" href="\/about"/
    );
    const home = await page(request(app), '/');
    assert.deepEqual(
      [...home.matchAll(/aria-current="page" href="([^"]+)"/g)].map(
        (m) => m[1]
      ),
      ['/']
    );
    // Help is a page of this site, marked when open
    assert.match(html, /<a class="nav-link" href="\/help">Help<\/a>/);
    const help = await page(request(app), '/help/start/first-device');
    assert.deepEqual(
      [...help.matchAll(/aria-current="page" href="([^"]+)"/g)].map((m) => m[1]),
      ['/help']
    );
  });

  await t.test('logged out: Sign in and Create account', async () => {
    const html = await page(request(app), '/about');
    assert.match(html, /href="\/login">Sign in</);
    assert.match(html, /href="\/new-user">Create account</);
    assert.doesNotMatch(html, /\/logout"/);
  });

  await t.test(
    'the main navigation: Help and About, the same signed in or out',
    async () => {
      const links = (html) =>
        [...html.slice(html.indexOf('site-nav-links'), html.indexOf('site-nav-account'))
          .matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
      assert.deepEqual(links(await page(request(app), '/about')), ['/help', '/about']);
      assert.deepEqual(links(await page(await loggedIn(), '/about')), ['/help', '/about']);
      assert.deepEqual(
        links(await page(await loggedIn({ admin: true }), '/about')),
        ['/help', '/about']
      );
    }
  );

  await t.test(
    'a user: the account menu holds My Devices, My Account and Sign out, in the dropdown and the collapsed menu',
    async () => {
      const agent = await loggedIn();
      const html = await page(agent, '/devices');
      // My Devices is not in the main navigation
      const links = html.slice(html.indexOf('site-nav-links'), html.indexOf('site-nav-account'));
      assert.doesNotMatch(links, /href="\/devices"/);
      // The account menu: current here, My Devices first and marked
      assert.match(html, /<button id="account-menu" class="btn nav-link dropdown-toggle active"/);
      const menu = html.slice(
        html.indexOf('id="account-menu"'),
        html.indexOf('</ul>', html.indexOf('id="account-menu"'))
      );
      assert.match(menu, /Signed in as/);
      assert.ok(menu.indexOf('Signed in as') < menu.indexOf('href="/devices"'), 'Signed in as first');
      assert.match(menu, /class="dropdown-item active" aria-current="page" href="\/devices">(<svg[^]*?<\/svg>)?<span>My Devices</);
      assert.match(menu, /class="dropdown-item" href="\/my-account">(<svg[^]*?<\/svg>)?<span>My Account</);
      assert.ok(menu.indexOf('/devices') < menu.indexOf('/my-account'), 'My Devices above My Account');
      // Sign out is a form (POST with the session's token), styled as an item
      assert.match(
        menu,
        /<form class="sign-out-form" method="post" action="\/logout"><input type="hidden" name="_csrf" value="[\w-]{43}"><button class="dropdown-item account-out" type="submit">(<svg[^]*?<\/svg>)?<span>Sign out</
      );
      assert.ok(menu.indexOf('/my-account') < menu.indexOf('/logout'), 'Sign out last');
      // The collapsed menu's account group: signed-in header, My Devices, My Account, Sign out
      const gi = html.indexOf('site-nav-group');
      const group = html.slice(gi, html.indexOf('</ul>', gi));
      assert.match(group, /id="nav-account-h"[^>]*>[^]*Signed in as/);
      assert.match(group, /aria-labelledby="nav-account-h"/);
      assert.match(group, /class="nav-link active" aria-current="page" href="\/devices">(<svg[^]*?<\/svg>)?<span>My Devices</);
      assert.ok(group.indexOf('/devices') < group.indexOf('/my-account'), 'My Devices first');
      assert.match(group, /<li class="nav-item site-nav-out"><form class="sign-out-form" method="post" action="\/logout"><input type="hidden" name="_csrf" value="[\w-]{43}"><button class="nav-link" type="submit">/);
      // On My Account, the same current-page marking in the dropdown and the collapsed menu
      const acc = await page(agent, '/my-account');
      assert.match(acc, /<button id="account-menu" class="btn nav-link dropdown-toggle active"/);
      assert.match(acc, /class="dropdown-item active" aria-current="page" href="\/my-account"/);
      assert.match(acc, /class="nav-link active" aria-current="page" href="\/my-account"/);
      assert.match(acc, /class="dropdown-item" href="\/devices"/);
      // Elsewhere the account menu is not marked
      const about = await page(agent, '/about');
      assert.match(about, /<button id="account-menu" class="btn nav-link dropdown-toggle"/);
      assert.doesNotMatch(about, /id="account-menu" class="[^"]*active/);
      assert.doesNotMatch(html, /href="\/admin\//, 'no admin items');
    }
  );

  await t.test(
    'an administrator: the Manage menu with the Admin pages and Sign out, and no My Devices',
    async () => {
      const agent = await loggedIn({ admin: true });
      const html = await page(agent, '/admin/resend');
      assert.match(
        html,
        /<button id="manage-menu" class="btn nav-link dropdown-toggle active"/
      );
      const menu = html.slice(
        html.indexOf('id="manage-menu"'),
        html.indexOf('</ul>', html.indexOf('id="manage-menu"'))
      );
      // An admin account has no devices (services/admin-role.js)
      assert.doesNotMatch(html.slice(0, html.indexOf('</header>')), /href="\/devices"/);
      // Service analytics first and alone, then the groups in order, then
      // My Account (design 2.3)
      const order = [
        ['/admin/analytics', 'Service analytics'],
        ['Accounts and devices'],
        ['/admin/users', 'Accounts'],
        ['/admin/user-devices', 'Devices'],
        ['/admin/data-requests', 'Data requests'],
        ['Alexa and Google'],
        ['/admin/services', 'OAuth services'],
        ['/admin/resend', 'Sync devices to Alexa and Google'],
        ['Operations'],
        ['/admin/tasks', 'Scheduled tasks'],
        ['/my-account', 'My Account'],
      ];
      let at = 0;
      for (const [href, text] of order) {
        const re = text
          ? new RegExp('href="' + href + '"( aria-describedby="menu-g\\d")?>(<svg[^]*?</svg>)?<span>' + text + '<')
          : new RegExp('class="dropdown-header menu-group" id="menu-g\\d">' + href + '<');
        const m = re.exec(menu.slice(at));
        assert.ok(m, 'in order: ' + (text || href));
        at += m.index + m[0].length;
      }
      assert.doesNotMatch(menu, /unused-accounts|admin\/stats/, 'retired items');
      assert.match(menu, /action="\/logout"><input type="hidden" name="_csrf" value="[\w-]{43}"><button class="dropdown-item account-out" type="submit">(<svg[^]*?<\/svg>)?<span>Sign out</);
      assert.match(
        menu,
        /aria-current="page" href="\/admin\/resend"( aria-describedby="menu-g\d")?>(<svg[^]*?<\/svg>)?<span>Sync devices to Alexa and Google</
      );
    }
  );

  // Every page a user or an administrator can open from the header marks
  // one item as the current page: one address in the bar, the same one in
  // the wide-screen menu and in the collapsed menu, never a neighbour too
  const header = (html) => html.slice(0, html.indexOf('</header>'));
  const marked = (html) =>
    [...header(html).matchAll(/<(a|button)\b([^>]*)>/g)]
      .filter((m) => /aria-current="page"/.test(m[2]))
      .map((m) => (m[2].match(/href="([^"]+)"/) || [])[1]);
  const checkPages = async (agent, pages) => {
    for (const [url, expected, copies] of pages) {
      const res = await agent.get(url).set('Accept', 'text/html');
      assert.equal(res.status, 200, url);
      const hrefs = marked(res.text);
      assert.deepEqual([...new Set(hrefs)], [expected], url + ': one item marked');
      assert.equal(hrefs.length, copies, url + ': once in each menu');
    }
  };

  await t.test('every user page marks exactly one header item as current', async () => {
    const agent = await loggedIn();
    await checkPages(agent, [
      ['/', '/', 1],
      // My Devices and My Account: in the wide-screen menu and in the collapsed menu
      ['/devices', '/devices', 2],
      ['/help', '/help', 1],
      ['/help/start/first-device', '/help', 1],
      ['/about', '/about', 1],
      ['/my-account', '/my-account', 2],
    ]);
  });

  await t.test('every Admin page marks exactly one header item as current', async () => {
    const agent = await loggedIn({ admin: true });
    await checkPages(agent, [
      ['/admin/analytics', '/admin/analytics', 2],
      ['/admin/services', '/admin/services', 2],
      ['/admin/users', '/admin/users', 2],
      ['/admin/user-devices', '/admin/user-devices', 2],
      ['/admin/resend', '/admin/resend', 2],
      ['/admin/tasks', '/admin/tasks', 2],
      ['/admin/tasks/inactive-accounts', '/admin/tasks', 2],
      ['/admin/data-requests', '/admin/data-requests', 2],
      ['/my-account', '/my-account', 2],
    ]);
    // The old addresses: Admin opens on Service analytics, Statistics
    // redirects to it, Unused accounts is gone
    assert.equal((await agent.get('/admin')).headers.location, '/admin/analytics');
    const old = await agent.get('/admin/stats');
    assert.equal(old.status, 301);
    assert.equal(old.headers.location, '/admin/analytics');
    assert.equal((await agent.get('/admin/unused-accounts')).status, 404);
  });

  await t.test(
    'touch screens: hover fills only for a hovering pointer, focus is the ring, not the fill',
    async () => {
      const fs = require('fs');
      const path = require('path');
      const css = fs.readFileSync(
        path.join(__dirname, '..', '..', 'src', 'interfaces', 'static', 'css', 'site.css'),
        'utf8'
      );
      // The rules outside any (hover:hover) and (pointer:fine) block
      const outside = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(
        /@media \(hover:hover\) and \(pointer:fine\)\{(?:[^{}]*\{[^{}]*\})*\s*\}/g,
        ''
      );
      const rules = [...outside.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
      const fills = (body) => /background(-color)?:(?!\s*transparent)/.test(body);
      for (const [, selector, body] of rules) {
        for (const s of selector.split(',')) {
          const item = /(\.site-nav \.nav-link|\.site-nav-icon|\.dropdown-item|\.site-nav-cta)/.test(s);
          if (!item || !fills(body)) continue;
          assert.doesNotMatch(s, /:hover/, 'hover fill outside the hover query: ' + s.trim());
          assert.doesNotMatch(s, /:focus(?!-visible)/, 'fill on plain :focus: ' + s.trim());
          assert.doesNotMatch(s, /:focus-visible/, 'focus is the ring: ' + s.trim());
        }
      }
      // Bootstrap fills a menu item on :hover and :focus; that is undone
      assert.match(
        css,
        /\.dropdown-item:hover,\.dropdown-item:focus\{[^}]*background-color:transparent/
      );
      // The keyboard focus ring stays on the header's links, items and buttons
      assert.match(
        css,
        /\.site-nav-icon:focus-visible,[^{]*\.nav-link:focus-visible,\.dropdown-item:focus-visible[^{]*\{outline:2px solid/
      );
    }
  );
  await t.test(
    'Back from the browser cache closes the open header menu',
    async () => {
      const fs = require('fs');
      const path = require('path');
      const vm = require('vm');
      const js = fs.readFileSync(
        path.join(__dirname, '..', '..', 'src', 'interfaces', 'static', 'js', 'site.js'),
        'utf8'
      );
      // site.js with a stand-in for the page: the collapsed menu and its button
      const element = (classes, attrs) => {
        const list = new Set(classes);
        return {
          classList: { add: (c) => list.add(c), remove: (c) => list.delete(c), contains: (c) => list.has(c) },
          attrs: Object.assign({}, attrs),
          setAttribute(n, v) { this.attrs[n] = String(v); },
          getAttribute(n) { return n in this.attrs ? this.attrs[n] : null; },
        };
      };
      const navbar = element(['collapse', 'navbar-collapse', 'show'], {});
      const toggler = element(['navbar-toggler'], { 'aria-expanded': 'true' });
      const on = {};
      const document = {
        body: { appendChild() {} },
        createElement: () => element([], {}),
        getElementById: (id) => (id === 'navbar' ? navbar : null),
        querySelector: (s) => (s === '[data-bs-target="#navbar"]' ? toggler : null),
        querySelectorAll: () => [],
        addEventListener() {},
      };
      const window = {
        addEventListener: (type, fn) => { on[type] = fn; },
        location: { search: '', pathname: '/', hash: '' },
      };
      vm.runInNewContext(js, { document, window, sessionStorage: { getItem: () => null }, setTimeout, clearTimeout });
      assert.equal(typeof on.pageshow, 'function');
      // A first load leaves the menu as it is
      on.pageshow({ persisted: false });
      assert.equal(navbar.classList.contains('show'), true);
      // Restored from the cache: closed, and the button says so
      on.pageshow({ persisted: true });
      assert.equal(navbar.classList.contains('show'), false);
      assert.equal(toggler.getAttribute('aria-expanded'), 'false');
      assert.equal(toggler.classList.contains('collapsed'), true);
    }
  );
};
