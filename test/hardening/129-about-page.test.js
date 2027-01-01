'use strict';
// The About page points to the full Privacy Policy with one short
// paragraph, rather than repeating it (the policy covers cookies too), and
// no longer names the project it grew out of many years ago.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

const LANGUAGES = [
  'da',
  'de',
  'en-us',
  'es-es',
  'es-mx',
  'fi',
  'fr',
  'it',
  'ja',
  'lt',
  'lv',
  'nb',
  'pl',
  'pt-br',
  'pt-pt',
  'sv',
];

module.exports = async (t, { app, SRC }) => {
  await t.test(
    'one privacy paragraph, then the link to the policy',
    async () => {
      const res = await request(app).get('/about');
      assert.equal(res.status, 200);
      assert.match(
        res.text,
        /The Privacy Policy explains what we hold about you, why we hold it, how long we keep it and your rights\. We do not use analytics or advertising, and we do not sell your data\.<\/p>\s*<p>Read the full <a href="\/privacy">Privacy Policy<\/a>\.<\/p>/
      );
      assert.doesNotMatch(res.text, /Cookies keep you signed in/);
      assert.doesNotMatch(res.text, /Server logs with IP addresses/);
    }
  );

  await t.test('no origins line, in any language', async () => {
    for (const lang of [''].concat(LANGUAGES)) {
      const page = (lang ? '/' + lang : '') + '/about';
      const res = await request(app).get(page);
      assert.equal(res.status, 200, page);
      assert.doesNotMatch(res.text, /hardill/i, page);
      assert.doesNotMatch(
        res.text,
        /about\.(origins|cookiesSummary|privacySummary)/,
        page
      );
    }
  });

  await t.test('the removed messages are gone from every locale', () => {
    const dir = path.join(SRC, 'locales');
    for (const name of require('fs')
      .readdirSync(dir)
      .filter((f) => f.endsWith('.json') && f !== 'glossary.json')) {
      const about =
        JSON.parse(require('fs').readFileSync(path.join(dir, name), 'utf8'))
          .about || {};
      assert.equal(about.origins, undefined, name);
      assert.equal(about.cookiesSummary, undefined, name);
    }
  });
};
