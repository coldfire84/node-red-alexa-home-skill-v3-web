///////////////////////////////////////////////////////////////////////////
// Deleting accounts again after a database backup is restored
// (src/services/deleted-accounts.js; docs/operations/data-requests.md).
// The database keeps the id of each deleted account for 60 days. A backup
// restored from before a deletion has the account again, and has lost the
// list of later deletions, so save the list before the restore and apply
// it after.
///////////////////////////////////////////////////////////////////////////
// Usage, from the host (inside the running container); keep the list in a
// file only you can read:
//   1. Before the restore:
//      (umask 077; docker exec red node scripts/reapply-deletions.js --list > deleted.json)
//   2. After the restore, before the site is opened again:
//      docker exec -i red node scripts/reapply-deletions.js --from /dev/stdin < deleted.json
//      docker exec -i red node scripts/reapply-deletions.js --from /dev/stdin --apply < deleted.json
// Without --apply it only counts the accounts it would delete.
// --list writes JSON (ids, dates, reasons) to standard output; the other
// modes print counts only. Exit status: 0 done; 1 failed, or the list has
// entries without a valid id (with --apply nothing is then deleted); 2
// usage error. Sessions and broker messages are not in a database backup,
// so a restore does not bring them back; the script removes the database
// records only.
'use strict';
const path = require('path');
const { parseArgs, errorLine, UsageError } = require('./lib/args');

const USAGE =
  'Usage: node scripts/reapply-deletions.js --list | --from <file> [--apply]';

/** The checked options, or a UsageError. Reads nothing else. */
function parse(argv) {
  const o = parseArgs(argv, {
    flags: ['--list', '--apply'],
    options: { '--from': 'file' },
  });
  if (o.list === Boolean(o.from))
    throw new UsageError('give either --list or --from');
  if (o.list && o.apply) throw new UsageError('--apply goes with --from');
  return o;
}

async function main(o, writeOut) {
  require('dotenv').config({
    path: path.join(__dirname, '..', '.env'),
    quiet: true,
  });
  const fs = require('fs');
  const mongoose = require('mongoose');
  const db = require('../src/loaders/db');
  const deleted = require('../src/services/deleted-accounts');
  db.connect();
  try {
    await mongoose.connection.asPromise();
    if (o.list) {
      const list = await deleted.listAsync();
      await new Promise((resolve) =>
        writeOut(JSON.stringify(list, null, 2) + '\n', resolve)
      );
      return 0;
    }
    const list = JSON.parse(fs.readFileSync(o.from, 'utf8'));
    const counts = await deleted.reapplyAsync(list, { apply: o.apply });
    await new Promise((resolve) =>
      writeOut(
        (o.apply ? 'Applied: ' : 'Test run (nothing deleted): ') +
          JSON.stringify(counts) +
          '\n',
        resolve
      )
    );
    return counts.failed || counts.invalid ? 1 : 0;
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
