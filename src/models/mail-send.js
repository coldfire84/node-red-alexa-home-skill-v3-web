'use strict';
// One account email sent to an address (services/account-mail.js), for the
// limits per address. address is an HMAC of the address under a server
// secret, never the address itself. Removed by MongoDB a day after it was
// sent.
const mongoose = require('./mongoose');
const Schema = mongoose.Schema;

const MailSend = new Schema(
  {
    address: { type: String, required: true },
    kind: { type: String, required: true },
    at: { type: Date, required: true, default: Date.now, expires: 86400 },
  },
  { collection: 'mailsends', versionKey: false }
);
MailSend.index({ address: 1, at: 1 });

module.exports = mongoose.model('MailSend', MailSend);
