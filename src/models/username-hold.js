'use strict';
// A username asked for at sign-up with an address that already has an
// account (routes/default.js). No account is made then, but the username is
// held for a day as if one had been, so whether a username is taken after a
// sign-up does not tell whether the address had an account. Only the
// username is kept (lower case), never the address. Removed by MongoDB a
// day after it was held.
const mongoose = require('./mongoose');
const Schema = mongoose.Schema;

const UsernameHold = new Schema(
  {
    username: { type: String, required: true, unique: true },
    at: { type: Date, required: true, default: Date.now, expires: 86400 },
  },
  { collection: 'usernameholds', versionKey: false }
);

/** Holds username (lower case) for a day; a hold already there is kept. */
UsernameHold.statics.holdAsync = function (username) {
  return this.updateOne(
    { username },
    { $setOnInsert: { username, at: new Date() } },
    { upsert: true }
  );
};

module.exports = mongoose.model('UsernameHold', UsernameHold);
