'use strict';
// Anonymous daily usage totals, one document per UTC day (services/usage.js).
// _id is the day, "YYYY-MM-DD"; the counters are nested objects of numbers.
// Written with $inc on the collection directly; read here with lean().
const mongoose = require('./mongoose');

const UsageDay = new mongoose.Schema(
  {
    _id: String,
    day: Date,
  },
  {
    collection: 'usagedays',
    strict: false,
    versionKey: false,
    autoIndex: false,
  }
);

module.exports = mongoose.model('UsageDay', UsageDay);
