'use strict';
// The last result of each count the Admin pages show (services/
// count-results.js): one document per count, its _id the count's name
// (statistics, unused-accounts), replaced by each new count. Counts only:
// no user name, address, id or device name.
const mongoose = require('./mongoose');

const CountResult = new mongoose.Schema(
  {
    _id: String,
    // When the count started
    at: Date,
    // The run of the scheduled task that counted it
    runId: String,
    // The figures, as the page shows them
    value: mongoose.Schema.Types.Mixed,
  },
  { collection: 'countresults', versionKey: false }
);

module.exports = mongoose.model('CountResult', CountResult);
