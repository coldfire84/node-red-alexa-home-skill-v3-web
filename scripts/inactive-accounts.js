///////////////////////////////////////////////////////////////////////////
// Unused accounts: warn, remind, then delete accounts not used for one
// year (src/services/inactive-accounts.js; docs/operations/
// inactive-accounts.md). The app runs it daily as a scheduled task (Admin,
// Scheduled tasks); this script is for manual dry runs and runs.
///////////////////////////////////////////////////////////////////////////
// Usage, inside the running container (it uses the app's .env, database
// and mail settings):
//   node scripts/inactive-accounts.js              dry run: what is due and
//                                                  the forecast, counts only
//   node scripts/inactive-accounts.js --apply      send the emails and delete
// Options:
//   --apply            act (without it nothing is changed and no email is
//                      sent). Takes the scheduled task's lease, so it never
//                      overlaps a scheduled run (refused while one is going),
//                      sends at the task's pace and in its window, and leaves
//                      a run record shown on the Admin page
//   --limit <n>        delete at most n accounts in this run (only lowers
//                      INACTIVE_MAX_DELETIONS)
//   --max-emails <n>   send at most n emails in this run (only lowers the
//                      day's budget); the rest are sent on later runs, and a
//                      late warning still gives 30 days' notice
// Refused in preview mode (PREVIEW_MODE=1), and --apply is refused without
// the mail settings (MAIL_SERVER, MAIL_USER).
// Exit status: 0 done; 1 something failed (see the counts), sending stopped
// at a mail limit, or the run was refused; 2 usage error. Output is counts
// only: no user names, email addresses or ids.
'use strict';
const config = require('../src/config/settings');
const path = require('path');
const { parseArgs, errorLine, UsageError } = require('./lib/args');

const USAGE =
  'Usage: node scripts/inactive-accounts.js [--apply] [--limit <n>] [--max-emails <n>]';

/** The checked options, or a UsageError. Reads nothing else. */
function parse(argv) {
  const o = parseArgs(argv, {
    flags: ['--apply'],
    options: {
      '--limit': 'positiveInteger',
      '--max-emails': 'positiveInteger',
    },
  });
  return {
    apply: o.apply,
    limit: o.limit,
    maxEmails: o['max-emails'],
  };
}

class Refused extends Error {
  constructor(message) {
    super(message);
    this.operatorMessage = true;
  }
}

/** The report, one line per count. */
function report(counts, apply) {
  const lines = [
    apply
      ? 'Run (--apply)'
      : 'Dry run: nothing changed, no email sent (add --apply to act)',
    'Accounts checked: ' + counts.checked,
    (apply ? 'First warnings sent: ' : 'First warnings due: ') +
      counts.warnings,
    (apply ? 'Reminders sent: ' : 'Reminders due: ') + counts.reminders,
    (apply ? 'Accounts deleted: ' : 'Deletions due: ') + counts.deletions,
  ];
  lines.push(
    (apply
      ? 'Deletions stopped part way, finished: '
      : 'Deletions stopped part way, to finish: ') + counts.resumedDeletions
  );
  if (apply)
    lines.push(
      'Deletion confirmations sent: ' + counts.confirmations,
      'Deletion confirmations waiting for a later run: ' +
        (counts.pendingConfirmations || 0)
    );
  if (apply)
    lines.push(
      'Used again before deletion (kept): ' + counts.becameActive,
      'Being emailed by another run (skipped): ' + counts.claimedElsewhere
    );
  lines.push(
    (apply
      ? 'Warnings cleared (used again): '
      : 'Warnings to clear (used again): ') + counts.cleared,
    'Due a warning but no email address (kept): ' + counts.noAddress,
    'Left for a later run (over the limits): ' +
      (counts.deferredWarnings || 0) +
      ' warnings, ' +
      (counts.deferredReminders || 0) +
      ' reminders, ' +
      counts.deferredDeletions +
      ' deletions',
    'Refused for the address (tried again next run): ' +
      (counts.refusedWarnings || 0) +
      ' warnings, ' +
      (counts.refusedReminders || 0) +
      ' reminders; ' +
      (counts.refusedConfirmations || 0) +
      ' confirmations (not retried)',
    'Recorded as undeliverable after three refused runs: ' +
      (counts.undeliverableWarnings || 0) +
      ' warnings, ' +
      (counts.undeliverableReminders || 0) +
      ' reminders',
    'Failed: ' +
      counts.failedWarnings +
      ' warnings, ' +
      counts.failedReminders +
      ' reminders, ' +
      counts.failedDeletions +
      ' deletions, ' +
      counts.failedConfirmations +
      ' confirmations'
  );
  return lines.join('\n');
}

