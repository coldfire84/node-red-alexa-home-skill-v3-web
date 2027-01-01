'use strict';
// The superuser's resend of device lists (services/admin-resend.js): one
// document, the current or last run. Holds account ids and counts only.
const mongoose = require('./mongoose');

const ResendRun = new mongoose.Schema(
  {
    _id: String,
    // running, finished, stopped (too many failures) or interrupted (the
    // app stopped during the run)
    state: String,
    // all (every active account), google-linked (every Google-linked
    // account, Google only) or retry (the last run's failures)
    kind: String,
    // The process running it (a random id per start of the app)
    owner: String,
    startedAt: Date,
    updatedAt: Date,
    finishedAt: Date,
    since: Date,
    // The accounts to visit, sorted, and for each what to send to
    // (1 Alexa, 2 Google, 3 both)
    ids: [String],
    platforms: [Number],
    total: Number,
    next: Number,
    counts: {
      visited: Number,
      alexaSent: Number,
      googleSent: Number,
      alexaUnlinked: Number,
      googleUnlinked: Number,
      failed: Number,
      skipped: Number,
    },
    // Accounts with a failed send, and which platforms failed
    failed: [{ _id: false, id: String, alexa: Boolean, google: Boolean }],
    reason: String,
  },
  { collection: 'resendruns', versionKey: false }
);

module.exports = mongoose.model('ResendRun', ResendRun);
