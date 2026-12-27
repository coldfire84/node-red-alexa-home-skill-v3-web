///////////////////////////////////////////////////////////////////////////
// Unused accounts: warn, remind, then delete accounts not used for two
// years (src/services/inactive-accounts.js; docs/operations/
// inactive-accounts.md). Run daily by the host's cron.
///////////////////////////////////////////////////////////////////////////
// Usage, inside the running container (it uses the app's .env, database
// and mail settings):
//   node scripts/inactive-accounts.js              dry run: what is due, counts only
//   node scripts/inactive-accounts.js --apply      send the emails and delete
// Options:
//   --apply            act (without it nothing is changed and no email is sent)
//   --limit <n>        delete at most n accounts in this run (default 50)
//   --max-emails <n>   send at most n warnings and reminders in this run
//                      (default 200); the rest are sent on later runs, and a
//                      late warning still gives 30 days' notice
// Refused in preview mode (PREVIEW_MODE=1), and --apply is refused without
// the mail settings (MAIL_SERVER, MAIL_USER).
// Exit status: 0 done; 1 something failed (see the counts) or the run was
// refused; 2 usage error. Output is counts only: no user names, email
// addresses or ids.
'use strict';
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
    limit: o.limit || 50,
    maxEmails: o['max-emails'] || 200,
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
  if (apply) lines.push('Deletion confirmations sent: ' + counts.confirmations);
  if (apply)
    lines.push(
      'Used again just before deletion (kept): ' + counts.becameActive,
      'Being emailed by another run (skipped): ' + counts.claimedElsewhere
    );
  lines.push(
    (apply
      ? 'Warnings cleared (used again): '
      : 'Warnings to clear (used again): ') + counts.cleared,
    'Due a warning but no email address (kept): ' + counts.noAddress,
    'Left for a later run (over the limits): ' +
      counts.deferredWarnings +
      ' warnings, ' +
      counts.deferredDeletions +
      ' deletions',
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
  const preview = require('../src/services/preview');
  if (preview.enabled())
    throw new Refused(
      'refused in preview mode (PREVIEW_MODE=1): run it in the live app'
    );
  if (o.apply && !(process.env.MAIL_SERVER && process.env.MAIL_USER))
    throw new Refused(
      '--apply needs the mail settings (MAIL_SERVER, MAIL_USER)'
    );
  const mongoose = require('mongoose');
  const db = require('../src/loaders/db');
  const Mailer = require('../src/services/sendemail');
  const { runAsync } = require('../src/services/inactive-accounts');
  db.connect();
  try {
    await mongoose.connection.asPromise();
    const counts = await runAsync({
      apply: o.apply,
      limit: o.limit,
      maxEmails: o.maxEmails,
      mailer: new Mailer(),
    });
    console.log(report(counts, o.apply));
    return failures(counts) > 0 ? 1 : 0;
  } finally {
    await mongoose.disconnect();
  }
}

module.exports = { parse, report };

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
