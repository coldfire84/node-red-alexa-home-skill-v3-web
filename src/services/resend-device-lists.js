'use strict';
const config = require('../config/settings');
///////////////////////////////////////////////////////////////////////////
// One-off: send each recently active account's full device list to Alexa
// (AddOrUpdateReport) and Google (Request Sync), so devices changed before
// change notifications existed reach both assistants without a rediscovery.
// Run by scripts/archive/resend-device-lists.js (see there for usage),
// and its account selection and counts by services/admin-resend.js.
//
// "Active in the last N days" is any of these, all fields that exist:
// - an access token issued to Alexa or Google for the account (oauth
//   AccessToken; expires is 30 minutes after issue), so an assistant used
//   the account's link;
// - a device state update from Node-RED (Devices state.time);
// - a Login with Amazon access token for the account (expires is an hour
//   after issue), so state reports were sent.
// Accounts have no last-login field. Each platform is sent to only where
// the account uses it: Alexa when Amazon is active, event gateway access
// is stored, the Login with Amazon client id and secret are configured and
// the account has at least one device the Alexa builder sends; Google when
// Google is active and the Home Graph key is configured.
//
// Population: the accounts to visit are worked out once, when a run
// starts, and kept (sorted ids) in its progress file. Resuming visits the
// rest of that list, so an account that becomes active later is not added
// and one that stops being active is still visited. Whether and where to
// send is checked again for each account when it is sent.
//
// Failures: an account whose send failed is kept in the progress file
// (with the platforms that failed) and sent again first when the run is
// resumed. The file stays while any failure is left, and the run then
// reports it as not complete (the script exits with status 1). After
// MAX_FAILED failed accounts (new ones and ones still to send again) the
// run stops before the next send, so an outage does not use up the whole
// list and the progress file never holds more than it can resume.
//
// Outstanding: an Alexa account the script cannot send to because its
// token needs the web app to refresh it, or Alexa refused the event
// (needs-web-app; the script never refreshes or deletes tokens), is kept
// in the progress file's outstanding list, sent again (Alexa only) on
// resume after the failures, and makes the run incomplete (exit status 1)
// too. Staying outstanding does not count towards MAX_FAILED; failing
// when sent again does.
///////////////////////////////////////////////////////////////////////////
const Account = require('../models/account');
const Devices = require('../models/devices');
const OAuth = require('../models/oauth');
const gateway = require('./alexa-gateway');
const { http } = require('./platform-http');
const alexaDiscovery = require('./alexa-discovery');
const { buildEndpointsAsync } = require('./func-alexa');
const { alexaInventory } = require('./alexa-inventory');
const homegraph = require('./homegraph');
const { ProgressFile, ProgressFileError } = require('./progress-file');

const DAY_MS = 24 * 60 * 60 * 1000;
// Our access tokens last an hour (30 minutes before 0.60). Activity is
// read from token expiry with the shorter lifetime: a token issued in the
// window is never missed, whichever lifetime it has, and a one-hour token
// issued up to 30 minutes before the window may count too (sending a
// device list again is harmless)
const OAUTH_TOKEN_LIFETIME_MS = 30 * 60 * 1000;
const LWA_TOKEN_LIFETIME_MS = 60 * 60 * 1000;
const STATE = { kind: 'resend-device-lists', version: 2 };
// Upper bounds that keep the progress file small enough to rewrite
const MAX_ACCOUNTS = 100000;
const MAX_FAILED = 500;
// Accounts between checkpoints; at most this many are sent again after a
// crash (sending a device list twice is harmless)
const CHECKPOINT_EVERY = 25;
const ID = /^[0-9a-f]{24}$/;

