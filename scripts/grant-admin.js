///////////////////////////////////////////////////////////////////////////
// The admin role (src/services/admin-role.js; docs/operations/admin-role.md):
// grant it to a person's own account, take it away, prepare a rollback to
// a release before the role, or end the cutover by hand.
// For everyday use (list, add or remove an admin) use scripts/admin-role.js.
///////////////////////////////////////////////////////////////////////////
// Usage, inside the running web container (its .env and database). Every
// mode is a dry run that changes nothing unless --apply is given:
//
//   node scripts/grant-admin.js --status
//   node scripts/grant-admin.js --email <address> [--apply]
//       Same as admin-role.js add. Grants the admin role to the one account with this address. Refused
//       for an account that is not verified (or has an address change
//       pending), is disabled or being deleted, is the service account or
//       a superuser, or holds devices, Alexa or Google links (grants or
//       tokens) or an Alexa event link. Sets admin true and an empty broker
//       password, writes an audit entry, gives the service account its
//       type, and removes the service account's website sessions.
//   node scripts/grant-admin.js --email <address> --rollback [--allow-no-admin] [--apply]
//       Same as admin-role.js remove. Takes the admin role away (admin and superuser removed). The
//       account keeps no broker password. Refused for the last admin
//       account that can sign in, so the Admin pages are never left
//       without one by mistake, unless --allow-no-admin is given.
//   node scripts/grant-admin.js --email <address> --legacy-superuser [--apply]
//       Before switching back to a release that has no admin role (0.61.x
//       treats superuser as admin): sets superuser true on the admin
//       account and keeps its broker password empty, so the broker still
//       refuses it. The start-up of this release removes the flag again.
//   node scripts/grant-admin.js --prepare-rollback [--apply]
//       Just before switching back to 0.61.1, which checks neither the
//       password revision of an admin session nor that of a reset link:
//       removes every website session of every admin account and deletes
//       every reset link of every account. People mid-reset ask for a new
//       link; admins sign in again. Then run --legacy-superuser.
//   node scripts/grant-admin.js --finish-cutover [--apply]
//       Ends the cutover without waiting for an admin to sign in: the
//       service account can no longer sign in to the website. Refused
//       while no admin account exists.
//
// Granting, --rollback, --legacy-superuser and --finish-cutover change
// which admin accounts can sign in, so only one of them runs at a time:
// each holds a lock (the settings document admin-role-change) from its
// count to its change, and a second run refuses and changes nothing. A
// lock is never taken over by itself. After an interrupted run,
// --break-lock removes a lock older than 5 minutes and goes on.
//
// --dry-run may be given to say so; it is the default. Output is counts
// only: never a username or an address. Exit status: 0 done (or nothing to
// do); 1 refused or failed; 2 usage error.
'use strict';
const config = require('../src/config/settings');
const { parseArgs, UsageError } = require('./lib/args');
const {
  SIGN_IN_ADMINS,
  Refusal,
  models,
  accountByEmailAsync,
  auditAsync,
  removeServiceSessionsAsync,
  sessionsLine,
  statusAsync,
  grantAsync,
  removeAsync,
  connectedAsync,
  cli,
} = require('./lib/admin-role-change');

const BY = 'grant-admin.js';
// The modes that change which admin accounts can sign in: one at a time
// (scripts/lib/admin-role-change.js)
const LOCKED_MODES = ['grant', 'rollback', 'legacy-superuser', 'finish-cutover'];

const USAGE =
  'Usage: node scripts/grant-admin.js --status | --email <address> [--rollback [--allow-no-admin] | --legacy-superuser] [--break-lock] [--dry-run | --apply] | --finish-cutover [--break-lock] [--dry-run | --apply] | --prepare-rollback [--dry-run | --apply]';

/** The checked options, or a UsageError. Reads nothing else. */
function parse(argv) {
  const o = parseArgs(argv, {
    flags: [
      '--status',
      '--apply',
      '--dry-run',
      '--rollback',
      '--allow-no-admin',
      '--legacy-superuser',
      '--finish-cutover',
      '--prepare-rollback',
      '--break-lock',
    ],
    options: { '--email': 'text' },
  });
  if (o.apply && o['dry-run'])
    throw new UsageError('give --dry-run or --apply, not both');
  if (o.rollback && o['legacy-superuser'])
    throw new UsageError('give --rollback or --legacy-superuser, not both');
  if (o['allow-no-admin'] && !(o.email && o.rollback))
    throw new UsageError('--allow-no-admin goes with --email and --rollback only');
  const modes = [o.status, Boolean(o.email), o['finish-cutover'], o['prepare-rollback']].filter(Boolean);
  if (modes.length !== 1)
    throw new UsageError('give one of --status, --email, --finish-cutover or --prepare-rollback');
  if (o['prepare-rollback'] && (o.rollback || o['legacy-superuser']))
    throw new UsageError('--prepare-rollback takes only --dry-run or --apply');
  if (o.status && (o.apply || o['dry-run'] || o.rollback || o['legacy-superuser']))
    throw new UsageError('--status takes no other option');
  if (o['finish-cutover'] && (o.rollback || o['legacy-superuser']))
    throw new UsageError('--finish-cutover takes only --dry-run or --apply');
  if (o['break-lock'] && !(o.email || o['finish-cutover']))
    throw new UsageError('--break-lock goes with --email or --finish-cutover only');
  o.mode = o.status
    ? 'status'
    : o['prepare-rollback']
      ? 'prepare-rollback'
      : o['finish-cutover']
      ? 'finish-cutover'
      : o.rollback
        ? 'rollback'
        : o['legacy-superuser']
          ? 'legacy-superuser'
          : 'grant';
  return o;
}

