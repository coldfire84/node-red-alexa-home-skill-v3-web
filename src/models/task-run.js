'use strict';
// Run records of the scheduled tasks (services/scheduled-tasks.js): one
// document per finished run, written once. Counts only: the runner keeps
// finite numbers from a task's result and fixed reason texts, never an
// error message, user name of an account or address. The newest 100 per
// task are kept (trimmed after each run), and none longer than 400 days.
const mongoose = require('./mongoose');

const RETENTION_DAYS = 400;

const TaskRun = new mongoose.Schema(
  {
    // The run id (random, 16 hex characters)
    _id: String,
    task: String,
    // apply or dry
    mode: String,
    // schedule, retry, admin or cli
    trigger: String,
    // The admin's user name for an admin trigger
    by: String,
    // ok, failed, interrupted or refused
    status: String,
    // A fixed text for failed, interrupted and refused
    reason: String,
    startedAt: Date,
    finishedAt: Date,
    limits: mongoose.Schema.Types.Mixed,
    counts: mongoose.Schema.Types.Mixed,
    // Dry runs only
    forecast: mongoose.Schema.Types.Mixed,
  },
  { collection: 'taskruns', versionKey: false }
);
TaskRun.index({ task: 1, startedAt: -1 });
TaskRun.index(
  { finishedAt: 1 },
  { expireAfterSeconds: RETENTION_DAYS * 24 * 60 * 60 }
);

module.exports = mongoose.model('TaskRun', TaskRun);
module.exports.RETENTION_DAYS = RETENTION_DAYS;
