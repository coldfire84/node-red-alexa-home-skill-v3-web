'use strict';
///////////////////////////////////////////////////////////////////////////
// Access log lines without one-time codes
///////////////////////////////////////////////////////////////////////////
// Email verification and password links carry a one-time code in the
// path (/verify/<code>, /change-password/<code>, also under a language
// prefix). The access log keeps the path with the code replaced, in the
// request URL and in the Referer (the next page's request names it). The
// search terms of the Admin pages (q and account, which can be an email
// address) are replaced the same way.
///////////////////////////////////////////////////////////////////////////

const CODE_PATHS = /\/(verify|change-password|new-user\/finish)\/[^/?#\s"]+/gi;
// The search terms of the Admin pages (an address or username), in the
// query of an /admin/ address
const ADMIN_QUERY = /(\/admin\/[^?#\s"]*\?)([^#\s"]*)/gi;
const SEARCH_TERMS = /(^|&)(q|account)=[^&]*/gi;

/** The URL or Referer with any one-time code and Admin search term replaced. */
function redactCodes(value) {
  if (typeof value !== 'string') return value;
  return value
    .replace(CODE_PATHS, '/$1/[code]')
    .replace(
      ADMIN_QUERY,
      (all, path, query) => path + query.replace(SEARCH_TERMS, '$1$2=[search]')
    );
}

/**
 * Morgan's "combined" format, with the URL and Referer passed through
 * redactCodes. Call once with the morgan module.
 */
function combinedRedacted(morgan) {
  morgan.token('url-redacted', (req) => redactCodes(req.originalUrl || req.url));
  morgan.token('referrer-redacted', (req) =>
    redactCodes(req.headers.referer || req.headers.referrer)
  );
  return ':remote-addr - :remote-user [:date[clf]] ":method :url-redacted HTTP/:http-version" :status :res[content-length] ":referrer-redacted" ":user-agent"';
}

module.exports = { redactCodes, combinedRedacted };
