///////////////////////////////////////////////////////////////////////////
// Resets the password of an admin account from the server, for when email
// is not available (docs/operations/admin-role.md). Run in the web
// container:
//
//   docker exec -it red node scripts/reset-admin-password.js --email <address>
//       Dry run: says whether the account can be reset. Changes nothing.
//   docker exec -it red node scripts/reset-admin-password.js --email <address> --apply
//       Asks for the new password twice, with echo off, and resets it.
//
// Only an admin account: enabled, verified, not being deleted, with no
// address change pending. Other accounts use the reset link; the service
// account uses rotate-service-password.js. The password is never an
// argument (process lists, shell history), and a terminal is required.
// The reset is the one the reset link makes for an admin
// (services/email-change.js resetAdminPasswordAsync): audit entry first,
// one guarded write, the account's reset links and website sessions
// removed, and an alert email to every admin address.
//
// Output names no address or username. Exit status: 0 done (or the dry
// run found the account); 1 refused or failed; 2 usage error.
///////////////////////////////////////////////////////////////////////////
'use strict';
const config = require('../src/config/settings');
const path = require('path');
const { parseArgs, errorLine, UsageError } = require('./lib/args');

const USAGE = 'Usage: node scripts/reset-admin-password.js --email <address> [--dry-run | --apply]';
// The rule for every new password (services/password-policy.js)
const passwordPolicy = require('../src/services/password-policy');
// Terminal keys while echo is off
const CTRL_C = String.fromCharCode(3);
const CTRL_D = String.fromCharCode(4);
const BACKSPACE = [String.fromCharCode(8), String.fromCharCode(127)];

class Refusal extends Error {
  constructor(message) {
    super(message);
    this.operatorMessage = true;
  }
}

/** What is wrong with a new password, in English, or null. */
async function passwordProblemAsync(password) {
  const key = await passwordPolicy.problemAsync(password);
  if (!key) return null;
  const { translator } = require('../src/services/i18n');
  return translator('en').t(key, { min: passwordPolicy.PASSWORD_MIN_CHARS, max: passwordPolicy.PASSWORD_MAX_CHARS });
}

/** The checked options, or a UsageError. */
function parse(argv) {
  const o = parseArgs(argv, {
    flags: ['--apply', '--dry-run'],
    options: { '--email': 'text' },
  });
  if (o.apply && o['dry-run']) throw new UsageError('give --dry-run or --apply, not both');
  if (!o.email) throw new UsageError('--email is required');
  return o;
}

/** The one account with this address (any letter case), or a Refusal. */
async function accountByEmailAsync(email) {
  const Account = require('../src/models/account');
  const { CASE_INSENSITIVE } = require('../src/services/account-indexes');
  const found = await Account.find({ email }).collation(CASE_INSENSITIVE).limit(2).lean();
  if (found.length === 0) throw new Refusal('no account has this address');
  if (found.length > 1) throw new Refusal('more than one account has this address');
  return found[0];
}

/** Why the account cannot be reset here, or null. */
function refusalOf(account) {
  const role = require('../src/services/admin-role');
  if (role.isServiceAccount(account)) return 'it is the service account: use rotate-service-password.js';
  if (account.superuser === true) return 'it has the superuser flag';
  if (!role.hasAdminFlag(account)) return 'it is not an admin account: use the reset link on the sign-in page';
  if (account.active === false) return 'it is disabled';
  if (account.deleting && account.deleting.at) return 'it is being deleted';
  if (account.isVerified !== true) return 'its address is not verified';
  if (account.emailChange && account.emailChange.previous) return 'an address change is not verified yet';
  return null;
}

/**
 * Reads a line from the terminal with echo off. Echo is put back whatever
 * happens: on the end of the line, Ctrl-C, Ctrl-D or an error.
 */
