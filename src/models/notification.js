'use strict';
// Alerts for the admins (services/notifications.js): one document per
// event type and key, such as task.failed:inactive-accounts. Facts are a
// declared shape (names, numbers, dates and texts from code), never
// account data.
const mongoose = require('./mongoose');

const Notification = new mongoose.Schema(
  {
    // type + ':' + key
    _id: String,
    type: String,
    key: String,
    severity: String,
    // The latest facts
    facts: mongoose.Schema.Types.Mixed,
    // This streak: first and latest occurrence, and how many
    firstAt: Date,
    lastAt: Date,
    count: Number,
    // Set by resolve; cleared by the next notify, which starts a new streak
    resolvedAt: Date,
    // Hidden on the Admin pages until the next occurrence
    dismissedAt: Date,
    dismissedBy: String,
    // channel name -> when that channel last delivered for this key
    sent: mongoose.Schema.Types.Mixed,
  },
  { collection: 'notifications', versionKey: false }
);

module.exports = mongoose.model('Notification', Notification);
