///////////////////////////////////////////////////////////////////////////
// Add or remove an admin (docs/operations/admin-role.md, section "Add or
// remove an admin"). The everyday steps; scripts/grant-admin.js keeps the
// one-off 0.62 cutover and rollback modes.
///////////////////////////////////////////////////////////////////////////
// Usage, inside the running web container (its .env and database):
//
//   node scripts/admin-role.js list
//       Counts only: admin accounts, those that can sign in, and those
//       with a broker password or the superuser flag (target 0).
//   node scripts/admin-role.js add --email <address> [--apply]
//       Gives the admin role to the one account with this address, with
//       the checks grant-admin.js --email makes: refused for an account
//       that is not verified, is disabled or being deleted, is the service
//       account or a superuser, or holds devices or Alexa or Google links.
//   node scripts/admin-role.js remove --email <address> [--allow-no-admin] [--apply]
//       Takes the admin role away. The account becomes an ordinary
//       account with no broker password. Refused for the last admin
//       account that can sign in, unless --allow-no-admin is given.
//
// add and remove are dry runs that change nothing unless --apply is given
// (--dry-run may be given to say so). Only one change to the admin role
// runs at a time (scripts/lib/admin-role-change.js): a second run refuses,
// says how old the lock is, and changes nothing. After an interrupted run,
// --break-lock removes a lock older than 5 minutes and goes on. Output is counts only: never a username or an
// address. Exit status: 0 done (or nothing to do); 1 refused or failed;
// 2 usage error.
'use strict';
const { parseArgs, UsageError } = require('./lib/args');
const {
  SIGN_IN_ADMINS,
  models,
  grantAsync,
  removeAsync,
  connectedAsync,
  cli,
} = require('./lib/admin-role-change');

const BY = 'admin-role.js';
const USAGE =
  'Usage: node scripts/admin-role.js list | add --email <address> [--break-lock] [--dry-run | --apply] | remove --email <address> [--allow-no-admin] [--break-lock] [--dry-run | --apply]';

/** The checked options, or a UsageError. Reads nothing else. */
function parse(argv) {
  const action = argv[0];
  if (!['list', 'add', 'remove'].includes(action))
    throw new UsageError('give an action: list, add or remove');
  const o = parseArgs(argv.slice(1), {
    flags: ['--apply', '--dry-run', '--allow-no-admin', '--break-lock'],
    options: { '--email': 'text' },
  });
  o.action = action;
  if (action === 'list') {
    if (o.email || o.apply || o['dry-run'] || o['allow-no-admin'] || o['break-lock'])
      throw new UsageError('list takes no option');
    return o;
  }
  if (!o.email) throw new UsageError(action + ' needs --email');
  if (o.apply && o['dry-run'])
    throw new UsageError('give --dry-run or --apply, not both');
  if (o['allow-no-admin'] && action !== 'remove')
    throw new UsageError('--allow-no-admin goes with remove only');
  return o;
}

async function listAsync(o, out) {
  const { Account } = models();
  const [admins, canSignIn, withBroker] = await Promise.all([
    Account.countDocuments({
      admin: true,
      superuser: { $ne: true },
      type: { $ne: 'service' },
    }),
    Account.countDocuments(SIGN_IN_ADMINS),
    Account.countDocuments({
      admin: true,
      $or: [
        { superuser: true },
        { password: { $nin: ['', null] } },
        { mqttPass: { $nin: ['', null] } },
      ],
    }),
  ]);
  out('Admin accounts: ' + admins);
  out('Admin accounts that can sign in: ' + canSignIn);
  out('Admin accounts with a broker password or the superuser flag (target 0): ' + withBroker);
  return 0;
}

function main(o, writeOut) {
  const run = {
    list: listAsync,
    add: (o, out) => grantAsync(o, out, { by: BY }),
    remove: (o, out) => removeAsync(o, out, { by: BY }),
  }[o.action];
  return connectedAsync((out) => run(o, out), writeOut, {
    locked: o.action !== 'list',
    breakLock: o['break-lock'],
  });
}

module.exports = { parse };

if (require.main === module) cli({ parse, usage: USAGE, main });
