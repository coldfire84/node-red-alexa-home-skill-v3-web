'use strict';
///////////////////////////////////////////////////////////////////////////
// The superuser's resend of device lists (Manage, Sync devices to Alexa and
// Google):
// each recently active account's full device list to Alexa
// (AddOrUpdateReport) and Google (Request Sync), run inside the web app.
//
// - Same path as the app's own sends: Alexa events go through
//   alexa-gateway.js as for a device change (sendDiscoveryReportsAsync), so
//   token refreshes, relinks and revocations for an account are taken in
//   turn in the account's queue, with the app's state and change reports.
//   An account that has unlinked or disabled the skill is handled as the
//   app handles it anywhere else (a refused refresh or SKILL_DISABLED
//   removes the link) and counted as unlinked; so is SKILL_NEVER_ENABLED
//   from every region (the skill was never allowed to send events), which
//   the app leaves linked. A 401 after a new token is a failure, sent again
//   by Retry failed. Google: Request Sync (homegraph.js); a 404 marks Google
//   inactive for the account, as anywhere else.
// - Which accounts and what is counted: as scripts/archive/resend-device-
//   lists.js (services/resend-device-lists.js): accounts active in the
//   last 7 days, at 5 accounts a second. Or every Google-linked account,
//   with no activity window, sent to Google only: run once after a release
//   that adds devices or traits for Google.
// - Dry run first: previewAsync counts what would be sent and keeps the
//   accounts (in memory, 15 minutes); startAsync needs that preview and its
//   count of accounts to send. The run is the accounts and platforms the
//   dry run counted, no others: one that has since unlinked is skipped,
//   one that has since linked waits for the next dry run.
// - One run at a time: the run is one database document (models/resend-
//   run.js) and a start only takes it when it is not running, in one
//   write, so a second start (another tab, a double click) is refused.
// - Restart: a run left running by a stopped app is marked interrupted
//   when the app starts again (its owner is not one this process is
//   sending). It can be
//   resumed from its last save (every 25 accounts, so up to 25 accounts are
//   sent again; sending a list twice is harmless), or replaced by a new dry
//   run and start. A graceful stop saves the run and marks it interrupted.
//   A run this process owns whose loop has ended (an error it could not
//   save) is marked interrupted too.
// - Failures (no answer, 429, 5xx, anything else that is not an unlink)
//   are kept, with the platform that failed, and can be sent again with
//   Retry failed (a new dry run over them) once the run has finished, so a
//   retry never replaces a run with accounts still to visit. After
//   maxFailed the run stops so an outage does not use up the list; it can
//   be resumed.
// - Counts only: the page and the logs never hold user names, ids or
//   tokens.
///////////////////////////////////////////////////////////////////////////
const crypto = require('crypto');
const logger = require('../loaders/logger');
const ResendRun = require('../models/resend-run');
const gateway = require('./alexa-gateway');
const alexaDiscovery = require('./alexa-discovery');
const homegraph = require('./homegraph');
const { http } = require('./platform-http');
// Through the module, so tests can name the accounts
const lists = require('./resend-device-lists');
// PREVIEW_MODE=1: the page shows the run; only the live app sends or
// changes it (services/preview.js)
const previewMode = require('./preview');
const PREVIEW_REFUSAL =
  'Only the live site sends device lists. This is not available in the preview.';

const RUN = 'device-lists';
// What a test run selects: recently active accounts, every Google-linked
// account (Google only), or the last run's failures
const KINDS = Object.freeze({
  all: 'all',
  googleLinked: 'google-linked',
  retry: 'retry',
});
const DAY_MS = 24 * 60 * 60 * 1000;
const ALEXA = 1;
const GOOGLE = 2;
// This process; a run's owner is this and an id for its start or resume
const INSTANCE = crypto.randomBytes(8).toString('hex');

const options = {
  rate: 5, // accounts a second
  days: 7, // activity window
  previewTtlMs: 15 * 60 * 1000,
  checkpointEvery: 25,
  maxFailed: 500,
  maxAccounts: 100000,
};

let preview; // { id, kind, ids, platforms, since, figures, expires }
let loop; // the running loop's promise, in this process
let stopping = false;
// The owners (one per start or resume) of the runs this process is
// sending; an owner is added before the run is written, so a status read
// never takes a run being started here for one left behind
const live = new Set();
let progress; // the running loop's counts, failed and next, in this process

class ResendError extends Error {}

