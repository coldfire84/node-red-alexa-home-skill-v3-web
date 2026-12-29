'use strict';
// Who changed what on the Admin pages that keep an audit (the scheduled
// tasks page): one document per change, kept for two years.
const mongoose = require('./mongoose');

const RETENTION_DAYS = 2 * 365;

const AdminAudit = new mongoose.Schema(
  {
    // task:<name>
    subject: String,
    at: Date,
    // The admin's user name
    by: String,
    // enable, disable, schedule, run, dry-run
    action: String,
    // For schedule: the old and new hour
    from: mongoose.Schema.Types.Mixed,
    to: mongoose.Schema.Types.Mixed,
  },
  { collection: 'adminaudits', versionKey: false }
);
AdminAudit.index({ subject: 1, at: -1 });
AdminAudit.index(
  { at: 1 },
  { expireAfterSeconds: RETENTION_DAYS * 24 * 60 * 60, name: 'at_ttl' }
);

module.exports = mongoose.model('AdminAudit', AdminAudit);
