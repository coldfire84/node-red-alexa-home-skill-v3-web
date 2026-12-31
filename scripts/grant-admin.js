///////////////////////////////////////////////////////////////////////////
// The admin role (src/services/admin-role.js; docs/operations/admin-role.md):
// grant it to a person's own account, take it away, prepare a rollback to
// a release before the role, or end the cutover by hand.
///////////////////////////////////////////////////////////////////////////
// Usage, inside the running web container (its .env and database). Every
// mode is a dry run that changes nothing unless --apply is given:
//
//   node scripts/grant-admin.js --status
//   node scripts/grant-admin.js --email <address> [--apply]
//       Grants the admin role to the one account with this address. Refused
//       for an account that is not verified (or has an address change
//       pending), is disabled or being deleted, is the service account or
//       a superuser, or holds devices, Alexa or Google links (grants or
//       tokens) or an Alexa event link. Sets admin true and an empty broker
//       password, writes an audit entry, gives the service account its
//       type, and removes the service account's website sessions.
//   node scripts/grant-admin.js --email <address> --rollback [--allow-no-admin] [--apply]
//       Takes the admin role away (admin and superuser removed). The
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
// lock older than 5 minutes is taken over (a run that was killed).
//
// --dry-run may be given to say so; it is the default. Output is counts
// only: never a username or an address. Exit status: 0 done (or nothing to
// do); 1 refused or failed; 2 usage error.
'use strict';
const config = require('../src/config/settings');
const path = require('path');
const { parseArgs, errorLine, UsageError } = require('./lib/args');

const USAGE =
  'Usage: node scripts/grant-admin.js --status | --email <address> [--rollback [--allow-no-admin] | --legacy-superuser] [--dry-run | --apply] | --finish-cutover [--dry-run | --apply] | --prepare-rollback [--dry-run | --apply]';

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

// Admin accounts a person can sign in to
const SIGN_IN_ADMINS = {
  admin: true,
  superuser: { $ne: true },
  type: { $ne: 'service' },
  isVerified: true,
  active: { $ne: false },
  'deleting.at': null,
};

// The lock on changes to the admin role (see the header)
const LOCK_ID = 'admin-role-change';
const LOCK_MS = 5 * 60 * 1000;
const LOCKED_MODES = ['grant', 'rollback', 'legacy-superuser', 'finish-cutover'];

class Refusal extends Error {
  constructor(message) {
    super(message);
    this.operatorMessage = true;
  }
}

function models() {
  const Account = require('../src/models/account');
  const Devices = require('../src/models/devices');
  const OAuth = require('../src/models/oauth');
  const AlexaAuth = require('../src/models/alexa-auth');
  const AdminAudit = require('../src/models/admin-audit');
  return { Account, Devices, OAuth, AlexaAuth, AdminAudit };
}

// What an account holds that an admin account may not: counts
async function holdingsAsync(account) {
  const { Devices, OAuth, AlexaAuth } = models();
  const byUser = { user: account._id };
  const [devices, grants, accessTokens, refreshTokens, alexaEvents] =
    await Promise.all([
      Devices.countDocuments({ username: account.username }),
      OAuth.GrantCode.countDocuments(byUser),
      OAuth.AccessToken.countDocuments(byUser),
      OAuth.RefreshToken.countDocuments(byUser),
      AlexaAuth.AlexaAuthGrantCode.countDocuments(byUser),
    ]);
  return { devices, grants, accessTokens, refreshTokens, alexaEvents };
}

// The one account with this address (any letter case), or a Refusal
async function accountByEmailAsync(email) {
  const { Account } = models();
  const { CASE_INSENSITIVE } = require('../src/services/account-indexes');
  const found = await Account.find({ email })
    .collation(CASE_INSENSITIVE)
    .select(
      '_id username email isVerified emailChange active deleting superuser admin type'
    )
    .limit(2)
    .lean();
  if (found.length === 0) throw new Refusal('no account has this address');
  if (found.length > 1)
    throw new Refusal('more than one account has this address');
  return found[0];
}

// Why the account cannot be made an admin, or null
function grantRefusal(account, held) {
  const role = require('../src/services/admin-role');
  if (role.isServiceAccount(account)) return 'it is the service account';
  if (account.superuser === true) return 'it has the superuser flag';
  if (account.isVerified !== true) return 'its address is not verified';
  if (account.emailChange && account.emailChange.previous)
    return 'an address change is not verified yet';
  if (account.active === false) return 'it is disabled';
  if (account.deleting && account.deleting.at) return 'it is being deleted';
  const named = {
    devices: 'devices',
    grants: 'Alexa or Google links',
    accessTokens: 'Alexa or Google access tokens',
    refreshTokens: 'Alexa or Google refresh tokens',
    alexaEvents: 'an Alexa event link',
  };
  for (const [key, label] of Object.entries(named))
    if (held[key] > 0) return 'it holds ' + label + ' (' + held[key] + ')';
  return null;
}