/** Ids (as strings) of accounts active since the given date. */
async function activeAccountIdsAsync(since) {
  const ids = new Set();
  const issued = await OAuth.AccessToken.distinct('user', {
    expires: { $gt: new Date(since.getTime() + OAUTH_TOKEN_LIFETIME_MS) },
  });
  issued.forEach((id) => ids.add(String(id)));
  const refreshed = await gateway.accountsWithAccessAfterAsync(
    new Date(since.getTime() + LWA_TOKEN_LIFETIME_MS)
  );
  refreshed.forEach((id) => ids.add(String(id)));
  // state.time is an ISO 8601 string, so string order is time order
  const reporting = await Devices.distinct('username', {
    'state.time': { $gte: since.toISOString() },
  });
  for (let i = 0; i < reporting.length; i += 500) {
    const accounts = await Account.find(
      { username: { $in: reporting.slice(i, i + 500) } },
      { _id: 1 }
    );
    accounts.forEach((a) => ids.add(String(a._id)));
  }
  return ids;
}

/**
 * Ids (as strings, sorted) of every account linked to Google (Google in
 * its active services), used recently or not: after a release that adds
 * devices or traits for Google, each is sent a Request Sync so Google asks
 * for its device list again (services/admin-resend.js). At most limit + 1
 * are read, so a caller with a cap of limit can tell there are too many
 * without loading them all.
 */
async function googleLinkedAccountIdsAsync(limit) {
  const found = await Account.find({ activeServices: 'Google' }, { _id: 1 })
    .sort({ _id: 1 })
    .limit(limit + 1)
    .lean();
  return found.map((a) => String(a._id)).sort();
}

// The Login with Amazon client the event gateway needs (alexa-gateway.js)
const alexaConfigured = () =>
  Boolean(config.get().ALEXA_CLIENTID && config.get().ALEXA_CLIENTSECRET);

const isCount = (n) => Number.isInteger(n) && n >= 0;
const isTally = (t) => t && isCount(t.accepted) && isCount(t.failed);

// What a resumed progress file must hold
function checkState(s) {
  const bad = (what) => {
    throw new ProgressFileError(
      'the progress file is damaged (' + what + '); it was left as it is'
    );
  };
  if (!s.scope || typeof s.scope !== 'object') bad('scope');
  if (s.scope.all !== true) {
    if (
      !Array.isArray(s.scope.accounts) ||
      s.scope.accounts.length === 0 ||
      !s.scope.accounts.every((id) => ID.test(id))
    )
      bad('scope');
  }
  if (!Number.isInteger(s.days) || s.days < 1) bad('days');
  if (typeof s.since !== 'string' || Number.isNaN(Date.parse(s.since)))
    bad('since');
  if (
    !Array.isArray(s.ids) ||
    s.ids.length > MAX_ACCOUNTS ||
    !s.ids.every((id, i) => ID.test(id) && (i === 0 || s.ids[i - 1] < id))
  )
    bad('accounts');
  if (!Number.isInteger(s.next) || s.next < 0 || s.next > s.ids.length)
    bad('position');
  if (
    !isCount(s.done) ||
    !isTally(s.alexa) ||
    !isTally(s.google) ||
    !(s.needsWebApp === undefined || isCount(s.needsWebApp))
  )
    bad('counts');
  if (!(
    s.outstanding === undefined ||
    (Array.isArray(s.outstanding) &&
      s.outstanding.length <= MAX_ACCOUNTS &&
      s.outstanding.every((id) => ID.test(id)))
  ))
    bad('outstanding');
  if (
    !Array.isArray(s.failed) ||
    s.failed.length > MAX_FAILED ||
    !s.failed.every(
      (f) =>
        f &&
        ID.test(f.id) &&
        typeof f.alexa === 'boolean' &&
        typeof f.google === 'boolean'
    )
  )
    bad('failures');
}

// Scope options given with --resume must match the run being resumed
function checkScope(state, { all, accounts, days }) {
  const differs = (what) => {
    throw new ProgressFileError(what + ' differs from the run being resumed');
  };
  if (days !== undefined && Number(days) !== state.days) differs('--days');
  if (all && state.scope.all !== true) differs('--all');
  if (
    accounts &&
    JSON.stringify(accounts.map(String).sort()) !==
      JSON.stringify(state.scope.accounts)
  )
    differs('--account');
}

