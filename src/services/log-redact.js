'use strict';
///////////////////////////////////////////////////////////////////////////
// Removes credentials from log messages before they are written.
// Log messages are mostly built by joining strings and JSON.stringify()
// output, so redaction works on the final text. redactValue() also walks
// the objects passed to the logger as metadata.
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
  // Lock PINs, and the Google two-factor challenge that carries one
  'pin',
  'challenge',
];
// "code" is an OAuth grant code, unless it is an error or status code,
// which stays readable: upper-case words joined by _ (INVALID_VALUE),
// Node.js system errors (ETIMEDOUT) or a short number (404)
const CODE_KEY = 'code';
const ERROR_CODE = /^(?:[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+|E[A-Z]{2,}|\d{1,4})$/;
const KEYS = '(?:' + SECRET_KEYS.concat(CODE_KEY).join('|') + ')';
const lower = (key) => String(key).toLowerCase();
const isSecretKey = (key) => SECRET_KEYS.some((k) => lower(k) == lower(key));
const isCodeKey = (key) => lower(key) == CODE_KEY;
const keepsValue = (key, value) =>
  isCodeKey(key) &&
  (typeof value == 'string' || typeof value == 'number') &&
  ERROR_CODE.test(String(value));

// "key": value pairs in JSON text, for the keys above (any case), at any
// depth of encoding: JSON in a string in JSON reads \"key\": \"value\", one
// level more \\\"key\\\": \\\"value\\\". The backslashes before the key's
// quotes are captured, and must be the same after it.
const JSON_KEY = new RegExp('(\\\\*)"(' + KEYS + ')\\1"\\s*:\\s*', 'gi');
// A value that is not a string: a number, true, false or null
const BARE_VALUE = /^-?[\w.+-]+/;

// Where a JSON string value ends: its value starts at start, and its
// opening quote had depth backslashes before it. A quote closes the value
// when the run r of backslashes before it has r % (2 * depth + 2) == depth
// (depth 0: an even run, as in plain JSON); other quotes are escaped ones
// inside the value. Returns the index of the closing quote's first
// backslash (or of the quote), -1 when the text ends first.
function stringEnd(text, start, depth) {
  for (let i = start; i < text.length; i++) {
    if (text[i] != '"') continue;
    let run = 0;
    while (run < i - start && text[i - 1 - run] == '\\') run++;
    if (run % (2 * depth + 2) == depth) return i - depth;
  }
  return -1;
}

// Where a JSON object or array value ends: the index after its closing
// bracket, or the end of the text (malformed: all of the rest is the
// value). Its strings (quoted with depth backslashes, as the key) are
// skipped whole, so a bracket inside one never ends it early; brackets of
// both kinds are counted, so nested values end where they close.
const CLOSING = { '{': '}', '[': ']' };
function bracketEnd(text, start, depth = 0) {
  const quote = '\\'.repeat(depth) + '"';
  let level = 0;
  for (let i = start; i < text.length; i++) {
    if (text.startsWith(quote, i)) {
      const end = stringEnd(text, i + quote.length, depth);
      if (end < 0) return text.length;
      i = end + quote.length - 1;
    } else if (CLOSING[text[i]]) level++;
    else if ((text[i] === '}' || text[i] === ']') && --level === 0)
      return i + 1;
  }
  return text.length;
}

// The same outside JSON (util.inspect and similar): strings in ' or ",
// with backslash escapes
function looseBracketEnd(text, start) {
  let level = 0;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < text.length && text[j] !== c) j += text[j] === '\\' ? 2 : 1;
      if (j >= text.length) return text.length;
      i = j;
    } else if (CLOSING[c]) level++;
    else if ((c === '}' || c === ']') && --level === 0) return i + 1;
  }
  return text.length;
}

// The JSON value after a key: [end index, the value's text]. An object or
// array is a whole value (a PIN sent as ["1234"]); its text is replaced by
// a string
function jsonValue(text, start, opening, depth) {
  if (text.startsWith(opening, start)) {
    const end = stringEnd(text, start + opening.length, depth);
    if (end < 0) return [text.length, text.slice(start + opening.length)];
    return [end + opening.length, text.slice(start + opening.length, end)];
  }
  if (CLOSING[text[start]]) {
    const end = bracketEnd(text, start, depth);
    return [end, text.slice(start, end)];
  }
  const bare = BARE_VALUE.exec(text.slice(start));
  return bare ? [start + bare[0].length, bare[0]] : undefined;
}

function redactJsonPairs(text) {
  let out = '';
  let last = 0;
  const pattern = new RegExp(JSON_KEY.source, JSON_KEY.flags);
  let match;
  while ((match = pattern.exec(text))) {
    const opening = match[1] + '"';
    const start = match.index + match[0].length;
    const value = jsonValue(text, start, opening, match[1].length);
    if (!value) continue;
    pattern.lastIndex = value[0];
    if (keepsValue(match[2], value[1])) continue;
    out += text.slice(last, start) + opening + REDACTED + opening;
    last = value[0];
  }
  return out + text.slice(last);
}