async function auditAsync(action, accountId) {
  const { AdminAudit } = models();
  await AdminAudit.create({
    subject: 'admin-role',
    at: new Date(),
    by: 'grant-admin.js',
    action,
    outcome: 'done',
    accountId: accountId ? String(accountId) : undefined,
  });
}

/**
 * Removes the service account's website sessions from the session store
 * (Redis, as the web app uses it). Resolves the count, or null when the
 * store cannot be reached: the sessions then end on their next request
 * once the cutover has ended.
 */
async function removeServiceSessionsAsync() {
  const username = config.get().MQTT_USER;
  if (!username) return null;
  let client;
  try {
    const { createClient } = require('redis');
    client = createClient({
      url: 'redis://' + (config.get().REDIS_SERVER || 'redis') + ':6379/1',
      socket: { connectTimeout: 3000, reconnectStrategy: false },
    });
    client.on('error', () => {});
    await client.connect();
    const { RedisStore } = await import('connect-redis');
    const sessions = require('../src/services/sessions');
    sessions.use(new RedisStore({ client }));
    return await sessions.removeForUsernameAsync(username);
  } catch (e) {
    return null;
  } finally {
    if (client && client.isOpen) await client.quit().catch(() => {});
  }
}

const sessionsLine = (removed) =>
  removed === null
    ? 'Service account sessions: not removed (session store not reachable); they end once the cutover has ended'
    : 'Service account sessions removed: ' + removed;

async function setServiceTypeAsync(apply) {
  const { Account } = models();
  const username = config.get().MQTT_USER;
  if (!username) return 0;
  const filter = { username, type: { $ne: 'service' } };
  if (!apply) return Account.countDocuments(filter);
  const res = await Account.updateOne(filter, { $set: { type: 'service' } });
  return res.modifiedCount || 0;
}

async function statusAsync(o, out) {
  const { Account } = models();
  const role = require('../src/services/admin-role');
  const admins = await Account.countDocuments({
    admin: true,
    superuser: { $ne: true },
    type: { $ne: 'service' },
  });
  const adminsWithBroker = await Account.countDocuments({
    admin: true,
    $or: [
      { superuser: true },
      { password: { $nin: ['', null] } },
      { mqttPass: { $nin: ['', null] } },
    ],
  });
  const serviceTyped = await Account.countDocuments({ type: 'service' });
  const ended = await role.cutoverEndedAsync();
  out('Admin accounts: ' + admins);
  out('Admin accounts with a broker password or the superuser flag: ' + adminsWithBroker);
  out('Accounts of type service: ' + serviceTyped);
  out('Cutover: ' + (ended ? 'ended (the service account cannot sign in to the website)' : 'open (the service account can still sign in to the website)'));
  return 0;
}

async function grantAsync(o, out) {
  const { Account } = models();
  const role = require('../src/services/admin-role');
  const account = await accountByEmailAsync(o.email);
  out('Accounts with this address: 1');
  if (account.admin === true && account.superuser !== true) {
    out('Already an admin account: nothing to change');
    return 0;
  }
  const held = await holdingsAsync(account);
  out(
    'Held: devices ' + held.devices + ', links ' + held.grants +
      ', access tokens ' + held.accessTokens + ', refresh tokens ' +
      held.refreshTokens + ', Alexa event links ' + held.alexaEvents
  );
  const refusal = grantRefusal(account, held);
  if (refusal) throw new Refusal('refused: ' + refusal);
  const typeChanges = await setServiceTypeAsync(false);
  // The broker password as it is now, put back if the grant is taken back
  const brokerBefore = await Account.findById(account._id)
    .select('password mqttPass')
    .lean();
  if (!o.apply) {
    out('Test run (nothing changed). Would set: admin role 1, broker password cleared 1, service account type ' + typeChanges);
    return 0;
  }
  const res = await Account.updateOne(
    {
      _id: account._id,
      // Still the address that was checked, with no change started since
      email: account.email,
      'emailChange.previous': { $exists: false },
      admin: { $ne: true },
      superuser: { $ne: true },
      type: { $ne: 'service' },
      isVerified: true,
      active: { $ne: false },
      'deleting.at': null,
    },
    { $set: Object.assign({ admin: true }, role.ADMIN_BROKER_FIELDS) }
  );
  if (res.modifiedCount !== 1)
    throw new Refusal('the account changed while the script ran: run it again');
  // Anything added between the check and the write: the role is taken
  // back, so an admin account never keeps devices or links
  const after = await holdingsAsync(account);
  if (grantRefusal(Object.assign({}, account, { superuser: false }), after)) {
    // The broker password back as it was, unless it was changed meanwhile
    await Account.updateOne(
      { _id: account._id, admin: true, password: '', mqttPass: '' },
      {
        $unset: { admin: '' },
        $set: {
          password: brokerBefore ? brokerBefore.password : '',
          mqttPass: brokerBefore ? brokerBefore.mqttPass : '',
        },
      }
    );
    await Account.updateOne({ _id: account._id }, { $unset: { admin: '' } });
    throw new Refusal('devices or links were added while the script ran: role not granted');
  }
  await auditAsync('grant', account._id);
  out('Applied: admin role 1, broker password cleared 1');
  out('Service account type set: ' + (await setServiceTypeAsync(true)));
  out(sessionsLine(await removeServiceSessionsAsync()));
  return 0;
}