function askHidden(prompt, { input = process.stdin, output = process.stderr } = {}) {
  return new Promise((resolve, reject) => {
    let text = '';
    let done = false;
    output.write(prompt);
    const wasRaw = Boolean(input.isRaw);
    const finish = (err, value) => {
      if (done) return;
      done = true;
      input.removeListener('data', onData);
      input.removeListener('error', onError);
      input.removeListener('end', onClosed);
      input.removeListener('close', onClosed);
      try {
        input.setRawMode(wasRaw);
      } catch (e) {
        // The terminal has gone
      }
      input.pause();
      output.write('\n');
      if (err) reject(err);
      else resolve(value);
    };
    const onError = (e) => finish(e);
    const onClosed = () => finish(new Refusal('stopped. Nothing changed.'));
    const onData = (chunk) => {
      for (const ch of String(chunk)) {
        if (ch === '\r' || ch === '\n') return finish(null, text);
        if (ch === CTRL_C || ch === CTRL_D) return finish(new Refusal('stopped. Nothing changed.'));
        if (BACKSPACE.includes(ch)) text = text.slice(0, -1);
        else text += ch;
      }
    };
    try {
      input.setRawMode(true);
      input.setEncoding('utf8');
      input.on('data', onData);
      input.on('error', onError);
      input.on('end', onClosed);
      input.on('close', onClosed);
      input.resume();
    } catch (e) {
      finish(new Refusal('the terminal cannot turn echo off'));
    }
  });
}

/** Registers the session store the web app uses; null when unreachable. */
async function useSessionStoreAsync() {
  try {
    const { createClient } = require('redis');
    const client = createClient({
      url: 'redis://' + (config.get().REDIS_SERVER || 'redis') + ':6379/1',
      socket: { connectTimeout: 3000, reconnectStrategy: false },
    });
    client.on('error', () => {});
    await client.connect();
    const { RedisStore } = await import('connect-redis');
    require('../src/services/sessions').use(new RedisStore({ client }));
    return client;
  } catch (e) {
    return null;
  }
}

async function main(o, writeOut, { ask = askHidden, stdin = process.stdin, sessionStore = useSessionStoreAsync } = {}) {
  require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
  config.reload();
  if (require('../src/services/preview').enabled())
    throw new Refusal('refused in preview mode (PREVIEW_MODE=1): run it in the live app');
  const mongoose = require('mongoose');
  const db = require('../src/loaders/db');
  const lines = [];
  const out = (line) => lines.push(line);
  let redis = null;
  db.connect();
  try {
    await mongoose.connection.asPromise();
    const account = await accountByEmailAsync(o.email);
    const why = refusalOf(account);
    if (why) throw new Refusal('refused: ' + why);
    if (!o.apply) {
      out('Dry run: the account is an admin account and can be reset. Nothing changed.');
      out('Run again with --apply to set a new password.');
      return 0;
    }
    if (!stdin.isTTY) throw new Refusal('refused: --apply needs a terminal (docker exec -it)');
    const first = await ask('New password: ');
    const problem = await passwordProblemAsync(first);
    if (problem) throw new Refusal(problem + ' Nothing changed.');
    const second = await ask('The same password again: ');
    if (first !== second) throw new Refusal('the two passwords differ. Nothing changed.');
    redis = await sessionStore();
    const emailChange = require('../src/services/email-change');
    const result = await emailChange.resetAdminPasswordAsync(account._id, first, { how: 'reset-script' });
    if (result.outcome !== 'reset') throw new Refusal('the account changed meanwhile, run it again. Nothing changed.');
    out('Password changed.');
    out(
      result.cleanup.sessions === 'done' && redis
        ? 'Sessions ended.'
        : 'Sessions: not all ended (the session store was not reachable). Admin sessions still end on their next request.'
    );
    const a = result.alert || { sent: 0, total: 0 };
    out(
      'Alert email sent to ' + a.sent + ' of ' + a.total + ' admin addresses.' +
        (a.sent < a.total ? ' The web app tries again every 10 minutes. Do not run this script again for that.' : '')
    );
    if (result.recovery === 'pending')
      out('A step after the change failed. The web app finishes it within 10 minutes. The new password is in force.');
    return 0;
  } finally {
    if (lines.length) await new Promise((resolve) => writeOut(lines.join('\n') + '\n', resolve));
    if (redis && redis.isOpen) await redis.quit().catch(() => {});
    await mongoose.disconnect();
  }
}

module.exports = { parse, refusalOf, askHidden, main, passwordProblemAsync };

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
