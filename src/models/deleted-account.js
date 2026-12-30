'use strict';
// The id of each deleted account (services/account-deletion.js), whatever
// deleted it, kept for 60 days: longer than database backups are kept. A
// backup restored from before a deletion has the account again;
// scripts/reapply-deletions.js deletes it again from this list, saved
// before the restore. Only the id, when the deletion started and its
// reason ('self', 'inactive' or 'admin'): no username or address.
const mongoose = require('./mongoose');

const KEEP_DAYS = 60;

const DeletedAccount = new mongoose.Schema(
  {
    _id: mongoose.Schema.Types.ObjectId,
    at: Date,
    reason: String,
  },
  { collection: 'deletedaccounts', versionKey: false }
);
DeletedAccount.index(
  { at: 1 },
  { expireAfterSeconds: KEEP_DAYS * 24 * 60 * 60, name: 'at_ttl' }
);

module.exports = mongoose.model('DeletedAccount', DeletedAccount);
module.exports.KEEP_DAYS = KEEP_DAYS;
