'use strict';
// Every password field has a Show button (static/js/password-input.js), as
// the GOV.UK Design System's password input: a real button with the text
// Show or Hide, aria-controls naming the field, a polite announcement of
// the change, and the field hidden again when its form is sent. The
// fields say what they hold to browsers and password managers, are never
// spell-checked or capitalised, and take pasted text. Edge's own reveal
// control is hidden so there is only one.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const request = require('supertest');

module.exports = async (t, { app, SRC }) => {
  const views = path.join(SRC, 'interfaces', 'views');
  const files = ['pages', 'fragments'].flatMap((d) =>
    fs.readdirSync(path.join(views, d)).map((f) => path.join(views, d, f))
  );
  const inputs = files.flatMap((f) =>
    [...fs.readFileSync(f, 'utf8').matchAll(/<input[^\n]*type="password"[^\n]*/g)].map((m) => [path.basename(f), m[0]])
  );

  await t.test('every password field says what it holds, unchanged by spelling or capitals', () => {
    assert.ok(inputs.length >= 7, String(inputs.length));
    for (const [where, tag] of inputs) {
      assert.match(tag, /autocomplete="(current-password|new-password)"/, where);
      assert.match(tag, /autocapitalize="none"/, where);
      assert.match(tag, /spellcheck="false"/, where);
      assert.match(tag, /\sid="[^"]+"/, where + ': an id for its button');
      assert.doesNotMatch(tag, /onpaste|maxlength/i, where);
    }
    const byFile = Object.fromEntries(inputs.map(([w, tag]) => [w + ' ' + /id="([^"]+)"/.exec(tag)[1], tag]));
    assert.match(byFile['register.ejs password'], /new-password/);
    assert.match(byFile['login.ejs password'], /current-password/);
    assert.match(byFile['oauth.ejs password'], /current-password/);
    assert.match(byFile['change-password.ejs password'], /new-password/);
    assert.match(byFile['change-password.ejs currentPassword'], /current-password/);
  });

  await t.test('every page loads the Show button script', async () => {
    for (const page of ['/login', '/new-user', '/change-password/abc', '/lost-password']) {
      const res = await request(app).get(page);
      assert.match(res.text, /<script src="\/static\/js\/password-input\.js\?v=[0-9a-f]{12}"><\/script>/, page);
    }
    const js = await request(app).get('/static/js/password-input.js');
    assert.equal(js.status, 200);
  });

  await t.test('the button is a real button that shows, hides and says so', () => {
    const script = fs.readFileSync(path.join(SRC, 'interfaces', 'static', 'js', 'password-input.js'), 'utf8');
    assert.match(script, /createElement\('button'\)/);
    assert.match(script, /button\.type = 'button'/);
    assert.match(script, /setAttribute\('aria-controls', input\.id\)/);
    assert.match(script, /setAttribute\('aria-live', 'polite'\)/);
    assert.match(script, /input\.type = on \? 'text' : 'password'/);
    assert.match(script, /form\.addEventListener\('submit'/);
    assert.match(script, /pageshow/);
    assert.doesNotMatch(script, /innerHTML/);
    const css = fs.readFileSync(path.join(SRC, 'interfaces', 'static', 'css', 'site.css'), 'utf8');
    assert.match(css, /input\[type=password\]::-ms-reveal/);
  });

  await t.test('the button\'s words in every language', () => {
    const i18n = require(path.join(SRC, 'services', 'i18n'));
    const en = i18n.clientMessages('en').messages.client;
    assert.equal(en.showPassword, 'Show');
    assert.equal(en.hidePassword, 'Hide');
    assert.equal(en.passwordShown, 'Your password is visible');
    assert.equal(en.passwordHidden, 'Your password is hidden');
    for (const { code } of i18n.LANGUAGES) {
      if (code.startsWith('en')) continue;
      const c = i18n.clientMessages(code).messages.client;
      for (const k of ['showPassword', 'hidePassword', 'passwordShown', 'passwordHidden'])
        assert.notEqual(c[k], en[k], code + ' ' + k);
    }
  });
};
