'use strict';
// The sender's lease (services/mail/sender.js): one document, so only one
// process sends, also while an old and a new container run side by side.
const mongoose = require('./mongoose');

const MailLock = new mongoose.Schema(
  {
    _id: String,
    holder: { type: String, required: true },
    until: { type: Date, required: true },
  },
  { collection: 'maillocks', versionKey: false }
);

module.exports = mongoose.model('MailLock', MailLock);
