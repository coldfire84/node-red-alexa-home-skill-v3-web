'use strict';
///////////////////////////////////////////////////////////////////////////
// Account deletion: Alexa and Google are told the account's devices are
// gone, before its tokens are removed
///////////////////////////////////////////////////////////////////////////
// Called by account-deletion.js once the account is marked, while its
// devices and tokens are still there:
//   - Alexa, when Amazon is active for the account: a DeleteReport for
//     every device of the account (alexa-discovery.js splits it into events
//     of at most 300 endpoints). Amazon: "You send a DeleteReport event
//     proactively when a customer removes an endpoint from their account"
//     (Alexa.Discovery,
//     developer.amazon.com/en-US/docs/alexa/device-apis/alexa-discovery.html,
//     read 31 Dec 2026).
//   - Google, when Google is active for the account: Home Graph
//     agentUsers.delete for the account's agent user id (the account id,
//     as SYNC sends it). Google: "Unlinks the given third-party user from
//     your smart home Action. All data related to this user will be
//     deleted." DELETE https://homegraph.googleapis.com/v1/{agentUserId=agentUsers/**},
//     empty body, scope https://www.googleapis.com/auth/homegraph
//     (developers.home.google.com/reference/home-graph/rest/v1/agentUsers/delete,
//     read 31 Dec 2026).
// Best effort, inside one wait of WAIT_MS, then the deletion carries on
// whatever the outcome:
//   1. what notify.js has queued for the account's Alexa and Google is
//      dropped and nothing more is queued (notify.js forgetAccountAsync),
//      so nothing reaches Alexa after the DeleteReport; a send already
//      under way is waited for while the wait still leaves CALL_MIN_MS,
//      and if it is still going then, neither call is made;
//   2. the two calls, at once. Each try has CALL_MS, and every request it
//      makes ends by then (platform-http.js withDeadline), token refreshes
//      included. A try that fails is made once more if CALL_MIN_MS is still
//      left before the wait ends. Nothing either call starts is still
//      talking to Amazon or Google when the wait ends.
// The outcome is logged as counts, with no username.
///////////////////////////////////////////////////////////////////////////
const logger = require('../loaders/logger');
const { userRef, http, withDeadline } = require('./platform-http');

const TRIES = 2;
const WAIT_MS = 8000;
const CALL_MS = 3000;
const CALL_MIN_MS = 1500;
const RETRY_MS = 250;
// Kept free at the end of the wait, for the log line and the return
const MARGIN_MS = 100;
// The most the Google retry note may take, after the calls and inside the wait
const NOTE_MS = 300;

