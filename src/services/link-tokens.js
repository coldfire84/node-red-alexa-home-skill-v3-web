'use strict';
///////////////////////////////////////////////////////////////////////////
// The one-time codes in emailed links (verification, password reset and
// sign-up). A new code is LINK_TOKEN_BYTES random bytes, base64url: only
// its SHA-256 is stored, in the link's existing field (verifyemails.token,
// lostpasswords.uuid), so the full code exists only in the email.
//
// Links sent before 0.66 stored the code as it is, in another shape (32 hex
// characters for verification, 42 for reset). Until they expire (at most a
// day) a code of that shape is looked up as it is. A stored hash (64 hex
// characters) has neither shape, so one read from the database cannot be
// used as a link.
///////////////////////////////////////////////////////////////////////////
const crypto = require('crypto');

const LINK_TOKEN_BYTES = 32;
// base64url of LINK_TOKEN_BYTES bytes, with no padding
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

/** The stored form of a code: its SHA-256, in hex. */
function hashOf(token) {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

/** A new code for a link: { token } for the email, { hash } to store. */
function create() {
  const token = crypto.randomBytes(LINK_TOKEN_BYTES).toString('base64url');
  return { token, hash: hashOf(token) };
}

/**
 * The stored value to look a code given as text up by: the hash of a code
 * of the new shape, or the code itself when it has the shape of the links
 * sent before 0.66 (legacyShape). null for anything else, which is not
 * looked up at all.
 */
function storedValueOf(given, legacyShape) {
  if (typeof given !== 'string') return null;
  if (TOKEN_SHAPE.test(given)) return hashOf(given);
  if (legacyShape && legacyShape.test(given)) return given;
  return null;
}

module.exports = {
  create,
  hashOf,
  storedValueOf,
  TOKEN_SHAPE,
  LINK_TOKEN_BYTES,
};