/**
 * Where an account's list goes now: { alexa, google, devices, endpoints }
 * (endpoints: what the Alexa builder would send), or undefined when the
 * account no longer exists.
 */
async function planAccountAsync(id, ready) {
  const account = await Account.findById(id, {
    username: 1,
    country: 1,
    activeServices: 1,
  });
  if (!account) return undefined;
  const services = account.activeServices || [];
  const devices = await Devices.find({ username: account.username });
  const granted =
    services.includes('Amazon') && (await gateway.hasGrantAsync(account._id));
  let endpoints = 0;
  // The account's Alexa inventory, as discovery selects it (sorted by
  // endpointId, defaults applied, at most 300)
  let alexaDevices = [];
  if (granted && ready.alexa && devices.length > 0) {
    alexaDevices = alexaInventory(devices).sent.map((entry) => entry.device);
    endpoints = (await buildEndpointsAsync(alexaDevices, { user: account._id }))
      .length;
  }
  return {
    account,
    devices,
    alexaDevices,
    endpoints,
    amazon: granted,
    alexa: endpoints > 0,
    google: services.includes('Google') && ready.google && devices.length > 0,
  };
}

const newTally = () => ({ accepted: 0, failed: 0 });

/**
 * options:
 *   apply         send (default false: dry run, counts only)
 *   all           every active account (an applying run needs all or
 *                 accounts)
 *   accounts      only these account ids, active or not
 *   days          activity window (default 7)
 *   rate          accounts per second (default 5)
 *   progressFile  new progress file for this run (apply only): created
 *                 exclusively, checkpointed atomically and removed when
 *                 the run finishes with no failure left
 *   resume        progress file of an interrupted run to continue (apply
 *                 only); all, accounts and days, if given, must match it
 *   log           line printer (default console.log)
 * Resolves { apply, complete, active, toSend, devices, endpoints, state,
 * progressFile }: complete is false when a send failed. Prints counts and
 * outcomes only: never user names, ids or tokens.
 */
