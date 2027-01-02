'use strict';
const config = require('../config/settings');
///////////////////////////////////////////////////////////////////////////
// Scheduled tasks: a small runner inside the app (docs/decisions/
// 0002-scheduled-tasks.md, docs/design/0.58-scheduled-tasks.md).
//
// - Each registered task is one document (models/scheduled-task.js): off
//   until an admin switches it on, then run daily at an hour, UTC.
// - A run starts only by taking the task's lease: one findOneAndUpdate
//   that matches when the task is due (or a Run now or Dry run is waiting)
//   and no live lease is held. Of two processes only one gets it. The
//   holder renews the lease every minute (the heartbeat). Every write a
//   run makes (heartbeat, send state, run record, last run, next run)
//   matches its run id, so a process that lost its lease changes nothing.
//   Before each side effect (an email, a deletion) the run checks its own
//   deadline: it stops when its lease could have expired, even if a
//   heartbeat write hangs.
// - A lease that expired (a process that stopped or stalled) is cleared,
//   in the same update that records the run as interrupted and applies
//   the retry rule once; only the process whose update matched writes its
//   record.
// - A run's end sets the next run time from the task's settings as they
//   are then: the update matches the settings version it was worked out
//   from, and is worked out again if an admin changed them meanwhile.
// - Each run leaves one record (models/task-run.js) with its outcome and
//   counts (finite numbers only); the newest 100 per task are kept.
// - A real run that fails is retried after an hour, at most twice, then
//   waits for its run time; it raises a task.failed notification
//   (services/notifications.js), and a run that succeeds resolves it.
// - The timer is unref'd; it checks two minutes after start, then every
//   hour or at the earliest due run if sooner. Tasks run one after
//   another, never side by side in a process.
// - Shutdown aborts the run, which stops before its next side effect, and
//   waits up to 3 seconds for it to be recorded as interrupted and the
//   lease released (the task stays due). A run that cannot stop in time
//   keeps its lease, which expires.
// - Preview mode: nothing starts and nothing is written.
// Tasks must stop between items when ctx.signal is aborted, call
// ctx.live() just before each side effect (and stop when it is false),
// never hold the event loop, and be safe if a second run overlaps briefly.
// A task can refuse real runs for now (applyBlocked: the reason, or null);
// dry runs still work.
// A task with confirmCounts (Delete unused accounts) takes Run now from
// the Admin page only with the counts the admin confirmed (expect). The
// run first works them out again under its lease (task.preflight, which
// changes nothing); when they differ it stops before any change, as
// refused with the reason 'counts changed', and records the new counts
// for a fresh confirmation. Scheduled runs and runs from the script have
// no expected counts.
// A task renamed keeps its former names (formerNames): its document and
// run history are moved to the new name once (ensureAsync). Audit entries
// keep the name they were written with.
// A read-only task (readOnly: true, such as the counts in tasks/counts.js)
// writes no user data: it has no dry run, and Run now works while it is
// switched off (the switch is for the daily run). onByDefault: true
// creates its document switched on.
///////////////////////////////////////////////////////////////////////////
const crypto = require('crypto');
const logger = require('../loaders/logger');
const preview = require('./preview');

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const DEFAULTS = {
  leaseMs: 10 * MINUTE_MS,
  heartbeatMs: MINUTE_MS,
  // A run stops when its lease could not be renewed for leaseMs minus this
  marginMs: 2 * MINUTE_MS,
  firstCheckMs: 2 * MINUTE_MS,
  checkMs: HOUR_MS,
  stopWaitMs: 3000,
  retryMs: HOUR_MS,
  maxRetries: 2,
  keepRuns: 100,
  // An alert (notifications.notify or resolve) is not waited for by the
  // run; it is given up after this long
  alertMs: 30 * 1000,
  // Run now of a read-only task (Refresh analytics): at most one request
  // a minute in this process (the app runs as one web process)
  manualCooldownMs: MINUTE_MS,
};
const NAME = /^[a-z0-9-]{1,40}$/;
// The reasons a run record or an alert may give: the runner's own, and
// those tasks declare (task.reasons) for their TaskErrors
const REASONS = new Set([
  'lease expired',
  'lease lost',
  'lease would expire',
  'app stopped',
  'bad limit',
  'preview mode',
  'no mail settings',
  'notice not live',
  'some items failed',
  'unexpected error',
  'counts changed',
]);
const COUNTS_CHANGED = 'counts changed';
// Each reason in words, for the Admin pages and the alerts. The stored
// reason stays the short code above.
const REASON_TEXT = {
  'lease expired': 'The app process running it stopped responding',
  'lease lost': 'Another app process took over the run',
  'lease would expire': 'Stopped at its time limit',
  'app stopped': 'The app stopped',
  'bad limit': 'A sending setting is not valid',
  'preview mode': 'Runs are blocked in the preview',
  'no mail settings': 'Mail is not set up',
  'notice not live': 'The privacy notice does not state the deletion period',
  'some items failed': 'Some items failed',
  'unexpected error': 'Unexpected error',
  'counts changed': 'The counts changed before the run started. Nothing was changed. Run Find unused accounts again, then confirm the new counts',
  'mail limit': 'The mail provider limit was reached',
  'mail unavailable': 'The mail server was unavailable',
};
const reasonText = (reason) =>
  REASON_TEXT[reason] ||
  (reason ? reason.charAt(0).toUpperCase() + reason.slice(1) : '');
// Task titles by name, from the code (for the alerts)
const TITLES = new Map();
const COUNT_NAME = /^[A-Za-z][A-Za-z0-9]{0,40}$/;
const STOPPED = 'app stopped';

/** A run that failed for a fixed reason, with what it did so far. */
class TaskError extends Error {
  constructor(reason, counts) {
    super(reason);
    this.name = 'TaskError';
    this.reason = reason;
    this.counts = counts;
  }
}
/** A cap a task cannot use (limits() throws it): the run is refused. */
class LimitError extends Error {
  constructor(message) {
    super(message);
    this.name = 'LimitError';
  }
}
/** A change from the Admin page or the script that is refused: status and fixed text. */
class TaskRequestError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'TaskRequestError';
    this.status = status;
  }
}

