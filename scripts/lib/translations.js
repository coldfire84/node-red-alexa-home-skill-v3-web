'use strict';
///////////////////////////////////////////////////////////////////////////
// Translation upkeep: which translations are out of date, missing or left
// over, for the site's messages (src/locales) and the help articles
// (src/content/help), and whether the help uses the site's own labels
// (src/locales/glossary.json). Used by scripts/i18n-status.js,
// scripts/i18n-mark.js and test/hardening/63-translations-up-to-date.test.js.
//
// Each message file has a record, src/locales/.source/<file>.json: for each
// of its messages, a short hash of the English it was translated from. When
// the English changes, the hash no longer matches and the message is stale.
// A regional file (en-US, es-MX, pt-PT) records only its own messages,
// against the English of the same message. Help articles carry the same
// idea in their front matter: source (translation) against revision
// (English). See docs/translation.md.
///////////////////////////////////////////////////////////////////////////
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'src');
const i18n = require(path.join(SRC, 'services', 'i18n'));
const LOCALES_DIR = i18n.LOCALES_DIR;
const RECORDS_DIR = path.join(LOCALES_DIR, '.source');
const ALLOWED_FILE = path.join(RECORDS_DIR, 'stale-allowed.json');
const GLOSSARY_FILE = path.join(LOCALES_DIR, 'glossary.json');
const HELP_DIR = path.join(SRC, 'content', 'help');
const FLOWS_DIR = path.join(HELP_DIR, 'flows');

const PLURAL = /_(zero|one|two|few|many|other)$/;

const readJson = (file, fallback) =>
  fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : fallback;

function flatten(object, prefix = '') {
  const out = {};
  for (const [key, value] of Object.entries(object || {})) {
    if (value && typeof value === 'object')
      Object.assign(out, flatten(value, prefix + key + '.'));
    else out[prefix + key] = value;
  }
  return out;
}

/** sha256 of a text, first 12 hex characters. */
const hash = (text) =>
  crypto
    .createHash('sha256')
    .update(String(text), 'utf8')
    .digest('hex')
    .slice(0, 12);

/** The message files other than English: base languages, then regional. */
const FILES = i18n.BASE_FILES.filter((c) => c !== 'en').concat(
  Object.keys(i18n.REGIONAL_FILES)
);
const isRegional = (file) =>
  Object.prototype.hasOwnProperty.call(i18n.REGIONAL_FILES, file);

/** The English a message is translated from (a plural form: its _other). */
function englishFor(en, key) {
  if (Object.prototype.hasOwnProperty.call(en, key)) return en[key];
  const m = PLURAL.exec(key);
  return m ? en[key.slice(0, m.index) + '_other'] : undefined;
}

/** Every key a file must have: English's, with this language's plural forms. */
function expectedKeys(en, file) {
  const locale = file === 'es' ? 'es-ES' : file === 'pt' ? 'pt-BR' : file;
  const categories = new Intl.PluralRules(locale).resolvedOptions()
    .pluralCategories;
  const keys = new Set();
  const plurals = new Set();
  for (const key of Object.keys(en)) {
    const m = PLURAL.exec(key);
    if (m) plurals.add(key.slice(0, m.index));
    else keys.add(key);
  }
  for (const base of plurals)
    for (const c of categories) keys.add(base + '_' + c);
  return keys;
}

/** Everything the checks read, from the files (tests can pass their own). */
function load() {
  const data = {
    en: flatten(i18n.readMessages('en')),
    files: {},
    records: {},
    allowed: readJson(ALLOWED_FILE, {}),
  };
  for (const file of FILES) {
    data.files[file] = flatten(i18n.readMessages(file));
    data.records[file] = readJson(path.join(RECORDS_DIR, file + '.json'), {});
  }
  return data;
}

/**
 * One message file's state: stale (the English changed since the message
 * was translated, or no record of it), missing (in English, not in this
 * language or its base), orphaned (no longer in English).
 */
function messageStatus(data, file) {
  const own = data.files[file] || {};
  const record = data.records[file] || {};
  const expected = expectedKeys(data.en, file);
  const stale = [];
  const unrecorded = [];
  const orphaned = [];
  for (const key of Object.keys(own)) {
    if (!expected.has(key)) {
      orphaned.push(key);
      continue;
    }
    const source = englishFor(data.en, key);
    if (!Object.prototype.hasOwnProperty.call(record, key))
      unrecorded.push(key);
    else if (record[key] !== hash(source)) stale.push(key);
  }
  // A regional file holds only what differs: its base answers for the rest
  const missing = isRegional(file)
    ? []
    : [...expected].filter((k) => !(k in own));
  return {
    file,
    regional: isRegional(file),
    stale,
    unrecorded,
    missing,
    orphaned,
  };
}

