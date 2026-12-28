'use strict';
///////////////////////////////////////////////////////////////////////////
// Scheduled tasks: a small runner inside the app (docs/decisions/
// 0002-scheduled-tasks.md, docs/design/0.58-scheduled-tasks.md).
//
// - Each registered task is one document (models/scheduled-task.js): off
//   until an admin switches it on, then run daily at an hour, UTC.
// - A run starts only by taking the task's lease: one findOneAndUpdate
//   that matches when the task is due (or a Run now or Dry run is waiting)
//   and no live lease is held. Of two processes only one gets it. The
//   holder renews the lease every minute (the heartbeat) and every write
//   names the run id, so a process that lost its lease aborts its run and
//   changes nothing of the new holder's.
// - A lease that expired (a process that stopped or stalled) is taken
//   over: its run is recorded as interrupted.
// - Each run leaves one record (models/task-run.js) with its outcome and
//   counts (finite numbers only); the newest 100 per task are kept.
// - A real run that fails is retried after an hour, at most twice, then
//   waits for its run time; it raises a task.failed notification
//   (services/notifications.js), and a run that succeeds resolves it.
// - The timer is unref'd; it checks two minutes after start, then every
//   hour or at the earliest due run if sooner. Tasks run one after
//   another, never side by side in a process.
// - Shutdown aborts the run, waits up to 3 seconds, records it as
//   interrupted and releases the lease, leaving the task due.
// - Preview mode: nothing starts and nothing is written.
// Tasks must stop between items when ctx.signal is aborted, never hold the
// event loop, and be safe if a second run overlaps briefly.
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
};
const NAME = /^[a-z0-9-]{1,40}$/;
// Fixed reason texts a task may give (TaskError)
const REASON = /^[a-z][a-z ]{0,39}$/;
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
  Boolean(process.env.MAIL_SERVER && process.env.MAIL_USER);
