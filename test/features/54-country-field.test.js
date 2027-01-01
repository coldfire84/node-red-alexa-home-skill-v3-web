'use strict';
// The country field on the sign-up form, My Account and the admin
// account dialog is a native select: it opens and
// changes from the keyboard, browsers fill it in by its autocomplete token,
// and the code the form sends is the option it shows. Its options are the
// countries the server accepts, named in the page's language; no country
// is chosen until the person chooses one, and the server still answers
// "Choose a country." without one.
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
  const { CODES } = require(path.join(SRC, 'services', 'countries'));
  const page = async (url, cookie) => {
    const req = request(app).get(url).set('Cookie', cookie || 'lang=en');
    const res = await req;
    assert.equal(res.status, 200, url);
    return res.text;
  };
  const selectOf = (html) => {
    const m = /<select id="country"([^>]*)>([\s\S]*?)<\/select>/.exec(html);
    assert.ok(m, 'a select with the id country');
    const options = [...m[2].matchAll(/<option value="([^"]*)"( selected)?>([^<]*)<\/option>/g)].map((o) => ({
      value: o[1],
      selected: Boolean(o[2]),
      text: o[3],
    }));
    return { attrs: m[1], options };
  };

  await t.test('sign-up: a select named country with autocomplete="country"', async () => {
    const html = await page('/new-user');
    const { attrs } = selectOf(html);
    assert.match(attrs, /name="country"/);
    assert.match(attrs, /autocomplete="country"/);
    assert.match(attrs, /aria-describedby="countryHelpBlock"/);
    assert.match(html, /<label for="country">/);
    assert.doesNotMatch(html, /country_code/, 'no hidden code field that could differ from the field');
  });

  await t.test('sign-up: no country chosen until the person chooses one', async () => {
    const { options } = selectOf(await page('/new-user'));
    assert.deepEqual(options[0], { value: '', selected: true, text: 'Choose a country' });
    assert.equal(options.filter((o) => o.selected).length, 1);
  });

  await t.test('sign-up: one option for each country the server accepts, in order', async () => {
    const { options } = selectOf(await page('/new-user'));
    const codes = options.slice(1).map((o) => o.value);
    assert.deepEqual([...codes].sort(), [...CODES].sort());
    const names = options.slice(1).map((o) => o.text);
    assert.ok(names.includes('United Kingdom') && names.includes('Germany'));
    assert.deepEqual(names, [...names].sort(new Intl.Collator('en').compare));
  });

  await t.test('sign-up: country names in the page language', async () => {
    const { options } = selectOf(await page('/de/new-user', 'lang=de'));
    const gb = options.find((o) => o.value === 'GB');
    assert.equal(gb.text, 'Vereinigtes Königreich');
  });

  await t.test('sign-up: the flag is decoration, hidden from assistive technology', async () => {
    const html = await page('/new-user');
    assert.match(html, /<span class="country-flag" aria-hidden="true"><\/span>/);
    assert.match(html, /<script src="\/static\/js\/country-field.js(?:\?v=[0-9a-f]{12})?"><\/script>/);
  });

  await t.test('sign-up: register.js sends the select\'s own value', () => {
    const js = fs.readFileSync(path.join(SRC, 'interfaces', 'static', 'js', 'register.js'), 'utf8');
    assert.match(js, /document\.getElementById\('country'\)\.value/);
    assert.doesNotMatch(js, /country_code|countrySelect/);
  });

  let n = 0;
  const tag = Date.now().toString(36).slice(-5);
  const signUp = (country, username = 'cf' + tag + ++n) =>
    request(app)
      .post('/new-user')
      .set('Origin', SITE_ORIGIN)
      .set('Accept', 'application/json')
      .type('form')
      .send({ username, email: username + '@example.test', country, password: PASSWORD });

  await t.test('sign-up: without a country the field shows "Choose a country."', async () => {
    for (const country of ['', 'United States', 'ZZ']) {
      const res = await signUp(country);
      assert.equal(res.status, 400, JSON.stringify(country));
      assert.deepEqual(res.body, { errors: [{ field: 'country', message: 'Choose a country.' }] });
    }
  });

  // A signed-in page, as an agent from fixtures.login
  const pageAs = async (agent, url) => {
    const res = await agent.get(url);
    assert.equal(res.status, 200, url);
    return res.text;
  };

  await t.test('My Account: the account\'s country is chosen, in the same select', async () => {
    const user = await fixtures.createUser();
    await fixtures.Account.updateOne({ _id: user._id }, { $set: { country: 'DE' } });
    const html = await pageAs(await fixtures.login(app, user), '/my-account');
    const { attrs, options } = selectOf(html);
    assert.match(attrs, /autocomplete="country"/);
    assert.match(attrs, /\srequired/);
    assert.deepEqual(options.filter((o) => o.selected).map((o) => o.value), ['DE']);
    assert.match(html, /<div class="country-field has-flag">\s*<span class="country-flag de" aria-hidden="true">/);
    assert.doesNotMatch(html, /country_code|countrySelect/);
  });

  await t.test('My Account: a country the list does not have shows none chosen', async () => {
    const user = await fixtures.createUser();
    await fixtures.Account.updateOne({ _id: user._id }, { $set: { country: 'Unknown' } });
    const { options } = selectOf(await pageAs(await fixtures.login(app, user), '/my-account'));
    assert.deepEqual(options.filter((o) => o.selected).map((o) => o.value), ['']);
  });

  await t.test('admin accounts: the Edit dialog has the same select, in English, not filled in by the browser', async () => {
    const admin = await fixtures.createUser({ admin: true });
    const html = await pageAs(await fixtures.login(app, admin), '/admin/users');
    const { attrs, options } = selectOf(html);
    assert.match(attrs, /autocomplete="off"/);
    assert.equal(options[0].text, 'Choose a country');
    assert.equal(options.find((o) => o.value === 'DE').text, 'Germany');
    assert.doesNotMatch(html, /country_code|countrySelect/);
  });

  await t.test('the old country plugin is gone', () => {
    for (const f of ['js/countrySelect.js', 'js/countrySelect.min.js', 'css/countrySelect.css'])
      assert.equal(fs.existsSync(path.join(SRC, 'interfaces', 'static', f)), false, f);
  });

  await t.test('sign-up: an option\'s value is accepted as it is', async () => {
    const username = 'cf' + tag + 'de';
    const res = await signUp('DE', username);
    assert.equal(res.status, 201);
    const saved = await fixtures.Account.findOne({ username }).lean();
    assert.equal(saved.country, 'DE');
  });
  legacyForm.reset();
};
