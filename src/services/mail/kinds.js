'use strict';
///////////////////////////////////////////////////////////////////////////
// Every kind of email the web app sends, one plain object each:
//   lane                account (asked for by a person) or operational
//   attempts            how many times it may be sent at most
//   maxAgeMs            past this after it was queued it is expired
//   honoursSuppression  not sent to an address refused for good
//   admission           the per-address limit it is counted under
//                       (services/mail/admission.js), or none
//   reserved            may use the queue's reserve (reset, verification)
//   params              the names of its non-secret parameters
//   alerts              false: never counts towards the mail alerts
//   prepare(message, { held })  re-reads what the email depends on and
//                       resolves { to, subject, text, html } (and kind, when
//                       sent as another kind), or NOT_NEEDED. Link kinds
//                       make their link here, store its hash, then render.
// Held kinds carry their own body (the caller renders it), kept in memory
// by the sender only while the caller waits: never stored. Another
// feature that sends mail adds one kind here and calls mail.send() or
// mail.sendAndWait().
//
// A kind whose email a feature renders (sign-up, account mail, email
// change) names it here; the feature module gives its prepare with
// provide(name, fn) when it loads, so this package never requires a
// feature (app.js loads them before the sender starts).
///////////////////////////////////////////////////////////////////////////
const defaults = require('../../config/mail-defaults');

const NOT_NEEDED = Symbol('not needed');
const { HOUR_MS, DAY_MS } = defaults;

// The prepare functions the features provide, by kind
const providers = new Map();
/** A prepare that calls the one provided for name. */
const provided = (name) => (message, context) => {
  const prepare = providers.get(name);
  if (!prepare)
    throw new TypeError('no prepare provided for mail kind ' + name);
  return prepare(message, context);
};

/** A kind whose caller gives the body and waits for the outcome. */
const held = (lane, maxAgeMs, extra = {}) =>
  Object.assign(
    {
      lane,
      attempts: 1,
      maxAgeMs,
      honoursSuppression: false,
      held: true,
      prepare: async (message, { held: body } = {}) =>
        body ? Object.assign({ to: message.to }, body) : NOT_NEEDED,
    },
    extra
  );

const KINDS = {
  // Email-first sign-up: the link to finish creating an account, or "you
  // already have an account" (sent as signup-existing), decided when sent
  'signup-link': {
    lane: 'account',
    attempts: 5,
    maxAgeMs: defaults.SIGNUP_LINK_LIFETIME_MS,
    honoursSuppression: true,
    admission: 'signup-link',
    prepare: provided('signup-link'),
  },
  // "You already have an account", for a sign-up with an address that has
  // one
  'signup-existing': {
    lane: 'account',
    attempts: 5,
    maxAgeMs: defaults.SIGNUP_LINK_LIFETIME_MS,
    honoursSuppression: true,
    admission: 'exists',
    prepare: provided('signup-existing'),
  },
  // Verification of a new account's address, and its resend
  verify: {
    lane: 'account',
    attempts: 5,
    maxAgeMs: defaults.SIGNUP_LINK_LIFETIME_MS,
    honoursSuppression: true,
    admission: 'verify',
    reserved: true,
    prepare: provided('verify'),
  },
  // Verification of a changed address
  'verify-change': {
    lane: 'account',
    attempts: 5,
    maxAgeMs: defaults.SIGNUP_LINK_LIFETIME_MS,
    honoursSuppression: true,
    reserved: true,
    params: ['revision'],
    prepare: provided('verify-change'),
  },
  // Lost password: the reset link, or the note for an address two
  // accounts share (sent as reset-help)
  reset: {
    lane: 'account',
    attempts: 5,
    maxAgeMs: 6 * HOUR_MS,
    honoursSuppression: true,
    admission: 'reset',
    reserved: true,
    prepare: provided('reset'),
  },
  'reset-help': {
    lane: 'account',
    attempts: 5,
    maxAgeMs: 6 * HOUR_MS,
    honoursSuppression: true,
    prepare: async () => NOT_NEEDED,
  },
  // The notice to the last verified address about a change of address:
  // saved only once the mail server has taken it
  'change-notice': held('account', defaults.CHANGE_NOTICE_WAIT_MS),
  // "Your account has been deleted": the address, username and language
  // only, dropped after 3 days whether sent or not
  deleted: {
    lane: 'account',
    attempts: 5,
    maxAgeMs: 3 * DAY_MS,
    honoursSuppression: true,
    params: ['username'],
    prepare: provided('deleted'),
  },
  // Service mail: each job keeps its own claims, pace and caps
  inactive: held('operational', HOUR_MS),
  'duplicate-bridge': held('operational', HOUR_MS),
  // Alerts to the admins: never counts towards the mail alerts
  'admin-alert': held('operational', HOUR_MS, { alerts: false }),
};

/** The kind named name; throws for an unknown one. */
function get(name) {
  if (!Object.hasOwn(KINDS, name))
    throw new TypeError('unknown mail kind: ' + name);
  return KINDS[name];
}

/** Adds a kind (another feature's email). */
function define(name, kind) {
  if (Object.hasOwn(KINDS, name))
    throw new TypeError('mail kind already defined: ' + name);
  KINDS[name] = kind;
}

/** Gives the prepare of a kind named here (a feature, when it loads). */
function provide(name, prepare) {
  get(name);
  providers.set(name, prepare);
}

module.exports = { get, define, provide, KINDS, NOT_NEEDED };