const newCounts = () => ({
  visited: 0,
  alexaSent: 0,
  googleSent: 0,
  alexaUnlinked: 0,
  googleUnlinked: 0,
  failed: 0,
  skipped: 0,
});

const ready = () => ({
  alexa: lists.alexaConfigured(),
  google: homegraph.isConfigured(),
});

/**
 * A run left running by another process, or by this one with no loop
 * sending it, is interrupted. Only that run: the write names its owner, so
 * a run started or resumed meanwhile (a new owner) is left alone.
 */
async function settleStaleAsync() {
  // Preview mode: the live app's run is not this process's, but is not stale
  if (previewMode.enabled()) return;
  const run = await ResendRun.findOne(
    { _id: RUN, state: 'running' },
    { owner: 1 }
  ).lean();
  if (!run || live.has(run.owner)) return;
  await ResendRun.updateOne(
    { _id: RUN, state: 'running', owner: run.owner },
    { $set: { state: 'interrupted', updatedAt: new Date(http.now()) } }
  );
}

/** A new owner for a start or resume: this process and the acquisition. */
const newOwner = () => INSTANCE + ':' + crypto.randomBytes(8).toString('hex');

/** The run as the page shows it: counts and state only. */
async function statusAsync() {
  await settleStaleAsync();
  const run = await ResendRun.findById(RUN, { ids: 0, platforms: 0 }).lean();
  // A run this process is sending: its progress since the last checkpoint
  if (
    run &&
    run.state === 'running' &&
    progress &&
    progress.owner === run.owner &&
    live.has(run.owner)
  ) {
    run.counts = progress.counts;
    run.failed = progress.failed;
    run.next = progress.next;
  }
  const shown = preview && preview.expires > http.now() ? preview : undefined;
  return {
    ready: ready(),
    preview: shown && {
      id: shown.id,
      kind: shown.kind,
      since: shown.since,
      figures: shown.figures,
    },
    run: run && {
      state: run.state,
      kind: run.kind,
      startedAt: run.startedAt,
      updatedAt: run.updatedAt,
      finishedAt: run.finishedAt,
      since: run.since,
      total: run.total,
      next: run.next,
      counts: Object.assign(newCounts(), run.counts),
      failedAccounts: (run.failed || []).length,
      reason: run.reason,
    },
  };
}

/**
 * Dry run: what a run would send now. kind 'all': accounts active in the
 * last options.days; 'google-linked': every account linked to Google,
 * Google only; 'retry': the last run's failed accounts (the platforms that
 * failed). Keeps the accounts for startAsync and resolves
 * the figures (counts only).
 */
// The accounts of a dry run, and the platforms each gets: { ids, platforms }
async function selectionAsync(kind, since) {
  if (kind === KINDS.all) {
    const ids = [...(await lists.activeAccountIdsAsync(since))].sort();
    if (ids.length > options.maxAccounts)
      throw new ResendError('There are too many active accounts.');
    return { ids, platforms: ids.map(() => ALEXA | GOOGLE) };
  }
  if (kind === KINDS.googleLinked) {
    const ids = await lists.googleLinkedAccountIdsAsync(options.maxAccounts);
    if (ids.length > options.maxAccounts)
      throw new ResendError('There are too many Google-linked accounts.');
    return { ids, platforms: ids.map(() => GOOGLE) };
  }
  await settleStaleAsync();
  const run = await ResendRun.findById(RUN, { failed: 1, state: 1 }).lean();
  if (run && run.state !== 'finished' && (run.failed || []).length)
    throw new ResendError(
      'Resume the run before you retry its failed accounts.'
    );
  if (!run || !(run.failed || []).length)
    throw new ResendError('There are no failed accounts to retry.');
  return {
    ids: run.failed.map((f) => f.id),
    platforms: run.failed.map(
      (f) => (f.alexa ? ALEXA : 0) | (f.google ? GOOGLE : 0)
    ),
  };
}