async function legacySuperuserAsync(o, out) {
  const { Account } = models();
  const account = await accountByEmailAsync(o.email);
  out('Accounts with this address: 1');
  const role = require('../src/services/admin-role');
  if (account.admin !== true || role.isServiceAccount(account))
    throw new Refusal('refused: not an admin account');
  if (!o.apply) {
    out('Test run (nothing changed). Would set: superuser flag 1, broker password kept empty 1');
    return 0;
  }
  await Account.updateOne(
    { _id: account._id, admin: true },
    { $set: { superuser: true, password: '', mqttPass: '' } }
  );
  await auditAsync('legacy-superuser', account._id, BY);
  out('Applied: superuser flag 1, broker password empty 1');
  out('Do not change the password or the address of this account while the earlier release runs.');
  return 0;
}

async function finishCutoverAsync(o, out) {
  const { Account } = models();
  const role = require('../src/services/admin-role');
  const admins = await Account.countDocuments(SIGN_IN_ADMINS);
  out('Admin accounts that can sign in: ' + admins);
  if (admins === 0)
    throw new Refusal('refused: no admin account can sign in, so nobody could use the Admin pages');
  const ended = await role.cutoverEndedAsync();
  if (ended) {
    out('Cutover: ended already');
    if (o.apply) out(sessionsLine(await removeServiceSessionsAsync()));
    return 0;
  }
  if (!o.apply) {
    out('Test run (nothing changed). Would end the cutover');
    return 0;
  }
  await role.endCutoverAsync('script');
  await auditAsync('finish-cutover', undefined, BY);
  out('Applied: cutover ended');
  out(sessionsLine(await removeServiceSessionsAsync()));
  return 0;
}

/**
 * Before a rollback to 0.61.1: every admin account's website sessions and
 * every reset link. Counts only, unless apply.
 */
async function prepareRollbackAsync(o, out) {
  const { Account } = models();
  const LostPassword = require('../src/models/lostPassword');
  const filter = { admin: true, superuser: { $ne: true }, type: { $ne: 'service' } };
  if (config.get().MQTT_USER) filter.username = { $ne: config.get().MQTT_USER };
  const admins = await Account.find(filter).select('username').lean();
  const links = await LostPassword.countDocuments({});
  let client = null;
  const sessions = require('../src/services/sessions');
  try {
    const { createClient } = require('redis');
    client = createClient({
      url: 'redis://' + (config.get().REDIS_SERVER || 'redis') + ':6379/1',
      socket: { connectTimeout: 3000, reconnectStrategy: false },
    });
    client.on('error', () => {});
    await client.connect();
    const { RedisStore } = await import('connect-redis');
    sessions.use(new RedisStore({ client }));
  } catch (e) {
    if (client && client.isOpen) await client.quit().catch(() => {});
    throw new Refusal('the session store could not be reached. Nothing was removed.');
  }
  try {
    let count = 0;
    for (const a of admins) count += (await sessions.countForUsernameAsync(a.username)) || 0;
    if (!o.apply) {
      out('Dry run: nothing changed');
      out('Admin accounts: ' + admins.length + ', their sessions: ' + count);
      out('Reset links (every account): ' + links);
      return 0;
    }
    let removed = 0;
    for (const a of admins) removed += await sessions.removeForUsernameAsync(a.username);
    const deleted = (await LostPassword.deleteMany({})).deletedCount || 0;
    await auditAsync('prepare-rollback', undefined, BY);
    out('Applied: admin sessions removed: ' + removed);
    out('Reset links deleted: ' + deleted);
    out('Next: --legacy-superuser, then switch to 0.61.1');
    return 0;
  } finally {
    if (client && client.isOpen) await client.quit().catch(() => {});
  }
}

function main(o, writeOut) {
  const run = {
    status: statusAsync,
    grant: (o, out) => grantAsync(o, out, { by: BY }),
    rollback: (o, out) => removeAsync(o, out, { by: BY }),
    'legacy-superuser': legacySuperuserAsync,
    'finish-cutover': finishCutoverAsync,
    'prepare-rollback': prepareRollbackAsync,
  }[o.mode];
  return connectedAsync((out) => run(o, out), writeOut, {
    locked: LOCKED_MODES.includes(o.mode),
    breakLock: o['break-lock'],
  });
}

module.exports = { parse };

if (require.main === module) cli({ parse, usage: USAGE, main });
