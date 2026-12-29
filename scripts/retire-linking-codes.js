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
// Usage, in a one-off container from the 0.60 image, after the 0.60 web
// container is stopped and before 0.59 starts (no process may issue codes
// while it runs):
//   node scripts/retire-linking-codes.js            dry run (counts)
//   node scripts/retire-linking-codes.js --apply    replace the codes
// After replacing, --apply checks that no grant holds an unused code. One
// that does was issued while it ran, by a web process still serving: the
// run then fails (status 1) and must be repeated once that process is
// stopped. Exit status: 0 done; 1 failed; 2 usage error. Output is counts
// only: no codes, ids or usernames. Running it again replaces the codes
// again.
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
 * (apply), then counts the grants still holding an unused code (issued
 * while it ran). db: a MongoDB database (the driver's Db). beforeCheck:
 * for tests, called between the replacing and the check. Resolves
 * { grants, replaced, unused }.
 */
async function retireAsync(db, { apply, beforeCheck }) {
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
  if (beforeCheck) await beforeCheck();
  counts.unused = await grants.countDocuments({ ...stored, codeUsedAt: null });
  return counts;
}

/** 0 when the run did what it should; 1 when a code was issued during it. */
function exitStatus(c, apply) {
  return apply && c.unused > 0 ? 1 : 0;
}

/** The report, one line per count. */
function report(c, apply) {
  const lines = [
    apply
      ? 'Run (--apply)'
      : 'Dry run: nothing changed (add --apply to replace the codes)',
    'Grants with a stored code: ' + c.grants,
  ];
  if (apply) {
    lines.push('Codes replaced: ' + c.replaced);
    lines.push(
      c.unused > 0
        ? 'Unused codes issued while this ran: ' +
            c.unused +
            '. A web process is still issuing codes: stop it, run --apply' +
            ' again, and do not start 0.59 until a run succeeds'
        : 'No usable code is left: 0.59 can start'
    );
  }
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
    const status = exitStatus(counts, o.apply);
    (status ? console.error : console.log)(report(counts, o.apply));
    return status;
  } finally {
    await mongoose.disconnect();
  }
}

module.exports = { parse, retireAsync, report, exitStatus };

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
