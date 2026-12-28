'use strict';
///////////////////////////////////////////////////////////////////////////
// One reading of a device id from a URL, for the GetState route
// (routes/alexa.js) and its rate limit (loaders/limiter.js), so both use
// the same parsed endpoint
///////////////////////////////////////////////////////////////////////////
// The endpoint id as the device lookup reads it, a number; null when it is
// not one, for which the route looks nothing up (it answers 500, as for
// a device the account does not have) and the requests share one count
// per account.
// Any all-digit id up to 20 characters counts as the number it is ("7",
// "007" and "0000000000000007" are one device); longer ones, and numbers
// past 15 digits, are refused before they are read.
function endpointIdOf(raw) {
  if (typeof raw !== 'string' || raw.length > 20 || !/^\d+$/.test(raw))
    return null;
  const digits = raw.replace(/^0+(?=\d)/, '');
  if (digits.length > 15) return null;
  return Number(digits);
}

module.exports = { endpointIdOf };
