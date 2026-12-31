'use strict';
// Who changed what on the Admin pages that keep an audit (the scheduled
// tasks page, and the data requests handled on Admin, Data requests): one
// document per change, kept for two years. A data request record holds the
// account's internal id and no other detail of the person who asked: no
// username or address.
const mongoose = require('./mongoose');

const RETENTION_DAYS = 2 * 365;

const AdminAudit = new mongoose.Schema(
  {
    // task:<name>, or data-request
    subject: String,
    at: Date,
    // The admin's user name, and from 0.62 the admin's account id
    by: String,
    byId: String,
    // enable, disable, schedule, run, dry-run; export, delete
    action: String,
    // Data requests: started (written before the action), then done or
    // failed. Still started: the action did not finish.
    outcome: String,
    // Data requests: the account's internal id (24 hex characters); records
    // from before 0.61.1 may lack it
    accountId: String,
    // For schedule: the old and new hour
    from: mongoose.Schema.Types.Mixed,
    to: mongoose.Schema.Types.Mixed,
    // Admin password resets (subject admin-password, action reset-link or
    // reset-script; services/admin-alerts.js): the account's
    // passwordRevision before, the alert (pending, sent, partial or none),
    // one entry per admin address (a keyed hash, never the address:
    // { key, state sent, failed or gave-up, tries }), and the clean-up
    // steps (links and sessions: done or failed)
    revisionBefore: Number,
    alert: String,
    alerts: { type: [mongoose.Schema.Types.Mixed], default: undefined },
    cleanup: mongoose.Schema.Types.Mixed,
    // The delivery sending its alert holds it (lease) until then
    leaseUntil: Date,
    lease: String,
  },
  { collection: 'adminaudits', versionKey: false }
);
AdminAudit.index({ subject: 1, at: -1 });
AdminAudit.index({ subject: 1, alert: 1 });
AdminAudit.index(
  { at: 1 },
  { expireAfterSeconds: RETENTION_DAYS * 24 * 60 * 60, name: 'at_ttl' }
);

module.exports = mongoose.model('AdminAudit', AdminAudit);
