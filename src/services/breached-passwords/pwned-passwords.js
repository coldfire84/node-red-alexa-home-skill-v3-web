'use strict';
///////////////////////////////////////////////////////////////////////////
// The breached-password check against the Pwned Passwords range API of
// Have I Been Pwned (https://haveibeenpwned.com/API/v3): only the first 5
// hex characters of the password's SHA-1 are sent; the suffixes that come
// back are compared here. Add-Padding asks for a padded answer, so its size
// does not tell which prefix was asked for; padding rows have a count of 0.
// No subscription or key is needed.
///////////////////////////////////////////////////////////////////////////
const crypto = require('crypto');
const https = require('https');
const defaults = require('../../config/mail-defaults');

const HOST = 'api.pwnedpasswords.com';
const PREFIX_LENGTH = 5;
const MAX_ANSWER_BYTES = 512 * 1024;

/** GET https://HOST/path; resolves the body, rejects on any failure. */
function httpsGet(path, headers, timeoutMs) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      { host: HOST, path, method: 'GET', headers, timeout: timeoutMs },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error('status ' + res.statusCode));
        }
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          body += chunk;
          if (body.length > MAX_ANSWER_BYTES)
            req.destroy(new Error('answer too long'));
        });
        res.on('end', () => resolve(body));
        res.on('error', reject);
      }
    );
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end();
  });
}

/** The password's SHA-1 in upper-case hex, split into prefix and suffix. */
function hashParts(password) {
  const hex = crypto
    .createHash('sha1')
    .update(password, 'utf8')
    .digest('hex')
    .toUpperCase();
  return {
    prefix: hex.slice(0, PREFIX_LENGTH),
    suffix: hex.slice(PREFIX_LENGTH),
  };
}

// One line of a range answer: the 35 hex characters after the prefix, a
// colon, and a count
const ANSWER_LINE = /^[0-9A-F]{35}:\d+$/i;
/** Whether a range answer has the expected form: at least one line, each well formed. */
function wellFormed(answer) {
  const lines = String(answer)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return lines.length > 0 && lines.every((line) => ANSWER_LINE.test(line));
}

/** Resolves what promise resolves, or rejects once ms have passed. */
function within(promise, ms) {
  let timer;
  const late = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error('deadline')), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/** Whether a range answer lists the suffix with a count above 0. */
function listed(answer, suffix) {
  for (const line of String(answer).split(/\r?\n/)) {
    const [rest, count] = line.trim().split(':');
    if (rest && rest.toUpperCase() === suffix && Number(count) > 0) return true;
  }
  return false;
}

/**
 * A checker: checkPassword(password) resolves 'breached', 'ok' or
 * 'unavailable' (no whole answer within timeoutMs, an answer not in the
 * range form, or any failure). get(path, headers, timeoutMs) is the HTTP
 * call (replaced in tests); timeoutMs is also the deadline for the whole
 * answer, not only for a quiet socket.
 */
function create({
  get = httpsGet,
  timeoutMs = defaults.BREACH_CHECK_TIMEOUT_MS,
} = {}) {
  return {
    name: 'pwned-passwords',
    async checkPassword(password) {
      const { prefix, suffix } = hashParts(password);
      try {
        const answer = await within(
          get(
            '/range/' + prefix,
            { 'Add-Padding': 'true', 'User-Agent': 'web-app-password-check' },
            timeoutMs
          ),
          timeoutMs
        );
        if (!wellFormed(answer)) return 'unavailable';
        return listed(answer, suffix) ? 'breached' : 'ok';
      } catch (e) {
        return 'unavailable';
      }
    },
  };
}

module.exports = { create, hashParts, listed, wellFormed, HOST, PREFIX_LENGTH };
