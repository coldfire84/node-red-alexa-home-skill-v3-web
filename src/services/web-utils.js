///////////////////////////////////////////////////////////////////////////
// Helpers shared by the Express app, routes and views
///////////////////////////////////////////////////////////////////////////
const logger = require('../loaders/logger');

// Account fields that must never leave the server
const PRIVATE_ACCOUNT_FIELDS = ['hash', 'salt', 'password', 'mqttPass', 'attempts'];
// Mongo projection that removes PRIVATE_ACCOUNT_FIELDS
const PRIVATE_ACCOUNT_PROJECTION = Object.fromEntries(
  PRIVATE_ACCOUNT_FIELDS.map((field) => [field, 0])
);
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
// Characters that must be escaped when JSON is embedded in a <script> block:
// <, >, & and the two JavaScript line terminators (U+2028, U+2029)
const SCRIPT_UNSAFE_CHARS = new RegExp(
  '[<>&' + String.fromCharCode(0x2028, 0x2029) + ']',
  'g'
);
const CONTROL_CHARS = /[\x00-\x1f\x7f]/;

const toUnicodeEscape = (ch) =>
  '\\' + 'u' + ch.charCodeAt(0).toString(16).padStart(4, '0');

/**
 * Serialise a value for embedding in an inline <script> block.
 */
function safeJson(value) {
  return JSON.stringify(value === undefined ? null : value).replace(
    SCRIPT_UNSAFE_CHARS,
    toUnicodeEscape
  );
}

/**
 * Return a plain copy of an account without password, hash or MQTT
 * credential fields, for rendering or returning to the browser.
 */
function publicAccount(account) {
  if (!account) return account;
  const plain =
    typeof account.toObject === 'function'
      ? account.toObject()
      : Object.assign({}, account);
  for (const field of PRIVATE_ACCOUNT_FIELDS) delete plain[field];
  return plain;
}

/**
 * True when target is a relative path on this site (optionally under
 * prefix), so it is safe to redirect to.
 */
function isLocalPath(target, prefix = '/') {
  return (
    typeof target === 'string' &&
    target.startsWith('/') &&
    !target.startsWith('//') &&
    !target.startsWith('/\\') &&
    !CONTROL_CHARS.test(target) &&
    target.startsWith(prefix)
  );
}

/**
 * Reject state-changing requests whose Origin (or Referer) names another
 * site. Requests without either header (server-to-server API clients) are
 * not affected. allowedHosts lists extra host[:port] values, such as the
 * public host name when the app runs behind a proxy.
 */
function sameOriginRequests({ allowedHosts = [], exemptPaths = [] } = {}) {
  return function (req, res, next) {
    if (SAFE_METHODS.has(req.method)) return next();
    if (exemptPaths.some((p) => req.path === p || req.path.startsWith(p + '/')))
      return next();
    const source = req.get('origin') || req.get('referer');
    if (!source) return next();
    let host = null;
    try {
      host = new URL(source).host;
    } catch (e) {
      host = null;
    }
    const allowed = allowedHosts.concat(req.get('host') || []);
    if (host && allowed.includes(host)) return next();
    logger.log(
      'warn',
      '[App] Rejected ' + req.method + ' ' + req.path + ' from origin: ' + source
    );
    return res.status(403).send('Request origin not allowed');
  };
}

