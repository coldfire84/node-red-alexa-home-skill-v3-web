'use strict';
///////////////////////////////////////////////////////////////////////////
// MAIL_PLAINTEXT_LOCAL (plain SMTP, no TLS) is for a local test server
// only: it takes effect only when MAIL_SERVER is a loopback address
// (127.0.0.0/8, ::1), localhost, or a host of the mail test compose
// (test/e2e/mail). Set for any other host, mail does not start
// (services/mail/index.js), so no credentials or links leave without TLS.
///////////////////////////////////////////////////////////////////////////
const LOCAL_NAMES = new Set(['localhost', '::1', 'mailpit', 'mailpit-tls']);
const LOOPBACK_V4 = /^127(\.\d{1,3}){3}$/;

/** Whether host is a loopback or local test mail server. */
function isLocalHost(host) {
  const name = String(host || '')
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  return LOCAL_NAMES.has(name) || LOOPBACK_V4.test(name);
}

/** Whether plain SMTP is allowed: the setting, and a local host. */
const allowed = (env) =>
  env.MAIL_PLAINTEXT_LOCAL === true && isLocalHost(env.MAIL_SERVER);

/** Whether the setting is on for a host that is not local. */
const refused = (env) =>
  env.MAIL_PLAINTEXT_LOCAL === true && !isLocalHost(env.MAIL_SERVER);

module.exports = { isLocalHost, allowed, refused };
