'use strict';
const config = require('../config/settings');
///////////////////////////////////////////////////////////////////////////
// The site's languages: message files in src/locales (one per language,
// regional files holding only what differs from their base language), read
// once at start-up through i18next, and the rules that pick a request's
// language (docs/decisions/0001-site-languages.md).
//
// Views get t() for text (EJS's <%= %> escapes it) and tHtml() for the few
// messages that hold inline markup (written in the message files, never
// from a request); in tHtml the values put into the message are escaped.
///////////////////////////////////////////////////////////////////////////
const fs = require('fs');
const path = require('path');
const i18next = require('i18next');

const LOCALES_DIR = path.join(__dirname, '..', 'locales');
const FALLBACK = 'en';

// The languages offered, each named in its own language and script, in the
// order the language menus list them
const LANGUAGES = [
  { code: 'da', name: 'Dansk' },
  { code: 'de', name: 'Deutsch' },
  { code: 'en', name: 'English (UK)' },
  { code: 'en-US', name: 'English (US)' },
  { code: 'es-ES', name: 'Español (España)' },
  { code: 'es-MX', name: 'Español (México)' },
  { code: 'fr', name: 'Français' },
  { code: 'it', name: 'Italiano' },
  { code: 'lv', name: 'Latviešu' },
  { code: 'lt', name: 'Lietuvių' },
  { code: 'nb', name: 'Norsk bokmål' },
  { code: 'pl', name: 'Polski' },
  { code: 'pt-BR', name: 'Português (Brasil)' },
  { code: 'pt-PT', name: 'Português (Portugal)' },
  { code: 'fi', name: 'Suomi' },
  { code: 'sv', name: 'Svenska' },
  { code: 'ja', name: '日本語' },
];
const CODES = LANGUAGES.map((l) => l.code);

// Message files: a base language (en holds UK English, es Spain's Spanish,
// pt Brazil's Portuguese) and the regional files that change some of its
// messages (en-US: US spelling and words only)
const BASE_FILES = ['en', 'da', 'de', 'es', 'fr', 'it', 'lv', 'lt', 'nb', 'pl', 'pt', 'fi', 'sv', 'ja'];
const REGIONAL_FILES = { 'en-US': 'en', 'es-MX': 'es', 'pt-PT': 'pt' };

// A pseudo-language for tests only: every message marked and accented, so a
// page in it shows any text that does not come from the message files
const PSEUDO = 'en-XA';
const pseudoEnabled = () => config.get().NODE_ENV === 'test';

// Values put into messages: escaped in tHtml only
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => ESCAPES[c]);

function readMessages(name) {
  const file = path.join(LOCALES_DIR, name + '.json');
  // A missing file falls back to English (the tests require every file)
  if (!fs.existsSync(file)) return {};
  // Keys that could reach an object's prototype are dropped
  return JSON.parse(fs.readFileSync(file, 'utf8'), (key, value) =>
    key === '__proto__' || key === 'constructor' || key === 'prototype'
      ? undefined
      : value
  );
}

// Accents and widens text outside {{placeholders}} and <tags>
const PSEUDO_LETTERS = { a: 'å', c: 'ç', e: 'é', i: 'î', n: 'ñ', o: 'ö', u: 'ü', y: 'ý', A: 'Å', E: 'É', I: 'Î', O: 'Ö', U: 'Ü' };
function pseudo(value) {
  if (typeof value !== 'string') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, pseudo(v)]));
  }
  const text = value.replace(/(\{\{[^}]+\}\}|<[^>]+>|&\w+;)|([A-Za-z])/g, (m, keep, letter) =>
    keep ? keep : PSEUDO_LETTERS[letter] || letter
  );
  return '⟦' + text + '⟧';
}

let instance;
const files = {};
function messages() {
  if (instance) return instance;
  const resources = {};
  for (const name of BASE_FILES) {
    files[name] = readMessages(name);
    resources[name] = { translation: files[name] };
  }
  for (const name of Object.keys(REGIONAL_FILES)) {
    files[name] = readMessages(name);
    resources[name] = { translation: files[name] };
  }
  if (pseudoEnabled()) resources[PSEUDO] = { translation: pseudo(files.en) };
  instance = i18next.createInstance();
  instance.init({
    resources,
    lng: FALLBACK,
    fallbackLng: FALLBACK,
    // es-MX looks in es-MX, then es, then en; pt-BR in pt then en
    load: 'all',
    nonExplicitSupportedLngs: false,
    initAsync: false,
    returnNull: false,
    returnEmptyString: false,
    // t() returns text that EJS escapes; tHtml() escapes the values itself
    interpolation: { escapeValue: false },
    showSupportNotice: false,
  });
  return instance;
}

