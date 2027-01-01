'use strict';
// How many emails of a kind reached an outcome on a UTC day (services/
// mail/queue.js). Counts only: no address, account or id. Kept with no end
// date, to show volumes over time.
const mongoose = require('./mongoose');

const MailDailyTotal = new mongoose.Schema(
  {
    // day + '|' + kind + '|' + outcome
    _id: String,
    day: { type: String, required: true },
    kind: { type: String, required: true },
    lane: { type: String, required: true },
    outcome: { type: String, required: true },
    count: { type: Number, default: 0 },
  },
  { collection: 'maildailytotals', versionKey: false }
);
MailDailyTotal.index({ day: 1 });

module.exports = mongoose.model('MailDailyTotal', MailDailyTotal);
