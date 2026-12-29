///////////////////////////////////////////////////////////////////////////
// Replace the authorisation code stored on every OAuth grant, before an
// image older than 0.60 serves again
///////////////////////////////////////////////////////////////////////////
// From 0.60 a code works once, for 10 minutes, and with PKCE when it was
// issued with a challenge. 0.59 ignores those fields and hands out, and
// accepts, the code stored on each grant with no expiry, so after a
// rollback the last code 0.60 wrote on a grant would work again, even one
// already used or issued with PKCE. This script gives every grant a new
// random code that nobody holds, marked used, so no earlier code can be
// exchanged. Grant ids, scopes and refresh tokens are not touched, so
// existing links keep refreshing; a new linking under 0.59 gets the new
// code as usual. See docs/operations/account-linking-0.60.md, Rollback.
//
// Usage, inside the running 0.60 container, just before the image is
// switched back:
//   node scripts/retire-linking-codes.js            dry run (counts)
//   node scripts/retire-linking-codes.js --apply    replace the codes
// Exit status: 0 done; 1 failed; 2 usage error. Output is counts only: no
// codes, ids or usernames. Running it again replaces the codes again.
'use strict';
const path = require('path');
const uid = require('uid2');
const { parseArgs, errorLine, UsageError } = require('./lib/args');

const USAGE = 'Usage: node scripts/retire-linking-codes.js [--apply]';

/** The checked options, or a UsageError. Reads nothing else. */
function parse(argv) {
  return parseArgs(argv, { flags: ['--apply'] });
}

/**
 * Counts the grants with a stored code (dry run) or replaces each code
 * (apply). db: a MongoDB database (the driver's Db). Resolves { grants,
 * replaced }.
 */
async function retireAsync(db, { apply }) {
  const grants = db.collection('grantcodes');
  const stored = { code: { $type: 'string' } };
  const counts = { grants: await grants.countDocuments(stored), replaced: 0 };
  if (!apply) return counts;
  const cursor = grants.find(stored, { projection: { _id: 1 } });
  for await (const grant of cursor) {
    const result = await grants.updateOne(
      { _id: grant._id },
      { $set: { code: uid(32), codeUsedAt: new Date() } }
    );
    counts.replaced += result.modifiedCount || 0;
  }
  return counts;
}

/** The report, one line per count. */
function report(c, apply) {
  const lines = [
    apply
      ? 'Run (--apply)'
      : 'Dry run: nothing changed (add --apply to replace the codes)',
    'Grants with a stored code: ' + c.grants,
  ];
  if (apply) lines.push('Codes replaced: ' + c.replaced);
  return lines.join('\n');
}

async function main(o) {
  require('dotenv').config({
    path: path.join(__dirname, '..', '.env'),
    quiet: true,
  });
  const mongoose = require('mongoose');
  const db = require('../src/loaders/db');
  db.connect();
  try {
    await mongoose.connection.asPromise();
    const counts = await retireAsync(mongoose.connection.db, {
      apply: o.apply,
    });
    console.log(report(counts, o.apply));
    return 0;
  } finally {
    await mongoose.disconnect();
  }
}

module.exports = { parse, retireAsync, report };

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