// An email address as text: user@domain.tld, at most 254 characters, with
// none of the characters that have a special meaning in mail headers.
const EMAIL_ADDRESS = /^[^\s@<>,;:"()[\]\\]+@[^\s@<>,;:"()[\]\\]+\.[^\s@<>,;:"()[\]\\]+$/;
// A MongoDB ObjectId as text: 24 hexadecimal digits
const OBJECT_ID = /^[0-9a-fA-F]{24}$/;

// A request value used in a database lookup: the value itself when it is
// non-empty text (and matches shape, when given), else undefined. A
// parsed body or query can hold objects and arrays, which MongoDB would
// read as query operators or a list of values.
function requireString(value, shape) {
  if (typeof value !== 'string' || value === '') return undefined;
  if (shape && !shape.test(value)) return undefined;
  return value;
}

function isEmailAddress(value) {
  return (
    typeof value === 'string' &&
    value.length <= 254 &&
    !/[\x00-\x1f\x7f]/.test(value) &&
    EMAIL_ADDRESS.test(value)
  );
}

// A redirect address's host (host:port) and scheme, read with the WHATWG URL
// parser as browsers read it. An explicit port is kept even when it is the
// scheme's default (https://host:443 is not https://host), and a host is
// only read after "scheme://", as the earlier parser did. Unparseable
// addresses have neither.
const AUTHORITY = /^\s*[A-Za-z][A-Za-z0-9+.-]*:\/\/(?:[^@/?#\\]*@)?(\[[^\]]*\]|[^:/?#\\]*)(?::(\d+))?/;
function redirectAuthority(uri) {
  if (typeof uri !== 'string') return { host: null, protocol: null };
  let parsed;
  try {
    parsed = new URL(uri);
  } catch (e) {
    return { host: null, protocol: null };
  }
  const authority = AUTHORITY.exec(uri);
  if (!authority) return { host: null, protocol: parsed.protocol };
  const host = authority[2] !== undefined && !parsed.port ? parsed.hostname + ':' + authority[2] : parsed.host;
  return { host, protocol: parsed.protocol };
}

/**
 * Whether an OAuth redirect address belongs to one of an application's
 * domains: its host, or (for app links) its scheme as written in domains.
 */
function redirectMatchesDomains(uri, domains) {
  const { host, protocol } = redirectAuthority(uri);
  return (domains || []).some(
    // As before: the scheme keeps its colon, so the http/https exclusions
    // never apply (a domain entry "https:" would match any https address)
    (domain) => (host !== null && host === domain) || (protocol !== null && protocol === domain && protocol !== 'http' && protocol !== 'https')
  );
}

// The redirect URLs registered for an OAuth client (Admin, Services)
function registeredRedirects(application) {
  return ((application && application.redirect_uris) || []).filter(
    (uri) => typeof uri === 'string' && uri !== ''
  );
}

/**
 * Whether linking may send a code to this redirect address. With a list of
 * redirect URLs, the address must be one of them exactly as written. With
 * none yet, its host must be one of the client's domains and its scheme
 * https. { allowed, hostOnly }: hostOnly says the host match was used.
 */
function redirectAllowed(application, uri) {
  if (typeof uri !== 'string' || uri === '') return { allowed: false, hostOnly: false };
  const list = registeredRedirects(application);
  if (list.length) return { allowed: list.includes(uri), hostOnly: false };
  const { protocol } = redirectAuthority(uri);
  return {
    allowed: protocol === 'https:' && redirectMatchesDomains(uri, (application && application.domains) || []),
    hostOnly: true,
  };
}

// Why a redirect URL typed on Admin, Services cannot be registered, or
// null: it must be an absolute https URL with a host, no user name or
// password, no fragment, no wildcard and no spaces, written in lower-case
// "https://" as clients send it
function redirectUrlProblem(uri) {
  if (typeof uri !== 'string' || uri === '') return 'is empty';
  if (uri.length > 2000) return 'is too long';
  if (/\s/.test(uri)) return 'contains a space';
  if (uri.includes('*')) return 'contains a wildcard';
  if (uri.includes('#')) return 'contains a fragment (#)';
  if (!uri.startsWith('https://')) return 'does not start with https://';
  let parsed;
  try {
    parsed = new URL(uri);
  } catch (e) {
    return 'is not a URL';
  }
  if (!parsed.hostname) return 'has no host';
  if (parsed.username || parsed.password || uri.includes('@')) return 'contains a user name or password';
  // Linking compares redirect URLs character for character, so the host
  // must be written as clients send it: an entry is refused, not rewritten
  const rest = uri.slice('https://'.length);
  const end = rest.search(/[/?]/);
  const host = end === -1 ? rest : rest.slice(0, end);
  if (/[A-Z]/.test(host)) return 'has capital letters in the host; enter the host in lower case';
  if (host !== parsed.host) {
    if (/:0*443$/.test(host)) return 'has the default port (:443); leave the port out';
    if (host.endsWith(':')) return 'has an empty port; leave the colon out';
    return 'is not written as clients send it; enter the host as ' + parsed.host;
  }
  return null;
}

/**
 * The redirect URL list sent from Admin, Services: a list of strings (or
 * one string, one URL per line). Entries are trimmed, empty ones dropped
 * and repeats removed. { uris } or { error } naming the first bad entry.
 */
function parseRedirectUrls(value) {
  if (value === undefined || value === null) return { uris: [] };
  const entries = typeof value === 'string' ? value.split('\n') : value;
  if (!Array.isArray(entries) || entries.some((e) => typeof e !== 'string')) {
    return { error: 'Redirect URLs must be a list of text' };
  }
  const uris = [];
  for (const entry of entries.map((e) => e.trim()).filter(Boolean)) {
    const problem = redirectUrlProblem(entry);
    if (problem) return { error: 'The redirect URL ' + entry + ' ' + problem };
    if (!uris.includes(entry)) uris.push(entry);
  }
  return { uris };
}

// An OAuth client_id as sent (the token endpoint's body, the query of the
// start of linking): decimal text, or a whole number from JSON, within the
// safe integer range. { id } with it as a number; { error: 'missing' }
// when none was sent; { error: 'malformed' } for any other type or shape
// ("42junk", " 42", "4.2e1", a list, an object, a fraction).
function parseClientId(raw) {
  if (raw === undefined || raw === null || raw === '') return { error: 'missing' };
  let id;
  if (typeof raw === 'string') {
    if (!/^[0-9]{1,16}$/.test(raw)) return { error: 'malformed' };
    id = Number(raw);
  } else if (typeof raw === 'number') {
    id = raw;
  } else {
    return { error: 'malformed' };
  }
  if (!Number.isSafeInteger(id) || id < 0) return { error: 'malformed' };
  return { id };
}

module.exports = {
  parseClientId,
  redirectAuthority,
  redirectMatchesDomains,
  PRIVATE_ACCOUNT_FIELDS,
  PRIVATE_ACCOUNT_PROJECTION,
  safeJson,
  publicAccount,
  isLocalPath,
  sameOriginRequests,
  isEmailAddress,
  requireString,
  OBJECT_ID,
  registeredRedirects,
  redirectAllowed,
  redirectUrlProblem,
  parseRedirectUrls,
};
