'use strict';
///////////////////////////////////////////////////////////////////////////
// A CSRF token for signed-in browser sessions
///////////////////////////////////////////////////////////////////////////
// One random token per signed-in session (32 bytes, base64url), kept in the
// session. It is created when sign-in completes (issueOnSignIn wraps
// req.login), and saved with the new session before the answer, so the
// pages after it all render the same token. A session from before this
// change gets one on its first page; an existing token is never replaced,
// and a request is checked against the session's token as it is then. Forms send it as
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

/**
 * Middleware (after passport.initialize): a sign-in that starts a session
 * (Passport regenerates it) creates the token in the new session and saves
 * it before the sign-in goes on. Sign-ins without a session (the API's
 * bearer and basic authentication) are left alone.
 */
function issueOnSignIn(req, res, next) {
  const logIn = req.logIn;
  if (typeof logIn !== 'function') return next();
  req.login = req.logIn = function (user, options, done) {
    if (typeof options === 'function') {
      done = options;
      options = {};
    }
    options = options || {};
    return logIn.call(this, user, options, function (err) {
      if (err || options.session === false || !req.session) return done(err);
      token(req);
      req.session.save(done);
    });
  };
  next();
}

/** Middleware: res.locals.csrfToken for the pages of signed-in sessions. */
function exposeToken(req, res, next) {
  res.locals.csrfToken = token(req);
  next();
}

module.exports = { FIELD, HEADER, token, valid, issueOnSignIn, exposeToken };