async function rollbackAsync(o, out) {
  const { Account } = models();
  const account = await accountByEmailAsync(o.email);
  out('Accounts with this address: 1');
  if (account.admin !== true) {
    out('Not an admin account: nothing to change');
    return 0;
  }
  const role = require('../src/services/admin-role');
  if (role.isServiceAccount(account))
    throw new Refusal('refused: it is the service account');
  // The admin accounts left that a person can sign in to (as
  // --finish-cutover counts them)
  const others = await Account.countDocuments(
    Object.assign({ _id: { $ne: account._id } }, SIGN_IN_ADMINS)
  );
  out('Other admin accounts that can sign in: ' + others);
  if (others === 0 && !o['allow-no-admin'])
    throw new Refusal(
      'refused: it is the last admin account that can sign in. Grant the role to another account first, or give --allow-no-admin to leave none'
    );
  if (!o.apply) {
    out('Test run (nothing changed). Would remove: admin role 1');
    return 0;
  }
  await Account.updateOne(
    { _id: account._id, admin: true },
    { $unset: { admin: '' }, $set: { superuser: false, password: '', mqttPass: '' } }
  );
  await auditAsync('remove', account._id);
  out('Applied: admin role removed 1');
  if (others === 0)
    out('No admin account is left. Grant the role to another verified account to use the Admin pages.');
  return 0;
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
  await auditAsync('legacy-superuser', account._id);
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
  await auditAsync('finish-cutover');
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
    await auditAsync('prepare-rollback');
    out('Applied: admin sessions removed: ' + removed);
    out('Reset links deleted: ' + deleted);
    out('Next: --legacy-superuser, then switch to 0.61.1');
    return 0;
  } finally {
    if (client && client.isOpen) await client.quit().catch(() => {});
  }
}

/**
 * Runs fn holding the admin role lock: taken with one atomic write that
 * succeeds only while the lock is free or expired, and always released
 * (only by its holder) when fn ends. A Refusal when another run holds it.
 */
async function withLockAsync(settings, fn) {
  const holder = require('crypto').randomBytes(8).toString('hex');
  const now = new Date();
  try {
    await settings.findOneAndUpdate(
      { _id: LOCK_ID, at: { $lt: new Date(now.getTime() - LOCK_MS) } },
      { $set: { at: now, holder } },
      { upsert: true }
    );
  } catch (e) {
    if (e && e.code === 11000)
      throw new Refusal(
        'refused: another grant-admin.js run is changing the admin role. Nothing was changed. Try again when it has finished.'
      );
    throw e;
  }
  try {
    return await fn();
  } finally {
    await settings.deleteOne({ _id: LOCK_ID, holder });
  }
}

async function main(o, writeOut) {
  require('dotenv').config({
    path: path.join(__dirname, '..', '.env'),
    quiet: true,
  });
  config.reload();
  const mongoose = require('mongoose');
  const db = require('../src/loaders/db');
  const lines = [];
  const out = (line) => lines.push(line);
  db.connect();
  try {
    await mongoose.connection.asPromise();
    const run = {
      status: statusAsync,
      grant: grantAsync,
      rollback: rollbackAsync,
      'legacy-superuser': legacySuperuserAsync,
      'finish-cutover': finishCutoverAsync,
      'prepare-rollback': prepareRollbackAsync,
    }[o.mode];
    if (!LOCKED_MODES.includes(o.mode)) return await run(o, out);
    return await withLockAsync(mongoose.connection.collection('settings'), () => run(o, out));
  } finally {
    if (lines.length)
      await new Promise((resolve) => writeOut(lines.join('\n') + '\n', resolve));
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