const isDuplicate = (e) => e && e.code === 11000;
const reasonOf = (e) => {
  if (e instanceof TaskError && REASON.test(String(e.reason))) return e.reason;
  const name = e && e.name;
  return typeof name === 'string' && /^[A-Za-z]{1,40}$/.test(name)
    ? name
    : 'Error';
};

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
  const registry = new Map();
  let started = false;
  let stopping = false;
  let timer = null;
  let checking = null;
  let again = false;
  // The run in progress in this process
  let current = null;
  const finished = new Set();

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
    registry.set(
      task.name,
      Object.assign({ needs: [], leaseMs: settings.leaseMs }, task)
    );
  }
  /** For tests. */
  const unregister = (name) => registry.delete(name);
  const get = (name) => registry.get(name);
  const list = () => [...registry.values()];

  /** Creates the task's document if missing; never resets it. */
  async function ensureAsync(task) {
    if (preview.enabled()) return;
    const { ScheduledTask } = models();
    try {
      await ScheduledTask.updateOne(
        { _id: task.name },
        {
          $setOnInsert: {
            enabled: false,
            hourUtc: task.hourUtc,
            nextRunAt: null,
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
      // Already recorded by a take-over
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

  async function alertAsync(task, run, failures) {
    if (run.mode !== 'apply' || run.trigger === 'cli') return;
    if (run.status === 'ok')
      return notifications.resolve({ type: 'task.failed', key: task.name });
    if (run.status === 'interrupted' && run.reason === STOPPED) return;
    return notifications.notify({
      type: 'task.failed',
      key: task.name,
      facts: {
        task: task.name,
        title: task.title,
        status: run.status,
        reason: run.reason || 'failures',
        failures: failures,
        at: run.finishedAt,
      },
    });
  }

  /** A lease found expired: its run is recorded as interrupted. */
  async function takenOverAsync(task, lease) {
    const now = clock();
    const run = {
      _id: lease.runId,
      task: task.name,
      mode: lease.mode,
      trigger: lease.trigger,
      status: 'interrupted',
      reason: 'lease expired',
      startedAt: lease.startedAt,
      finishedAt: now,
      counts: countsOf(lease.counts),
    };
    await insertRunAsync(run);
    log.log('warn', '[Tasks] Run cut off (lease expired)', {
      task: task.name,
    });
    if (lease.mode === 'apply' && lease.trigger !== 'cli') {
      const { ScheduledTask } = models();
      const doc = await ScheduledTask.findOneAndUpdate(
        { _id: task.name },
        {
          $inc: { 'failures.count': 1 },
          $set: {
            lastRun: { runId: run._id, status: run.status, finishedAt: now },
          },
        },
        { new: true }
      ).lean();
      await alertAsync(task, run, (doc && doc.failures.count) || 1);
    }
  }

  /** Clears a lease that expired, recording its run. */
  async function sweepAsync(task) {
    const { ScheduledTask } = models();
    const before = await ScheduledTask.findOneAndUpdate(
      { _id: task.name, 'lease.expiresAt': { $lt: clock() } },
      { $set: { lease: null } }
    ).lean();
    if (before && before.lease) await takenOverAsync(task, before.lease);
  }

  /**
   * Takes the lease when something is due: a waiting Run now, a waiting
   * Dry run (even when off), or the run time. Resolves the claim or null.
   */
  async function claimAsync(task, { cli } = {}) {
    const { ScheduledTask } = models();
    const kinds = cli
      ? [{ mode: 'apply', trigger: 'cli', when: {} }]
      : [
          {
            mode: 'apply',
            trigger: 'admin',
            when: { enabled: true, 'request.mode': 'apply' },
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
          $and: [
            {
              $or: [{ lease: null }, { 'lease.expiresAt': { $lt: now } }],
            },
            kind.when,
          ],
        },
        { $set: set }
      ).lean();
      if (!before) continue;
      if (before.lease) await takenOverAsync(task, before.lease);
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
        startedAt: now,
      };
    }
    return null;
  }

  async function finishAsync(task, run) {
    if (finished.has(run._id)) return false;
    finished.add(run._id);
    const { ScheduledTask } = models();
    run.finishedAt = clock();
    const doc = await ScheduledTask.findById(task.name).lean();
    const change =
      doc && doc.lease && doc.lease.runId === run._id
        ? afterRun(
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
          )
        : null;
    const set = { lease: null };
    if (run.mode === 'apply')
      set.lastRun = {
        runId: run._id,
        status: run.status,
        finishedAt: run.finishedAt,
      };
    if (change) {
      // A task switched off meanwhile stays without a next run
      set.nextRunAt = doc.enabled ? change.nextRunAt : null;
      set.failures = change.failures;
    }
    const released = await ScheduledTask.updateOne(
      { _id: task.name, 'lease.runId': run._id },
      { $set: set }
    );
    // Lost to a take-over, which recorded this run already
    await insertRunAsync(run);
    log.log(
      'info',
      '[Tasks] ' + task.name + ' ' + run.mode + ' run: ' + run.status,
      {
        reason: run.reason,
        counts: run.counts,
      }
    );
    if (released.matchedCount === 1)
      await alertAsync(
        task,
        run,
        change ? change.failures.count : (doc && doc.failures.count) || 0
      );
    return released.matchedCount === 1;
  }

  /** Renews the lease of the run in progress (every heartbeatMs; tests call it). */
  async function beatAsync() {
    const run = current;
    if (!run || run.controller.signal.aborted) return;
    const { ScheduledTask } = models();
    const now = clock();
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
      if (now.getTime() - run.renewedAt >= run.task.leaseMs - settings.marginMs)
        run.controller.abort('lease would expire');
    }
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
      now: claim.startedAt,
      clock,
      limits: Object.freeze(Object.assign({}, limits)),
      signal: controller.signal,
      logger: {
        log: (level, message, ...rest) =>
          log.log(level, prefix + message, ...rest),
      },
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
        result = await task.run(ctx);
        if (!apply && task.forecast && !controller.signal.aborted)
          record.forecast = await task.forecast(ctx);
      } catch (e) {
        error = e;
      }
      return { result, error };
    })();
    const { result, error } = await run.promise;
    if (beat) clearInterval(beat);
    if (current === run) current = null;
    if (finished.has(record._id)) return record;
    if (controller.signal.aborted) {
      record.status = 'interrupted';
      record.reason = String(controller.signal.reason);
      record.counts = countsOf(error ? error.counts || run.progress : result);
    } else if (error) {
      record.status = 'failed';
      record.reason = reasonOf(error);
      record.counts = countsOf(error.counts || run.progress);
      if (!(error instanceof TaskError))
        log.log('error', prefix + 'run failed', { error: record.reason });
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
      await executeAsync(task, claim);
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
              error: reasonOf(e),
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

  /** On shutdown: no new runs; the run in progress is stopped and recorded. */
  async function stopAsync() {
    stopping = true;
    if (timer) clearTimeout(timer);
    timer = null;
    const run = current;
    if (!run) return;
    run.controller.abort(STOPPED);
    let waited;
    await Promise.race([
      run.promise,
      new Promise((resolve) => {
        waited = setTimeout(resolve, settings.stopWaitMs);
        if (waited.unref) waited.unref();
      }),
    ]);
    clearTimeout(waited);
    if (!finished.has(run.record._id)) {
      run.record.status = 'interrupted';
      run.record.reason = STOPPED;
      run.record.counts = countsOf(run.progress);
      await finishAsync(run.task, run.record);
    }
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
    if (!claim) throw new TaskRequestError(409, 'another run is in progress');
    return executeAsync(task, claim, { adjustLimits });
  }

  // Admin page ////////////////////////////////////////////////////////////

  function taskOr404(name) {
    const task = registry.get(name);
    if (!task) throw new TaskRequestError(404, 'no such task');
    if (preview.enabled())
      throw new TaskRequestError(
        409,
        'Tasks run on the live site, not in the preview'
      );
    return task;
  }

  async function auditAsync(name, by, action, from, to) {
    const { AdminAudit } = models();
    const entry = { subject: 'task:' + name, at: clock(), by, action };
    if (from !== undefined) entry.from = from;
    if (to !== undefined) entry.to = to;
    await AdminAudit.create(entry);
  }

  /** A change matched on { _id, version }, raising version; 409 when stale. */
  async function changeAsync(name, version, set, by) {
    const { ScheduledTask } = models();
    if (!Number.isInteger(version))
      throw new TaskRequestError(400, 'version must be a whole number');
    const before = await ScheduledTask.findOneAndUpdate(
      { _id: name, version },
      {
        $set: Object.assign({ updatedAt: clock(), updatedBy: by }, set),
        $inc: { version: 1 },
      }
    ).lean();
    if (!before)
      throw new TaskRequestError(409, 'changed by someone else; reload');
    return before;
  }

  async function setEnabledAsync(name, { enabled, version, by }) {
    const task = taskOr404(name);
    if (typeof enabled !== 'boolean')
      throw new TaskRequestError(400, 'enabled must be true or false');
    if (enabled && task.needs.includes('mail') && !mailReady())
      throw new TaskRequestError(
        409,
        'this task sends email: set MAIL_SERVER and MAIL_USER first'
      );
    await ensureAsync(task);
    const { ScheduledTask } = models();
    const doc = await ScheduledTask.findById(name).lean();
    const set = enabled
      ? { enabled: true, nextRunAt: next(doc.hourUtc, clock()) }
      : { enabled: false, nextRunAt: null, request: null };
    const before = await changeAsync(name, version, set, by);
    if (before.enabled !== enabled)
      await auditAsync(name, by, enabled ? 'enable' : 'disable');
    poke();
  }

  async function setHourAsync(name, { hourUtc, version, by }) {
    taskOr404(name);
    if (!Number.isInteger(hourUtc) || hourUtc < 0 || hourUtc > 23)
      throw new TaskRequestError(
        400,
        'the hour must be a whole number from 0 to 23'
      );
    await ensureAsync(registry.get(name));
    const { ScheduledTask } = models();
    const doc = await ScheduledTask.findById(name).lean();
    const set = { hourUtc };
    if (doc.enabled) set.nextRunAt = next(hourUtc, clock());
    const before = await changeAsync(name, version, set, by);
    await auditAsync(name, by, 'schedule', before.hourUtc, hourUtc);
    poke();
  }

  async function requestRunAsync(name, { mode, by }) {
    const task = taskOr404(name);
    if (mode !== 'apply' && mode !== 'dry')
      throw new TaskRequestError(400, 'mode must be apply or dry');
    if (mode === 'apply' && task.needs.includes('mail') && !mailReady())
      throw new TaskRequestError(
        409,
        'this task sends email: set MAIL_SERVER and MAIL_USER first'
      );
    await ensureAsync(task);
    const { ScheduledTask } = models();
    const now = clock();
    const filter = {
      _id: name,
      request: null,
      $or: [{ lease: null }, { 'lease.expiresAt': { $lt: now } }],
    };
    if (mode === 'apply') filter.enabled = true;
    const result = await ScheduledTask.updateOne(filter, {
      $set: { request: { mode, by, at: now } },
    });
    if (result.matchedCount !== 1) {
      const doc = await ScheduledTask.findById(name).lean();
      if (mode === 'apply' && !doc.enabled)
        throw new TaskRequestError(409, 'switch the task on first');
      if (doc.request)
        throw new TaskRequestError(409, 'a run is already waiting to start');
      throw new TaskRequestError(409, 'a run is going; wait for it to finish');
    }
    await auditAsync(name, by, mode === 'dry' ? 'dry-run' : 'run');
    poke();
  }

  /** What the Admin page shows: tasks, leases, recent runs and changes. Reads only. */
  async function statusAsync({ runs = 20, audits = 20 } = {}) {
    const { ScheduledTask, TaskRun, AdminAudit } = models();
    const now = clock();
    const out = [];
    for (const task of registry.values()) {
      const doc = (await ScheduledTask.findById(task.name).lean()) || {
        enabled: false,
        hourUtc: task.hourUtc,
        nextRunAt: null,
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
        lastRun: doc.lastRun || null,
        failures: doc.failures || { count: 0, retries: 0 },
        facts: task.facts ? task.facts({ limits, hourUtc: doc.hourUtc }) : [],
        warnings: task.warnings
          ? task.warnings({ limits, hourUtc: doc.hourUtc })
          : [],
        limits: limits || null,
        limitError: limitError || null,
        runs: await TaskRun.find({ task: task.name })
          .sort({ startedAt: -1 })
          .limit(runs)
          .lean(),
        changes: await AdminAudit.find({ subject: 'task:' + task.name })
          .sort({ at: -1 })
          .limit(audits)
          .lean(),
      });
    }
    return {
      now,
      preview: preview.enabled(),
      mailReady: mailReady(),
      tasks: out,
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
    runOnceAsync,
    setEnabledAsync,
    setHourAsync,
    requestRunAsync,
    statusAsync,
    get running() {
      return current ? current.record._id : null;
    },
    get started() {
      return started;
    },
  };
}

