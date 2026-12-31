'use strict';
// Plain copy: the words and patterns that docs/design/writing.md rules out
// do not appear in what users read (the English messages, the page
// templates and the English help) or in the operations docs. Translations
// follow the English, so the English is what is checked.
//
// EXISTING lists text that predates this check. The list may only shrink:
// rewrite the text (and its translations), then remove its entry.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const DASH = String.fromCharCode(0x2014);
const QUOTE = String.fromCharCode(0x2019);
const WORDS = [
  'seamless',
  'seamlessly',
  'effortless',
  'effortlessly',
  'robust',
  'leverage',
  'leverages',
  'leveraging',
  'empower',
  'empowers',
  'ensure',
  'ensures',
  'delve',
  'delves',
  'crucial',
  'streamline',
  'streamlined',
  'simply',
  'just',
];
const PATTERNS = [
  [
    'whether you are',
    new RegExp("\\bwhether you(?:'|" + QUOTE + '| a)re\\b', 'i'),
  ],
  ['not only ... but', /\bnot only\b[^.]*\bbut\b/i],
  ['exclamation mark', /[A-Za-z)][!](?:\s|$|<)/],
  ['dash chain', new RegExp(DASH + '[^' + DASH + ']*' + DASH)],
];
const EXISTING = new Set([
  'en.json devices.warning: exclamation mark',
  'en.json devices.verifyWarning: exclamation mark',
  'en.json devices.linkWarning: exclamation mark',
  'en.json client.accountSaveFailed: exclamation mark',
  'en.json client.emailCountryRequired: ensure',
  'en.json client.emailCountryRequired: exclamation mark',
  'en.json client.nothingChanged: exclamation mark',
  'en.json client.confirmDeleteTokens: exclamation mark',
  'en.json client.confirmDeleteAccount: exclamation mark',
  'en.json api.renderFailed: exclamation mark',
  'en.json api.uniqueNames: ensure',
  'en.json api.uniqueNames: exclamation mark',
  'en.json api.lockPin: exclamation mark',
  'en.json api.createFailed: exclamation mark',
  'en.json api.accountNotFound: exclamation mark',
  'en.json api.emailUnusable: exclamation mark',
  'en.json api.accountUpdateFailed: exclamation mark',
  'src/content/help/en/troubleshoot/not-responding.md: question heading',
  'src/interfaces/views/pages/admin-stats.ejs: dash chain',
  'docs/operations/inactive-accounts.md: just',
]);

const flat = (o, p = '') =>
  Object.entries(o).flatMap(([k, v]) =>
    v && typeof v === 'object' ? flat(v, p + k + '.') : [[p + k, String(v)]]
  );
const walk = (dir) =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) =>
      e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]
    );
const rel = (f) => path.relative(ROOT, f).split(path.sep).join('/');
// Page text without code, scripts, styles and tags
const pageText = (source) =>
  source
    .replace(/<%[\s\S]*?%>/g, ' ')
    .replace(/<script[\s\S]*?<\/script>/g, ' ')
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<[^>]+>/g, ' ');
// Markdown without code blocks and inline code
const TICK = String.fromCharCode(96);
const proseOf = (source) =>
  source
    .replace(
      new RegExp(TICK + TICK + TICK + '[\\s\\S]*?' + TICK + TICK + TICK, 'g'),
      ' '
    )
    .replace(new RegExp(TICK + '[^' + TICK + '\\n]*' + TICK, 'g'), ' ');

/** The texts to check, as [where, text, kind]. */
function texts() {
  const out = [];
  const en = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'src', 'locales', 'en.json'), 'utf8')
  );
  for (const [key, value] of flat(en))
    out.push(['en.json ' + key, value, 'ui']);
  for (const f of walk(path.join(ROOT, 'src', 'interfaces', 'views')))
    if (f.endsWith('.ejs'))
      out.push([rel(f), pageText(fs.readFileSync(f, 'utf8')), 'ui']);
  for (const f of walk(path.join(ROOT, 'src', 'content', 'help', 'en')))
    if (f.endsWith('.md'))
      out.push([rel(f), proseOf(fs.readFileSync(f, 'utf8')), 'help']);
  for (const f of walk(path.join(ROOT, 'docs', 'operations')))
    if (f.endsWith('.md'))
      out.push([rel(f), proseOf(fs.readFileSync(f, 'utf8')), 'docs']);
  return out;
}

/** What one text breaks, as names of words and patterns. */
function problems(text, kind) {
  const found = [];
  for (const w of WORDS)
    if (new RegExp('\\b' + w + '\\b', 'i').test(text)) found.push(w);
  for (const [name, re] of PATTERNS) {
    // Shell and code in the docs use ! for other things
    if (name === 'exclamation mark' && kind === 'docs') continue;
    if (re.test(text)) found.push(name);
  }
  if (kind === 'help' && /^#{1,4} [^\n]*\?/m.test(text))
    found.push('question heading');
  return found;
}

module.exports = async (t) => {
  await t.test('the checker finds each word and pattern', () => {
    assert.deepEqual(
      problems('A seamless, robust way to just ensure it.', 'ui'),
      ['seamless', 'robust', 'ensure', 'just']
    );
    assert.deepEqual(problems("Whether you're new or not", 'ui'), [
      'whether you are',
    ]);
    assert.deepEqual(problems('It is not only fast but cheap.', 'ui'), [
      'not only ... but',
    ]);
    assert.deepEqual(problems('Done!', 'ui'), ['exclamation mark']);
    assert.deepEqual(
      problems('One ' + DASH + ' two ' + DASH + ' three', 'ui'),
      ['dash chain']
    );
    assert.deepEqual(problems('## Why is it slow?', 'help'), [
      'question heading',
    ]);
    assert.deepEqual(problems('Adjust the justified value', 'ui'), []);
  });

  await t.test('no new text uses a ruled-out word or pattern', () => {
    const failures = [];
    const seen = new Set();
    for (const [where, text, kind] of texts()) {
      for (const p of problems(text, kind)) {
        const id = where + ': ' + p;
        seen.add(id);
        if (!EXISTING.has(id)) failures.push(id);
      }
    }
    assert.deepEqual(
      failures,
      [],
      'Rewrite these (docs/design/writing.md):\n' + failures.join('\n')
    );
    const fixed = [...EXISTING].filter((id) => !seen.has(id));
    assert.deepEqual(
      fixed,
      [],
      'Fixed: remove these from EXISTING:\n' + fixed.join('\n')
    );
  });
};
