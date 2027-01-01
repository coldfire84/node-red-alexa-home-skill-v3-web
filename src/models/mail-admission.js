'use strict';
// The emails admitted for one address on one UTC day (services/mail/
// admission.js): _id is the address key (an HMAC of the address, never the
// address) and the day. Removed by MongoDB two days after it was made.
const mongoose = require('./mongoose');

const TWO_DAYS_S = 2 * 24 * 60 * 60;

const MailAdmission = new mongoose.Schema(
  {
    _id: String,
    count: { type: Number, default: 0 },
    signups: { type: Number, default: 0 },
    // kind -> when the last one of that kind was admitted
    last: { type: mongoose.Schema.Types.Mixed },
    at: { type: Date, required: true, expires: TWO_DAYS_S },
  },
  { collection: 'mailadmissions', versionKey: false }
);

module.exports = mongoose.model('MailAdmission', MailAdmission);
