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
const SECRET_JSON_VALUE = new RegExp(
  '("(?:' + SECRET_KEYS.join('|') + ')"\\s*:\\s*)"(?:[^"\\\\]|\\\\.)*"',
  'g'
);
// "code": "value" is an OAuth grant code, unless it is an upper-case error
// code such as INVALID_VALUE, which stays readable
const CODE_JSON_VALUE = /("code"\s*:\s*)"((?:[^"\\]|\\.)*)"/g;
const ERROR_CODE = /^[A-Z0-9_]*$/;
// Authorization header values
const AUTH_HEADER_VALUE = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi;
// Login with Amazon access and refresh tokens, wherever they appear
const AMAZON_TOKEN = /Atz[ar]\|[A-Za-z0-9._~+/=|-]+/g;

function redact(text) {
  if (typeof text !== 'string') return text;
  return text
    .replace(SECRET_JSON_VALUE, '$1"' + REDACTED + '"')
    .replace(CODE_JSON_VALUE, (match, prefix, value) =>
      ERROR_CODE.test(value) ? match : prefix + '"' + REDACTED + '"'
    )
    .replace(AUTH_HEADER_VALUE, '$1 ' + REDACTED)
    .replace(AMAZON_TOKEN, REDACTED);
}

module.exports = { redact, REDACTED };