/** The forecast lines of a dry run. */
function forecastReport(forecast) {
  const lines = [];
  for (const days of [7, 30, 90]) {
    const c = forecast.comingUp[days];
    lines.push(
      'Due in ' +
        days +
        ' days: ' +
        c.warnings +
        ' warnings, ' +
        c.reminders +
        ' reminders, ' +
        c.deletions +
        ' deletions'
    );
  }
  const b = forecast.backlog;
  lines.push(
    'Accounts due in the next 90 days: ' + b.accounts,
    b.warningsDue
      ? 'Days until every due warning is sent, at the pace: ' + b.daysToWarnAll
      : 'No warnings due in the next 90 days',
    'Last deletion, at the pace: ' +
      (b.lastDeletionDay === null ? 'none' : 'day ' + (b.lastDeletionDay + 1)),
    'Emails on the busiest day: ' + b.busiestDayEmails
  );
  if (!b.finished)
    lines.push('(the backlog does not drain within three years)');
  return lines.join('\n');
}

/** The run's caps: the task's, lowered (never raised) by the options. */
function lowered(limits, o) {
  const out = Object.assign({}, limits);
  if (o.limit) out.maxDeletions = Math.min(out.maxDeletions, o.limit);
  if (o.maxEmails) out.maxEmails = Math.min(out.maxEmails, o.maxEmails);
  return out;
}

const failures = (c) =>
  c.failedWarnings +
  c.failedReminders +
  c.failedDeletions +
  c.failedConfirmations;

async function main(o) {
  require('dotenv').config({
    path: path.join(__dirname, '..', '.env'),
    quiet: true,
  });
  config.reload();
  const preview = require('../src/services/preview');
  if (preview.enabled())
    throw new Refused(
      'refused in preview mode (PREVIEW_MODE=1): run it in the live app'
    );
  if (o.apply && !(config.get().MAIL_SERVER && config.get().MAIL_USER))
    throw new Refused(
      '--apply needs the mail settings (MAIL_SERVER, MAIL_USER)'
    );
  const mongoose = require('mongoose');
  const db = require('../src/loaders/db');
  const job = require('../src/services/inactive-accounts');
  const {
    task,
    limitsFrom,
  } = require('../src/services/tasks/inactive-accounts');
  const {
    createRunner,
    TaskRequestError,
  } = require('../src/services/scheduled-tasks');
  // Throws a refusal when a cap does not parse
  let limits;
  try {
    limits = lowered(limitsFrom(), o);
  } catch (e) {
    throw new Refused(e.message);
  }
  db.connect();
  try {
    await mongoose.connection.asPromise();
    if (!o.apply) {
      // No lease and no run record: it changes nothing
      const counts = await job.runAsync({ limits });
      const forecast = await job.forecastAsync({ limits });
      console.log(report(counts, false));
      console.log(forecastReport(forecast));
      return failures(counts) > 0 ? 1 : 0;
    }
    const runner = createRunner();
    runner.register(task);
    let run;
    try {
      run = await runner.runOnceAsync(task.name, {
        adjustLimits: (taskLimits) => lowered(taskLimits, o),
      });
    } catch (e) {
      if (e instanceof TaskRequestError) throw new Refused(e.message);
      throw e;
    } finally {
      // Before the database is closed below
      await runner.stopAsync();
    }
    console.log(report(Object.assign(job.newCounts(), run.counts), true));
    console.log(
      'Run ' + run.status + (run.reason ? ' (' + run.reason + ')' : '')
    );
    return run.status === 'ok' ? 0 : 1;
  } finally {
    await mongoose.disconnect();
  }
}

module.exports = { parse, report, forecastReport, lowered };

if (require.main === module) {
  let options;
  try {
    options = parse(process.argv.slice(2));
  } catch (e) {
    console.error(errorLine(e));
    console.error(USAGE);
    process.exit(e instanceof UsageError ? 2 : 1);
  }
  main(options).then(
    (status) => process.exit(status),
    (e) => {
      console.error(errorLine(e));
      process.exit(1);
    }
  );
}
