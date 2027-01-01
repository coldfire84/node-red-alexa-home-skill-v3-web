'use strict';
// A pending sign-up (services/signup.js): one per address, keyed by the
// address's HMAC (services/mail/admission.js keyOf). It holds the address
// and language until the account is created, and the hashes of the links
// sent for its current generation, never a link itself. MongoDB removes it
// at expiresAt, 12 hours after the latest admitted request.
const mongoose = require('./mongoose');

const Signup = new mongoose.Schema(
  {
    addressKey: { type: String, required: true, unique: true },
    email: { type: String, required: true },
    language: { type: String },
    // Raised by each admitted request: links of an earlier one stop working
    generation: { type: Number, required: true, default: 0 },
    // The SHA-256 of each link sent for this generation (services/
    // link-tokens.js); any of them finishes the sign-up, once
    tokenHashes: { type: [String], default: [] },
    // Finish attempts refused (a taken username, a password the rule
    // refuses): at SIGNUP_MAX_REFUSED the sign-up is removed
    refused: { type: Number, default: 0 },
    // Set by the finish that won, so a second one with a link fails
    consumedAt: { type: Date },
    expiresAt: { type: Date, required: true, expires: 0 },
  },
  { collection: 'signups', versionKey: false }
);
Signup.index({ tokenHashes: 1 });

module.exports = mongoose.model('Signup', Signup);
