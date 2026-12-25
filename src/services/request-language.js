'use strict';
///////////////////////////////////////////////////////////////////////////
// Each request's language (services/i18n.js resolve()): set on req and on
// the views' locals, with Content-Language and Vary: Accept-Language on the
// response. Calls from servers (the Alexa Lambda, Google, Node-RED) stay in
// English and get neither header.
///////////////////////////////////////////////////////////////////////////
const i18n = require('./i18n');

// The language picked in the language menu, kept in this browser
const COOKIE = 'lang';
const COOKIE_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;
// Longer addresses are not offered back after a language change
const MAX_NEXT_LENGTH = 2000;

/** One cookie's value from a Cookie header, or undefined. */
function readCookie(header, name) {
  if (typeof header !== 'string') return undefined;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    if (part.slice(0, index).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(index + 1).trim());
    } catch (e) {
      return undefined;
    }
  }
  return undefined;
}

/** The cookie's options: kept for a year, sent to this site only. */
function cookieOptions(production) {
  return {
    maxAge: COOKIE_MAX_AGE_MS,
    httpOnly: true,
    sameSite: 'lax',
    secure: production,
    path: '/',
  };
}

/**
 * The address to come back to after a language change, without ?lang= (the
 * English version of a policy), so the new choice shows.
 */
function withoutPageLanguage(url) {
  const index = url.indexOf('?');
  if (index < 0) return url;
  const query = new URLSearchParams(url.slice(index + 1));
  if (!query.has('lang')) return url;
  query.delete('lang');
  const rest = query.toString();
  return url.slice(0, index) + (rest ? '?' + rest : '');
}

/**
 * Pick the request's language and give it to the views (once). only: a
 * language for this response alone (the English version of a policy).
 */
function applyLanguage(req, res, only) {
  if (req.language && !only) return req.language;
  const chosen = readCookie(req.headers.cookie, COOKIE);
  const saved = req.user && req.user.language;
  const { locale, source } = only
    ? { locale: only, source: 'page' }
    : i18n.resolve({
        saved,
        chosen,
        acceptLanguage: req.headers['accept-language'],
      });
  const text = i18n.translator(locale);
  const htmlLang = locale === i18n.PSEUDO ? i18n.FALLBACK : locale;
  req.language = { locale, source, chosen: i18n.supported(chosen) };
  req.t = text.t;
  const next =
    req.method === 'GET' && req.originalUrl.length <= MAX_NEXT_LENGTH
      ? withoutPageLanguage(req.originalUrl)
      : '/';
  Object.assign(res.locals, {
    locale,
    htmlLang,
    dir: text.dir,
    t: text.t,
    tHtml: text.tHtml,
    formatNumber: text.formatNumber,
    formatDate: text.formatDate,
    languages: i18n.LANGUAGES,
    languageNext: next,
    clientText: () => i18n.clientMessages(locale),
  });
  if (!res.headersSent) {
    res.setHeader('Content-Language', htmlLang);
    res.vary('Accept-Language');
  }
  return req.language;
}

/** Middleware; paths in serverPaths stay in English. */
function requestLanguage({ serverPaths = [] } = {}) {
  const english = i18n.translator(i18n.FALLBACK).t;
  return function (req, res, next) {
    if (serverPaths.some((p) => req.path === p || req.path.startsWith(p + '/'))) {
      req.t = english;
      return next();
    }
    applyLanguage(req, res);
    next();
  };
}

/**
 * Show this response in the language named by ?lang= (the policies link to
 * their English version this way); the choice in the menus is not changed.
 */
function pageLanguage(req, res) {
  const code = i18n.supported(req.query.lang);
  if (code) applyLanguage(req, res, code);
}

/**
 * Middleware for pages kept in English (the admin pages): the whole page,
 * header included, is English, so its lang attribute is right.
 */
function englishOnly() {
  const text = i18n.translator(i18n.FALLBACK);
  return function (req, res, next) {
    req.t = text.t;
    Object.assign(res.locals, {
      locale: i18n.FALLBACK,
      htmlLang: i18n.FALLBACK,
      dir: text.dir,
      t: text.t,
      tHtml: text.tHtml,
      formatNumber: text.formatNumber,
      formatDate: text.formatDate,
      clientText: () => i18n.clientMessages(i18n.FALLBACK),
    });
    if (!res.headersSent) res.setHeader('Content-Language', i18n.FALLBACK);
    next();
  };
}

module.exports = {
  COOKIE,
  readCookie,
  cookieOptions,
  applyLanguage,
  requestLanguage,
  pageLanguage,
  englishOnly,
};