/** Stale messages a test must fail on: not allowed in stale-allowed.json. */
function blockingStale(data, file) {
  const s = messageStatus(data, file);
  const allowed = new Set(data.allowed[file] || []);
  return s.stale.concat(s.unrecorded).filter((k) => !allowed.has(k));
}

/** The record for a file with the given keys marked from today's English. */
function marked(data, file, keys) {
  const own = data.files[file] || {};
  const expected = expectedKeys(data.en, file);
  const record = Object.assign({}, data.records[file] || {});
  for (const key of keys) {
    if (!(key in own)) throw new Error(file + ' has no message ' + key);
    if (!expected.has(key))
      throw new Error(
        key +
          ' is not an English message (orphaned): remove it from ' +
          file +
          '.json'
      );
    record[key] = hash(englishFor(data.en, key));
  }
  // Records of messages no longer in the file are dropped
  for (const key of Object.keys(record)) if (!(key in own)) delete record[key];
  return Object.fromEntries(
    Object.keys(record)
      .sort()
      .map((k) => [k, record[k]])
  );
}

function writeRecord(file, record) {
  fs.mkdirSync(RECORDS_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(RECORDS_DIR, file + '.json'),
    JSON.stringify(record, null, 2) + '\n'
  );
}

// ---------------------------------------------------------------- help

/** Front matter and body of a Markdown file (as src/services/help.js). */
function parseArticle(text) {
  const meta = {};
  // Lines before the body, so findings name the file's own line numbers
  let offset = 0;
  let body = text.replace(/^\u{FEFF}/u, '').replace(/\r\n/g, '\n');
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(body);
  if (m) {
    for (const line of m[1].split('\n')) {
      const i = line.indexOf(':');
      if (i > 0)
        meta[line.slice(0, i).trim()] = line
          .slice(i + 1)
          .trim()
          .replace(/^"(.*)"$/, '$1');
    }
    offset = m[0].split('\n').length - 1;
    body = body.slice(m[0].length);
  }
  return { meta, body, offset };
}

const helpLanguages = () =>
  fs
    .readdirSync(HELP_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== 'flows')
    .map((d) => d.name)
    .sort();

/** Every article of one help language: { 'section/slug': { meta, body } }. */
function articles(lang) {
  const out = {};
  const dir = path.join(HELP_DIR, lang);
  for (const section of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!section.isDirectory()) continue;
    for (const f of fs.readdirSync(path.join(dir, section.name))) {
      if (!f.endsWith('.md')) continue;
      out[section.name + '/' + f.slice(0, -3)] = parseArticle(
        fs.readFileSync(path.join(dir, section.name, f), 'utf8')
      );
    }
  }
  return out;
}

/** Every help language's articles: { lang: { 'section/slug': article } }. */
const readHelp = () =>
  Object.fromEntries(helpLanguages().map((l) => [l, articles(l)]));

/** Help articles per language: stale (source below the English revision), missing, orphaned. */
function helpStatus() {
  const en = articles('en');
  return helpLanguages()
    .filter((l) => l !== 'en')
    .map((lang) => {
      const own = articles(lang);
      const stale = [];
      for (const [id, a] of Object.entries(own)) {
        if (!en[id]) continue;
        const revision = Number(en[id].meta.revision) || 1;
        const source = Number(a.meta.source) || 0;
        if (source < revision)
          stale.push(
            id + ' (source ' + source + ', English revision ' + revision + ')'
          );
      }
      return {
        lang,
        stale,
        missing: Object.keys(en).filter((id) => !own[id]),
        orphaned: Object.keys(own).filter((id) => !en[id]),
      };
    });
}

// ------------------------------------------------------------ glossary

/** UI term keys, with patterns (a * stands for one key segment) expanded. */
function glossaryKeys(glossary, en) {
  const keys = [];
  for (const term of glossary.uiTerms) {
    if (!term.key.includes('*')) {
      if (!(term.key in en))
        throw new Error(
          'glossary.json: ' + term.key + ' is not an English message'
        );
      keys.push(term.key);
      continue;
    }
    const re = new RegExp(
      '^' +
        term.key
          .split('.')
          .map((p) =>
            p === '*' ? '[^.]+' : p.replace(/[.*+?^$()|[\]\\]/g, '\\$&')
          )
          .join('\\.') +
        '$'
    );
    const found = Object.keys(en).filter((k) => re.test(k));
    if (!found.length)
      throw new Error(
        'glossary.json: ' + term.key + ' matches no English message'
      );
    keys.push(...found);
  }
  return [...new Set(keys)];
}

/** Names of the nodes in the help's example flows (they stay as they are). */
function flowNodeNames() {
  const names = new Set();
  if (!fs.existsSync(FLOWS_DIR)) return names;
  for (const f of fs.readdirSync(FLOWS_DIR)) {
    if (!f.endsWith('.json')) continue;
    const data = JSON.parse(fs.readFileSync(path.join(FLOWS_DIR, f), 'utf8'));
    for (const node of data.nodes || []) if (node.name) names.add(node.name);
  }
  return names;
}