/** The first hh:00:00.000Z strictly after after. */
function next(hourUtc, after) {
  const a = new Date(after);
  let t = Date.UTC(
    a.getUTCFullYear(),
    a.getUTCMonth(),
    a.getUTCDate(),
    hourUtc
  );
  if (t <= a.getTime()) t += DAY_MS;
  return new Date(t);
}

/** The finite numbers of a task's result, nothing else. */
function countsOf(result) {
  const counts = {};
  if (!result || typeof result !== 'object') return counts;
  for (const [name, value] of Object.entries(result)) {
    if (COUNT_NAME.test(name) && typeof value === 'number' && isFinite(value))
      counts[name] = value;
  }
  return counts;
}

/** True when any failed… count is above zero. */
const hasFailures = (counts) =>
  Object.entries(counts).some(([n, v]) => n.startsWith('failed') && v > 0);

/**
 * When the task runs next, and its failures, after a run; null to leave
 * them as they are (dry runs, runs from the script, and runs stopped by
 * the app stopping).
 */
function afterRun(
  { status, reason, mode, trigger, failures, hourUtc, finishedAt },
  { retryMs = DEFAULTS.retryMs, maxRetries = DEFAULTS.maxRetries } = {}
) {
  if (mode !== 'apply' || trigger === 'cli') return null;
  if (status === 'interrupted' && reason === STOPPED) return null;
  // Stopped before any change, for a fresh confirmation: the schedule and
  // the failures stay as they were
  if (status === 'refused' && reason === COUNTS_CHANGED) return null;
  const count = (failures && failures.count) || 0;
  const retries = (failures && failures.retries) || 0;
  if (status === 'ok')
    return {
      nextRunAt: next(hourUtc, finishedAt),
      failures: { count: 0, retries: 0 },
    };
  if (retries < maxRetries)
    return {
      nextRunAt: new Date(new Date(finishedAt).getTime() + retryMs),
      failures: { count: count + 1, retries: retries + 1 },
    };
  return {
    nextRunAt: next(hourUtc, finishedAt),
    failures: { count: count + 1, retries: 0 },
  };
}

const newId = () => crypto.randomBytes(8).toString('hex');
const mailSettings = () =>
  Boolean(config.get().MAIL_SERVER && config.get().MAIL_USER);
const isDuplicate = (e) => e && e.code === 11000;
const reasonOf = (e) =>
  e instanceof TaskError && REASONS.has(e.reason)
    ? e.reason
    : 'unexpected error';
const errorName = (e) =>
  e && typeof e.name === 'string' && /^[A-Za-z]{1,40}$/.test(e.name)
    ? e.name
    : 'Error';

/** A forecast with numbers only, in its known shape (or null). */
// The forecast's known fields: nothing else is stored or shown
const COMING_UP = ['warnings', 'reminders', 'deletions'];
const BACKLOG = [
  'accounts',
  'warningsDue',
  'daysToWarnAll',
  'lastDeletionDay',
  'busiestDayEmails',
];
const numbersOf = (source, names) => {
  const out = {};
  for (const name of names) {
    const value = source && source[name];
    if (typeof value === 'number' && isFinite(value)) out[name] = value;
  }
  return out;
};
function forecastOf(forecast) {
  if (!forecast || typeof forecast !== 'object') return null;
  const comingUp = {};
  for (const days of [7, 30, 90])
    comingUp[days] = numbersOf(
      forecast.comingUp && forecast.comingUp[days],
      COMING_UP
    );
  const backlog = numbersOf(forecast.backlog, BACKLOG);
  if (forecast.backlog && typeof forecast.backlog.finished === 'boolean')
    backlog.finished = forecast.backlog.finished;
  return { comingUp, backlog };
}

/**
 * A runner. owner: this process (a random id); clock: the time;
 * notifications: services/notifications.js; mailReady: whether the mail
 * settings are there; options: DEFAULTS to change (tests).
 */
