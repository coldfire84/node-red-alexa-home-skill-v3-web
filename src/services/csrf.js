'use strict';
///////////////////////////////////////////////////////////////////////////
// A CSRF token for signed-in browser sessions
///////////////////////////////////////////////////////////////////////////
// One random token per signed-in session (32 bytes, base64url), kept in the
// session and created on the first page after signing in. Forms send it as
// the _csrf field, scripts as the X-CSRF-Token header. Signed-out visitors
// get no token, so no session is started for them (saveUninitialized
// stays false). Passport starts a new session on sign-in and sign-out, so
// the token changes with them.
//
// Used for sign-out (routes/default.js). Other session POSTs rely on the
// Origin/Referer check (services/web-utils.js sameOriginRequests).
///////////////////////////////////////////////////////////////////////////
const crypto = require('crypto');

const FIELD = '_csrf';
const HEADER = 'X-CSRF-Token';

const signedIn = (req) =>
  Boolean(req.session && req.isAuthenticated && req.isAuthenticated());

/** The session's token, created when needed; undefined when signed out. */
function token(req) {
  if (!signedIn(req)) return undefined;
  if (typeof req.session.csrf !== 'string')
    req.session.csrf = crypto.randomBytes(32).toString('base64url');
  return req.session.csrf;
}

/** True when the request carries the session's token. */
function valid(req) {
  const expected = req.session && req.session.csrf;
  const given = (req.body && req.body[FIELD]) || req.get(HEADER);
  if (typeof expected !== 'string' || typeof given !== 'string') return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Middleware: res.locals.csrfToken for the pages of signed-in sessions. */
function exposeToken(req, res, next) {
  res.locals.csrfToken = token(req);
  next();
}

module.exports = { FIELD, HEADER, token, valid, exposeToken };