/** The language code, as offered (case as in LANGUAGES), or undefined. */
function supported(code) {
  if (typeof code !== 'string') return undefined;
  const lower = code.trim().toLowerCase();
  if (pseudoEnabled() && lower === PSEUDO.toLowerCase()) return PSEUDO;
  return CODES.find((c) => c.toLowerCase() === lower);
}

// The longest platform language tag read (well-formed tags with extensions
// fit easily)
const MAX_TAG_LENGTH = 64;

/** One well-formed BCP 47 language tag, canonicalised; else undefined. */
function languageTag(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_TAG_LENGTH) return undefined;
  try {
    const tags = Intl.getCanonicalLocales(value);
    return tags.length === 1 ? tags[0] : undefined;
  } catch (e) {
    return undefined;
  }
}

// Spanish of Latin America and the United States is closer to Mexico's
// than to Spain's
const LATIN_AMERICA = new Set(['419', 'ar', 'bo', 'cl', 'co', 'cr', 'cu', 'do', 'ec', 'gt', 'hn', 'mx', 'ni', 'pa', 'pe', 'pr', 'py', 'sv', 'us', 'uy', 've']);
const SAME_LANGUAGE = ['da', 'de', 'en', 'fi', 'fr', 'it', 'ja', 'lt', 'lv', 'pl', 'sv'];

/**
 * The offered language for one language tag (RFC 5646), or undefined: the
 * language itself, a regional one for its base (pt is Brazil's, es Spain's),
 * or the base for a region not offered (de-AT is de, es-AR Mexico's
 * Spanish, pt-AO Portugal's). Norwegian (no) and Nynorsk (nn) are Bokmål.
 */
function matchTag(tag) {
  const exact = supported(tag);
  if (exact) return exact;
  const parts = String(tag).toLowerCase().split('-');
  const language = parts[0];
  // The region: two letters or three digits, after any script subtag
  const region = parts.slice(1).find((p) => /^([a-z]{2}|\d{3})$/.test(p));
  // English: the United States' is en-US, every other English is UK English
  if (language === 'en') return region === 'us' ? 'en-US' : 'en';
  if (SAME_LANGUAGE.includes(language)) return language;
  if (['nb', 'no', 'nn'].includes(language)) return 'nb';
  if (language === 'es') return region && LATIN_AMERICA.has(region) ? 'es-MX' : 'es-ES';
  if (language === 'pt') return !region || region === 'br' ? 'pt-BR' : 'pt-PT';
  return undefined;
}

const LANGUAGE_RANGE = /^(\*|[a-z]{1,8}(-[a-z0-9]{1,8})*)$/i;
// More ranges than any browser sends; the rest are ignored
const MAX_RANGES = 32;

/**
 * The offered language that best matches an Accept-Language header (RFC
 * 9110 §12.5.4), or undefined: ranges in order of weight (q), and for
 * equal weights in the order given; a range with q=0 is never used.
 */
function negotiate(header) {
  if (typeof header !== 'string' || header.length === 0) return undefined;
  const ranges = header
    .split(',')
    .slice(0, MAX_RANGES)
    .map((part, index) => {
      const [range, ...params] = part.trim().split(';');
      // RFC 9110: no parameter, or one weight from 0 to 1 with up to three
      // decimals; anything else makes the range invalid (ignored), not
      // preferred
      let q = 1;
      let valid = params.length <= 1;
      if (params.length === 1) {
        const m = /^\s*q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?)\s*$/i.exec(params[0]);
        if (m) q = Number(m[1]);
        else valid = false;
      }
      return { range: range.trim(), q, index, valid };
    })
    .filter((r) => r.valid && LANGUAGE_RANGE.test(r.range) && r.range !== '*');
  // q=0 rules a language out, also when another range would reach it: a
  // language code (es, pt, no) rules out all its variants; a regional code
  // (es-MX) that variant. A range naming a variant exactly still gets it.
  const zero = ranges.filter((r) => r.q === 0).map((r) => r.range.toLowerCase());
  const family = (code) => {
    const base = code.toLowerCase().split('-')[0];
    return ['nb', 'no', 'nn'].includes(base) ? 'nb' : base;
  };
  const ruledOut = (match, range) =>
    supported(range) !== match &&
    zero.some((z) =>
      z.includes('-') ? supported(z) === match : family(z) === family(match)
    );
  const wanted = ranges
    .filter((r) => r.q > 0)
    .sort((a, b) => b.q - a.q || a.index - b.index);
  for (const r of wanted) {
    const match = matchTag(r.range);
    if (match && !ruledOut(match, r.range)) return match;
  }
  return undefined;
}

/**
 * The language for a request, and where it came from: the language saved
 * on the signed-in account, else the one chosen in this browser (cookie),
 * else the browser's languages (Accept-Language), else English.
 */
