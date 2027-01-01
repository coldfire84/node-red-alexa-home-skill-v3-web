'use strict';
// Attempt counters for lock PINs (services/lock-pin.js): one row per lock
// and one per account, each for a fixed window. key is "d:<accountId>:
// <endpointId>" or "a:<accountId>". Removed by MongoDB a day after the
// window ends.
const mongoose = require('./mongoose');
const Schema = mongoose.Schema;

const PinAttempt = new Schema(
  {
    key: { type: String, required: true, unique: true },
    // Attempts in flight plus wrong PINs, this window
    reserved: { type: Number, required: true, default: 0 },
    // Wrong PINs, this window
    failed: { type: Number, required: true, default: 0 },
    // Random for each window (services/lock-pin.js), so an attempt from an
    // earlier window or before a reset changes nothing
    generation: { type: String, required: true },
    windowEnds: { type: Date, required: true },
    expiresAt: { type: Date, required: true, expires: 0 },
  },
  { collection: 'pinattempts', versionKey: false }
);

module.exports = mongoose.model('PinAttempt', PinAttempt);
