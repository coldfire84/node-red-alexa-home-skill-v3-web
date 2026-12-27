///////////////////////////////////////////////////////////////////////////
// A person's data, for a data request: their account, last-used days,
// linked services and devices, as JSON on standard output
// (src/services/account-export.js; docs/operations/inactive-accounts.md).
///////////////////////////////////////////////////////////////////////////
// Usage, from the host (the app's .env and database, inside the running
// container); write it to a file only you can read:
//   (umask 077; docker exec red node scripts/export-account.js --username <name> > export.json)
//   (umask 077; docker exec red node scripts/export-account.js --email <address> > export.json)
// --email matches in any letter case; when more than one account has the
// address it stops and asks for --username.
// Secrets are left out (password hash, MQTT password, OAuth and Login with
// Amazon codes and tokens, device PINs). Nothing is logged: standard
// output holds the export only (the app's own log lines, such as the
// database connection, go to standard error), and errors never repeat the
// name or address given.
// Exit status: 0 written; 1 no single account matches, or the export
// failed; 2 usage error.
'use strict';
const path = require('path');
const { parseArgs, errorLine, UsageError } = require('./lib/args');

const USAGE =
  'Usage: node scripts/export-account.js --username <name> | --email <address>';

/** The checked options, or a UsageError. Reads nothing else. */
function parse(argv) {
  const o = parseArgs(argv, {
    options: { '--username': 'text', '--email': 'text' },
  });
  if (!o.username === !o.email)
    throw new UsageError('give either --username or --email');
  return o;
}

async function main(o, writeOut) {
  require('dotenv').config({
    path: path.join(__dirname, '..', '.env'),
    quiet: true,
  });
  const mongoose = require('mongoose');
  const db = require('../src/loaders/db');
  const { exportAccountAsync } = require('../src/services/account-export');
  db.connect();
  try {
    await mongoose.connection.asPromise();
    const data = await exportAccountAsync(o);
    await new Promise((resolve) =>
      writeOut(JSON.stringify(data, null, 2) + '\n', resolve)
    );
    return 0;
  } finally {
    await mongoose.disconnect();
  }
}

module.exports = { parse };

if (require.main === module) {
  // Standard output is the export's alone: everything else written there
  // (the app's log lines) goes to standard error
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
