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
function isEmailAddress(value) {
  return (
    typeof value === 'string' &&
    value.length <= 254 &&
    !/[\x00-\x1f\x7f]/.test(value) &&
    EMAIL_ADDRESS.test(value)
  );
}

module.exports = {
  PRIVATE_ACCOUNT_FIELDS,
  PRIVATE_ACCOUNT_PROJECTION,
  safeJson,
  publicAccount,
  isLocalPath,
  sameOriginRequests,
  isEmailAddress,
};
