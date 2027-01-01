'use strict';
///////////////////////////////////////////////////////////////////////////
// The named defaults of sign-up, the mail queue and the new-password rule,
// in one place. check() is run at start-up (config/startup.js): the values
// must agree with each other, or the app does not start.
///////////////////////////////////////////////////////////////////////////
const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const DEFAULTS = Object.freeze({
  // Sign-up links
  SIGNUP_LINK_LIFETIME_MS: 12 * HOUR_MS,
  SIGNUP_TOKEN_BYTES: 32,
  SIGNUP_MAX_LINKS: 5,
  SIGNUP_MAX_REFUSED: 10,
  // Per address, across every kind, a UTC day
  MAIL_PER_ADDRESS_PER_DAY: 5,
  SIGNUP_PER_ADDRESS_PER_DAY: 3,
  // One email of a kind to an address in this time
  MAIL_KIND_GAP_MS: 15 * MINUTE_MS,
  // Site-wide, a rolling hour
  MAIL_SIGNUP_PER_HOUR: 20,
  MAIL_EXISTS_PER_HOUR: 20,
  // Queue bound, and the extra room for reset and verification mail
  MAIL_QUEUE_MAX: 500,
  MAIL_QUEUE_RESERVED: 100,
  // The change-of-address notice must be taken by the mail server in this
  // time, or the change is not saved
  CHANGE_NOTICE_WAIT_MS: 15 * SECOND_MS,
  // The sender
  MAIL_CLAIM_MS: 2 * MINUTE_MS,
  MAIL_SEND_DEADLINE_MS: 60 * SECOND_MS,
  SMTP_CONNECTION_TIMEOUT_MS: 10 * SECOND_MS,
  SMTP_GREETING_TIMEOUT_MS: 10 * SECOND_MS,
  SMTP_SOCKET_TIMEOUT_MS: 30 * SECOND_MS,
  MAIL_LOCK_RENEW_MS: 20 * SECOND_MS,
  MAIL_POLL_MS: 5 * SECOND_MS,
  MAIL_PER_SECOND: 1,
  RETRY_DELAYS_MS: Object.freeze([1, 5, 15, 60, 240].map((m) => m * MINUTE_MS)),
  RETRY_JITTER: 0.2,
  SENDER_HOLD_MS: 15 * MINUTE_MS,
  MAIL_MAX_QUEUED_AGE_MS: 3 * DAY_MS,
  MAIL_RECORD_KEEP_MS: 7 * DAY_MS,
  SUPPRESSION_KEEP_MS: 180 * DAY_MS,
  // Alerts
  MAIL_BACKLOG_ALERT_MS: 15 * MINUTE_MS,
  SENDER_FAILURES_TO_ALERT: 5,
  // The new-password rule
  PASSWORD_MIN_CHARS: 15,
  PASSWORD_MAX_CHARS: 128,
  BREACH_CHECK_TIMEOUT_MS: 2 * SECOND_MS,
});

/** Problems with a set of defaults (an empty list when they agree). */
function check(d = DEFAULTS) {
  const problems = [];
  const need = (ok, text) => ok || problems.push(text);
  need(
    d.SIGNUP_PER_ADDRESS_PER_DAY < d.MAIL_PER_ADDRESS_PER_DAY,
    'SIGNUP_PER_ADDRESS_PER_DAY must be below MAIL_PER_ADDRESS_PER_DAY'
  );
  need(
    d.MAIL_SEND_DEADLINE_MS < d.MAIL_CLAIM_MS,
    'MAIL_SEND_DEADLINE_MS must be below MAIL_CLAIM_MS'
  );
  need(
    d.MAIL_LOCK_RENEW_MS * 2 < d.MAIL_CLAIM_MS,
    'MAIL_LOCK_RENEW_MS must be well below MAIL_CLAIM_MS'
  );
  need(
    d.SMTP_SOCKET_TIMEOUT_MS < d.MAIL_SEND_DEADLINE_MS,
    'SMTP_SOCKET_TIMEOUT_MS must be below MAIL_SEND_DEADLINE_MS'
  );
  need(
    d.CHANGE_NOTICE_WAIT_MS < d.MAIL_CLAIM_MS,
    'CHANGE_NOTICE_WAIT_MS must be below MAIL_CLAIM_MS'
  );
  need(
    d.SIGNUP_LINK_LIFETIME_MS <= d.MAIL_MAX_QUEUED_AGE_MS,
    'SIGNUP_LINK_LIFETIME_MS must not exceed MAIL_MAX_QUEUED_AGE_MS'
  );
  need(
    d.MAIL_QUEUE_RESERVED < d.MAIL_QUEUE_MAX,
    'MAIL_QUEUE_RESERVED must be below MAIL_QUEUE_MAX'
  );
  need(
    d.PASSWORD_MIN_CHARS >= 15 && d.PASSWORD_MAX_CHARS >= 64,
    'the password lengths must allow 15 to at least 64 characters'
  );
  need(
    d.PASSWORD_MIN_CHARS < d.PASSWORD_MAX_CHARS,
    'PASSWORD_MIN_CHARS must be below PASSWORD_MAX_CHARS'
  );
  need(
    d.RETRY_JITTER >= 0 && d.RETRY_JITTER < 1,
    'RETRY_JITTER must be from 0 to below 1'
  );
  need(
    d.RETRY_DELAYS_MS.every(
      (ms, i, all) => ms > 0 && (i === 0 || ms >= all[i - 1])
    ),
    'RETRY_DELAYS_MS must grow'
  );
  return problems;
}

module.exports = Object.assign({ check, MINUTE_MS, HOUR_MS, DAY_MS }, DEFAULTS);