function createRunner({
  owner = 'app:' + newId(),
  clock = () => new Date(),
  models = () => ({
    ScheduledTask: require('../models/scheduled-task'),
    TaskRun: require('../models/task-run'),
    AdminAudit: require('../models/admin-audit'),
  }),
  notifications = require('./notifications'),
  mailReady = mailSettings,
  options = {},
  log = logger,
} = {}) {
  const settings = Object.assign({}, DEFAULTS, options);
  // Read-only tasks: when Run now was last asked for (manualCooldownMs)
  const manualAt = new Map();
  const registry = new Map();
  let started = false;
  let stopping = false;
  let timer = null;
  let checking = null;
  let again = false;
  // The run in progress in this process, and the promise of its whole
  // execution (run, record, release)
  let current = null;
  let active = null;

  function register(task) {
    if (!NAME.test(String(task.name))) throw new Error('bad task name');
    if (registry.has(task.name)) throw new Error('task already registered');
    if (
      !Number.isInteger(task.hourUtc) ||
      task.hourUtc < 0 ||
      task.hourUtc > 23
    )
      throw new Error('bad task hour');
    if (typeof task.run !== 'function') throw new Error('a task needs run()');
    for (const reason of task.reasons || []) REASONS.add(reason);
    TITLES.set(task.name, task.title);
    registry.set(
      task.name,
      Object.assign({ needs: [], leaseMs: settings.leaseMs }, task)
    );
  }
  /** For tests. */
  const unregister = (name) => registry.delete(name);
  const get = (name) => registry.get(name);
  const list = () => [...registry.values()];

  /**
   * Moves a renamed task's document and run history to its new name, once:
   * only while the new name has no document. A lease or a waiting request
   * of the old document is dropped (the run under the old name ended with
   * the old release).
   */
  async function renameAsync(task) {
    const { ScheduledTask, TaskRun } = models();
    for (const old of task.formerNames || []) {
      const before = await ScheduledTask.findById(old).lean();
      if (!before) continue;
      if (!(await ScheduledTask.exists({ _id: task.name }))) {
        const moved = Object.assign({}, before, {
          _id: task.name,
          lease: null,
          request: null,
          unrecorded: null,
        });
        try {
          await ScheduledTask.create(moved);
        } catch (e) {
          if (!isDuplicate(e)) throw e;
        }
      }
      await TaskRun.updateMany({ task: old }, { $set: { task: task.name } });
      await ScheduledTask.deleteOne({ _id: old });
      log.log('info', '[Tasks] Renamed ' + old + ' to ' + task.name);
    }
  }

  /** Creates the task's document if missing; never resets it. */
  async function ensureAsync(task) {
    if (preview.enabled()) return;
    const { ScheduledTask } = models();
    if (task.formerNames && task.formerNames.length) await renameAsync(task);
    const on = task.onByDefault === true;
    try {
      await ScheduledTask.updateOne(
        { _id: task.name },
        {
          $setOnInsert: {
            enabled: on,
            hourUtc: task.hourUtc,
            nextRunAt: on ? next(task.hourUtc, clock()) : null,
            version: 0,
            request: null,
            lease: null,
            lastRun: null,
            failures: { count: 0, retries: 0 },
          },
        },
        { upsert: true }
      );
    } catch (e) {
      if (!isDuplicate(e)) throw e;
    }
  }

  async function insertRunAsync(record) {
    const { TaskRun } = models();
    try {
      await TaskRun.create(record);
    } catch (e) {
      // Already recorded (by a take-over, or by an earlier copy)
      if (!isDuplicate(e)) throw e;
      return;
    }
    // Keep the newest keepRuns of this task
    const old = await TaskRun.find({ task: record.task }, { _id: 1 })
      .sort({ startedAt: -1, _id: -1 })
      .skip(settings.keepRuns)
      .limit(1000)
      .lean();
    if (old.length)
      await TaskRun.deleteMany({ _id: { $in: old.map((r) => r._id) } });
  }

  /** The run history gets record; then the task's copy is removed. */
  async function recordAsync(task, record) {
    const { ScheduledTask } = models();
    await insertRunAsync(record);
    await ScheduledTask.updateOne(
      { _id: task.name, 'unrecorded._id': record._id },
      { $set: { unrecorded: null } }
    );
  }

  /**
   * A record left in the task's document by a process that stopped.
   * Resolves true when there was one (now in the run history).
   */
  async function recordLeftAsync(task) {
    const { ScheduledTask } = models();
    const doc = await ScheduledTask.findById(task.name, {
      unrecorded: 1,
    }).lean();
    if (!doc || !doc.unrecorded || !doc.unrecorded._id) return false;
    await recordAsync(task, doc.unrecorded);
    return true;
  }

  // Alerts in flight: not waited for by the run, each with a time limit
  const alerts = new Set();
  function alertLater(task, run, failures) {
    let timer;
    const limit = new Promise((resolve, reject) => {
      timer = setTimeout(
        () => reject(new TaskError('alert timed out')),
        settings.alertMs
      );
      if (timer.unref) timer.unref();
    });
    let work;
    try {
      work = Promise.resolve(alertAsync(task, run, failures));
    } catch (e) {
      work = Promise.reject(e);
    }
    const settled = Promise.race([work, limit])
      .catch((e) =>
        log.log('warn', '[Tasks] Alert not sent', {
          task: task.name,
          error: errorName(e),
        })
      )
      .finally(() => {
        clearTimeout(timer);
        alerts.delete(settled);
      });
    alerts.add(settled);
  }

  /** Resolves once the alerts in flight have settled (or timed out). */
  const alertsSettledAsync = () => Promise.all([...alerts]);

  async function alertAsync(task, run, failures) {
    if (run.mode !== 'apply' || run.trigger === 'cli') return;
    if (run.status === 'ok')
      return notifications.resolve({ type: 'task.failed', key: task.name });
    if (run.status === 'interrupted' && run.reason === STOPPED) return;
    if (run.status === 'refused' && run.reason === COUNTS_CHANGED) return;
    return notifications.notify({
      // At the provider's sending limit an email would meet the same
      // limit: the Admin notice only
      deliver: run.reason !== 'mail limit',
      type: 'task.failed',
      key: task.name,
      facts: {
        task: task.name,
        status: run.status,
        reason: REASONS.has(run.reason) ? run.reason : 'unexpected error',
        failures: failures,
        at: run.finishedAt,
      },
    });
  }

  /**
   * Ends a run in one update that matches its run id and the settings
   * version read in doc: releases the lease, sets the last run and, from
   * the retry rule and the settings as they are in doc, the next run and
   * the failures. Resolves the change made, or null when nothing matched.
   */
  async function closeAsync(task, doc, run, { expired = false } = {}) {
    const { ScheduledTask } = models();
    const change = afterRun(
      {
        status: run.status,
        reason: run.reason,
        mode: run.mode,
        trigger: run.trigger,
        failures: doc.failures,
        hourUtc: doc.hourUtc,
        finishedAt: run.finishedAt,
      },
      settings
    );
    // The record, until it is in the run history (recordAsync)
    const set = { lease: null, unrecorded: run };
    if (run.mode === 'apply')
      set.lastRun = {
        runId: run._id,
        status: run.status,
        finishedAt: run.finishedAt,
      };
    if (change) {
      // A task switched off stays without a next run
      set.nextRunAt = doc.enabled ? change.nextRunAt : null;
      set.failures = change.failures;
    }
    const filter = {
      _id: task.name,
      'lease.runId': run._id,
      version: doc.version || 0,
    };
    // A recovery: only while that lease is still expired (not renewed)
    if (expired) filter['lease.expiresAt'] = { $lt: run.finishedAt };
    const result = await ScheduledTask.updateOne(filter, { $set: set });
    return result.matchedCount === 1 ? { change } : null;
  }

  /**
   * Records run as ended, if this process still holds its lease: the end
   * (closeAsync, again if the settings changed meanwhile), which also
   * keeps the record in the task's document (unrecorded), then the record
   * in the run history, then the alert, which is not waited for. A process
   * that stops after the end leaves the record in the document, and the
   * next check copies it (recordLeftAsync). Resolves false when the lease
   * was lost: the process that took it over records the run.
   */
  async function endAsync(task, run, { expired = false } = {}) {
    const { ScheduledTask } = models();
    for (let attempt = 0; attempt < 5; attempt++) {
      const doc = await ScheduledTask.findById(task.name).lean();
      if (!doc || !doc.lease || doc.lease.runId !== run._id) return false;
      if (expired && !(doc.lease.expiresAt < run.finishedAt)) return false;
      const closed = await closeAsync(task, doc, run, { expired });
      if (!closed) continue;
      await recordAsync(task, run);
      alertLater(
        task,
        run,
        closed.change ? closed.change.failures.count : doc.failures.count || 0
      );
      return true;
    }
    log.log('warn', '[Tasks] Could not record the end of a run', {
      task: task.name,
    });
    return false;
  }

  /** Clears a lease that expired, recording its run as interrupted. */
  async function sweepAsync(task) {
    const { ScheduledTask } = models();
    await recordLeftAsync(task);
    const doc = await ScheduledTask.findById(task.name).lean();
    const lease = doc && doc.lease;
    if (!lease || !(lease.expiresAt < clock())) return;
    const ended = await endAsync(
      task,
      {
        _id: lease.runId,
        task: task.name,
        mode: lease.mode,
        trigger: lease.trigger,
        by: lease.by,
        status: 'interrupted',
        reason: 'lease expired',
        startedAt: lease.startedAt,
        finishedAt: clock(),
        counts: countsOf(lease.counts),
      },
      { expired: true }
    );
    if (ended)
      log.log('warn', '[Tasks] Run cut off (lease expired)', {
        task: task.name,
      });
  }

  /**
   * Takes the lease when something is due: a waiting Run now, a waiting
   * Dry run (even when off), or the run time. Resolves the claim or null.
   * The lease is taken only while no run record waits in the task's
   * document, so the record is never overwritten: one that ended just
   * before is copied to the history first, then the claim is tried again.
   */
  async function claimAsync(task, options) {
    const claim = await claimOnceAsync(task, options);
    if (claim || !(await recordLeftAsync(task))) return claim;
    return claimOnceAsync(task, options);
  }

  async function claimOnceAsync(task, { cli } = {}) {
    const { ScheduledTask } = models();
    const kinds = cli
      ? [{ mode: 'apply', trigger: 'cli', when: {} }]
      : [
          {
            mode: 'apply',
            trigger: 'admin',
            // A read-only task's Run now works while it is off
            when: task.readOnly
              ? { 'request.mode': 'apply' }
              : { enabled: true, 'request.mode': 'apply' },
          },
          { mode: 'dry', trigger: 'admin', when: { 'request.mode': 'dry' } },
          {
            mode: 'apply',
            trigger: 'schedule',
            when: { enabled: true, nextRunAt: { $lte: clock() } },
          },
        ];
    for (const kind of kinds) {
      const now = clock();
      const runId = newId();
      const lease = {
        owner: cli ? 'cli:' + newId() : owner,
        runId,
        mode: kind.mode,
        trigger: kind.trigger,
        startedAt: now,
        heartbeatAt: now,
        expiresAt: new Date(now.getTime() + task.leaseMs),
        counts: {},
      };
      const set = { lease };
      if (kind.trigger === 'admin') set.request = null;
      const before = await ScheduledTask.findOneAndUpdate(
        {
          _id: task.name,
          // An expired lease is cleared and recorded first (sweepAsync)
          $and: [{ lease: null }, { unrecorded: null }, kind.when],
        },
        { $set: set }
      ).lean();
      if (!before) continue;
      let trigger = kind.trigger;
      if (
        trigger === 'schedule' &&
        before.failures &&
        before.failures.retries > 0
      ) {
        trigger = 'retry';
        await ScheduledTask.updateOne(
          { _id: task.name, 'lease.runId': runId },
          { $set: { 'lease.trigger': trigger } }
        );
      }
      return {
        runId,
        owner: lease.owner,
        mode: kind.mode,
        trigger,
        by: kind.trigger === 'admin' ? before.request.by : undefined,
        // The counts the admin confirmed (confirmCounts tasks)
        expect:
          kind.trigger === 'admin' && kind.mode === 'apply'
            ? countsOf(before.request.expect)
            : null,
        startedAt: now,
        // The run hour saved for the task (the admin's setting)
        hourUtc: before.hourUtc,
      };
    }
    return null;
  }

  async function finishAsync(task, run) {
    run.finishedAt = clock();
    const ended = await endAsync(task, run);
    log.log(
      'info',
      '[Tasks] ' + task.name + ' ' + run.mode + ' run: ' + run.status,
      { reason: run.reason, counts: run.counts, recorded: ended }
    );
    return ended;
  }

  /**
   * False, and the run stopped, when its lease could have expired by its
   * own deadline (the last renewal plus leaseMs less the margin), whether
   * or not a heartbeat is still waiting for the database.
   */
  function holds(run) {
    if (run.controller.signal.aborted) return false;
    if (
      clock().getTime() >=
      run.renewedAt + run.task.leaseMs - settings.marginMs
    ) {
      run.controller.abort('lease would expire');
      return false;
    }
    return true;
  }

  /** Renews the lease of the run in progress (every heartbeatMs; tests call it). */
  async function beatAsync() {
    const run = current;
    if (!run || !holds(run) || run.beating) return;
    const { ScheduledTask } = models();
    const now = clock();
    run.beating = true;
    try {
      const result = await ScheduledTask.updateOne(
        { _id: run.task.name, 'lease.runId': run.record._id },
        {
          $set: {
            'lease.heartbeatAt': now,
            'lease.expiresAt': new Date(now.getTime() + run.task.leaseMs),
            'lease.counts': run.progress,
          },
        }
      );
      if (result.matchedCount === 0) run.controller.abort('lease lost');
      else run.renewedAt = now.getTime();
    } catch (e) {
      holds(run);
    } finally {
      run.beating = false;
    }
  }

  /**
   * The send state of a task's emails, kept in its document (pace) and
   * shared by every run, whatever started it. Changed only by the run
   * holding the lease; a run that finds it lost stops.
   */
  function paceStoreFor(task, runId, controller) {
    const { ScheduledTask } = models();
    return {
      async readAsync() {
        const doc = await ScheduledTask.findById(task.name, { pace: 1 }).lean();
        return (doc && doc.pace) || {};
      },
      async takeAsync(expectedLastAt, nextState) {
        const result = await ScheduledTask.updateOne(
          {
            _id: task.name,
            'lease.runId': runId,
            'pace.lastAt': expectedLastAt || null,
          },
          { $set: { pace: nextState } }
        );
        if (result.matchedCount === 1) return true;
        const held = await ScheduledTask.countDocuments({
          _id: task.name,
          'lease.runId': runId,
        });
        if (!held) controller.abort('lease lost');
        return false;
      },
      // The hand-off to the mail server: the next slot counts from it
      async touchAsync(at) {
        await ScheduledTask.updateOne(
          { _id: task.name, 'lease.runId': runId },
          { $max: { 'pace.lastAt': at } }
        );
      },
    };
  }

  /** Runs a claimed task to its end and records it. Resolves the record. */
  async function executeAsync(task, claim, { adjustLimits } = {}) {
    const record = {
      _id: claim.runId,
      task: task.name,
      mode: claim.mode,
      trigger: claim.trigger,
      by: claim.by,
      startedAt: claim.startedAt,
      limits: {},
      counts: {},
    };
    const apply = claim.mode === 'apply';
    let limits;
    try {
      limits = task.limits ? task.limits() : {};
      if (adjustLimits) limits = adjustLimits(limits);
      record.limits = countsOf(limits);
    } catch (e) {
      record.status = 'refused';
      record.reason = 'bad limit';
    }
    if (!record.status && preview.enabled()) {
      record.status = 'refused';
      record.reason = 'preview mode';
    }
    if (!record.status && apply && task.applyBlocked && task.applyBlocked()) {
      record.status = 'refused';
      record.reason = 'notice not live';
    }
    if (!record.status && stopping) {
      record.status = 'interrupted';
      record.reason = STOPPED;
    }
    if (
      !record.status &&
      apply &&
      task.needs.includes('mail') &&
      !mailReady()
    ) {
      record.status = 'refused';
      record.reason = 'no mail settings';
    }
    if (record.status) {
      await finishAsync(task, record);
      return record;
    }
    const controller = new AbortController();
    const run = {
      task,
      record,
      controller,
      progress: {},
      renewedAt: claim.startedAt.getTime(),
    };
    current = run;
    const prefix = '[Tasks] ' + task.name + ': ';
    const ctx = {
      apply,
      runId: claim.runId,
      now: claim.startedAt,
      // The saved run hour, UTC (the task's own default until one is saved)
      hourUtc: Number.isInteger(claim.hourUtc) ? claim.hourUtc : task.hourUtc,
      clock,
      limits: Object.freeze(Object.assign({}, limits)),
      signal: controller.signal,
      logger: {
        log: (level, message, ...rest) =>
          log.log(level, prefix + message, ...rest),
      },
      // Call just before each side effect: false means stop now
      live: () => holds(run),
      paceStore: paceStoreFor(task, claim.runId, controller),
      progress: (counts) => {
        run.progress = countsOf(counts);
      },
    };
    const beat = settings.heartbeatMs
      ? setInterval(() => beatAsync(), settings.heartbeatMs)
      : null;
    if (beat && beat.unref) beat.unref();
    run.promise = (async () => {
      let result;
      let error;
      try {
        // Counts confirmed on the Admin page: worked out again under the
        // lease first; when they differ the run stops before any change
        if (apply && task.confirmCounts && claim.expect && task.preflight) {
          const now = countsOf(await task.preflight(ctx));
          const differ = Object.keys(now).some(
            (k) => (claim.expect[k] || 0) !== now[k]
          );
          if (differ) {
            const e = new TaskError(COUNTS_CHANGED, now);
            e.refused = true;
            throw e;
          }
        }
        result = await task.run(ctx);
        if (!apply && task.forecast && !controller.signal.aborted)
          record.forecast = forecastOf(await task.forecast(ctx));
      } catch (e) {
        error = e;
      }
      return { result, error };
    })();
    const { result, error } = await run.promise;
    if (beat) clearInterval(beat);
    if (current === run) current = null;
    if (controller.signal.aborted) {
      record.status = 'interrupted';
      record.reason = String(controller.signal.reason);
      record.counts = countsOf(error ? error.counts || run.progress : result);
    } else if (error && error.refused) {
      record.status = 'refused';
      record.reason = COUNTS_CHANGED;
      record.counts = countsOf(error.counts);
    } else if (error) {
      record.status = 'failed';
      record.reason = reasonOf(error);
      record.counts = countsOf(error.counts || run.progress);
      if (!(error instanceof TaskError))
        log.log('error', prefix + 'run failed', { error: errorName(error) });
    } else {
      record.counts = countsOf(result);
      record.status = hasFailures(record.counts) ? 'failed' : 'ok';
      if (record.status === 'failed') record.reason = 'some items failed';
    }
    await finishAsync(task, record);
    return record;
  }

  async function checkTaskAsync(task) {
    await ensureAsync(task);
    await sweepAsync(task);
    // A Dry run, a Run now and the run time can all be waiting
    for (let i = 0; i < 3 && !stopping; i++) {
      const claim = await claimAsync(task);
      if (!claim) return;
      await trackAsync(executeAsync(task, claim));
    }
  }

  /** Keeps the promise of the execution in progress (shutdown waits for it). */
  async function trackAsync(promise) {
    active = promise;
    try {
      return await promise;
    } finally {
      if (active === promise) active = null;
    }
  }

  /** One check of every task; one at a time (a check asked for meanwhile follows). */
  function tick() {
    if (preview.enabled() || stopping) return Promise.resolve();
    if (checking) {
      again = true;
      return checking;
    }
    checking = (async () => {
      do {
        again = false;
        for (const task of registry.values()) {
          if (stopping) break;
          try {
            await checkTaskAsync(task);
          } catch (e) {
            log.log('error', '[Tasks] Check failed', {
              task: task.name,
              error: errorName(e),
            });
          }
        }
      } while (again && !stopping);
    })().finally(() => {
      checking = null;
      if (started) scheduleAsync();
    });
    return checking;
  }

  /** The next check: in an hour, or at the earliest due run if sooner. */
  async function scheduleAsync() {
    if (!started || stopping) return;
    let delay = settings.checkMs;
    try {
      const { ScheduledTask } = models();
      const soonest = await ScheduledTask.findOne(
        {
          _id: { $in: [...registry.keys()] },
          enabled: true,
          nextRunAt: { $ne: null },
        },
        { nextRunAt: 1 }
      )
        .sort({ nextRunAt: 1 })
        .lean();
      if (soonest)
        delay = Math.min(
          delay,
          Math.max(1000, soonest.nextRunAt.getTime() - clock().getTime() + 1000)
        );
    } catch (e) {
      // Checked again in an hour
    }
    arm(delay);
  }

  function arm(delay) {
    if (timer) clearTimeout(timer);
    if (!started || stopping) return;
    timer = setTimeout(() => {
      timer = null;
      tick();
    }, delay);
    if (timer.unref) timer.unref();
  }

  /** Starts the timer: the first check after firstCheckMs. Not in preview mode. */
  function start() {
    if (preview.enabled() || started) return;
    started = true;
    stopping = false;
    arm(settings.firstCheckMs);
    log.log('info', '[Tasks] Runner started', { tasks: registry.size });
  }

  /** A change on the Admin page: check now (only once started). */
  function poke() {
    if (started && !stopping) tick();
  }

  /**
   * On shutdown: no new runs; the run in progress is stopped before its
   * next side effect, and recorded and released if that happens within
   * stopWaitMs. Otherwise its lease is left to expire. Resolves true when
   * nothing is left running, false when a run is still going.
   */
  async function stopAsync() {
    stopping = true;
    if (timer) clearTimeout(timer);
    timer = null;
    if (current) current.controller.abort(STOPPED);
    const running = checking || active;
    const pending = running
      ? running.then(alertsSettledAsync, alertsSettledAsync)
      : alerts.size
        ? alertsSettledAsync()
        : null;
    if (!pending) return true;
    let waited;
    const late = await Promise.race([
      pending.then(
        () => false,
        () => false
      ),
      new Promise((resolve) => {
        waited = setTimeout(() => resolve(true), settings.stopWaitMs);
        if (waited.unref) waited.unref();
      }),
    ]);
    clearTimeout(waited);
    if (late)
      log.log(
        'warn',
        '[Tasks] A run did not stop in time; its lease will expire'
      );
    return !late;
  }

  /** Run task now from the script: takes the lease or refuses. Resolves the record. */
  async function runOnceAsync(name, { adjustLimits } = {}) {
    const task = registry.get(name);
    if (!task) throw new TaskRequestError(404, 'no such task');
    if (preview.enabled())
      throw new TaskRequestError(409, 'refused in preview mode');
    await ensureAsync(task);
    await sweepAsync(task);
    const claim = await claimAsync(task, { cli: true });
    if (!claim) throw new TaskRequestError(409, 'Another run is in progress.');
    return trackAsync(executeAsync(task, claim, { adjustLimits }));
  }

  // Admin page ////////////////////////////////////////////////////////////

  function taskOr404(name) {
    const task = registry.get(name);
    if (!task)
      throw new TaskRequestError(404, 'There is no task with this name.');
    if (preview.enabled())
      throw new TaskRequestError(409, 'Tasks run only on the live site.');
    return task;
  }

  // who: the admin's username, or { by, byId } with the account id too
  async function auditAsync(name, who, action, from, to) {
    const { AdminAudit } = models();
    const { by, byId } =
      who && typeof who === 'object' ? who : { by: who, byId: undefined };
    const entry = { subject: 'task:' + name, at: clock(), by, action };
    if (byId) entry.byId = String(byId);
    if (from !== undefined) entry.from = from;
    if (to !== undefined) entry.to = to;
    // The change is made already: a failed audit write is logged, and
    // does not make the change look failed
    try {
      await AdminAudit.create(entry);
    } catch (e) {
      log.log('error', '[Tasks] Could not write the audit entry', {
        task: name,
        action,
        error: errorName(e),
      });
    }
  }

  /** A change matched on { _id, version }, raising version; 409 when stale. */
  async function changeAsync(name, version, set, by) {
    const { ScheduledTask } = models();
    if (!Number.isInteger(version))
      throw new TaskRequestError(400, 'The version must be a whole number.');
    const before = await ScheduledTask.findOneAndUpdate(
      { _id: name, version },
      {
        $set: Object.assign({ updatedAt: clock(), updatedBy: by }, set),
        $inc: { version: 1 },
      }
    ).lean();
    if (!before)
      throw new TaskRequestError(
        409,
        'Another admin changed this task. Reload the page.'
      );
    return before;
  }

  async function setEnabledAsync(name, { enabled, version, by, byId }) {
    const task = taskOr404(name);
    if (typeof enabled !== 'boolean')
      throw new TaskRequestError(400, 'Enabled must be true or false.');
    if (enabled && task.needs.includes('mail') && !mailReady())
      throw new TaskRequestError(
        409,
        'This task sends email. Set MAIL_SERVER and MAIL_USER first.'
      );
    const blocked = enabled && task.applyBlocked && task.applyBlocked();
    if (blocked) throw new TaskRequestError(409, blocked);
    await ensureAsync(task);
    const { ScheduledTask } = models();
    const doc = await ScheduledTask.findById(name).lean();
    const set = enabled
      ? { enabled: true, nextRunAt: next(doc.hourUtc, clock()) }
      : { enabled: false, nextRunAt: null, request: null };
    const before = await changeAsync(name, version, set, by);
    if (before.enabled !== enabled)
      await auditAsync(name, { by, byId }, enabled ? 'enable' : 'disable');
    poke();
  }

  async function setHourAsync(name, { hourUtc, version, by, byId }) {
    taskOr404(name);
    if (!Number.isInteger(hourUtc) || hourUtc < 0 || hourUtc > 23)
      throw new TaskRequestError(
        400,
        'The hour must be a whole number from 0 to 23.'
      );
    await ensureAsync(registry.get(name));
    const { ScheduledTask } = models();
    const doc = await ScheduledTask.findById(name).lean();
    const set = { hourUtc };
    if (doc.enabled) set.nextRunAt = next(hourUtc, clock());
    const before = await changeAsync(name, version, set, by);
    await auditAsync(name, { by, byId }, 'schedule', before.hourUtc, hourUtc);
    poke();
  }

  /**
   * Run now (apply) or Dry run (dry): one request may wait at a time; a
   * second while one waits changes nothing and is not an error (a double
   * click). Resolves { waiting: true } then, else { requested: true }.
   */
  async function requestRunAsync(name, { mode, by, byId, expect }) {
    const task = taskOr404(name);
    if (mode !== 'apply' && mode !== 'dry')
      throw new TaskRequestError(400, 'The mode must be apply or dry.');
    if (mode === 'dry' && task.readOnly)
      throw new TaskRequestError(409, 'This task has no test run.');
    if (mode === 'apply' && task.needs.includes('mail') && !mailReady())
      throw new TaskRequestError(
        409,
        'This task sends email. Set MAIL_SERVER and MAIL_USER first.'
      );
    const blocked =
      mode === 'apply' && task.applyBlocked && task.applyBlocked();
    if (blocked) throw new TaskRequestError(409, blocked);
    // A read-only task's Run now: one a minute, checked and taken before
    // any wait, so two presses at once cannot both pass
    if (mode === 'apply' && task.readOnly) {
      const at = Number(clock());
      const last = manualAt.get(name);
      if (last !== undefined && at - last < settings.manualCooldownMs)
        throw new TaskRequestError(429, 'A run was asked for less than a minute ago. Wait a minute and try again.');
      manualAt.set(name, at);
    }
    // Run now of a confirmCounts task names the counts it confirmed
    let expected = null;
    if (mode === 'apply' && task.confirmCounts) {
      expected = countsOf(expect);
      const names = task.confirmCounts;
      if (!names.every((n) => Number.isInteger(expected[n]) && expected[n] >= 0)) {
        // The task's state answers first, as for any Run now
        await ensureAsync(task);
        const doc = await models().ScheduledTask.findById(name).lean();
        if (doc && doc.request) return { waiting: true };
        if (doc && doc.lease && doc.lease.expiresAt >= clock())
          throw new TaskRequestError(409, 'A run is in progress. Wait for it to finish.');
        if (doc && !doc.enabled)
          throw new TaskRequestError(409, 'Switch the task on first.');
        throw new TaskRequestError(400, 'Confirm the counts on the task page first.');
      }
    }
    await ensureAsync(task);
    const { ScheduledTask } = models();
    const now = clock();
    const filter = {
      _id: name,
      request: null,
      $or: [{ lease: null }, { 'lease.expiresAt': { $lt: now } }],
    };
    if (mode === 'apply' && !task.readOnly) filter.enabled = true;
    const result = await ScheduledTask.updateOne(filter, {
      $set: {
        request: expected
          ? { mode, by, at: now, expect: expected }
          : { mode, by, at: now },
      },
    });
    if (result.matchedCount !== 1) {
      const doc = await ScheduledTask.findById(name).lean();
      if (doc.request) return { waiting: true };
      if (mode === 'apply' && !doc.enabled && !task.readOnly)
        throw new TaskRequestError(409, 'Switch the task on first.');
      throw new TaskRequestError(
        409,
        'A run is in progress. Wait for it to finish.'
      );
    }
    await auditAsync(name, { by, byId }, mode === 'dry' ? 'dry-run' : 'run');
    poke();
    return { requested: true };
  }

  /**
   * A task's run state for the pages its result appears on: running (a
   * live lease), waiting (a Run now not yet picked up), enabled, hourUtc.
   * Null for a name no task has. Reads only.
   */
  async function runStateAsync(name) {
    const task = registry.get(name);
    if (!task) return null;
    const { ScheduledTask } = models();
    const doc = await ScheduledTask.findById(name, {
      lease: 1,
      request: 1,
      enabled: 1,
      hourUtc: 1,
    }).lean();
    return {
      running: Boolean(doc && doc.lease && doc.lease.expiresAt > clock()),
      waiting: Boolean(doc && doc.request),
      enabled: doc ? doc.enabled === true : task.onByDefault === true,
      hourUtc: doc && Number.isInteger(doc.hourUtc) ? doc.hourUtc : task.hourUtc,
      title: task.title,
    };
  }

  /** What the Admin page shows: tasks, leases, recent runs and changes. Reads only. */
  async function statusAsync({ runs = 20, audits = 20 } = {}) {
    const { ScheduledTask, TaskRun, AdminAudit } = models();
    const now = clock();
    const out = [];
    for (const task of registry.values()) {
      // Before its document exists: as ensureAsync creates it
      const doc = (await ScheduledTask.findById(task.name).lean()) || {
        enabled: task.onByDefault === true,
        hourUtc: task.hourUtc,
        nextRunAt: task.onByDefault === true ? next(task.hourUtc, now) : null,
        version: 0,
        failures: { count: 0, retries: 0 },
      };
      let limits;
      let limitError;
      try {
        limits = task.limits ? countsOf(task.limits()) : {};
      } catch (e) {
        limitError =
          e instanceof LimitError ? e.message : 'a limit is not valid';
      }
      const lease =
        doc.lease && doc.lease.expiresAt > now
          ? {
              mode: doc.lease.mode,
              trigger: doc.lease.trigger,
              startedAt: doc.lease.startedAt,
              heartbeatAt: doc.lease.heartbeatAt,
              counts: countsOf(doc.lease.counts),
              here: doc.lease.owner === owner,
            }
          : null;
      out.push({
        name: task.name,
        title: task.title,
        description: task.description,
        needsMail: task.needs.includes('mail'),
        readOnly: task.readOnly === true,
        // The counts Run now confirms (Delete unused accounts), or null
        confirmCounts: task.confirmCounts || null,
        onByDefault: task.onByDefault === true,
        // The Admin page that shows what the task counts: { href, title }
        page: task.page || null,
        enabled: doc.enabled === true,
        hourUtc: doc.hourUtc,
        nextRunAt: doc.enabled ? doc.nextRunAt : null,
        // The first run if it were switched on now, and what it does
        nextIfOn: next(doc.hourUtc, now),
        confirm: task.confirm || '',
        version: doc.version || 0,
        request: doc.request
          ? { mode: doc.request.mode, at: doc.request.at }
          : null,
        lease,
        lastRun: doc.lastRun
          ? { status: doc.lastRun.status, finishedAt: doc.lastRun.finishedAt }
          : null,
        failures: {
          count: (doc.failures && doc.failures.count) || 0,
          retries: (doc.failures && doc.failures.retries) || 0,
        },
        applyBlocked: (task.applyBlocked && task.applyBlocked()) || null,
        // Emails sent today by any run of this task, and the last one
        sent:
          doc.pace && doc.pace.day
            ? {
                day: doc.pace.day,
                count: Number(doc.pace.used) || 0,
                lastAt: doc.pace.lastAt || null,
              }
            : null,
        facts: task.facts ? task.facts({ limits, hourUtc: doc.hourUtc }) : [],
        warnings: task.warnings
          ? task.warnings({ limits, hourUtc: doc.hourUtc })
          : [],
        // A limit on what a real run does now (Delete unused accounts), or null
        notice: task.notice ? task.notice() : null,
        // Rules set in code, shown read-only: [{ label, value, note }]
        rules: task.rules ? task.rules({ limits, hourUtc: doc.hourUtc }) : [],
        limits: limits || null,
        limitError: limitError || null,
        runs: (
          await TaskRun.find({ task: task.name })
            .sort({ startedAt: -1 })
            .limit(runs)
            .lean()
        ).map(runView),
        changes: (
          await AdminAudit.find({ subject: 'task:' + task.name })
            .sort({ at: -1 })
            .limit(audits)
            .lean()
        ).map((c) => ({
          at: c.at,
          by: c.by,
          action: c.action,
          from: typeof c.from === 'number' ? c.from : undefined,
          to: typeof c.to === 'number' ? c.to : undefined,
        })),
      });
    }
    return {
      now,
      preview: preview.enabled(),
      mailReady: mailReady(),
      tasks: out,
    };
  }

  /** A run record as the Admin page shows it: named fields only. */
  function runView(r) {
    return {
      _id: r._id,
      mode: r.mode,
      trigger: r.trigger,
      by: r.by,
      status: r.status,
      reason: REASONS.has(r.reason)
        ? r.reason
        : r.reason
          ? 'unexpected error'
          : undefined,
      startedAt: r.startedAt,
      finishedAt: r.finishedAt,
      counts: countsOf(r.counts),
      limits: countsOf(r.limits),
      forecast: forecastOf(r.forecast),
    };
  }

  return {
    owner,
    settings,
    register,
    unregister,
    get,
    list,
    ensureAsync,
    tick,
    beatAsync,
    start,
    poke,
    stopAsync,
    alertsSettledAsync,
    runOnceAsync,
    setEnabledAsync,
    setHourAsync,
    requestRunAsync,
    /** Tests: forget when Run now of each read-only task was last asked for. */
    forgetManualRuns: () => manualAt.clear(),
    statusAsync,
    runStateAsync,
    get running() {
      return current ? current.record._id : null;
    },
    get started() {
      return started;
    },
  };
}

