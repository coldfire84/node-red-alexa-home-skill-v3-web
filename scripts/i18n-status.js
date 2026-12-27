'use strict';
///////////////////////////////////////////////////////////////////////////
// Which translations need work, in one place: per message file (src/locales)
// the messages that are stale (the English changed since they were
// translated), missing or orphaned; per help language the articles made
// from an older English revision; and help text that does not use the
// site's labels (src/locales/glossary.json). Read-only; always exits 0.
//
//   npm run i18n:status            every language
//   npm run i18n:status -- de fr   some message files (help: every language)
//   npm run i18n:status -- --keys  list every key, not only the counts
//
// docs/translation.md says how to clear each finding.
///////////////////////////////////////////////////////////////////////////
const T = require('./lib/translations');

const args = process.argv.slice(2);
const showKeys = args.includes('--keys');
const wanted = args.filter((a) => !a.startsWith('--'));
const unknown = wanted.filter((f) => !T.FILES.includes(f));
if (unknown.length) {
  console.error(
    'Not a message file: ' +
      unknown.join(', ') +
      '. Files: ' +
      T.FILES.join(', ')
  );
  process.exit(2);
}
const files = wanted.length ? wanted : T.FILES;
const data = T.load();
const LIMIT = 10;

function list(label, keys, note) {
  if (!keys.length) return;
  const shown = showKeys ? keys : keys.slice(0, LIMIT);
  console.log(
    '  ' + label + ' (' + keys.length + ')' + (note ? ': ' + note : '')
  );
  for (const k of shown) console.log('    ' + k);
  if (shown.length < keys.length)
    console.log(
      '    ... and ' +
        (keys.length - shown.length) +
        ' more (--keys lists them all)'
    );
}

console.log('Messages (src/locales)');
for (const file of files) {
  const s = T.messageStatus(data, file);
  const allowed = new Set(data.allowed[file] || []);
  const total =
    s.stale.length + s.unrecorded.length + s.missing.length + s.orphaned.length;
  console.log(
    file +
      (s.regional ? ' (regional)' : '') +
      ': ' +
      (total
        ? s.stale.length +
          ' stale, ' +
          s.unrecorded.length +
          ' not recorded, ' +
          s.missing.length +
          ' missing, ' +
          s.orphaned.length +
          ' orphaned'
        : 'up to date')
  );
  list(
    'stale',
    s.stale.map((k) => k + (allowed.has(k) ? ' (allowed)' : '')),
    'English changed since translated'
  );
  list('not recorded', s.unrecorded, 'no record of the English it came from');
  list('missing', s.missing);
  list('orphaned', s.orphaned, 'no longer in en.json');
}
const pending = files.filter((f) => T.blockingStale(data, f).length);
if (pending.length) {
  console.log(
    'After updating or reviewing a translation: npm run i18n:mark -- <file> <key...>'
  );
}

console.log('');
console.log('Help articles (src/content/help)');
for (const h of T.helpStatus()) {
  const total = h.stale.length + h.missing.length + h.orphaned.length;
  console.log(
    h.lang +
      ': ' +
      (total
        ? h.stale.length +
          ' stale, ' +
          h.missing.length +
          ' missing, ' +
          h.orphaned.length +
          ' orphaned'
        : 'up to date')
  );
  list(
    'stale',
    h.stale,
    'update the article, then set source to the English revision'
  );
  list('missing', h.missing);
  list('orphaned', h.orphaned, 'no English article');
}

console.log('');
console.log('Help labels (src/locales/glossary.json)');
const glossary = T.glossary();
const help = T.readHelp();
const errors = T.helpLabelErrors(glossary, data.en, help);
const warnings = T.helpLabelWarnings(glossary, data.en, help);
console.log(
  'Translated help with English labels: ' +
    errors.length +
    (errors.length ? ' (the tests fail on these)' : '')
);
for (const e of errors) console.log('  ' + e);
console.log(
  'English help with bold text that is not a site label: ' +
    warnings.length +
    (warnings.length
      ? ' (fix the text, or add it to notLabels in glossary.json)'
      : '')
);
for (const w of warnings) console.log('  ' + w);
