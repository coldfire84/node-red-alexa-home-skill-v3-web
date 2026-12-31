'use strict';
const config = require('../config/settings');
///////////////////////////////////////////////////////////////////////////
// The language in the address. English (UK) keeps the site's own addresses
// ("/", "/help/start"); every other language has the same pages under its
// code in lower case ("/de/", "/es-mx/help/start"), so each language has
// addresses of its own that search engines can find (Google's guidance for
// multilingual sites). The address decides a page's language.
//
// Only pages carry a language: account linking (/auth), the APIs, the
// admin pages, the language menu's form, static files, robots.txt and the
// sitemap keep one address each.
///////////////////////////////////////////////////////////////////////////
const i18n = require('./i18n');

// Pages: these paths and the paths below them (the help, its sections and
// articles; /verify/<code>, /change-password/<code>)
const PAGES = ['/about', '/credits', '/privacy', '/tos', '/docs', '/login', '/logout', '/new-user', '/verify', '/verify-resend', '/change-password', '/lost-password', '/my-account', '/devices', '/help'];
// Under /help, the files that are not pages
const HELP_FILES = ['/help/flows', '/help/search-index.json'];
// Pages for search engines: the same for everyone signed out. Signed-in
// pages, links with a code and search results are left out.
const INDEXED = ['/', '/about', '/credits', '/privacy', '/tos', '/login', '/new-user', '/lost-password', '/verify-resend', '/help'];
const NOT_INDEXED = ['/help/search'];

const under = (path, p) => path === p || path.startsWith(p + '/');

// Longer paths are no page of this site; the checks below stay linear and
// never run on more than this
const MAX_PATH = 2048;

/** A path without its trailing slashes ("/" stays "/"); linear time. */
function trimSlashes(path) {
  let end = path.length;
  while (end > 1 && path.charCodeAt(end - 1) === 47) end -= 1;
  return path.slice(0, end);
}

/** A path (no query) of a page, in any letter case (as Express routes). */
function isPagePath(path) {
  if (typeof path !== 'string' || path.length > MAX_PATH) return false;
  const lower = path.toLowerCase();
  if (lower === '/') return true;
  if (HELP_FILES.some((p) => under(lower, p))) return false;
  return PAGES.some((p) => under(lower, p));
}

/** A page search engines may index (path without a language). */
function isIndexed(path) {
  if (typeof path !== 'string' || path.length > MAX_PATH) return false;
  const lower = trimSlashes(path.toLowerCase());
  if (NOT_INDEXED.some((p) => under(lower, p))) return false;
  return lower === '/' || INDEXED.some((p) => p !== '/' && under(lower, p));
}

/** The address prefix of a language: none for English (UK). */
function prefixFor(locale) {
  const code = i18n.supported(locale);
  return !code || code === i18n.FALLBACK ? '' : '/' + code.toLowerCase();
}

const PREFIX = /^\/([A-Za-z]{2}(?:-[A-Za-z]{2})?)(?=\/|$)/;

/**
 * The language a path starts with: { code, raw (as written), rest (the path
 * without it, '' for "/de") }, or undefined. English (UK) has no prefix, so
 * "/en/..." is not one.
 */
function splitPrefix(path) {
  const m = PREFIX.exec(String(path || ''));
  if (!m) return undefined;
  const code = i18n.supported(m[1]);
  if (!code || code === i18n.FALLBACK) return undefined;
  return { code, raw: m[1], rest: path.slice(m[0].length) };
}

/** A path, query or fragment kept, split as [path, rest]. */
function splitUrl(url) {
  const i = url.search(/[?#]/);
  return i < 0 ? [url, ''] : [url.slice(0, i), url.slice(i)];
}

/**
 * A site address in a language: a page gets the language's prefix (the
 * home page is "/de/"); any other address is given back as it is.
 */
function localPath(locale, url) {
  if (typeof url !== 'string' || !url.startsWith('/') || url.startsWith('//')) return url;
  const [path, rest] = splitUrl(url);
  if (!isPagePath(path) || splitPrefix(path)) return url;
  const prefix = prefixFor(locale);
  if (!prefix) return url;
  return prefix + (path === '/' ? '/' : path) + rest;
}

/** The same address in another language (a page's prefix swapped). */
function swapLanguage(url, locale) {
  if (typeof url !== 'string' || !url.startsWith('/')) return url;
  const [path, rest] = splitUrl(url);
  const split = splitPrefix(path);
  const plain = split ? split.rest || '/' : path;
  if (!isPagePath(plain)) return url;
  return localPath(locale, plain + rest);
}

/**
 * The hreflang values of a language's pages. Unprefixed English is "en"
 * (every English but the United States') and the default for languages the
 * site does not have; Mexico's Spanish and Brazil's Portuguese also stand
 * for their language in other regions.
 */
function hreflangs(locale) {
  const code = i18n.supported(locale) || i18n.FALLBACK;
  if (code === i18n.FALLBACK) return ['en', 'x-default'];
  if (code === 'es-MX') return ['es-MX', 'es'];
  if (code === 'pt-BR') return ['pt-BR', 'pt'];
  return [code];
}

const origin = () => 'https://' + config.get().WEB_HOSTNAME;

/** A page's full address in a language. */
function absolute(locale, path) {
  return origin() + localPath(locale, path);
}

/**
 * The language versions of a page, as [{ hreflang, href }]: every language
 * in codes (all the site's languages when not given).
 */
function alternates(path, codes) {
  const list = codes || i18n.LANGUAGES.map((l) => l.code);
  const out = [];
  for (const code of list) {
    for (const hreflang of hreflangs(code)) out.push({ hreflang, href: absolute(code, path) });
  }
  return out;
}

module.exports = {
  trimSlashes,
  isPagePath,
  isIndexed,
  prefixFor,
  splitPrefix,
  localPath,
  swapLanguage,
  hreflangs,
  absolute,
  alternates,
};