/** The alert raised when a run fails (one email a day per task at most). */
function defineAlerts(notifications) {
  const { dayText, timeText } = require('./notifications');
  const words = {
    failed: 'failed',
    refused: 'was refused',
    interrupted: 'was interrupted',
  };
  const site = () => 'https://' + (config.get().WEB_HOSTNAME || 'localhost');
  const titleOf = (f) => TITLES.get(f.task) || 'A scheduled task';
  const outcome = (f) => titleOf(f) + ' ' + (words[f.status] || f.status);
  notifications.defineType('task.failed', {
    severity: 'warning',
    // Code-owned values only: the title comes from the task's definition,
    // the status and the reason from fixed lists
    facts: {
      task: 'name',
      status: new Set(Object.keys(words)),
      reason: REASONS,
      failures: 'number',
      at: 'date',
    },
    // The task's own page, or the list when the alert names no task
    link: (f) => '/admin/tasks' + (f.task ? '/' + encodeURIComponent(f.task) : ''),
    linkText: 'Open the task',
    subject: (f) => outcome(f),
    summary: (f, streak) =>
      outcome(f) +
      ' at ' +
      timeText(f.at) +
      '. ' +
      reasonText(f.reason) +
      '.' +
      (streak.count > 1
        ? ' ' +
          streak.count +
          ' failures since ' +
          dayText(streak.firstAt) +
          '.'
        : ''),
    text: (f, streak) => {
      const failures = f.failures || streak.count;
      return [
        outcome(f) + ' at ' + timeText(f.at) + ' on ' + dayText(f.at) + '.',
        'Reason: ' + reasonText(f.reason) + '.',
        failures === 1
          ? 'This is the first failed run in a row.'
          : failures + ' runs in a row have failed.',
        'A failed run is retried after 1 hour, up to 2 times. After that, the task runs at its next run time.',
        'To see the run history or switch the task off, go to ' +
          site() +
          '/admin/tasks/' +
          encodeURIComponent(f.task),
        'While the task keeps failing, you get at most one email a day about it.',
      ].join('\n\n');
    },
  });
}

const defaultNotifications = require('./notifications');
defineAlerts(defaultNotifications);

module.exports = Object.assign(createRunner(), {
  createRunner,
  defineAlerts,
  next,
  countsOf,
  forecastOf,
  REASONS,
  REASON_TEXT,
  reasonText,
  hasFailures,
  afterRun,
  TaskError,
  LimitError,
  TaskRequestError,
  DEFAULTS,
});
