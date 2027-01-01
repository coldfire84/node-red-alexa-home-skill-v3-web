'use strict';
const config = require('../config/settings');
///////////////////////////////////////////////////////////////////////////
// Each request's language (services/i18n.js resolve()): set on req and on
// the views' locals, with Content-Language, Vary: Accept-Language, Cookie
// and Cache-Control (never in a shared cache) on the response. Calls from servers (the Alexa Lambda, Google, Node-RED) stay in
// English and get neither header.
///////////////////////////////////////////////////////////////////////////
const i18n = require('./i18n');
const address = require('./site-address');

// The language picked in the language menu, kept in this browser
const COOKIE = 'lang';
// A choice made while signed out, until the next sign in (browser session)
const PENDING_COOKIE = 'lang_new';
const COOKIE_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;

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

/** The pending choice's cookie: this browser session only. */
function pendingCookieOptions(production) {
  const options = cookieOptions(production);
  delete options.maxAge;
  return options;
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

// Where a platform names the person's language: Google's account linking
// request carries user_locale (Amazon's sends none; the Alexa app's
// Accept-Language is used)
const LINKING_START = '/auth/start';
function platformHint(req) {
  if (req.method !== 'GET' || req.path !== LINKING_START) return undefined;
  const value = req.query && req.query.user_locale;
  return typeof value === 'string' && value.length <= i18n.MAX_TAG_LENGTH ? value : undefined;
}

/** The path of the page a request came from on this site, or undefined. */
function refererPath(req) {
  const referer = req.headers.referer;
  if (typeof referer !== 'string' || referer.length > 4096) return undefined;
  let from;
  try {
    from = new URL(referer);
  } catch (e) {
    return undefined;
  }
  const hosts = [req.headers.host, config.get().WEB_HOSTNAME].filter(Boolean);
  return hosts.includes(from.host) ? from.pathname : undefined;
}

const isAuthPath = (path) => {
  const lower = String(path || '').toLowerCase();
  return lower === '/auth' || lower.startsWith('/auth/');
};
const reads = (req) => req.method === 'GET' || req.method === 'HEAD';

/**
 * The language the address gives a request, or undefined where the old
 * rules still apply: a page's language prefix, else English (UK) for an
 * address without one. Account linking (/auth) keeps finding the person's
 * language. A form or script sending to an address without a prefix gets
 * the language of the page it was sent from (when the browser names none:
 * the language chosen, else English).
 */
function addressLanguage(req) {
  if (req.addressLanguage) return req.addressLanguage;
  if (isAuthPath(req.path)) return undefined;
  if (reads(req)) return i18n.FALLBACK;
  const from = refererPath(req);
  if (isAuthPath(from)) return undefined;
  // No page named: the language chosen (account or menu), else English;
  // never the browser's language alone
  if (from === undefined) {
    return i18n.resolve({ saved: req.user && req.user.language, chosen: readCookie(req.headers.cookie, COOKIE) }).locale;
  }
  const split = address.splitPrefix(from);
  return split ? split.code : i18n.FALLBACK;
}

/** The language the person chose: on the account, else in this browser. */
function explicitChoice(req) {
  const saved = req.user && i18n.supported(req.user.language);
  return saved || i18n.supported(readCookie(req.headers.cookie, COOKIE));
}

/**
 * Pick the request's language and give it to the views (once). only: a
 * language for this response alone (the English version of a policy).
 */
function applyLanguage(req, res, only) {
  if (req.language && !only) return req.language;
  const chosen = readCookie(req.headers.cookie, COOKIE);
  const saved = req.user && req.user.language;
  const fromAddress = only ? undefined : addressLanguage(req);
  const { locale, source } = only
    ? { locale: only, source: 'page' }
    : fromAddress
    ? { locale: fromAddress, source: 'address' }
    : i18n.resolve({
        saved,
        chosen,
        hint: platformHint(req),
        acceptLanguage: req.headers['accept-language'],
      });
  const text = i18n.translator(locale);
  const htmlLang = i18n.htmlLang(locale);
  req.language = { locale, source, chosen: i18n.supported(chosen) };
  req.t = text.t;
  req.href = (url) => address.localPath(locale, url);
  // A language change comes back to this address, whatever its length (an
  // account linking request, query and all); POSTs come back home
  const next = req.method === 'GET' ? req.originalUrl : '/';
  Object.assign(res.locals, {
    locale,
    htmlLang,
    dir: text.dir,
    t: text.t,
    tHtml: text.tHtml,
    formatNumber: text.formatNumber,
    formatDate: text.formatDate,
    formatDateTime: text.formatDateTime,
    formatDay: text.formatDay,
    formatShort: text.formatShort,
    languages: i18n.LANGUAGES,
    languageNext: next,
    // Links to the site's pages in this language (site-address.js)
    href: (url) => address.localPath(locale, url),
    basePath: address.prefixFor(locale),
    clientText: () => i18n.clientMessages(locale),
  });
  if (!res.headersSent) {
    res.setHeader('Content-Language', htmlLang);
    // The page also depends on the lang cookie (and the session)
    res.vary('Accept-Language');
    res.vary('Cookie');
  }
  return req.language;
}

// Pages that read the same for everyone signed out (in the visitor's
// language); every other page is personal or part of a sign-in or linking
// flow
const PUBLIC_PAGES = ['/', '/about', '/docs', '/privacy', '/tos'];
// The help pages read the same for everyone signed out too
const PUBLIC_PREFIX = '/help';

/**
 * Cache-Control for a page in the visitor's language. Public pages, signed
 * out: private (a shared cache must not keep one language for everyone) and
 * checked again on each visit. Anything else: never stored.
 */
function cacheControl(req) {
  const path = address.trimSlashes(req.path);
  const reading = req.method === 'GET' || req.method === 'HEAD';
  const isPublic = PUBLIC_PAGES.includes(path) || path === PUBLIC_PREFIX || path.startsWith(PUBLIC_PREFIX + '/');
  return reading && !req.user && isPublic ? 'private, no-cache' : 'private, no-store';
}

// English needs no notice: the United States' English differs in spelling only
const NO_NOTICE = ['en', 'en-US'];

/**
 * A link to this page in the browser's language, when the site has it, the
 * page is in another, and the person has not chosen a language (Google
 * advises links to the other versions, never a switch by itself). Shown in
 * the browser's language; closing it keeps this page's language.
 */
function languageNotice(req, res) {
  if (explicitChoice(req)) return;
  const browser = i18n.negotiate(req.headers['accept-language']);
  if (!browser || NO_NOTICE.includes(browser) || browser === req.language.locale) return;
  const words = i18n.translator(browser);
  res.locals.languageNotice = {
    lang: i18n.htmlLang(browser),
    href: address.swapLanguage(req.originalUrl, browser),
    text: words.t('languageNotice.link'),
    close: words.t('languageNotice.close'),
    label: words.t('language.label'),
    keep: req.language.locale,
  };
}

/**
 * The canonical address and language versions of a page for search
 * engines (header.ejs), for the pages they may index. A route can change
 * them (res.locals.seo: canonical, languages) before rendering; error
 * pages have none.
 */
function searchLinks(req, res) {
  if (!address.isIndexed(req.path)) return;
  const path = address.trimSlashes(req.path).toLowerCase();
  res.locals.seo = { path };
  res.locals.seoLinks = () => {
    const seo = res.locals.seo;
    if (!seo || res.locals.status || res.statusCode >= 400) return undefined;
    return {
      canonical: seo.canonical || address.absolute(res.locals.locale, seo.path),
      alternates: seo.canonical ? [] : address.alternates(seo.path, seo.languages),
    };
  };
}

/**
 * Middleware, before the language is picked: a page address with a
 * language prefix is routed as the same page without it (req.addressLanguage
 * keeps the language). The prefix in another letter case, or "/de" without
 * its slash, moves permanently to "/de/...". An address with ?lang= (the
 * old way to the English version of a policy or article) moves to that
 * language's address. An address without a prefix, opened from outside the
 * site by someone who chose another language (account or language menu),
 * goes to that language's address; the browser's language alone never moves
 * anyone.
 */
function languageAddress() {
  return function (req, res, next) {
    const at = req.url.indexOf('?');
    const query = at < 0 ? '' : req.url.slice(at);
    let path = req.path;
    const split = address.splitPrefix(path);
    if (split) {
      req.addressLanguage = split.code;
      const rest = split.rest || '/';
      // Not a page: not found (in that language)
      if (!address.isPagePath(rest)) return next();
      if (reads(req) && (split.raw !== split.raw.toLowerCase() || split.rest === '')) {
        return res.redirect(301, address.localPath(split.code, rest) + query);
      }
      req.url = rest + query;
      path = rest;
    }
    if (!reads(req) || !address.isPagePath(path)) return next();
    const params = new URLSearchParams(query.slice(1));
    const asked = params.has('lang') ? i18n.supported(params.get('lang')) : undefined;
    if (asked) {
      params.delete('lang');
      const left = params.toString();
      // An old link or bookmark to the English version, opened by someone
      // who chose another language: the address without a prefix would send
      // them back to their own language, so the page is shown here, in
      // English
      const choice = explicitChoice(req);
      if (asked === i18n.FALLBACK && choice && choice !== i18n.FALLBACK) {
        req.addressLanguage = i18n.FALLBACK;
        req.url = path + (left ? '?' + left : '');
        res.vary('Cookie');
        return next();
      }
      return res.redirect(301, address.localPath(asked, path) + (left ? '?' + left : ''));
    }
    if (!split) {
      res.vary('Cookie');
      const choice = explicitChoice(req);
      if (choice && choice !== i18n.FALLBACK && refererPath(req) === undefined) {
        res.setHeader('Cache-Control', 'private, no-store');
        return res.redirect(302, address.localPath(choice, path) + query);
      }
    }
    next();
  };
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
    res.setHeader('Cache-Control', cacheControl(req));
    if (reads(req) && address.isPagePath(req.path)) {
      languageNotice(req, res);
      searchLinks(req, res);
    }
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
  // A language change from here comes back without ?lang=, so it shows
  if (req.method === 'GET') res.locals.languageNext = withoutPageLanguage(req.originalUrl);
}

/**
 * Middleware for pages kept in English (the admin pages): the whole page,
 * header included, is English, so its lang attribute is right.
 */
function englishOnly() {
  return function (req, res, next) {
    applyLanguage(req, res, i18n.FALLBACK);
    next();
  };
}

/**
 * The visitor's own language for this response, on a page otherwise kept
 * in English: the admin pages' refusal for an account without the role is
 * read by people who are not admins (services/admin-role.js).
 */
function visitorLanguage(req, res) {
  const { locale } = i18n.resolve({
    saved: req.user && req.user.language,
    chosen: readCookie(req.headers.cookie, COOKIE),
    hint: platformHint(req),
    acceptLanguage: req.headers['accept-language'],
  });
  return applyLanguage(req, res, locale);
}

module.exports = {
  COOKIE,
  PENDING_COOKIE,
  readCookie,
  cookieOptions,
  pendingCookieOptions,
  applyLanguage,
  requestLanguage,
  languageAddress,
  explicitChoice,
  pageLanguage,
  englishOnly,
  visitorLanguage,
};
