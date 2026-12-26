'use strict';
// The answer once a rate limit is reached (loaders/limiter.js)
// A browser opening a page gets the site's error page (in its language,
// with a way back); scripts and API callers (no Accept header, or JSON or
// */* first: axios, the Alexa Lambda, the Node-RED add-in) get the short
// text as before. Browsers list text/html first when opening a page.
function wantsPage(req) {
  const first = String(req.get('accept') || '')
    .split(',')[0]
    .split(';')[0]
    .trim()
    .toLowerCase();
  return first === 'text/html' || first === 'application/xhtml+xml';
}
function tooManyRequests(req, res, next, options) {
  if (req.method === 'GET' && wantsPage(req)) {
    const error = new Error('Too Many Requests');
    error.status = options.statusCode;
    return next(error);
  }
  res.status(options.statusCode).send(options.message);
}
module.exports = { tooManyRequests, wantsPage };