async function previewAsync(kind) {
  if (previewMode.enabled()) throw new ResendError(PREVIEW_REFUSAL);
  if (!Object.values(KINDS).includes(kind))
    throw new ResendError('The test run type is not known.');
  const since = new Date(http.now() - options.days * DAY_MS);
  const { ids, platforms } = await selectionAsync(kind, since);
  const can = ready();
  const figures = {
    accounts: ids.length,
    toSend: 0,
    alexa: 0,
    google: 0,
    devices: 0,
    endpoints: 0,
    leftOut: 0,
    nothingToSend: 0,
    alexaReady: can.alexa,
    googleReady: can.google,
  };
  // The run: the accounts and platforms counted here
  const runIds = [];
  const runPlatforms = [];
  for (let i = 0; i < ids.length; i++) {
    const plan = await lists.planAccountAsync(ids[i], can);
    const alexa = plan && plan.alexa && platforms[i] & ALEXA;
    const google = plan && plan.google && platforms[i] & GOOGLE;
    if (!alexa && !google) {
      figures.nothingToSend += 1;
      continue;
    }
    runIds.push(ids[i]);
    runPlatforms.push((alexa ? ALEXA : 0) | (google ? GOOGLE : 0));
    figures.toSend += 1;
    if (alexa) {
      figures.alexa += 1;
      figures.devices += plan.devices.length;
      figures.endpoints += plan.endpoints;
      figures.leftOut += plan.devices.length - plan.endpoints;
    }
    if (google) figures.google += 1;
  }
  figures.seconds = Math.ceil(figures.toSend / options.rate);
  preview = {
    // Not shaped like an account id
    id: crypto.randomBytes(16).toString('base64url'),
    kind,
    ids: runIds,
    platforms: runPlatforms,
    since,
    figures,
    expires: http.now() + options.previewTtlMs,
  };
  return { id: preview.id, kind, since, figures };
}

/**
 * Start the previewed run. previewId and toSend must match the dry run
 * shown (its count of accounts to send). Rejects with a ResendError when
 * they do not, when the preview expired, or when a run is running.
 */
async function startAsync({ previewId, toSend }) {
  if (previewMode.enabled()) throw new ResendError(PREVIEW_REFUSAL);
  const p = preview;
  if (!p || p.expires <= http.now() || p.id !== previewId)
    throw new ResendError('The test run has expired. Count again.');
  if (Number(toSend) !== p.figures.toSend)
    throw new ResendError('The number to send does not match the test run.');
  await settleStaleAsync();
  const now = new Date(http.now());
  const owner = newOwner();
  const run = {
    state: 'running',
    kind: p.kind,
    owner,
    startedAt: now,
    updatedAt: now,
    since: p.since,
    ids: p.ids,
    platforms: p.platforms,
    total: p.ids.length,
    next: 0,
    counts: newCounts(),
    failed: [],
  };
  live.add(owner);
  try {
    // Takes the run only when it is not running; when it is, the upsert
    // inserts a second document with the same id, which is refused
    await ResendRun.updateOne(
      { _id: RUN, state: { $ne: 'running' } },
      { $set: run, $unset: { finishedAt: 1, reason: 1 } },
      { upsert: true }
    );
  } catch (e) {
    live.delete(owner);
    if (e && e.code === 11000)
      throw new ResendError('A run is already in progress.');
    throw e;
  }
  preview = undefined;
  begin(owner);
  logger.log('info', '[Admin Resend] Run started', {
    kind: run.kind,
    accounts: run.total,
    toSend: p.figures.toSend,
  });
  return statusAsync();
}

/** Resume an interrupted or stopped run from the account it was sending. */
async function resumeAsync() {
  if (previewMode.enabled()) throw new ResendError(PREVIEW_REFUSAL);
  await settleStaleAsync();
  const owner = newOwner();
  live.add(owner);
  let done;
  try {
    done = await ResendRun.updateOne(
      { _id: RUN, state: { $in: ['interrupted', 'stopped'] } },
      {
        $set: { state: 'running', owner, updatedAt: new Date(http.now()) },
        $unset: { reason: 1 },
      }
    );
  } catch (e) {
    live.delete(owner);
    throw e;
  }
  if (done.modifiedCount !== 1) {
    live.delete(owner);
    throw new ResendError('There is no interrupted run to resume.');
  }
  begin(owner);
  logger.log('info', '[Admin Resend] Run resumed');
  return statusAsync();
}

function begin(owner) {
  stopping = false;
  loop = runAndClearAsync(owner).catch((e) => {
    logger.log('error', '[Admin Resend] Run stopped by an error', {
      error: gateway.errorCategory(e),
    });
    return ResendRun.updateOne(
      { _id: RUN, owner, state: 'running' },
      {
        $set: {
          state: 'interrupted',
          reason: 'error',
          updatedAt: new Date(http.now()),
        },
      }
    ).catch(() => undefined);
  });
}

