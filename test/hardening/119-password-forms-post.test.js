'use strict';
// Every form with a password field is sent with POST: if the page script
// does not load, the browser's own submit never puts what was typed in the
// address. Without the session's token (services/csrf.js), a signed-in
// native submit is refused.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const request = require('supertest');

const FORM = /<form\b([^>]*)>([\s\S]*?)<\/form>/gi;
const passwordForms = (html) =>
  [...html.matchAll(FORM)].filter((m) => /type=["']password["']/i.test(m[2])).map((m) => m[1]);
const isPost = (attrs) => /\smethod=["']post["']/i.test(' ' + attrs);

module.exports = async (t, { app, fixtures, SRC }) => {
  // The sign-up form of earlier releases, kept behind the flag
  // email-first-sign-up (63-email-first-sign-up checks the new one)
  const legacyForm = require('../flags');
  legacyForm.set('email-first-sign-up', 'off');
  const { SITE_ORIGIN } = fixtures;

  await t.test('every template form with a password field has method=post', () => {
    const views = path.join(SRC, 'interfaces', 'views');
    const files = fs.readdirSync(views, { recursive: true }).filter((f) => f.endsWith('.ejs'));
    // The sign-up and sign-in fields are fragments included in a page's form
    const text = (f) =>
      fs.readFileSync(path.join(views, f), 'utf8').replace(/<%-\s*include\('\.\.\/fragments\/(register|login)'\);?\s*-?%>/g, (m, name) =>
        fs.readFileSync(path.join(views, 'fragments', name + '.ejs'), 'utf8')
      );
    let checked = 0;
    for (const f of files) {
      for (const attrs of passwordForms(text(f))) {
        assert.ok(isPost(attrs), f + ': <form' + attrs + '>');
        checked++;
      }
    }
    // Sign-in, sign-up, change of password, My Account, account linking
    assert.ok(checked >= 5, 'forms checked: ' + checked);
  });

  const user = await fixtures.createUser({ username: 'postforms' + Date.now().toString(36).slice(-4) });
  const agent = await fixtures.login(app, user);
  const pages = [
    ['/login', request(app)],
    ['/new-user', request(app)],
    ['/change-password', request(app)],
    ['/change-password', agent],
    ['/my-account', agent],
  ];
  for (const [url, client] of pages) {
    await t.test(url + (client === agent ? ' (signed in)' : '') + ': its password form is sent with POST', async () => {
      const res = await client.get(url);
      assert.equal(res.status, 200);
      const forms = passwordForms(res.text);
      assert.ok(forms.length >= 1);
      for (const attrs of forms) {
        assert.ok(isPost(attrs), '<form' + attrs + '>');
        const action = /\saction="([^"]*)"/.exec(attrs);
        if (action) assert.doesNotMatch(action[1], /\?/);
      }
    });
  }

  await t.test('the sign-up and change of password forms are sent to their routes', async () => {
    assert.match((await request(app).get('/new-user')).text, /<form[^>]*id="form-register"[^>]*action="\/new-user"/);
    assert.match((await request(app).get('/change-password')).text, /<form[^>]*id="form-changePassword"[^>]*action="\/change-password"/);
  });

  await t.test('a signed-in native submit without the token is refused', async () => {
    agent.csrf = false;
    try {
      for (const url of ['/change-password', '/my-account']) {
        const res = await agent.post(url).set('Origin', SITE_ORIGIN).type('form').send({ currentPassword: fixtures.PASSWORD, password: 'Another-Horse-43', verify: 'Another-Horse-43' });
        assert.equal(res.status, 403, url);
      }
    } finally {
      agent.csrf = true;
    }
  });
  legacyForm.reset();
};