/** Bold runs in an article body, outside code: [{ text, line }]. */
function boldRuns(body, offset = 0) {
  const out = [];
  let fence = null;
  body.split('\n').forEach((line, i) => {
    const f = /^\s*(\x60{3,}|~{3,})\s*([\w-]*)/.exec(line);
    if (f) {
      if (fence === null) fence = f[2];
      else fence = null;
      return;
    }
    // Callouts and phrases are prose; other fenced blocks are code or data
    if (
      fence !== null &&
      !['note', 'tip', 'warning', 'check', 'say'].includes(fence)
    )
      return;
    const prose = line.replace(/\x60[^\x60]*\x60/g, '');
    for (const m of prose.matchAll(/\*\*([^*\n]+?)\*\*/g))
      out.push({ text: m[1].trim(), line: offset + i + 1 });
  });
  return out;
}

const normal = (s) => s.replace(/\s*[:：]$/, '').trim();
const lower = (s) => normal(s).toLocaleLowerCase('en');

/** The glossary's lookups for the help checks. */
function glossaryIndex(glossary, en) {
  const keys = glossaryKeys(glossary, en);
  const byEnglish = new Map();
  for (const key of keys) {
    const l = lower(en[key]);
    if (!byEnglish.has(l)) byEnglish.set(l, []);
    byEnglish.get(l).push(key);
  }
  const fixed = new Set();
  for (const group of [glossary.neverTranslate, glossary.appLabels]) {
    for (const list of Object.values(group))
      if (Array.isArray(list)) for (const n of list) fixed.add(normal(n));
  }
  for (const n of flowNodeNames()) fixed.add(n);
  const notLabels = new Set(
    ((glossary.notLabels && glossary.notLabels.terms) || []).map(normal)
  );
  return {
    keys,
    byEnglish,
    fixed,
    notLabels,
    englishStrings: new Set(keys.map((k) => normal(en[k]))),
  };
}

/**
 * Errors: bold text in a translated article that is a site label in its
 * English form, where the language's label differs.
 */
function helpLabelErrors(glossary, en, help = readHelp()) {
  const index = glossaryIndex(glossary, en);
  const errors = [];
  for (const [lang, list] of Object.entries(help)) {
    if (lang === 'en') continue;
    const { t } = i18n.translator(lang);
    for (const [id, a] of Object.entries(list)) {
      for (const run of boldRuns(a.body, a.offset)) {
        const text = normal(run.text);
        if (index.fixed.has(text)) continue;
        const keys = index.byEnglish.get(lower(text));
        if (!keys) continue;
        const own = keys.map((k) => ({ key: k, value: t(k) }));
        if (own.some((o) => lower(o.value) === lower(text))) continue;
        errors.push(
          lang +
            '/' +
            id +
            '.md:' +
            run.line +
            ': **' +
            run.text +
            '** is the English label; ' +
            lang +
            ' says ' +
            own.map((o) => '"' + o.value + '" (' + o.key + ')').join(' or ')
        );
      }
    }
  }
  return errors;
}

// Short, starts with a capital: may be a label. Lead-ins ("Fix:") and
// questions ("Verified?") are emphasis, not labels.
const looksLikeLabel = (text) =>
  /^[A-Z]/.test(text) &&
  !/[:?]$/.test(text) &&
  text.split(/\s+/).length <= 5 &&
  !/[\x60[\]]/.test(text);

/**
 * Warnings: bold text in the English help that looks like a label but is
 * not a glossary term, a name that stays as it is, or allowed in notLabels.
 */
function helpLabelWarnings(glossary, en, help = readHelp()) {
  const index = glossaryIndex(glossary, en);
  const warnings = [];
  for (const [id, a] of Object.entries(help.en || {})) {
    for (const run of boldRuns(a.body, a.offset)) {
      const text = run.text;
      if (!looksLikeLabel(text)) continue;
      if (
        index.englishStrings.has(text) ||
        index.fixed.has(text) ||
        index.notLabels.has(text)
      )
        continue;
      const near = index.byEnglish.get(lower(text));
      warnings.push(
        'en/' +
          id +
          '.md:' +
          run.line +
          ': **' +
          text +
          '** is not a site label' +
          (near
            ? ' (did you mean "' + en[near[0]] + '", ' + near[0] + '?)'
            : '')
      );
    }
  }
  return warnings;
}

module.exports = {
  FILES,
  RECORDS_DIR,
  ALLOWED_FILE,
  GLOSSARY_FILE,
  hash,
  flatten,
  isRegional,
  englishFor,
  expectedKeys,
  load,
  messageStatus,
  blockingStale,
  marked,
  writeRecord,
  boldRuns,
  parseArticle,
  readHelp,
  helpStatus,
  glossaryKeys,
  glossary: () => readJson(GLOSSARY_FILE),
  helpLabelErrors,
  helpLabelWarnings,
};
