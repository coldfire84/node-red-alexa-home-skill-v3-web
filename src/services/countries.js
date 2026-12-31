'use strict';
///////////////////////////////////////////////////////////////////////////
// The country list of the sign-up form, My Account and the admin account
// dialog: every country the server accepts (the countries-api data that
// the sign-up and account routes check codes against), named in the
// page's language by the runtime's own country names (Intl.DisplayNames),
// so the names need no translation files.
///////////////////////////////////////////////////////////////////////////
const DATA = require('countries-api/lib/data/Countries.json');

// ISO 3166-1 alpha-2 codes, upper case
const CODES = DATA.map((c) => c.cca2).filter((c) => /^[A-Z]{2}$/.test(c));
const ENGLISH = new Map(DATA.map((c) => [c.cca2, c.name && c.name.common]));
const cache = new Map();

/** The code in upper case when the server knows it, else ''. */
function countryCode(value) {
  const code = typeof value === 'string' ? value.trim().toUpperCase() : '';
  return CODES.includes(code) ? code : '';
}

/**
 * Every country as { code, name }, in the locale's alphabetical order.
 * A name the runtime does not know falls back to the English one.
 */
function countryOptions(locale) {
  const key = locale || 'en';
  if (cache.has(key)) return cache.get(key);
  let names;
  let collator;
  try {
    names = new Intl.DisplayNames([key, 'en'], { type: 'region', fallback: 'none' });
    collator = new Intl.Collator([key, 'en']);
  } catch (e) {
    names = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
    collator = new Intl.Collator('en');
  }
  const list = CODES.map((code) => ({
    code,
    name: names.of(code) || ENGLISH.get(code) || code,
  })).sort((a, b) => collator.compare(a.name, b.name));
  cache.set(key, list);
  return list;
}

module.exports = { CODES, countryCode, countryOptions };