// key: 'value', key: "value", key: 123, key: [ ... ], key: { ... } and
// key=value outside JSON (objects printed by util.inspect, MongoDB errors,
// query strings)
const LOOSE_PAIR = new RegExp(
  '(?<![\\w"\\\\])(' +
    KEYS +
    ')(?:(\\s*:\\s*)("(?:[^"\\\\]|\\\\.)*"|\'(?:[^\'\\\\]|\\\\.)*\'|-?\\d[\\w.]*|[[{])' +
    '|=([^\\s&"\',;)}\\]]+))',
  'gi'
);
function redactLoosePairs(text) {
  // Objects and arrays first: the whole value, to its closing bracket
  const opening = new RegExp(LOOSE_PAIR.source, LOOSE_PAIR.flags);
  let out = '';
  let last = 0;
  let match;
  while ((match = opening.exec(text))) {
    if (match[3] !== '[' && match[3] !== '{') continue;
    const start = match.index + match[0].length - 1;
    const end = looseBracketEnd(text, start);
    out += text.slice(last, start) + "'" + REDACTED + "'";
    last = end;
    opening.lastIndex = end;
  }
  text = out + text.slice(last);
  return text.replace(LOOSE_PAIR, (match, key, colon, value, setting) => {
    if (setting !== undefined) {
      return keepsValue(key, setting) ? match : key + '=' + REDACTED;
    }
    if (value === '[' || value === '{') return match;
    const unquoted = value.replace(/^["']|["']$/g, '');
    return keepsValue(key, unquoted)
      ? match
      : key + colon + "'" + REDACTED + "'";
  });
}

// Values MongoDB repeats in its error messages: E11000 ... dup key: { ... }
// and Cast to ... failed for value "..."
const DUP_KEY = /(dup key: )\{[^}]*\}/g;
const CAST_VALUE =
  /(failed for value )("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\S+)/g;
// Authorization header values, as sent (case-sensitive, credential-length)
const AUTH_HEADER_VALUE = /\b(Bearer|Basic) [A-Za-z0-9._~+/=-]{16,}/g;
// Credentials in URLs: scheme://user:password@host
const URL_PASSWORD = /(\b[a-z][a-z0-9+.-]*:\/\/[^:/\s@]+:)[^@\s/]+@/gi;
// One-time tokens in request paths (email verification, password reset)
const PATH_TOKEN =
  /(\/(?:verify|change-password|new-user\/finish)\/)[^\s"?/]+/g;
// Google OAuth access tokens, wherever they appear
const GOOGLE_TOKEN = /\bya29\.[A-Za-z0-9._-]+/g;
// Login with Amazon access and refresh tokens, wherever they appear
const AMAZON_TOKEN = /Atz[ar]\|[A-Za-z0-9._~+/=|-]+/g;

// The values of the service's own secrets (config/settings.js registers
// them), masked wherever they appear, whatever logged them
let secretValues = [];
/** Sets the secret values to mask (at least 8 characters each). */
function registerSecrets(values) {
  secretValues = (Array.isArray(values) ? values : [])
    .filter((v) => typeof v === 'string' && v.length >= 8)
    .sort((a, b) => b.length - a.length);
}

function maskSecrets(text) {
  let out = text;
  for (const secret of secretValues)
    if (out.includes(secret)) out = out.split(secret).join(REDACTED);
  return out;
}

function redact(text) {
  if (typeof text !== 'string') return text;
  return redactLoosePairs(redactJsonPairs(maskSecrets(text)))
    .replace(DUP_KEY, '$1{ ' + REDACTED + ' }')
    .replace(CAST_VALUE, '$1' + REDACTED)
    .replace(AUTH_HEADER_VALUE, '$1 ' + REDACTED)
    .replace(URL_PASSWORD, '$1' + REDACTED + '@')
    .replace(PATH_TOKEN, '$1' + REDACTED)
    .replace(GOOGLE_TOKEN, REDACTED)
    .replace(AMAZON_TOKEN, REDACTED);
}

const MAX_DEPTH = 8;
/**
 * A redacted copy of a value logged as metadata: strings as in redact(),
 * the values of the keys above replaced (numbers and objects too), objects,
 * arrays and errors walked. The caller's objects are not changed.
 */
function redactValue(value, key, depth = 0, seen = new WeakSet()) {
  if (key !== undefined && value !== undefined && value !== null) {
    if (isSecretKey(key)) return REDACTED;
    if (isCodeKey(key)) return keepsValue(key, value) ? value : REDACTED;
  }
  if (typeof value == 'string') return redact(value);
  if (value === null || typeof value != 'object') return value;
  if (value instanceof Date) return value;
  if (depth >= MAX_DEPTH || seen.has(value)) return REDACTED;
  seen.add(value);
  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, undefined, depth + 1, seen));
  }
  const copy = {};
  if (value instanceof Error) {
    copy.name = value.name;
    copy.message = redact(value.message);
    if (value.stack) copy.stack = redact(value.stack);
  }
  for (const k of Object.keys(value)) {
    copy[k] = redactValue(value[k], k, depth + 1, seen);
  }
  return copy;
}

module.exports = { redact, redactValue, registerSecrets, REDACTED };
