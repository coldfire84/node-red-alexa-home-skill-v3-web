///////////////////////////////////////////////////////////////////////////
// One-off: repair stored devices with problems that can be fixed without
// changing how anyone addresses them (thermostat modes and scale, colour
// temperature and thermostat ranges, missing or long descriptions, missing
// or unknown types), where the fix is clear-cut. Names are never changed.
// Run it before scripts/resend-device-lists.js, which sends the repaired
// devices. What is fixed and how, with sources: src/services/repair-devices.js.
// Steps: back up the users database, dry run, one account, then everyone;
// to roll back, restore the devices collection from the backup.
///////////////////////////////////////////////////////////////////////////
// Usage, inside the running container (it uses the app's .env and
// database). Back up the users database first (mongodump):
//   node scripts/archive/repair-devices.js                       dry run: counts only
//   node scripts/archive/repair-devices.js --account <id>        dry run, one account
//   node scripts/archive/repair-devices.js --apply --account <id>
//   node scripts/archive/repair-devices.js --apply --all         all devices
//   node scripts/archive/repair-devices.js --apply --resume <file>
//                                                        continue an
//                                                        interrupted run
// Options:
//   --apply           write the repairs (without it nothing is written)
//   --account <id>    one account (24 hexadecimal characters)
//   --all             every device (needed to write to everyone's)
//   --state <file>    name of the new progress file of an --apply --all run
//                     (default repair-devices.apply-all.<UTC start
//                     time>.json in the current directory); it must not
//                     exist
//   --resume <file>   continue the interrupted --apply run whose progress
//                     file this is (--all or --account, if given, must
//                     match it); devices it could not write are tried
//                     again first
// Anything else (an unknown or repeated option, an option without a value,
// an id that is not one) stops the script before it connects to the
// database, with status 2. A new run always starts from the beginning;
// only an explicit --resume reads a progress file, and only the run's own
// file is removed, when nothing is left to try again.
// Exit status: 0 done; 1 a device could not be written (run again, or
// --resume) or the script stopped; 2 usage error.
// Running it again changes nothing that is already repaired. Output is
// counts only: no names, user names, ids or values.
'use strict';
const path = require('path');
const { parseArgs, UsageError, errorLine } = require('../lib/args');

const USAGE =
  'Usage: node scripts/archive/repair-devices.js [--apply] [--account <id> | --all] [--state <file> | --resume <file>]';

/** The checked options, or a UsageError. Reads nothing else. */
function parse(argv) {
  const o = parseArgs(argv, {
    flags: ['--apply', '--all'],
    options: {
      '--account': 'accountId',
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
  if (o.state && !(o.apply && o.all))
    throw new UsageError('--state names the progress file of --apply --all');
  if (o.apply && !o.resume && !o.account && !o.all)
    throw new UsageError(
      'an --apply run needs --account <id> (one account) or --all (everyone)'
    );
  return o;
}

async function main(o) {
  require('dotenv').config({
    path: path.join(__dirname, '..', '..', '.env'),
    quiet: true,
  });
  const mongoose = require('mongoose');
  const db = require('../../src/loaders/db');
  const { repairDevicesAsync } = require('../../src/services/repair-devices');
  db.connect();
  try {
    await mongoose.connection.asPromise();
    let progressFile;
    if (o.apply && o.all && !o.resume) {
      const runId = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
      progressFile = path.resolve(
        o.state || 'repair-devices.apply-all.' + runId + '.json'
      );
      console.log(
        'Progress file: ' +
          progressFile +
          ' (removed when the run finishes; if it is interrupted or a device is not written, continue with --apply --resume ' +
          progressFile +
          ')'
      );
    }
    const result = await repairDevicesAsync({
      apply: o.apply,
      all: o.all,
      account: o.account,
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
