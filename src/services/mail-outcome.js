'use strict';
// What a failed send means for paced sending (kept apart from the mailer
// so it can be checked without a mail server).

/**
 * What a failed send means for a job that must stay within the mail
 * provider's limits, from the SMTP reply code and the enhanced status code
 * (RFC 3463) only, never the server's text, so it works with any provider:
 *   'refused'      a permanent refusal for this recipient (5xx with an
 *                  address or mailbox status 5.1.x or 5.2.x, or a 5xx to
 *                  the recipient without one)
 *   'limit'        a 4xx reply (try later), or a 5xx for another reason,
 *                  such as a sending limit or a policy (5.7.x)
 *   'unavailable'  no connection, a dropped connection, a timeout, the
 *                  sign-in refused, or anything else
 */
function outcomeOf(error) {
  const status = error && error.responseCode;
  const code = error && error.code;
  const response =
    error && typeof error.response === 'string' ? error.response : '';
  const enhanced = /^\d{3}[ -]([245])\.(\d{1,3})\.\d{1,3}\b/.exec(response);
  if (Number.isInteger(status) && status >= 400 && status < 500) return 'limit';
  if (Number.isInteger(status) && status >= 500 && status < 600) {
    if (code === 'EAUTH') return 'unavailable';
    if (enhanced) {
      return enhanced[2] === '1' || enhanced[2] === '2' ? 'refused' : 'limit';
    }
    return code === 'EENVELOPE' ? 'refused' : 'limit';
  }
  return 'unavailable';
}

module.exports = { outcomeOf };
