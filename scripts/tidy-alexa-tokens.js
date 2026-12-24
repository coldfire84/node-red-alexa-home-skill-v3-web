///////////////////////////////////////////////////////////////////////////
// Count duplicate Alexa token documents: more than one grant, refresh token
// or access token for an account. Read-only. The web app removes them at
// start-up, before it takes requests, keeping the newest (highest _id); this
// script lets the runbook see the counts before and after a deploy.
///////////////////////////////////////////////////////////////////////////
// Usage, inside the running container:
//   node scripts/tidy-alexa-tokens.js
//
// Prints counts only: never user names, ids or tokens.
'use strict';
const path = require('path');

async function main() {
  // Same configuration and connection as the app
  require('dotenv').config({
    path: path.join(__dirname, '..', '.env'),
    quiet: true,
  });
  const mongoose = require('mongoose');
  const db = require('../src/loaders/db');
  const { tidyAsync } = require('../src/services/alexa-gateway');
  db.connect();
  try {
    await mongoose.connection.asPromise();
    const counts = await tidyAsync({ apply: false });
    for (const [name, c] of Object.entries(counts)) {
      console.log(
        name +
          ': ' +
          c.accounts +
          ' accounts with duplicates, ' +
          c.removed +
          ' older documents the web app removes at start-up'
      );
    }
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  main().catch((e) => {
    console.error('Failed: ' + (e && e.name));
    process.exit(1);
  });
}
