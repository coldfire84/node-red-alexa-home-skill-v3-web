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
// Needed for every change (POST, PUT, PATCH, DELETE) from a signed-in
// session, on every route (requireForChanges, before the routes in
// server/create-app.js), except EXEMPT: routes that cannot carry the token
// by design. The Origin/Referer check (services/web-utils.js
// sameOriginRequests) and the SameSite=Lax cookie stay as well.
///////////////////////////////////////////////////////////////////////////
const crypto = require('crypto');

const FIELD = '_csrf';
const HEADER = 'X-CSRF-Token';
// The key, set on each request by keyedBy() (one per app)
const KEY = Symbol('csrfKey');

const signedIn = (req) =>
  Boolean(req.session && req.isAuthenticated && req.isAuthenticated());

/** The session's token with key; undefined when signed out. */
function tokenWith(req, key) {
  if (!signedIn(req) || typeof req.sessionID !== 'string' || !key)
    return undefined;
  return crypto
    .createHmac('sha256', key)
    .update('csrf:' + req.sessionID)
    .digest('base64url');
}

/** The session's token (with the current secret); undefined when signed out. */
function token(req) {
  return tokenWith(req, req[KEY] && req[KEY][0]);
}

/**
 * True when the request carries the session's token. A token made with
 * the previous cookie secret (COOKIE_SECRET_PREVIOUS) still counts, so a
 * page left open across a rotation keeps working.
 */
function valid(req) {
  const given = (req.body && req.body[FIELD]) || req.get(HEADER);
  if (typeof given !== 'string') return false;
  const b = Buffer.from(given);
  return (req[KEY] || []).some((key) => {
    const expected = tokenWith(req, key);
    if (typeof expected !== 'string') return false;
    const a = Buffer.from(expected);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  });
}

/** Middleware: the keys for this app's tokens (the session secrets, current first). */
function keyedBy(secret) {
  const keys = Array.isArray(secret) ? secret : [secret];
  if (keys.length === 0 || keys.some((k) => typeof k !== 'string' || k === ''))
    throw new Error('the CSRF token needs the session secret');
  return function (req, res, next) {
    req[KEY] = keys;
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
// The answer to a change without the session's token, in English when
// the request's language is not known yet
const REFUSED = 'This page has expired. Reload it and try again.';

// Changes that do not need the token, and why. Paths as the routes see
// them (after the language prefix is taken off)
const EXEMPT = [
  // Sign-in, sign-up and the emailed-code pages: shown signed out, before
  // there is a session token; the reset and verify codes are their own
  { method: 'POST', path: '/login', why: 'sign-in form, before a session' },
  { method: 'POST', path: '/new-user', why: 'sign-up form, before a session' },
  { method: 'POST', path: '/verify', why: 'emailed verification code' },
  { method: 'POST', path: '/verify-resend', why: 'signed-out form' },
  { method: 'POST', path: '/lost-password', why: 'signed-out form' },
  // They check the token themselves and answer differently without it
  { method: 'POST', path: '/logout', why: 'checks the token itself' },
  { method: 'POST', path: '/privacy/notice', why: 'checks the token itself' },
  // Machine to machine: OAuth client credentials or bearer tokens, no
  // browser session
  { method: 'POST', path: '/auth/exchange', why: 'OAuth token endpoint' },
  { method: 'POST', path: '/api/v1/command2', why: 'Alexa API, bearer token' },
  {
    method: 'POST',
    path: '/api/v1/authorization',
    why: 'Alexa API, bearer token',
  },
  { method: 'POST', path: '/api/v1/devices', why: 'add-in API, bearer token' },
  {
    method: 'POST',
    path: '/api/ghome/action',
    why: 'Google API, bearer token',
  },
];

function exempt(req) {
  const path = req.path.length > 1 ? req.path.replace(/\/+$/, '') : req.path;
  return EXEMPT.some((e) => e.method === req.method && e.path === path);
}

/** Middleware: a change without the session's token is refused (403). */
// Signed out, there is no session to act for: the route sends the visitor
// to sign in.
function requireForChanges(req, res, next) {
  if (
    !CHANGES.includes(req.method) ||
    !signedIn(req) ||
    exempt(req) ||
    valid(req)
  )
    return next();
  res.set('X-CSRF-Refused', '1');
  const text = typeof req.t === 'function' ? req.t('api.pageExpired') : REFUSED;
  return res.status(403).type('text/plain').send(text);
}

module.exports = {
  FIELD,
  HEADER,
  CHANGES,
  REFUSED,
  EXEMPT,
  exempt,
  token,
  valid,
  keyedBy,
  exposeToken,
  requireForChanges,
};