/** What a refused Alexa send means: 'unlinked' or 'failed'. */
async function alexaEndingAsync(id, last) {
  if (!last) return 'failed';
  const { outcome } = last;
  if (outcome === 'unlinked' || outcome === 'never-enabled') return 'unlinked';
  // No usable token: unlinked when the app removed the link (Login with
  // Amazon refused the refresh token), failed when the link is kept (the
  // refresh got no answer, or another error)
  if (outcome === 'no-access')
    return (await gateway.hasGrantAsync(id)) ? 'failed' : 'unlinked';
  return 'failed';
}

async function sendOneAsync(id, want, counts) {
  const plan = await lists.planAccountAsync(id, ready());
  const alexa = plan && plan.alexa && want & ALEXA;
  const google = plan && plan.google && want & GOOGLE;
  counts.visited += 1;
  if (!alexa && !google) {
    counts.skipped += 1;
    return undefined;
  }
  const failed = { id, alexa: false, google: false };
  if (alexa) {
    const sent = await alexaDiscovery.sendDiscoveryReportsAsync(plan.account, {
      devices: plan.alexaDevices,
    });
    if (sent.ok) counts.alexaSent += 1;
    else {
      const last = sent.results[sent.results.length - 1];
      if ((await alexaEndingAsync(plan.account._id, last)) === 'unlinked')
        counts.alexaUnlinked += 1;
      else failed.alexa = true;
    }
  }
  if (google) {
    const sent = await homegraph.requestSyncAsync(plan.account);
    if (sent.ok) counts.googleSent += 1;
    else if (sent.outcome === 'unlinked') counts.googleUnlinked += 1;
    else failed.google = true;
  }
  if (failed.alexa || failed.google) {
    counts.failed += 1;
    return failed;
  }
  return undefined;
}

async function runAsync(owner) {
  const run = await ResendRun.findOne({
    _id: RUN,
    owner,
    state: 'running',
  }).lean();
  if (!run) return;
  const counts = Object.assign(newCounts(), run.counts);
  const failed = run.failed || [];
  // The failure limit counts this start's failures (a resumed run that
  // stopped for it gets the same budget again)
  const failedBefore = failed.length;
  let next = run.next || 0;
  let since = 0;
  // The status page reads this between checkpoints
  progress = {
    owner,
    counts,
    failed,
    get next() {
      return next;
    },
  };
  const interval = 1000 / options.rate;
  // Saves progress; false when the run is no longer this process's
  const checkpoint = async (set = {}) => {
    const saved = await ResendRun.updateOne(
      { _id: RUN, owner, state: 'running' },
      {
        $set: Object.assign(
          { next, counts, failed, updatedAt: new Date(http.now()) },
          set
        ),
      }
    );
    return saved.matchedCount === 1;
  };
  while (next < run.ids.length) {
    if (stopping) {
      await checkpoint({ state: 'interrupted', reason: 'the app stopped' });
      return;
    }
    if (failed.length - failedBefore >= options.maxFailed) {
      await checkpoint({ state: 'stopped', reason: 'too many failures' });
      logger.log('warn', '[Admin Resend] Run stopped: too many failures', {
        counts,
      });
      return;
    }
    const started = http.now();
    const result = await sendOneAsync(
      run.ids[next],
      run.platforms[next] ?? ALEXA | GOOGLE,
      counts
    );
    if (result) failed.push(result);
    next += 1;
    if (++since >= options.checkpointEvery) {
      since = 0;
      if (!(await checkpoint())) return;
    }
    const wait = interval - (http.now() - started);
    if (wait > 0) await http.sleep(wait);
  }
  await checkpoint({ state: 'finished', finishedAt: new Date(http.now()) });
  logger.log('info', '[Admin Resend] Run finished', { counts });
}

/** runAsync with its live progress cleared when it ends. */
async function runAndClearAsync(owner) {
  try {
    await runAsync(owner);
  } finally {
    if (progress && progress.owner === owner) progress = undefined;
    live.delete(owner);
  }
}

/** On shutdown: stop after the account being sent and checkpoint. */
async function stopAsync() {
  stopping = true;
  if (loop) await loop;
}

/** For tests: wait for the running loop, if any. */
const whenDone = () => loop || Promise.resolve();

/** For tests: forget the preview and act as a new process. */
function resetForTests() {
  preview = undefined;
  live.clear();
  progress = undefined;
  loop = undefined;
  stopping = false;
}

module.exports = {
  options,
  KINDS,
  ResendError,
  statusAsync,
  previewAsync,
  startAsync,
  resumeAsync,
  stopAsync,
  whenDone,
  resetForTests,
  INSTANCE,
};
