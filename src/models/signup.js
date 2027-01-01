'use strict';
// A pending sign-up (services/signup.js): one per address, keyed by the
// address's HMAC (services/mail/admission.js keyOf). It holds the address
// and language until the account is created, and the hashes of the last
// links sent, each with its own expiry, never a link itself. MongoDB
// removes it at expiresAt, when its last link expires (12 hours after it
// was sent, or after the latest admitted request).
const mongoose = require('./mongoose');

const Signup = new mongoose.Schema(
  {
    addressKey: { type: String, required: true, unique: true },
    email: { type: String, required: true },
    language: { type: String },
    // Raised by each admitted request: a finish for an earlier one no
    // longer holds its claim
    generation: { type: Number, required: true, default: 0 },
    // The SHA-256 of each link sent (services/link-tokens.js), the last
    // SIGNUP_MAX_LINKS, with when each stops working; any of them finishes
    // the sign-up, once
    links: {
      type: [
        {
          _id: false,
          hash: { type: String, required: true },
          expiresAt: { type: Date, required: true },
        },
      ],
      default: [],
    },
    // Finish attempts refused (a taken username, a password the rule
    // refuses): at SIGNUP_MAX_REFUSED the sign-up is removed
    refused: { type: Number, default: 0 },
    // Set by the finish that won, so a second one with a link fails
    consumedAt: { type: Date },
    expiresAt: { type: Date, required: true, expires: 0 },
  },
  { collection: 'signups', versionKey: false }
);
Signup.index({ 'links.hash': 1 });

module.exports = mongoose.model('Signup', Signup);
