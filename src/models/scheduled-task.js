'use strict';
// Scheduled tasks (services/scheduled-tasks.js): one document per
// registered task, its _id the task's name. Holds the switch, the run time,
// a waiting Run now or Dry run, the lease of the run in progress and the
// outcome of the last run. Counts only: no account data.
const mongoose = require('./mongoose');

const ScheduledTask = new mongoose.Schema(
  {
    _id: String,
    // Off until an admin switches it on
    enabled: { type: Boolean, default: false },
    // Runs daily at this hour, UTC (0 to 23)
    hourUtc: Number,
    // When the next run is due; null while off
    nextRunAt: Date,
    // Raised on every change from the Admin page; a change names the
    // version it was based on
    version: { type: Number, default: 0 },
    // A Run now (apply) or Dry run (dry) waiting to be picked up
    // { mode, by, at }
    request: { type: mongoose.Schema.Types.Mixed, default: null },
    // The run in progress: who holds it and until when
    // { owner, runId, mode, trigger, startedAt, heartbeatAt, expiresAt,
    // counts }
    lease: { type: mongoose.Schema.Types.Mixed, default: null },
    // The send state shared by every run of the task (services/
    // mail-pace.js): { lastAt, day, used }, the last email and the emails
    // of that UTC day
    pace: { type: mongoose.Schema.Types.Mixed, default: null },
    // { runId, status, finishedAt }
    lastRun: { type: mongoose.Schema.Types.Mixed, default: null },
    // The record of the run just ended (models/task-run.js), written in
    // the same update that releases the lease and removed once it is in
    // the run history: a process that stops in between leaves it here,
    // and the next check copies it to the history
    unrecorded: { type: mongoose.Schema.Types.Mixed, default: null },
    // Failed real runs in a row, and retries used since the last run at
    // the run time
    failures: {
      count: { type: Number, default: 0 },
      retries: { type: Number, default: 0 },
    },
    updatedAt: Date,
    // The admin's user name
    updatedBy: String,
  },
  { collection: 'scheduledtasks', versionKey: false }
);

module.exports = mongoose.model('ScheduledTask', ScheduledTask);