/** The alert raised when a real run fails (one email a day per task at most). */
function defineAlerts(notifications) {
  const { dayText, timeText } = require('./notifications');
  const words = {
    failed: 'failed',
    refused: 'was refused',
    interrupted: 'was interrupted',
  };
  const site = () => 'https://' + (process.env.WEB_HOSTNAME || 'localhost');
  notifications.defineType('task.failed', {
    severity: 'warning',
    facts: {
      task: 'name',
      title: 'text',
      status: 'name',
      reason: 'text',
      failures: 'number',
      at: 'date',
    },
    link: '/admin/tasks',
    linkText: 'View tasks',
    subject: (f) => 'Scheduled task failed: ' + f.title,
    summary: (f, streak) =>
      f.title +
      ' ' +
      (words[f.status] || f.status) +
      ' at ' +
      timeText(f.at) +
      ': ' +
      f.reason +
      '.' +
      (streak.count > 1
        ? ' ' +
          streak.count +
          ' failures since ' +
          dayText(streak.firstAt) +
          '.'
        : ''),
    text: (f, streak) =>
      [
        f.title +
          ' ' +
          (words[f.status] || f.status) +
          ' at ' +
          timeText(f.at) +
          ' on ' +
          dayText(f.at) +
          ': ' +
          f.reason +
          '.',
        'Failed runs in a row: ' + (f.failures || streak.count) + '.',
        'A failed run is tried again after an hour, at most twice, then at its next run time.',
        'See the runs and switch the task on or off at ' +
          site() +
          '/admin/tasks',
        'You get at most one email a day about this task while it keeps failing.',
      ].join('\n\n'),
  });
}

const defaultNotifications = require('./notifications');
defineAlerts(defaultNotifications);

module.exports = Object.assign(createRunner(), {
  createRunner,
  defineAlerts,
  next,
  countsOf,
  hasFailures,
  afterRun,
  TaskError,
  LimitError,
  TaskRequestError,
  DEFAULTS,
});
