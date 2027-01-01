'use strict';
// An address the mail server refused for good (services/mail/sender.js): no
// email that honours suppression goes to it until expiresAt. _id is the
// address key (an HMAC of the address); the address itself is not kept.
const mongoose = require('./mongoose');

const MailSuppression = new mongoose.Schema(
  {
    _id: String,
    reason: { type: String, required: true },
    at: { type: Date, required: true },
    expiresAt: { type: Date, required: true, expires: 0 },
  },
  { collection: 'mailsuppressions', versionKey: false }
);

module.exports = mongoose.model('MailSuppression', MailSuppression);
