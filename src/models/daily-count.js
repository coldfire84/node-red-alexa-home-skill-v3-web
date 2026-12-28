'use strict';
// Counts per UTC day, shared by every web process: _id is the name and the
// day ("duplicate-install-email:2027-03-01"). Kept 40 days.
var mongoose = require('mongoose');
var Schema = mongoose.Schema;

var DailyCount = new Schema(
  {
    _id: String,
    count: { type: Number, default: 0 },
    day: Date,
  },
  { versionKey: false }
);
DailyCount.index({ day: 1 }, { expireAfterSeconds: 40 * 24 * 60 * 60 });

module.exports = mongoose.model('DailyCount', DailyCount);
