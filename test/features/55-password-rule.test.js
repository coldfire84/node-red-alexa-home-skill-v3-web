'use strict';
// The password rule is the one the hint, the help and the message give: at
// least 12 characters, with upper-case and lower-case letters and a number
// or symbol. Nothing else is refused but a line break. Sign-up, the change
// of password (signed in and by the reset code), the page's own check and
// the admin reset script use the same rule.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const request = require('supertest');

const ACCEPTED = ['.Example1234', 'Correct-Horse-42', 'Reset-Horse-Battery-71', 'Abcdefghijk1', 'Abcdefghijk!', 'Two words Here1'];
const REFUSED = ['', 'short', 'Short1!', 'alllowercase1234', 'ALLUPPERCASE1234', 'NoNumbersOrSymbols', 'Example1234\nabc', 'Example1234\rabc', '\nExample1234'];

module.exports = async (t, { app, fixtures, SRC }) => {
  const { SITE_ORIGIN } = fixtures;
  const { PASSWORD: scriptRule } = require(path.join(SRC, '..', 'scripts', 'reset-admin-password'));
  const routeSource = fs.readFileSync(path.join(SRC, 'routes', 'default.js'), 'utf8');
  const routeRule = new RegExp(/let passwordRegExp =\s*\/(.+)\/;/.exec(routeSource)[1]);
  const tag = Date.now().toString(36).slice(-4);
  let n = 0;

  await t.test('one rule everywhere', async () => {
    assert.equal(scriptRule.source, routeRule.source);
    const page = await request(app).get('/change-password');
    assert.equal(page.status, 200);
    const patterns = [...page.text.matchAll(/pattern="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&').replace(/&gt;/g, '>').replace(/&lt;/g, '<'));
    assert.equal(patterns.length, 2);
    for (const p of patterns) assert.equal(p, routeRule.source);
  });

  await t.test('the accepted and refused examples', () => {
    // The page's check is the pattern attribute, which the browser
    // matches against the whole value with the v flag
    const pageRule = new RegExp('^(?:' + routeRule.source + ')$', 'v');
    for (const rule of [routeRule, scriptRule, pageRule]) {
      for (const p of ACCEPTED) assert.ok(rule.test(p), JSON.stringify(p) + ' accepted');
      for (const p of REFUSED) assert.ok(!rule.test(p), JSON.stringify(p) + ' refused');
    }
  });

  await t.test('sign-up with a password starting with a full stop', async () => {
    const res = await request(app)
      .post('/new-user')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .send({ username: 'dotpw' + tag + ++n, email: 'dotpw' + tag + n + '@example.test', country: 'GB', password: '.Example1234' });
    assert.equal(res.status, 201);
  });

  await t.test('a change of password to one starting with a full stop', async () => {
    const user = await fixtures.createUser({ username: 'dotch' + tag });
    const agent = await fixtures.login(app, user);
    const res = await agent
      .post('/change-password')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .send({ currentPassword: fixtures.PASSWORD, password: '.Example1234' });
    assert.equal(res.status, 202);
    const refused = await agent
      .post('/change-password')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .send({ currentPassword: '.Example1234', password: 'alllowercase1234' });
    assert.equal(refused.status, 400);
  });
};