function createPlatformUnlink(options = {}) {
  const settings = Object.assign(
    {
      Account: () => require('../models/account'),
      Devices: () => require('../models/devices'),
      sendAlexaAsync: (account, deleted) =>
        require('./alexa-discovery').sendDiscoveryReportsAsync(account, {
          deleted,
        }),
      deleteGoogleAsync: (account) =>
        require('./homegraph').deleteAgentUserAsync(account),
      googleConfigured: () => require('./homegraph').isConfigured(),
      // A Home Graph delete not done in the wait is noted on the deleted
      // account's id record (models/deleted-account.js) and tried again
      // hourly (retryGoogleAsync) while that record is kept, 60 days
      DeletedAccount: () => require('../models/deleted-account'),
      forgetQueuedAsync: (account, ms) =>
        require('./notify').forgetAccountAsync(account, ms),
      sleep: (ms) => http.sleep(ms),
      now: () => Date.now(),
      tries: TRIES,
      waitMs: WAIT_MS,
      callMs: CALL_MS,
      callMinMs: CALL_MIN_MS,
    },
    options
  );
  const stats = {
    alexaSent: 0,
    alexaFailed: 0,
    googleSent: 0,
    googleFailed: 0,
    timedOut: 0,
    // Home Graph deletes noted to be tried again
    googlePending: 0,
    // A send queued before the deletion was still under way when the
    // calls had to start
    sendsInFlight: 0,
  };

  // fn tried with CALL_MS for each try, once more if time is left before
  // end (a time in ms). live(): false once the wait is over, when no try
  // is started any more
  async function tryAsync(fn, end, live = () => true) {
    let last = 'failed';
    for (let i = 1; i <= settings.tries; i += 1) {
      if (!live() || settings.now() >= end)
        return { outcome: 'waiting', tries: i - 1 };
      const deadline = Math.min(settings.now() + settings.callMs, end);
      try {
        const result = await withDeadline(deadline, fn);
        if (result && result.ok) return { outcome: 'sent', tries: i };
        last = (result && result.outcome) || 'failed';
        // Not linked any more: nothing to delete there
        if (last === 'not-linked' || last === 'not-configured')
          return { outcome: last, tries: i };
      } catch (e) {
        last = 'error';
      }
      if (i === settings.tries) break;
      if (end - settings.now() - RETRY_MS < settings.callMinMs)
        return { outcome: last, tries: i };
      await settings.sleep(RETRY_MS);
    }
    return { outcome: last, tries: settings.tries };
  }

  // removed: endpoint IDs deleted here that Alexa may not know about yet
  // (notify.js forgetAccountAsync)
  async function alexaAsync(account, services, end, removed = [], live) {
    if (!services.includes('Amazon'))
      return { outcome: 'skipped', endpoints: 0 };
    const stored = await settings
      .Devices()
      .distinct('endpointId', { username: account.username })
      .maxTimeMS(Math.max(1, end - settings.now()));
    const ids = [...new Set([...stored, ...removed])];
    if (ids.length === 0) return { outcome: 'skipped', endpoints: 0 };
    const result = await tryAsync(
      async () => {
        const sent = await settings.sendAlexaAsync(account, ids);
        return { ok: Boolean(sent && sent.ok) };
      },
      end,
      live
    );
    stats[result.outcome === 'sent' ? 'alexaSent' : 'alexaFailed'] += 1;
    return Object.assign({ endpoints: ids.length }, result);
  }

  async function googleAsync(account, services, end, live) {
    if (!services.includes('Google') || !settings.googleConfigured())
      return { outcome: 'skipped' };
    const result = await tryAsync(
      () => settings.deleteGoogleAsync(account),
      end,
      live
    );
    stats[
      result.outcome === 'sent' || result.outcome === 'not-linked'
        ? 'googleSent'
        : 'googleFailed'
    ] += 1;
    return result;
  }

  // Home Graph outcomes that leave the delete to be tried again
  const UNSETTLED = ['error', 'failed', 'retry', 'waiting'];
  // What the deleted account's id record starts with (account-deletion.js
  // writes it before tellAsync): the Home Graph delete is pending until
  // tellAsync knows it is done, so a stop or a failed write in between
  // still leaves it to the hourly retry
  function startingMark() {
    return settings.googleConfigured() ? { google: 'pending' } : {};
  }

  // The note is bounded by NOTE_MS, kept out of the wait (see tellAsync).
  // pending false: the delete is done, or there was nothing to delete
  async function notePendingAsync(account, pending = true) {
    if (!settings.googleConfigured() || !account) return;
    let timer;
    try {
      const write = settings
        .DeletedAccount()
        .updateOne(
          { _id: account._id },
          pending
            ? { $set: { google: 'pending' } }
            : { $unset: { google: '', googleTriedAt: '' } }
        )
        .maxTimeMS(NOTE_MS);
      const late = new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), NOTE_MS);
        if (timer.unref) timer.unref();
      });
      await Promise.race([write, late]);
      if (pending) stats.googlePending += 1;
    } catch (e) {
      // Not cleared: the hourly retry is answered as not linked and clears it
      if (!pending) return;
      logger.log('warn', '[Account deletion] Google retry not noted', {
        error: (e && (e.code || e.name)) || 'error',
      });
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Tries again the Home Graph deletes noted as pending, at most limit of
   * them, one at a time, each with CALL_MS. A delete done, or answered as
   * not linked, is no longer pending. A record whose account is still
   * there (its deletion has not finished) is skipped. Resolves { tried,
   * done } and skipped when there were any.
   */
  async function retryGoogleAsync({ limit = 50 } = {}) {
    const counts = { tried: 0, done: 0 };
    if (!settings.googleConfigured()) return counts;
    // The least recently tried first, so every record gets its turn. An
    // account that is still there is still being deleted: its own wait
    // tells Google, and the hourly retry never runs inside that wait. Those
    // are passed over, and the next records read in their place, so they
    // cannot hold the others back (at most 10 batches a run)
    const rows = [];
    const passed = [];
    for (let batch = 0; batch < 10 && rows.length < limit; batch += 1) {
      const found = await settings
        .DeletedAccount()
        .find({ google: 'pending', _id: { $nin: passed.concat(rows.map((r) => r._id)) } }, { _id: 1 })
        .sort({ googleTriedAt: 1, _id: 1 })
        .limit(limit - rows.length)
        .maxTimeMS(10000)
        .lean();
      if (!found.length) break;
      const present = new Set(
        (
          await settings
            .Account()
            .find({ _id: { $in: found.map((r) => r._id) } }, { _id: 1 })
            .maxTimeMS(10000)
            .lean()
        ).map((a) => String(a._id))
      );
      for (const row of found) {
        if (present.has(String(row._id))) passed.push(row._id);
        else rows.push(row);
      }
    }
    // Passed over records go to the back of the queue, so the same ones
    // are not read first again on the next run
    if (passed.length) {
      counts.skipped = passed.length;
      await settings
        .DeletedAccount()
        .updateMany({ _id: { $in: passed } }, { $set: { googleTriedAt: new Date(settings.now()) } })
        .catch(() => {});
    }
    for (const row of rows) {
      counts.tried += 1;
      let result;
      try {
        result = await withDeadline(settings.now() + settings.callMs, () =>
          settings.deleteGoogleAsync({ _id: row._id })
        );
      } catch (e) {
        result = { ok: false, outcome: 'error' };
      }
      if (
        (result && result.ok) ||
        (result && result.outcome === 'not-linked')
      ) {
        await settings
          .DeletedAccount()
          .updateOne(
            { _id: row._id },
            { $unset: { google: '', googleTriedAt: '' } }
          )
          .catch(() => {});
        counts.done += 1;
      } else
        await settings
          .DeletedAccount()
          .updateOne(
            { _id: row._id },
            { $set: { googleTriedAt: new Date(settings.now()) } }
          )
          .catch(() => {});
    }
    if (counts.tried)
      logger.log(
        'info',
        '[Account deletion] Google deletes tried again',
        counts
      );
    return counts;
  }

  let retryTimer = null;
  /** Tries pending Home Graph deletes again every hour. */
  function start(everyMs = 60 * 60 * 1000) {
    if (retryTimer) return;
    retryTimer = setInterval(() => {
      retryGoogleAsync().catch(() => {});
    }, everyMs);
    if (retryTimer.unref) retryTimer.unref();
  }
  function stop() {
    if (retryTimer) clearInterval(retryTimer);
    retryTimer = null;
  }

  /**
   * Tells Alexa and Google, waiting at most waitMs. Resolves { alexa,
   * google }; never rejects.
   */
  async function tellAsync(account) {
    const started = settings.now();
    // NOTE_MS is kept for the Google retry note after the calls
    const end = started + settings.waitMs - MARGIN_MS - NOTE_MS;
    // The account as read inside the wait, for the log lines
    let full = null;
    // False once the wait is over: work still going then starts nothing
    // more with Alexa or Google
    let open = true;
    const live = () => open;
    // Nothing queued for Alexa or Google goes after the DeleteReport:
    // fenced first, before the account is read, so a read that fails or is
    // late still leaves the account fenced (notify.js forgetAccountAsync)
    // A send already under way is waited for, as long as the wait still
    // leaves time for one try, so the DeleteReport is the last thing Alexa
    // hears for the account
    const settleMs = Math.max(0, end - started - settings.callMinMs);
    let forgetting;
    try {
      // A failure does not show that no send is under way: treated as
      // one, so neither call is made
      forgetting = Promise.resolve(
        settings.forgetQueuedAsync(account, settleMs)
      ).catch(() => ({ idle: false, deleted: [] }));
    } catch (e) {
      forgetting = Promise.resolve({ idle: false, deleted: [] });
    }
    try {
      let timer;
      const late = new Promise((resolve) => {
        timer = setTimeout(
          () => resolve(null),
          Math.max(0, end - settings.now())
        );
        if (timer.unref) timer.unref();
      });
      const work = (async () => {
        full = await settings
          .Account()
          .findById(account._id)
          .select('_id username activeServices')
          .maxTimeMS(Math.max(1, end - settings.now()))
          .lean();
        if (!full || typeof full.username !== 'string') return 'none';
        const services = full.activeServices || [];
        // Devices deleted here that Alexa was not told about yet go in the
        // DeleteReport
        const forgotten = await forgetting;
        const removed = (forgotten && forgotten.deleted) || [];
        if (!live()) return null;
        // A send still under way: neither call is made, so nothing reaches
        // Alexa after the DeleteReport; Google is left to the hourly retry
        if (!forgotten || !forgotten.idle) {
          stats.sendsInFlight += 1;
          return [{ outcome: 'waiting', endpoints: 0 }, { outcome: 'waiting' }];
        }
        return Promise.all([
          alexaAsync(full, services, end, removed, live).catch(() => ({
            outcome: 'error',
          })),
          googleAsync(full, services, end, live).catch(() => ({
            outcome: 'error',
          })),
        ]);
      })();
      // The wait is over however work ends
      work.catch(() => {});
      const done = await Promise.race([work, late]).finally(() => {
        open = false;
        clearTimeout(timer);
      });
      if (done === 'none') return { alexa: 'skipped', google: 'skipped' };
      if (!done) {
        stats.timedOut += 1;
        logger.log(
          'warn',
          '[Account deletion] Alexa and Google not told in time',
          {
            user: userRef(full || account),
          }
        );
        // Not known to be done: noted, also when the account was not read
        // in time (a retry of an account Google never had is answered as
        // not linked and clears it)
        if (!full || (full.activeServices || []).includes('Google'))
          await notePendingAsync(full || account);
        return { alexa: 'waiting', google: 'waiting' };
      }
      const [alexa, google] = done;
      await notePendingAsync(full, UNSETTLED.includes(google.outcome));
      logger.log('info', '[Account deletion] Alexa and Google told', {
        user: userRef(full),
        alexa: alexa.outcome,
        alexaEndpoints: alexa.endpoints || 0,
        google: google.outcome,
      });
      return { alexa: alexa.outcome, google: google.outcome };
    } catch (e) {
      logger.log('warn', '[Account deletion] Could not tell Alexa and Google', {
        error: (e && (e.code || e.name)) || 'error',
      });
      await notePendingAsync(full || account);
      return { alexa: 'error', google: 'error' };
    }
  }

  return {
    tellAsync,
    retryGoogleAsync,
    startingMark,
    start,
    stop,
    stats,
    settings,
  };
}

module.exports = Object.assign(createPlatformUnlink(), {
  createPlatformUnlink,
  TRIES,
  WAIT_MS,
  CALL_MS,
});
