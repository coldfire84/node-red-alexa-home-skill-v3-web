///////////////////////////////////////////////////////////////////////////
// One-off: send the full device list of each recently active account to
// Alexa (AddOrUpdateReport) and Google (Request Sync).
///////////////////////////////////////////////////////////////////////////
// Usage, inside the running container (it uses the app's .env, database
// and ghomejwt.json):
//   node scripts/archive/resend-device-lists.js                   dry run: counts only
//   node scripts/archive/resend-device-lists.js --account <id>    dry run, one account
//                                                         (active or not)
//   node scripts/archive/resend-device-lists.js --apply --account <id>
//   node scripts/archive/resend-device-lists.js --apply --all     everyone active
//   node scripts/archive/resend-device-lists.js --apply --all --state <file>
//                                                         the same, with a
//                                                         progress file named
//                                                         by you
//   node scripts/archive/resend-device-lists.js --apply --resume <file>
//                                                         continue an
//                                                         interrupted run
// Options:
//   --apply           send (without it nothing is sent)
//   --account <id>    one account (24 hexadecimal characters)
//   --all             every active account (needed to send to everyone)
//   --days <n>        activity window in days (default 7)
//   --rate <n>        accounts per second (default 5)
//   --state <file>    name of the new progress file of an --apply --all run
//                     (it must not exist; default below)
//   --resume <file>   continue the interrupted --apply run whose progress
//                     file this is: its accounts are used (--all,
//                     --account and --days, if given, must match it), and
//                     the accounts whose send failed are sent again first
// Anything else (an unknown or repeated option, an option without a value,
// an id that is not one) stops the script before it connects to the
// database, with status 2.
// Progress file: an --apply --all run writes its own new file (--state, or
// resend-device-lists.apply-all.<UTC start time>.json in the current
// directory), prints its name, and removes it when it finishes with no
// failed send left. Only an explicit --resume reads one. --apply --account
// runs (one account) write none.
// Exit status: 0 done; 1 a send failed (run again, or --resume) or the
// script stopped; 2 usage error.
// "Active", what is sent and how failures are kept:
// src/services/resend-device-lists.js. Output is counts only: no user
// names, ids or tokens.
'use strict';
const path = require('path');
const { parseArgs, UsageError, errorLine } = require('../lib/args');

const USAGE =
  'Usage: node scripts/archive/resend-device-lists.js [--apply] [--account <id> | --all] [--days <n>] [--rate <n>] [--state <file> | --resume <file>]';

/** The checked options, or a UsageError. Reads nothing else. */
function parse(argv) {
  const o = parseArgs(argv, {
    flags: ['--apply', '--all'],
    options: {
      '--account': 'accountId',
      '--days': 'positiveInteger',
      '--rate': 'positiveNumber',
      '--state': 'file',
      '--resume': 'file',
    },
  });
  if (o.account && o.all)
    throw new UsageError('choose either --account or --all');
  if (o.state && o.resume)
    throw new UsageError(
      'choose either --state (a new run) or --resume (an interrupted one)'
    );
  if (o.resume && !o.apply)
    throw new UsageError('--resume continues an --apply run: add --apply');
  if (o.apply && !o.resume && !o.account && !o.all)
    throw new UsageError(
      'an --apply run needs --account <id> (one account) or --all (everyone)'
    );
  if (o.state && !(o.apply && o.all))
    throw new UsageError('--state names the progress file of --apply --all');
  return o;
}

async function main(o) {
  require('dotenv').config({
    path: path.join(__dirname, '..', '..', '.env'),
    quiet: true,
  });
  const mongoose = require('mongoose');
  const db = require('../../src/loaders/db');
  const {
    resendDeviceListsAsync,
  } = require('../../src/services/resend-device-lists');
  db.connect();
  try {
    await mongoose.connection.asPromise();
    let progressFile;
    if (o.apply && o.all && !o.resume) {
      const runId = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
      progressFile = path.resolve(
        o.state || 'resend-device-lists.apply-all.' + runId + '.json'
      );
      console.log(
        'Progress file: ' +
          progressFile +
          ' (removed when the run finishes; if it is interrupted or a send fails, continue with --apply --resume ' +
          progressFile +
          ')'
      );
    }
    const result = await resendDeviceListsAsync({
      apply: o.apply,
      all: o.all,
      accounts: o.account ? [o.account] : undefined,
      days: o.days,
      rate: o.rate,
      progressFile,
      resume: o.resume && path.resolve(o.resume),
    });
    return result.complete ? 0 : 1;
  } finally {
    await mongoose.disconnect();
  }
}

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

module.exports = { parse };