function resolve({ saved, chosen, hint, acceptLanguage } = {}) {
  const fromAccount = supported(saved);
  if (fromAccount) return { locale: fromAccount, source: 'account' };
  const fromCookie = supported(chosen);
  if (fromCookie) return { locale: fromCookie, source: 'cookie' };
  // The platform's own language for the person (one language tag, as
  // Google's user_locale on account linking), matched as the browser's is
  const tag = languageTag(hint);
  const fromPlatform = tag ? negotiate(tag) : undefined;
  if (fromPlatform) return { locale: fromPlatform, source: 'platform' };
  const fromBrowser = negotiate(acceptLanguage);
  if (fromBrowser) return { locale: fromBrowser, source: 'browser' };
  return { locale: FALLBACK, source: 'default' };
}

const translators = new Map();
/**
 * The translation functions for a language: t(key, values) for text, and
 * tHtml(key, values) for messages with markup (values escaped).
 */
function translator(locale) {
  const code = supported(locale) || FALLBACK;
  if (translators.has(code)) return translators.get(code);
  const fixed = messages().getFixedT(code);
  const t = (key, values) => fixed(key, values);
  // markup: values that are markup the view built itself (not escaped)
  const tHtml = (key, values, markup) => {
    const escaped = {};
    for (const [k, v] of Object.entries(values || {})) {
      escaped[k] = k === 'count' && Number.isFinite(v) ? v : escapeHtml(v);
    }
    return fixed(key, Object.assign(escaped, markup));
  };
  // Dates and numbers as written there: UK English for en (Intl's "en" is
  // the United States' style)
  const intlCode = htmlLang(code);
  const numbers = new Intl.NumberFormat(intlCode);
  const dates = new Intl.DateTimeFormat(intlCode, {
    dateStyle: 'long',
    timeZone: 'UTC',
  });
  // A moment, in UTC: "28 Dec 2026, 15:10 UTC" in UK English
  const moments = new Intl.DateTimeFormat(intlCode, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  });
  // A day in the week's charts: "Thu 24" in UK English
  const days = new Intl.DateTimeFormat(intlCode, {
    weekday: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
  // A recent moment in a table: "31 Dec, 01:09" in UK English (UTC)
  const shortMoments = new Intl.DateTimeFormat(intlCode, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'UTC',
  });
  const result = {
    locale: code,
    t,
    tHtml,
    dir: messages().dir(code),
    formatNumber: (n) => numbers.format(n),
    formatDate: (d) => dates.format(d instanceof Date ? d : new Date(d)),
    formatDateTime: (d) =>
      moments.format(d instanceof Date ? d : new Date(d)) + ' UTC',
    formatDay: (d) => days.format(d instanceof Date ? d : new Date(d)),
    formatShort: (d) => shortMoments.format(d instanceof Date ? d : new Date(d)),
  };
  translators.set(code, result);
  return result;
}

// Message groups the browser's scripts use (static/js/site-text.js)
const CLIENT_GROUPS = ['client', 'rules', 'rulesHint', 'fields', 'theme', 'helpClient'];
const isObject = (v) => v && typeof v === 'object' && !Array.isArray(v);
function merge(base, over) {
  const out = Object.assign({}, base);
  for (const [k, v] of Object.entries(over || {})) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    out[k] = isObject(v) && isObject(out[k]) ? merge(out[k], v) : v;
  }
  return out;
}
const clientCache = new Map();
/** The messages the browser's scripts need, for one language. */
function clientMessages(locale) {
  const code = supported(locale) || FALLBACK;
  if (clientCache.has(code)) return clientCache.get(code);
  messages();
  let all;
  if (code === PSEUDO) all = pseudo(files.en);
  else {
    const file = files[code] ? code : code.split('-')[0];
    const base = REGIONAL_FILES[file] || file;
    all = merge(merge(files.en, files[base]), file !== base ? files[file] : {});
  }
  const out = { locale: code === PSEUDO ? FALLBACK : code, messages: {} };
  for (const group of CLIENT_GROUPS) out.messages[group] = all[group];
  clientCache.set(code, out);
  return out;
}

/** The page's lang attribute for a language: UK English is en-GB. */
function htmlLang(locale) {
  const code = locale === PSEUDO ? FALLBACK : supported(locale) || FALLBACK;
  return code === 'en' ? 'en-GB' : code;
}

module.exports = {
  htmlLang,
  LANGUAGES,
  FALLBACK,
  PSEUDO,
  BASE_FILES,
  REGIONAL_FILES,
  LOCALES_DIR,
  supported,
  matchTag,
  languageTag,
  MAX_TAG_LENGTH,
  negotiate,
  resolve,
  translator,
  clientMessages,
  readMessages,
};
