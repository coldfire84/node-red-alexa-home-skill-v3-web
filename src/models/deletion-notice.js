'use strict';
// The confirmation email of an unused-account deletion, waiting to be sent
// (services/inactive-accounts.js). The account itself is already deleted:
// this keeps only what the email needs, the address, the language and the
// username, for at most 30 days. _id is the deleted account's id, so a
// deletion finished twice queues one email.
const mongoose = require('./mongoose');

const KEEP_DAYS = 30;

const DeletionNotice = new mongoose.Schema(
  {
    _id: mongoose.Schema.Types.ObjectId,
    email: String,
    language: String,
    username: String,
    // When the account was marked for deletion
    deletedAt: Date,
    // While a run sends it, so two runs never send it twice
    sending: Date,
    // Removed by MongoDB after this, sent or not
    expiresAt: Date,
  },
  { collection: 'deletionnotices', versionKey: false }
);
DeletionNotice.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('DeletionNotice', DeletionNotice);
module.exports.KEEP_DAYS = KEEP_DAYS;
