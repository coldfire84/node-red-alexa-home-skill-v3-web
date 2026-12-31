'use strict';
///////////////////////////////////////////////////////////////////////////
// Changes to the admin role, shared by scripts/admin-role.js (add, remove
// and list, the everyday steps) and scripts/grant-admin.js (the one-off
// 0.62 cutover and rollback modes). See docs/operations/admin-role.md.
//
// Every change that can alter which admin accounts can sign in holds one
// lock (the settings document admin-role-change) from its count to its
// change, so two runs never both pass the last-admin check. A second run
// refuses, says how old the lock is, and changes nothing. A lock is never
// taken over by itself: a run that was stopped may still resume. After an
// interrupted run, --break-lock removes a lock older than 5 minutes and
// goes on; it refuses to break a younger one. Output is counts only: never a username or an
// address.
///////////////////////////////////////////////////////////////////////////
const config = require('../../src/config/settings');
const path = require('path');
const { errorLine, UsageError } = require('./args');

// Admin accounts a person can sign in to
const SIGN_IN_ADMINS = {
  admin: true,
  superuser: { $ne: true },
  type: { $ne: 'service' },
  // Verified, or verified before a change of address that is not
  // verified yet: such an account keeps signing in (loaders/passport.js,
  // email-change.js verifiedBeforeChange)
  $or: [
    { isVerified: true },
    { 'emailChange.previous': { $exists: true, $nin: [null, ''] } },
  ],
  active: { $ne: false },
  'deleting.at': null,
};

// The lock on changes to the admin role (see the header)
const LOCK_ID = 'admin-role-change';
const LOCK_MS = 5 * 60 * 1000;

class Refusal extends Error {
  constructor(message) {
    super(message);
    this.operatorMessage = true;
  }
}

function models() {
  const Account = require('../../src/models/account');
  const Devices = require('../../src/models/devices');
  const OAuth = require('../../src/models/oauth');
  const AlexaAuth = require('../../src/models/alexa-auth');
  const AdminAudit = require('../../src/models/admin-audit');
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
  const { CASE_INSENSITIVE } = require('../../src/services/account-indexes');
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
  const role = require('../../src/services/admin-role');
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

// by: the script that made the change
async function auditAsync(action, accountId, by) {
  const { AdminAudit } = models();
  await AdminAudit.create({
    subject: 'admin-role',
    at: new Date(),
    by,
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
    const sessions = require('../../src/services/sessions');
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
  const role = require('../../src/services/admin-role');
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

/**
 * Grants the admin role to the one account with o.email (a dry run unless
 * o.apply). by: the script, for the audit log.
 */
async function grantAsync(o, out, { by }) {
  const { Account } = models();
  const role = require('../../src/services/admin-role');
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
  await auditAsync('grant', account._id, by);
  out('Applied: admin role 1, broker password cleared 1');
  out('Service account type set: ' + (await setServiceTypeAsync(true)));
  out(sessionsLine(await removeServiceSessionsAsync()));
  return 0;
}

/**
 * Takes the admin role from the one account with o.email (a dry run
 * unless o.apply). Refused for the last admin account that can sign in
 * unless o['allow-no-admin']. by: the script, for the audit log.
 */
async function removeAsync(o, out, { by }) {
  const { Account } = models();
  const account = await accountByEmailAsync(o.email);
  out('Accounts with this address: 1');
  if (account.admin !== true) {
    out('Not an admin account: nothing to change');
    return 0;
  }
  const role = require('../../src/services/admin-role');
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
      'refused: it is the last admin account that can sign in. Add the role to another account first, or give --allow-no-admin to leave none'
    );
  if (!o.apply) {
    out('Test run (nothing changed). Would remove: admin role 1');
    return 0;
  }
  await Account.updateOne(
    { _id: account._id, admin: true },
    { $unset: { admin: '' }, $set: { superuser: false, password: '', mqttPass: '' } }
  );
  await auditAsync('remove', account._id, by);
  out('Applied: admin role removed 1');
  if (others === 0)
    out('No admin account is left. Add the role to another verified account to use the Admin pages.');
  return 0;
}

// How old a lock is, in words: "7 min 5 s"
const ageText = (ms) =>
  Math.floor(ms / 60000) + ' min ' + (Math.floor(ms / 1000) % 60) + ' s';

/**
 * Runs fn holding the admin role lock: taken with one atomic insert that
 * succeeds only while no lock exists, and always released (only by its
 * holder) when fn ends. A Refusal, with the lock's age, when it is held.
 * A held lock is never taken over by itself: with breakLock, one older
 * than LOCK_MS is removed first; a younger one is refused even then.
 */
async function withLockAsync(settings, fn, { breakLock = false } = {}) {
  const holder = require('crypto').randomBytes(8).toString('hex');
  const takeAsync = async () => {
    try {
      await settings.insertOne({ _id: LOCK_ID, at: new Date(), holder });
      return null;
    } catch (e) {
      if (!(e && e.code === 11000)) throw e;
      return (await settings.findOne({ _id: LOCK_ID })) || { at: new Date() };
    }
  };
  let held = await takeAsync();
  if (held) {
    const age = Math.max(0, Date.now() - new Date(held.at).getTime());
    const old = age >= LOCK_MS;
    if (!breakLock)
      throw new Refusal(
        'refused: another run is changing the admin role (its lock is ' + ageText(age) +
          ' old). Nothing was changed. Try again when it has finished.' +
          (old ? ' If that run was interrupted and has stopped, give --break-lock.' : '')
      );
    if (!old)
      throw new Refusal(
        'refused: the lock is only ' + ageText(age) +
          ' old, so another run may still be changing the admin role. Nothing was changed. --break-lock removes a lock older than 5 min only.'
      );
    // Only the lock that was seen, not one taken since
    await settings.deleteOne({ _id: LOCK_ID, holder: held.holder, at: held.at });
    held = await takeAsync();
    if (held)
      throw new Refusal('refused: another run took the lock. Nothing was changed.');
  }
  try {
    return await fn();
  } finally {
    await settings.deleteOne({ _id: LOCK_ID, holder });
  }
}

/**
 * Connects to MongoDB with the app's .env, runs fn(out) (holding the lock
 * when locked) and writes its lines to standard output. Resolves fn's exit
 * status.
 */
async function connectedAsync(fn, writeOut, { locked = false, breakLock = false } = {}) {
  require('dotenv').config({
    path: path.join(__dirname, '..', '..', '.env'),
    quiet: true,
  });
  config.reload();
  const mongoose = require('mongoose');
  const db = require('../../src/loaders/db');
  const lines = [];
  const out = (line) => lines.push(line);
  db.connect();
  try {
    await mongoose.connection.asPromise();
    if (!locked) return await fn(out);
    return await withLockAsync(mongoose.connection.collection('settings'), () => fn(out), { breakLock });
  } finally {
    if (lines.length)
      await new Promise((resolve) => writeOut(lines.join('\n') + '\n', resolve));
    await mongoose.disconnect();
  }
}

/**
 * The command line of a script: parse(argv) (a UsageError for a mistake,
 * exit 2), then main(options, writeOut). Standard output is the script's
 * alone: the app's log lines go to standard error.
 */
function cli({ parse, usage, main }) {
  const writeOut = process.stdout.write.bind(process.stdout);
  process.stdout.write = process.stderr.write.bind(process.stderr);
  let options;
  try {
    options = parse(process.argv.slice(2));
  } catch (e) {
    console.error(errorLine(e));
    console.error(usage);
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

module.exports = {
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
  withLockAsync,
  connectedAsync,
  cli,
};
