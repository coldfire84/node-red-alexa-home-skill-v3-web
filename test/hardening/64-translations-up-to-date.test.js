'use strict';
// Translations kept in step with the English (scripts/lib/translations.js,
// docs/translation.md): a message whose English changed since it was
// translated fails here until the translation is updated and marked, or
// allowed in src/locales/.source/stale-allowed.json; translated help must
// use the site's own labels, not the English ones (src/locales/glossary.json).
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t) => {
  const T = require(
    path.join(__dirname, '..', '..', 'scripts', 'lib', 'translations.js')
  );
  const data = T.load();

  for (const file of T.FILES.filter((f) => !T.isRegional(f))) {
    await t.test(
      file + ': no message changed in English since it was translated',
      () => {
        const keys = T.blockingStale(data, file);
        assert.equal(
          keys.length,
          0,
          file +
            '.json: ' +
            keys.length +
            ' message(s) are stale or not recorded: ' +
            keys.slice(0, 20).join(', ') +
            (keys.length > 20 ? ', ...' : '') +
            '.\n' +
            'Update the translations, then run: npm run i18n:mark -- ' +
            file +
            ' ' +
            keys.slice(0, 20).join(' ') +
            '\n' +
            'To release with the English change not yet translated, add the keys under "' +
            file +
            '" in src/locales/.source/stale-allowed.json.\n' +
            'npm run i18n:status lists them all.'
        );
      }
    );
  }

  await t.test(
    'a change to the English makes its translations stale, and marking clears it',
    () => {
      // Drafts waiting for review stay allowed (stale-allowed.json)
      const drafts = data.allowed.de || [];
      const copy = {
        en: Object.assign({}, data.en),
        files: data.files,
        records: data.records,
        allowed: { de: drafts },
      };
      copy.en['devices.add'] = 'Add a device';
      const stale = () =>
        T.messageStatus(copy, 'de').stale.filter((k) => !drafts.includes(k));
      assert.deepEqual(stale(), ['devices.add']);
      assert.deepEqual(T.blockingStale(copy, 'de'), ['devices.add']);
      // A regional file only tracks its own messages
      assert.deepEqual(T.messageStatus(copy, 'en-US').stale, []);
      copy.allowed = { de: drafts.concat('devices.add') };
      assert.deepEqual(T.blockingStale(copy, 'de'), []);
      copy.records = Object.assign({}, data.records, {
        de: T.marked(copy, 'de', ['devices.add']),
      });
      assert.deepEqual(stale(), []);
      assert.equal(copy.records.de['devices.add'], T.hash('Add a device'));
    }
  );

  await t.test(
    'a new translation without a record, a missing one and an orphaned one are found',
    () => {
      const de = Object.assign({}, data.files.de, { 'devices.gone': 'Weg' });
      delete de['devices.edit'];
      const record = Object.assign({}, data.records.de);
      delete record['nav.help'];
      const s = T.messageStatus(
        { en: data.en, files: { de }, records: { de: record }, allowed: {} },
        'de'
      );
      // Drafts waiting for review (stale-allowed.json) are unrecorded too
      const drafts = new Set(data.allowed.de || []);
      assert.deepEqual(
        s.unrecorded.filter((k) => !drafts.has(k)),
        ['nav.help']
      );
      assert.deepEqual(s.missing, ['devices.edit']);
      assert.deepEqual(s.orphaned, ['devices.gone']);
      // Plural forms English does not have (Polish _few, _many) follow _other
      assert.equal(
        T.englishFor(data.en, 'devices.rooms_few'),
        data.en['devices.rooms_other']
      );
    }
  );

  const glossary = T.glossary();
  const help = T.readHelp();

  await t.test('every glossary term is an English message', () => {
    assert.ok(T.glossaryKeys(glossary, data.en).length > 50);
  });

  await t.test(
    'translated help uses the labels of its language, not the English ones',
    () => {
      assert.equal(T.helpLabelErrors(glossary, data.en, help).join('\n'), '');
    }
  );

  await t.test(
    'the label check finds an English label left in a translation',
    () => {
      const sample = {
        de: {
          'account/x': T.parseArticle(
            '---\ntitle: x\n---\nWählen Sie **Remove the links** oder **Verbindungen entfernen**, dann **Deploy**.\n\n~~~json\n{"a": "**My Devices**"}\n~~~\n'
          ),
        },
        en: {
          'account/x': T.parseArticle(
            '---\ntitle: x\n---\nChoose **Delete Tokens**, **Remove the links**, **Deploy** or **Fix:** it.\n'
          ),
        },
      };
      const errors = T.helpLabelErrors(glossary, data.en, sample);
      assert.equal(errors.length, 1, errors.join('\n'));
      assert.match(
        errors[0],
        /^de\/account\/x\.md:4: \*\*Remove the links\*\* is the English label; de says "Verbindungen entfernen" \(account\.deleteTokens\)/
      );
      const warnings = T.helpLabelWarnings(glossary, data.en, sample);
      assert.deepEqual(warnings, [
        'en/account/x.md:4: **Delete Tokens** is not a site label',
      ]);
    }
  );
};
