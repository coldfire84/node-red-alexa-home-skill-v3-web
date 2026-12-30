///////////////////////////////////////////////////////////////////////////
// Adds the account id to erasure records on Admin, Privacy requests that
// were written before the records held it (0.61.0). For each such record,
// the account deleted by an admin within 2 seconds of it is taken, when
// exactly one was (deletedaccounts, kept 60 days). Prints counts only.
///////////////////////////////////////////////////////////////////////////
// Usage, from the host (inside the running container):
//   docker exec red node scripts/backfill-request-account-id.js
//   docker exec red node scripts/backfill-request-account-id.js --apply
// Without --apply it only counts. Exit status: 0 done; 1 failed; 2 usage
// error.
'use strict';
const path = require('path');
const { parseArgs, errorLine, UsageError } = require('./lib/args');

const USAGE = 'Usage: node scripts/backfill-request-account-id.js [--apply]';

/** The checked options, or a UsageError. Reads nothing else. */
function parse(argv) {
  return parseArgs(argv, { flags: ['--apply'], options: {} });
}

async function main(o, writeOut) {
  require('dotenv').config({
    path: path.join(__dirname, '..', '.env'),
    quiet: true,
  });
  const mongoose = require('mongoose');
  const db = require('../src/loaders/db');
  const dataRequests = require('../src/services/data-requests');
  db.connect();
  try {
    await mongoose.connection.asPromise();
    const counts = await dataRequests.backfillAccountIdsAsync({
      apply: Boolean(o.apply),
    });
    await new Promise((resolve) =>
      writeOut(
        (o.apply ? 'Applied: ' : 'Test run (nothing changed): ') +
          JSON.stringify(counts) +
          '\n',
        resolve
      )
    );
    return 0;
  } finally {
    await mongoose.disconnect();
  }
}

module.exports = { parse };

if (require.main === module) {
  // Standard output is the script's alone: the app's log lines go to
  // standard error
  const writeOut = process.stdout.write.bind(process.stdout);
  process.stdout.write = process.stderr.write.bind(process.stderr);
  let options;
  try {
    options = parse(process.argv.slice(2));
  } catch (e) {
    console.error(errorLine(e));
    console.error(USAGE);
    process.exit(e instanceof UsageError ? 2 : 1);
  }
  main(options, writeOut).then(
    (status) => process.exit(status),
    (e) => {
      console.error(errorLine(e));
      process.exit(1);
    }
  );
}
