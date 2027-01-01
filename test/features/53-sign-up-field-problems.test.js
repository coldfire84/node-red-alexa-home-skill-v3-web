'use strict';
// A failed sign-up follows the GOV.UK Design System's validation pattern:
// the form is checked on the server when it is sent; the page lists every
// problem in a summary at the top ("There is a problem", focus moved
// there, each a link to its field), shows each again above its field with
// a hidden "Error:" before it, marks the field invalid and puts "Error:"
// before the page title. The page asks for JSON ({ errors: [{ field,
// message }] }); other clients get the first problem as text, as before.
// No answer depends on whether the address has an account.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const request = require('supertest');

module.exports = async (t, { app, fixtures, SRC }) => {
  // The sign-up form of earlier releases, kept behind the flag
  // email-first-sign-up (63-email-first-sign-up tests the new one)
  const legacyForm = require('../flags');
  legacyForm.set('email-first-sign-up', 'off');
  const { SITE_ORIGIN, PASSWORD } = fixtures;
  const tag = Date.now().toString(36).slice(-4);
  let n = 0;
  const fresh = () => 'field' + tag + ++n + '@example.test';
  const send = (fields, json = true) => {
    const req = request(app)
      .post('/new-user')
      .set('Origin', SITE_ORIGIN)
      .type('form');
    if (json) req.set('Accept', 'application/json');
    return req.send(fields);
  };
  const signUp = (fields, json) =>
    send(
      Object.assign(
        {
          username: 'field' + tag + ++n,
          email: fresh(),
          country: 'GB',
          password: PASSWORD,
        },
        fields
      ),
      json
    );
  const taken = await fixtures.createUser({ username: 'fieldtaken' + tag });

  await t.test('an empty form: every field, in the form\'s order', async () => {
    const res = await send({});
    assert.equal(res.status, 400);
    assert.deepEqual(res.body, {
      errors: [
        { field: 'username', message: 'Enter a username.' },
        { field: 'email', message: 'Enter your email address.' },
        { field: 'country', message: 'Choose a country.' },
        { field: 'password', message: 'Enter a password.' },
      ],
    });
  });

  const cases = [
    ['a short username', { username: 'ab' }, 'username', 'Username must be 5 to 15 characters.'],
    ['a long username', { username: 'abcdefghijklmnop' }, 'username', 'Username must be 5 to 15 characters.'],
    ['a username with an underscore', { username: 'ab_cde' }, 'username', 'Username can only contain lower-case letters a-z, numbers 0-9 and hyphens.'],
    ['a username with an upper-case letter', { username: 'Abcdef' }, 'username', 'Username can only contain lower-case letters a-z, numbers 0-9 and hyphens.'],
    ['two hyphens in a row', { username: 'ab--cd' }, 'username', 'Username must start and end with a letter or number, with no two hyphens in a row.'],
    ['a leading hyphen', { username: '-abcde' }, 'username', 'Username must start and end with a letter or number, with no two hyphens in a row.'],
    ['an email address in the wrong format', { email: 'not-an-address' }, 'email', 'Enter an email address in the right format, with an @ sign and a domain.'],
    ['an unknown country', { country: 'ZZ' }, 'country', 'Choose a country.'],
    ['a weak password', { password: 'short' }, 'password', 'Use 15 to 128 characters for the password.'],
  ];
  for (const [what, fields, field, message] of cases) {
    await t.test(what + ': a problem for the ' + field + ' field', async () => {
      const res = await signUp(fields);
      assert.equal(res.status, 400);
      assert.deepEqual(res.body, { errors: [{ field, message }] });
    });
  }

  await t.test('problems in several fields are all listed', async () => {
    const res = await signUp({ username: '-x-', email: 'nope', password: 'short' });
    assert.deepEqual(
      res.body.errors.map((e) => e.field),
      ['username', 'email', 'password']
    );
  });

  await t.test('a taken username, whether or not the address has an account', async () => {
    const known = await signUp({ username: taken.username, email: taken.email });
    const unknown = await signUp({ username: taken.username });
    for (const res of [known, unknown]) {
      assert.equal(res.status, 409);
      assert.deepEqual(res.body, {
        errors: [{ field: 'username', message: 'This username is taken. Choose another one.' }],
      });
    }
  });

  await t.test('a new account answers as before', async () => {
    const res = await signUp({});
    assert.equal(res.status, 201);
  });

  await t.test('other clients get the first problem as text, as before', async () => {
    const format = await signUp({ username: 'ab--cd' }, false);
    assert.equal(format.status, 400);
    assert.match(format.headers['content-type'], /^text\/plain/);
    assert.equal(format.text, 'The username is not in the right format.');
    const missing = await send({ username: 'nofield' + tag, email: fresh() }, false);
    assert.equal(missing.status, 400);
    assert.equal(missing.text, 'Fill in all the fields.');
    const taken2 = await signUp({ username: taken.username }, false);
    assert.equal(taken2.status, 409);
    assert.equal(taken2.text, 'This username is taken. Choose another one.');
  });

  await t.test('other clients: the first problem in the order they had before', async () => {
    // password, email address, username, country
    const bad = { username: '-x-', email: 'nope', country: 'ZZ', password: 'short' };
    const text = (fields) => signUp(fields, false).then((res) => {
      assert.equal(res.status, 400);
      assert.match(res.headers['content-type'], /^text\/plain/);
      return res.text;
    });
    const complexity = 'Use 15 to 128 characters for the password.';
    assert.equal(await text(bad), complexity);
    assert.equal(await text(Object.assign({}, bad, { password: PASSWORD })), 'The email address is not in the right format.');
    assert.equal(await text({ username: '-x-', country: 'ZZ' }), 'The username is not in the right format.');
    assert.equal(await text({ country: 'ZZ' }), 'Choose a country.');
  });

  await t.test('the page: every problem, in the form\'s order', async () => {
    const res = await signUp({ username: '-x-', email: 'nope', country: 'ZZ', password: 'short' });
    assert.equal(res.status, 400);
    assert.deepEqual(
      res.body.errors.map((e) => e.field),
      ['username', 'email', 'country', 'password']
    );
  });

  await t.test('a failed country lookup: problems with the fields first, then a failure', async () => {
    const countries = require(require.resolve('countries-api', { paths: [SRC] }));
    const original = countries.findByCountryCode;
    try {
      for (const fail of [async () => ({ statusCode: 500 }), async () => { throw new Error('store down'); }]) {
        countries.findByCountryCode = fail;
        const page = await signUp({ username: '-x-', password: 'short' });
        assert.equal(page.status, 400);
        assert.deepEqual(page.body.errors.map((e) => e.field), ['username', 'password']);
        const other = await signUp({ email: 'nope' }, false);
        assert.equal(other.status, 400);
        assert.equal(other.text, 'The email address is not in the right format.');
        const none = await signUp({});
        assert.equal(none.status, 500);
      }
    } finally {
      countries.findByCountryCode = original;
    }
  });

  await t.test('the form: a summary at the top, a place above each field, no checks in the page', async () => {
    const res = await request(app).get('/new-user');
    assert.equal(res.status, 200);
    const html = res.text;
    assert.match(
      html,
      /<div class="problem-summary" id="register-problems" tabindex="-1" data-prefix="Error:" hidden>\s*<div role="alert">\s*<h2 class="problem-summary-title">There is a problem<\/h2>\s*<ul class="problem-summary-list" id="register-problem-list"><\/ul>/
    );
    const form = /<form[^>]*id="form-register"[^>]*>([\s\S]*?)<\/form>/.exec(html)[1];
    assert.ok(form.indexOf('id="register-problems"') < form.indexOf('<h1>'), 'above the heading');
    for (const id of ['username', 'email', 'country', 'password']) {
      assert.match(
        html,
        // The country field is a select, with its flag before it
        new RegExp('<label for="' + id + '">[^<]*</label>\\s*<p class="field-problem" id="' + id + '-problem" hidden></p>\\s*(<div class="country-field">\\s*<span[^>]*></span>\\s*)?<(input|select)[^>]*id="' + id + '"'),
        id
      );
    }
    assert.doesNotMatch(form, /\srequired\b|\spattern=/, 'checked on the server');
    assert.doesNotMatch(html, /id="register-problem"/, 'no box at the bottom');
    assert.match(form, /id="username"[^>]*autocomplete="username"/);
    assert.match(form, /id="email"[^>]*type="email"|type="email"[^>]*id="email"/);
    assert.match(form, /id="password"[^>]*autocomplete="new-password"/);
  });

  await t.test('the page shows the problems as the pattern says', () => {
    const script = fs.readFileSync(
      path.join(SRC, 'interfaces', 'static', 'js', 'register.js'),
      'utf8'
    );
    assert.match(script, /setRequestHeader\('Accept', 'application\/json'\)/);
    assert.match(script, /summary\.focus\(\)/);
    assert.match(script, /document\.title = prefix \+ ' ' \+ title/);
    assert.match(script, /setAttribute\('aria-invalid', 'true'\)/);
    assert.match(script, /hidden\.className = 'visually-hidden'/);
    assert.match(script, /a\.href = '#' \+ p\.field/);
    assert.match(script, /getElementById\('password'\)\.value = ''/);
    assert.doesNotMatch(script, /checkValidity|innerHTML/);
  });
  legacyForm.reset();
};
