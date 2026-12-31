'use strict';
// Service-wide settings, one document each, by a fixed _id. Written by
// the app and its maintenance scripts only.
//
// 'admin-cutover' (services/admin-role.js): endedAt, when the service
// account stopped counting as an admin (an admin account's first sign-in
// after the grant, or scripts/grant-admin.js --finish-cutover), and how
// (endedBy: 'sign-in' or 'script'). Never removed, so the service account
// never becomes an admin again.
const mongoose = require('./mongoose');

const Setting = new mongoose.Schema(
  {
    _id: String,
    endedAt: Date,
    endedBy: String,
  },
  { collection: 'settings', versionKey: false, strict: false }
);

module.exports = mongoose.model('Setting', Setting);