async function resendDeviceListsAsync(options = {}) {
  const apply = Boolean(options.apply);
  const rate = Number(options.rate) > 0 ? Number(options.rate) : 5;
  const log = options.log || ((line) => console.log(line));
  const accounts = options.accounts
    ? [
        ...new Set(options.accounts.map((id) => String(id).toLowerCase())),
      ].sort()
    : undefined;
  if (accounts && !accounts.every((id) => ID.test(id)))
    throw new ProgressFileError('an account id is not valid');
  if (accounts && options.all)
    throw new ProgressFileError('choose either accounts or all');
  if (options.resume && options.progressFile)
    throw new ProgressFileError('choose either a new progress file or resume');
  if ((options.resume || options.progressFile) && !apply)
    throw new ProgressFileError('a progress file is only for an applying run');
  if (apply && !options.resume && !accounts && !options.all)
    throw new ProgressFileError('an applying run needs --account or --all');

  let progress;
  let state;
  if (options.resume) {
    [progress, state] = ProgressFile.resume(options.resume, {
      kind: STATE.kind,
      version: STATE.version,
      check: checkState,
    });
    checkScope(state, { all: options.all, accounts, days: options.days });
  } else {
    const days = Number(options.days) > 0 ? Number(options.days) : 7;
    const since = new Date(http.now() - days * DAY_MS);
    // Named accounts are taken whether active or not
    const ids = accounts || [...(await activeAccountIdsAsync(since))].sort();
    state = {
      scope: accounts ? { accounts } : { all: true },
      days,
      since: since.toISOString(),
      ids,
      next: 0,
      done: 0,
      alexa: newTally(),
      google: newTally(),
      failed: [],
    };
    if (apply && options.progressFile) {
      if (ids.length > MAX_ACCOUNTS) {
        throw new ProgressFileError(
          'more than ' + MAX_ACCOUNTS + ' active accounts: use a shorter --days'
        );
      }
      progress = ProgressFile.create(options.progressFile, STATE, state);
    }
  }

  const ready = { alexa: alexaConfigured(), google: homegraph.isConfigured() };
  const retry = state.failed;
  const retryOutstanding = state.outstanding || [];
  const rest = state.ids.slice(state.next);

  // Counts for the summary: the same checks as the send, without sending
  const summary = {
    accounts: 0,
    alexa: 0,
    google: 0,
    devices: 0,
    endpoints: 0,
    leftOut: 0,
    amazonOnlyNothingToSend: 0,
  };
  for (const id of retry.map((f) => f.id).concat(retryOutstanding, rest)) {
    const plan = await planAccountAsync(id, ready);
    if (!plan || !(plan.alexa || plan.google)) {
      if (plan && plan.amazon && ready.alexa && plan.devices.length > 0)
        summary.amazonOnlyNothingToSend += 1;
      continue;
    }
    summary.accounts += 1;
    if (plan.alexa) {
      summary.alexa += 1;
      summary.devices += plan.devices.length;
      summary.endpoints += plan.endpoints;
      summary.leftOut += plan.devices.length - plan.endpoints;
    }
    if (plan.google) summary.google += 1;
  }
  const notReady = [];
  if (!ready.alexa)
    notReady.push('no Login with Amazon client id/secret: Alexa skipped');
  if (!ready.google) notReady.push('no Home Graph key: Google skipped');
  log(
    (apply ? 'Sending' : 'Dry run') +
      ': accounts active since ' +
      state.since +
      (options.resume
        ? ' (resuming after ' +
          state.done +
          ' done, ' +
          (retry.length + retryOutstanding.length) +
          ' to retry)'
        : '') +
      ': ' +
      (retry.length + retryOutstanding.length + rest.length) +
      ' accounts, ' +
      summary.accounts +
      ' to send (' +
      summary.alexa +
      ' Alexa, ' +
      summary.google +
      ' Google' +
      (notReady.length ? '; ' + notReady.join('; ') : '') +
      '), ' +
      summary.endpoints +
      ' Alexa endpoints of ' +
      summary.devices +
      ' devices (' +
      summary.leftOut +
      ' left out by the Alexa builder: invalid or over the limit' +
      (summary.amazonOnlyNothingToSend
        ? '; ' +
          summary.amazonOnlyNothingToSend +
          ' Alexa accounts with no device to send'
        : '') +
      '); about ' +
      Math.ceil(summary.accounts / rate) +
      ' s at ' +
      rate +
      ' accounts per second'
  );
  const result = (complete) => ({
    apply,
    complete,
    active: retry.length + retryOutstanding.length + rest.length,
    toSend: summary.accounts,
    devices: summary.devices,
    endpoints: summary.endpoints,
    state,
    progressFile: progress && progress.file,
  });
  if (!apply) return result(true);

  const interval = 1000 / rate;
  // Sends to the platforms asked for; returns those that failed
  async function sendAsync(id, platforms) {
    const started = http.now();
    const plan = await planAccountAsync(id, ready);
    const failed = { id, alexa: false, google: false };
    if (plan && plan.alexa && platforms.alexa) {
      // Read-only: only the web app refreshes, writes or deletes Alexa
      // tokens (alexa-gateway.js). An account whose token needs refreshing,
      // or whose event Alexa refuses, is outstanding: kept and counted
      const sent = await alexaDiscovery.sendDiscoveryReportsAsync(
        plan.account,
        { devices: plan.alexaDevices, readOnly: true }
      );
      const last = sent.results[sent.results.length - 1];
      if (!sent.ok && last && last.outcome === 'needs-web-app') {
        state.needsWebApp = (state.needsWebApp || 0) + 1;
        state.outstanding.push(String(id));
      } else {
        state.alexa[sent.ok ? 'accepted' : 'failed'] += 1;
        failed.alexa = !sent.ok;
      }
    }
    if (plan && plan.google && platforms.google) {
      const sent = await homegraph.requestSyncAsync(plan.account);
      state.google[sent.ok ? 'accepted' : 'failed'] += 1;
      failed.google = !sent.ok;
    }
    if (failed.alexa || failed.google) state.failed.push(failed);
    const wait = interval - (http.now() - started);
    if (wait > 0) await http.sleep(wait);
  }
  // Failures and outstanding accounts of the interrupted run not yet sent
  // again stay owed
  let retryAt = 0;
  let outstandingAt = 0;
  const owed = () => state.failed.concat(retry.slice(retryAt));
  const owedOutstanding = () =>
    state.outstanding.concat(retryOutstanding.slice(outstandingAt));
  const checkpoint = () => {
    if (progress)
      progress.save(
        Object.assign({}, state, {
          failed: owed(),
          outstanding: owedOutstanding(),
        })
      );
  };

  // A send adds at most one failure: none is started while the failures
  // owed (new and still to send again) are at the limit, so a checkpoint
  // always holds at most MAX_FAILED and can be resumed
  const stopAtLimit = () => {
    if (owed().length >= MAX_FAILED) {
      throw new ProgressFileError(
        MAX_FAILED +
          ' accounts failed; stopped. Check Alexa and Google, then continue with --apply --resume'
      );
    }
  };

  state.failed = [];
  state.outstanding = [];
  let sinceCheckpoint = 0;
  try {
    // Failures first: each one sent again replaces itself at most, so the
    // failures owed never grow here
    for (; retryAt < retry.length;) {
      await sendAsync(retry[retryAt].id, retry[retryAt]);
      retryAt += 1;
      if (++sinceCheckpoint >= CHECKPOINT_EVERY) {
        checkpoint();
        sinceCheckpoint = 0;
      }
    }
    for (; outstandingAt < retryOutstanding.length;) {
      stopAtLimit();
      await sendAsync(retryOutstanding[outstandingAt], {
        alexa: true,
        google: false,
      });
      outstandingAt += 1;
      if (++sinceCheckpoint >= CHECKPOINT_EVERY) {
        checkpoint();
        sinceCheckpoint = 0;
      }
    }
    for (; state.next < state.ids.length;) {
      stopAtLimit();
      await sendAsync(state.ids[state.next], { alexa: true, google: true });
      state.next += 1;
      state.done += 1;
      if (state.done % 50 === 0) log(progressLine(state));
      if (++sinceCheckpoint >= CHECKPOINT_EVERY) {
        checkpoint();
        sinceCheckpoint = 0;
      }
    }
  } catch (e) {
    // Keep what was done; the account being sent is sent again on resume
    try {
      checkpoint();
    } catch (saveError) {
      // the original error is the one to report
    }
    throw e;
  }
  checkpoint();
  const complete = state.failed.length === 0 && state.outstanding.length === 0;
  log('Finished: ' + progressLine(state));
  if (state.outstanding.length) {
    log(
      state.outstanding.length +
        ' Alexa accounts outstanding: their token needs the web app to refresh it, or Alexa refused the event' +
        (progress
          ? '; the progress file is kept: continue later with --apply --resume to send them'
          : '; run the same command again later to send them')
    );
  }
  if (complete) {
    if (progress) progress.remove();
  } else if (state.failed.length) {
    log(
      state.failed.length +
        ' accounts had a send fail' +
        (progress
          ? '; the progress file is kept: continue with --apply --resume to send them again'
          : '; run the same command again to send them again')
    );
  }
  return result(complete);
}

const progressLine = (s) =>
  s.done +
  ' accounts done; Alexa ' +
  s.alexa.accepted +
  ' accepted, ' +
  s.alexa.failed +
  ' failed; Google ' +
  s.google.accepted +
  ' accepted, ' +
  s.google.failed +
  ' failed; ' +
  s.failed.length +
  ' accounts to send again';

module.exports = {
  resendDeviceListsAsync,
  activeAccountIdsAsync,
  googleLinkedAccountIdsAsync,
  planAccountAsync,
  alexaConfigured,
  MAX_FAILED,
  STATE,
};
