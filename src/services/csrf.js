'use strict';
///////////////////////////////////////////////////////////////////////////
// A CSRF token for signed-in browser sessions
///////////////////////////////////////////////////////////////////////////
// The token is an HMAC-SHA256 of the session ID, keyed with the session
// secret (COOKIE_SECRET), in base64url (43 characters). Nothing is stored:
// sign-in makes no session write beyond Passport's own, so it cannot fail
// on one. Passport starts a new session (a new ID) on sign-in and
// sign-out, so the token changes with them, and every page of one session
// renders the same token. A request is checked against the token of its
// own session. Forms send it as the _csrf field, scripts as the
// X-CSRF-Token header. Signed-out visitors get no token, so no session is
// started for them (saveUninitialized stays false).
//
// Used for sign-out (routes/default.js) and for every change on the Admin
// pages (requireForChanges, on /admin in server/create-app.js). Other
// session POSTs rely on the Origin/Referer check (services/web-utils.js
// sameOriginRequests), which runs for Admin as well.
///////////////////////////////////////////////////////////////////////////
const crypto = require('crypto');

const FIELD = '_csrf';
const HEADER = 'X-CSRF-Token';
// The key, set on each request by keyedBy() (one per app)
const KEY = Symbol('csrfKey');

const signedIn = (req) =>
  Boolean(req.session && req.isAuthenticated && req.isAuthenticated());

/** The session's token; undefined when signed out. */
function token(req) {
  if (!signedIn(req) || typeof req.sessionID !== 'string' || !req[KEY])
    return undefined;
  return crypto
    .createHmac('sha256', req[KEY])
    .update('csrf:' + req.sessionID)
    .digest('base64url');
}

/** True when the request carries the session's token. */
function valid(req) {
  const expected = token(req);
  const given = (req.body && req.body[FIELD]) || req.get(HEADER);
  if (typeof expected !== 'string' || typeof given !== 'string') return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Middleware: the key for this app's tokens (the session secret). */
function keyedBy(secret) {
  if (typeof secret !== 'string' || secret === '')
    throw new Error('the CSRF token needs the session secret');
  return function (req, res, next) {
    req[KEY] = secret;
    next();
  };
}

/** Middleware: res.locals.csrfToken for the pages of signed-in sessions. */
function exposeToken(req, res, next) {
  res.locals.csrfToken = token(req);
  next();
}

// Methods that change something: the token is needed for them
const CHANGES = ['POST', 'PUT', 'PATCH', 'DELETE'];
// The answer to a change without the session's token
const REFUSED =
  'This page is out of date or was not opened from this site. Reload it and try again.';

/** Middleware: a change without the session's token is refused (403). */
// Signed out, there is no session to act for: the route sends the visitor
// to sign in.
function requireForChanges(req, res, next) {
  if (!CHANGES.includes(req.method) || !signedIn(req) || valid(req))
    return next();
  res.set('X-CSRF-Refused', '1');
  return res.status(403).type('text/plain').send(REFUSED);
}

module.exports = {
  FIELD,
  HEADER,
  CHANGES,
  REFUSED,
  token,
  valid,
  keyedBy,
  exposeToken,
  requireForChanges,
};
