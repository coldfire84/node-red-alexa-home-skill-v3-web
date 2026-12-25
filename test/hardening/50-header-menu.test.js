'use strict';
// The header (fragments/header.ejs): the menu that collapses below 1200 px;
// the current page marked; account and admin items grouped.
const assert = require('assert/strict');
const request = require('supertest');

module.exports = async (t, { app, fixtures }) => {
  const page = async (agent, url) =>
    (await agent.get(url).set('Accept', 'text/html')).text;
  const loggedIn = async (overrides) => {
    const user = await fixtures.createUser(overrides);
    if (overrides && overrides.superuser)
      await fixtures.Account.updateOne(
        { _id: user._id },
        { $set: { superuser: true } }
      );
    const agent = request.agent(app);
    await agent
      .post('/login')
      .type('form')
      .send({ username: user.username, password: fixtures.PASSWORD });
    return agent;
  };

  await t.test('the menu collapses below 1200 px', async () => {
    const html = await page(request(app), '/about');
    assert.match(html, /class="navbar navbar-expand-xl/);
    assert.match(html, /<a class="navbar-brand notranslate" href="\/">/);
    assert.match(
      html,
      /id="google_translate_element"/,
      'the language slot stays'
    );
  });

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
    // The documentation opens in a new tab, and says so
    assert.match(
      html,
      /href="https:\/\/docs\.cb-net\.co\.uk" target="_blank" rel="noopener">Documentation.*\(opens in a new tab\)/
    );
  });

  await t.test('logged out: Log in and Register', async () => {
    const html = await page(request(app), '/about');
    assert.match(html, /href="\/login">Log in</);
    assert.match(html, /href="\/new-user">Register</);
    assert.doesNotMatch(html, /href="\/logout"/);
  });

  await t.test(
    'a user: My Devices, My Account and Log out together, the current one marked',
    async () => {
      const agent = await loggedIn();
      const html = await page(agent, '/devices');
      assert.match(
        html,
        /<button id="account-menu" class="btn nav-link dropdown-toggle active"/
      );
      const menu = html.slice(
        html.indexOf('id="account-menu"'),
        html.indexOf('</ul>', html.indexOf('id="account-menu"'))
      );
      assert.match(menu, /Signed in as/);
      assert.match(
        menu,
        /class="dropdown-item active" aria-current="page" href="\/devices">My Devices</
      );
      assert.match(
        menu,
        /class="dropdown-item" href="\/my-account">My Account</
      );
      assert.match(menu, /href="\/logout">Log out</);
      assert.doesNotMatch(html, /href="\/admin\//, 'no admin items');
    }
  );

  await t.test(
    'an administrator: the Manage menu, with the sync page and Log out',
    async () => {
      const agent = await loggedIn({ superuser: true });
      const html = await page(agent, '/admin/resend');
      assert.match(
        html,
        /<button id="manage-menu" class="btn nav-link dropdown-toggle active"/
      );
      const menu = html.slice(
        html.indexOf('id="manage-menu"'),
        html.indexOf('</ul>', html.indexOf('id="manage-menu"'))
      );
      for (const [href, text] of [
        ['/admin/stats', 'Statistics'],
        ['/admin/services', 'OAuth Services'],
        ['/admin/users', 'All Users'],
        ['/admin/user-devices', 'All Devices'],
        ['/logout', 'Log out'],
      ])
        assert.match(menu, new RegExp('href="' + href + '">' + text + '<'));
      assert.match(
        menu,
        /aria-current="page" href="\/admin\/resend">Sync devices to Alexa and Google</
      );
    }
  );
};
