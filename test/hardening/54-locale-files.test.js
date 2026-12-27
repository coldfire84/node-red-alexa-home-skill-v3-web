'use strict';
// The message files (src/locales): every language has every message (a
// regional file only the ones that differ), with the same placeholders and
// markup as English, the plural forms the language needs, and no English
// left untranslated (test/locale-check.js).
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { SRC }) => {
  const { check, codes } = require(path.join(__dirname, '..', 'locale-check.js'));
  const i18n = require(path.join(SRC, 'services', 'i18n'));

  await t.test('there is a message file for every language', () => {
    const files = new Set(codes());
    for (const { code } of i18n.LANGUAGES) {
      if (code === 'en') continue;
      const base = code.split('-')[0];
      assert.ok(files.has(code) || files.has(base), code);
    }
    assert.deepEqual(codes().sort(), ['da', 'de', 'en-US', 'es', 'es-MX', 'fi', 'fr', 'it', 'ja', 'lt', 'lv', 'nb', 'pl', 'pt', 'pt-PT', 'sv']);
  });

  for (const code of codes()) {
    await t.test(code + ': every message, translated, with its placeholders and markup', () => {
      assert.equal(check(code).join('\n'), '');
    });
  }

  await t.test('each language renders its own messages, falling back by region', () => {
    const en = i18n.translator('en').t('errors.notFound.text');
    for (const { code } of i18n.LANGUAGES) {
      if (code.split('-')[0] === 'en') continue;
      assert.notEqual(i18n.translator(code).t('errors.notFound.text'), en, code);
    }
    assert.equal(i18n.translator('es-MX').t('login.heading'), i18n.translator('es-ES').t('login.heading'), 'es-MX takes what it does not change from Spanish');
    // US English: UK English with US spelling and words, nothing else
    assert.equal(i18n.translator('en-US').t('errors.notFound.text'), en);
    assert.equal(i18n.translator('en').t('landing.types.heading'), 'Customisable devices');
    assert.equal(i18n.translator('en-US').t('landing.types.heading'), 'Customizable devices');
    assert.equal(i18n.translator('en-US').t('deviceForm.types.SMARTPLUG'), 'Smart plug / outlet');
    assert.equal(i18n.translator('en').formatDate(Date.UTC(2026, 11, 22)), '22 December 2026');
    assert.equal(i18n.translator('en-US').formatDate(Date.UTC(2026, 11, 22)), 'December 22, 2026');
  });
};
