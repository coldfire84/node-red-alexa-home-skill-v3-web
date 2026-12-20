'use strict';
///////////////////////////////////////////////////////////////////////////
// Removes credentials from log messages before they are written.
// Log messages are mostly built by joining strings and JSON.stringify()
// output, so redaction works on the final text.
///////////////////////////////////////////////////////////////////////////
const REDACTED = '[redacted]';
const SECRET_KEYS = [
  'token',
  'accessToken',
  'access_token',
  'refreshToken',
  'refresh_token',
  'id_token',
  'client_secret',
  'clientSecret',
  'secret',
  'password',
  'currentPassword',
  'mqttPass',
  'hash',
  'salt',
];
// "key": "value" pairs in JSON text, for the keys above
const KEYS = '(?:' + SECRET_KEYS.join('|') + ')';
const SECRET_JSON_VALUE = new RegExp(
  '("' + KEYS + '"\\s*:\\s*)"(?:[^"\\\\]|\\\\.)*"',
  'g'
);
// The same in JSON that was encoded twice: \"key\":\"value\". Inside the
// value, a quote is \\\", a backslash \\\\ and other escapes \\n.
const SECRET_JSON_VALUE_TWICE = new RegExp(
  String.raw`(\\"` +
    KEYS +
    String.raw`\\"\s*:\s*)\\"(?:[^"\\]|\\\\\\"|\\\\\\\\|\\\\[^"\\])*\\"`,
  'g'
);
// "code": "value" is an OAuth grant code, unless it is an upper-case error
// code such as INVALID_VALUE, which stays readable
const CODE_JSON_VALUE = /("code"\s*:\s*)"((?:[^"\\]|\\.)*)"/g;
const ERROR_CODE = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/;
// Authorization header values, as sent (case-sensitive, credential-length)
const AUTH_HEADER_VALUE = /\b(Bearer|Basic) [A-Za-z0-9._~+/=-]{16,}/g;
// Credentials in URLs: scheme://user:password@host
const URL_PASSWORD = /(\b[a-z][a-z0-9+.-]*:\/\/[^:/\s@]+:)[^@\s/]+@/gi;
// One-time tokens in request paths (email verification, password reset)
const PATH_TOKEN = /(\/(?:verify|change-password)\/)[^\s"?/]+/g;
// Google OAuth access tokens, wherever they appear
const GOOGLE_TOKEN = /\bya29\.[A-Za-z0-9._-]+/g;
// Login with Amazon access and refresh tokens, wherever they appear
const AMAZON_TOKEN = /Atz[ar]\|[A-Za-z0-9._~+/=|-]+/g;

function redact(text) {
  if (typeof text !== 'string') return text;
  return text
    .replace(SECRET_JSON_VALUE, '$1"' + REDACTED + '"')
    .replace(SECRET_JSON_VALUE_TWICE, '$1\\"' + REDACTED + '\\"')
    .replace(CODE_JSON_VALUE, (match, prefix, value) =>
      ERROR_CODE.test(value) ? match : prefix + '"' + REDACTED + '"'
    )
    .replace(AUTH_HEADER_VALUE, '$1 ' + REDACTED)
    .replace(URL_PASSWORD, '$1' + REDACTED + '@')
    .replace(PATH_TOKEN, '$1' + REDACTED)
    .replace(GOOGLE_TOKEN, REDACTED)
    .replace(AMAZON_TOKEN, REDACTED);
}

module.exports = { redact, REDACTED };
