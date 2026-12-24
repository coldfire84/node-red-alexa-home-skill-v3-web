///////////////////////////////////////////////////////////////////////////
// Create the case-insensitive unique account indexes (run once per database)
///////////////////////////////////////////////////////////////////////////
// Usage, inside the running container:
//   node scripts/create-account-indexes.js --dry-run   report only
//   node scripts/create-account-indexes.js             create them
//
// The indexes apply only to accounts created from the first run onwards;
// existing accounts are never changed. Running it again reports the existing
// indexes and their cutoff and does nothing. See src/services/account-indexes.js.
'use strict';
const path = require('path');
const { createAccountIndexes } = require('../src/services/account-indexes');

module.exports = { createAccountIndexes };

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  // Same configuration and connection as the app
  require('dotenv').config({
    path: path.join(__dirname, '..', '.env'),
    quiet: true,
  });
  const mongoose = require('mongoose');
  const db = require('../src/loaders/db');
  db.connect();
  try {
    const connection = await mongoose.connection.asPromise();
    const result = await createAccountIndexes(connection.db, {
      dryRun,
      log: (line) => console.log(line),
    });
    if (result.status === 'clash') process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  main().catch((e) => {
    console.error('Failed: ' + e.message);
    process.exit(1);
  });
}
