'use strict';
///////////////////////////////////////////////////////////////////////////
// Records that messages of one message file are translated from today's
// English (src/locales/.source/<file>.json), after a translation has been
// updated or reviewed. Until then npm run i18n:status lists them as stale
// and the tests fail.
//
//   npm run i18n:mark -- de devices.add nav.help   these messages of de.json
//   npm run i18n:mark -- de --all                  every message in de.json
//   npm run i18n:mark -- --all                     every message, every file
//
// Mark only what you have checked against the English: --all says the
// whole file matches it.
///////////////////////////////////////////////////////////////////////////
const T = require('./lib/translations');

function usage(message) {
  console.error(message);
  console.error(
    'Usage: npm run i18n:mark -- <file> <key...> | <file> --all | --all'
  );
  console.error('Files: ' + T.FILES.join(', '));
  process.exit(2);
}

const args = process.argv.slice(2);
const all = args.includes('--all');
const rest = args.filter((a) => a !== '--all');
const options = rest.filter((a) => a.startsWith('-'));
if (options.length) usage('Unknown option: ' + options[0]);
const [file, ...keys] = rest;

const data = T.load();
let targets;
if (!file) {
  if (!all) usage('Name a message file and keys, or use --all.');
  targets = T.FILES;
} else {
  if (!T.FILES.includes(file)) usage('Not a message file: ' + file);
  if (all && keys.length) usage('Give keys or --all, not both.');
  if (!all && !keys.length) usage('Name the keys to mark, or use --all.');
  targets = [file];
}

try {
  for (const f of targets) {
    const list = all
      ? Object.keys(data.files[f]).filter((k) =>
          T.expectedKeys(data.en, f).has(k)
        )
      : keys;
    const record = T.marked(data, f, list);
    T.writeRecord(f, record);
    console.log(
      f +
        ': marked ' +
        list.length +
        ' message(s) as translated from the current English'
    );
  }
} catch (e) {
  usage(e.message);
}
