'use strict';
// What a failed send means for paced sending (kept apart from the mailer
// so it can be checked without a mail server).

// Enhanced status codes (RFC 3463) that say this recipient's mailbox or
// domain cannot take mail for good: bad mailbox, bad domain, bad address
// syntax, mailbox moved, no mail for the domain, mailbox disabled
const RECIPIENT_GONE = new Set([
  '5.1.1',
  '5.1.2',
  '5.1.3',
  '5.1.6',
  '5.1.10',
  '5.2.1',
]);

/**
 * What a failed send means for a job that must stay within the mail
 * provider's limits, from the SMTP command, reply code and enhanced status
 * code only, never the server's text, so it works with any provider:
 *   'refused'      a permanent failure for this recipient, given in answer
 *                  to RCPT TO with one of the codes above. Only this may
 *                  count towards an address being undeliverable
 *   'limit'        a 4xx reply (try later), or any other 5xx: the sender,
 *                  the message, a policy or a sending limit, or a refusal
 *                  without a clear recipient code. The run stops
 *   'unavailable'  no connection, a dropped connection, a timeout, the
 *                  sign-in refused, or anything else. The run stops
 */
function outcomeOf(error) {
  const status = error && error.responseCode;
  const code = error && error.code;
  const command =
    error && typeof error.command === 'string' ? error.command : '';
  const response =
    error && typeof error.response === 'string' ? error.response : '';
  const enhanced = /^\d{3}[ -](5\.\d{1,3}\.\d{1,3})(?=\s|$)/.exec(response);
  if (code === 'EAUTH') return 'unavailable';
  if (Number.isInteger(status) && status >= 400 && status < 500) return 'limit';
  if (Number.isInteger(status) && status >= 500 && status < 600) {
    const atRecipient = /^RCPT TO\b/i.test(command);
    return atRecipient && enhanced && RECIPIENT_GONE.has(enhanced[1])
      ? 'refused'
      : 'limit';
  }
  return 'unavailable';
}

/**
 * True when the mail server refused this recipient for good, for the mail
 * queue's suppression of undeliverable addresses (services/mail/sender.js):
 * outcomeOf's 'refused', or a bare 550 at RCPT TO with no enhanced code.
 * The unused-account job keeps the stricter outcomeOf.
 */
function recipientGone(error) {
  if (outcomeOf(error) === 'refused') return true;
  const command =
    error && typeof error.command === 'string' ? error.command : '';
  const response =
    error && typeof error.response === 'string' ? error.response : '';
  return (
    /^RCPT TO\b/i.test(command) &&
    error.responseCode === 550 &&
    !/^\d{3}[ -]\d\.\d{1,3}\.\d{1,3}(?=\s|$)/.test(response)
  );
}

module.exports = { outcomeOf, recipientGone, RECIPIENT_GONE };
