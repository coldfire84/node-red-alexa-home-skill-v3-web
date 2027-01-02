'use strict';
// The scheduled task runner (services/scheduled-tasks.js): run times in
// UTC, one run at a time across processes through the lease, take-over of
// an expired lease, the heartbeat, shutdown, retries, refusals, run records
// (counts only, 100 per task) and an event loop kept free during a run.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { fixtures, SRC }) => {
  // The job's rules are tested with new work allowed: the flag
  // unused-account-emails on, as from the notice date
  require('../flags').set('unused-account-emails', 'on');
  const tasks = require(path.join(SRC, 'services', 'scheduled-tasks'));
  const { sleepAsync } = require(path.join(SRC, 'services', 'mail-pace'));
  const ScheduledTask = require(path.join(SRC, 'models', 'scheduled-task'));
  const TaskRun = require(path.join(SRC, 'models', 'task-run'));
  const { createRunner, next, afterRun, countsOf, TaskRequestError } = tasks;
  const at = (s) => new Date(s);
  const MIN = 60 * 1000;

  let now = at('2027-03-01T02:00:00Z');
  const clock = () => new Date(now);
  const notes = [];
  const fakeNotifications = {
    notify: async (n) => notes.push(Object.assign({ kind: 'notify' }, n)),
    resolve: async (n) => notes.push(Object.assign({ kind: 'resolve' }, n)),
  };
  const runner = (owner, { mailReady = () => true, options = {} } = {}) =>
    createRunner({
      owner,
      clock,
      notifications: fakeNotifications,
      mailReady,
      options: Object.assign({ heartbeatMs: 0 }, options),
    });
  let count = 0;
  const newName = () => 'test-task-' + ++count;
  const task = (name, run, extra = {}) =>
    Object.assign({ name, title: 'Test task', description: 'A test.', hourUtc: 3, run }, extra);
  const doc = (name) => ScheduledTask.findById(name).lean();
  const records = (name) => TaskRun.find({ task: name }).sort({ startedAt: 1, _id: 1 }).lean();
  const due = (name) => ScheduledTask.updateOne({ _id: name }, { $set: { enabled: true, nextRunAt: clock() } });
  function deferred() {
    let resolve;
    const promise = new Promise((r) => (resolve = r));
    return { promise, resolve };
  }

  try {
    await t.test('next run time: the first hh:00 UTC strictly after, across days, months, years and clock changes', () => {
      const cases = [
        ['2027-03-01T02:00:00Z', 3, '2027-03-01T03:00:00.000Z'],
        ['2027-03-01T03:00:00Z', 3, '2027-03-02T03:00:00.000Z'],
        ['2027-03-01T02:59:59.999Z', 3, '2027-03-01T03:00:00.000Z'],
        ['2027-03-01T04:00:00Z', 3, '2027-03-02T03:00:00.000Z'],
        ['2027-01-31T05:00:00Z', 3, '2027-02-01T03:00:00.000Z'],
        ['2027-12-31T23:30:00Z', 0, '2028-01-01T00:00:00.000Z'],
        ['2028-02-28T04:00:00Z', 3, '2028-02-29T03:00:00.000Z'],
        ['2027-02-28T04:00:00Z', 3, '2027-03-01T03:00:00.000Z'],
        // The UK clocks change on these days; UTC does not
        ['2027-03-28T00:30:00Z', 1, '2027-03-28T01:00:00.000Z'],
        ['2027-03-28T01:30:00Z', 1, '2027-03-29T01:00:00.000Z'],
        ['2027-10-31T00:30:00Z', 1, '2027-10-31T01:00:00.000Z'],
        ['2027-10-31T01:00:00Z', 1, '2027-11-01T01:00:00.000Z'],
        ['2027-06-30T23:00:00Z', 23, '2027-07-01T23:00:00.000Z'],
      ];
      for (const [after, hour, expected] of cases)
        assert.equal(next(hour, at(after)).toISOString(), expected, after + ' at ' + hour);
    });

    await t.test('run records keep only finite numbers from a task result', () => {
      assert.deepEqual(
        countsOf({ sent: 3, user: 'someone@example.test', nested: { a: 1 }, big: Infinity, nan: NaN, neg: -2.5, list: [1] }),
        { sent: 3, neg: -2.5 }
      );
      assert.deepEqual(countsOf('text'), {});
      assert.deepEqual(countsOf(null), {});
    });

    await t.test('after a run: the retry table', () => {
      const base = { mode: 'apply', trigger: 'schedule', hourUtc: 3, finishedAt: at('2027-03-01T03:10:00Z') };
      const row = (o) => afterRun(Object.assign({}, base, o));
      let r = row({ status: 'ok', failures: { count: 4, retries: 1 } });
      assert.equal(r.nextRunAt.toISOString(), '2027-03-02T03:00:00.000Z');
      assert.deepEqual(r.failures, { count: 0, retries: 0 });
      for (const status of ['failed', 'refused', 'interrupted']) {
        r = row({ status, reason: 'x', failures: { count: 0, retries: 0 } });
        assert.equal(r.nextRunAt.toISOString(), '2027-03-01T04:10:00.000Z', status);
        assert.deepEqual(r.failures, { count: 1, retries: 1 });
        r = row({ status, reason: 'x', failures: { count: 1, retries: 1 } });
        assert.deepEqual(r.failures, { count: 2, retries: 2 });
        r = row({ status, reason: 'x', failures: { count: 2, retries: 2 } });
        assert.equal(r.nextRunAt.toISOString(), '2027-03-02T03:00:00.000Z', 'retries used up');
        assert.deepEqual(r.failures, { count: 3, retries: 0 });
      }
      assert.equal(row({ status: 'interrupted', reason: 'app stopped', failures: { count: 1, retries: 1 } }), null, 'stopped by shutdown: unchanged');
      assert.equal(row({ status: 'failed', mode: 'dry', failures: {} }), null, 'a dry run changes nothing');
      assert.equal(row({ status: 'failed', trigger: 'cli', failures: {} }), null);
    });

    await t.test('a new task is off with its default hour; a restart does not reset it', async () => {
      const name = newName();
      const a = runner('app:a');
      a.register(task(name, async () => ({})));
      await a.tick();
      let d = await doc(name);
      assert.equal(d.enabled, false);
      assert.equal(d.hourUtc, 3);
      assert.equal(d.nextRunAt, null);
      await ScheduledTask.updateOne({ _id: name }, { $set: { enabled: true, hourUtc: 5, nextRunAt: at('2027-03-01T05:00Z') } });
      const b = runner('app:b');
      b.register(task(name, async () => ({})));
      await b.tick();
      d = await doc(name);
      assert.equal(d.enabled, true);
      assert.equal(d.hourUtc, 5);
    });

    await t.test('switching on sets the next run time and starts no run; a due task runs once and moves to tomorrow', async () => {
      const name = newName();
      let calls = 0;
      const r = runner('app:a');
      r.register(task(name, async () => ({ items: ++calls })));
      await r.ensureAsync(r.get(name));
      now = at('2027-03-01T03:00:00Z');
      await r.setEnabledAsync(name, { enabled: true, version: 0, by: 'admin-user' });
      let d = await doc(name);
      assert.equal(d.nextRunAt.toISOString(), '2027-03-02T03:00:00.000Z', 'on the hour: the next one');
      await r.tick();
      assert.equal(calls, 0, 'switching on never runs at once');
      now = at('2027-03-02T03:00:30Z');
      notes.length = 0;
      await r.tick();
      await r.tick();
      assert.equal(calls, 1);
      const runs = await records(name);
      assert.equal(runs.length, 1);
      assert.equal(runs[0].status, 'ok');
      assert.equal(runs[0].trigger, 'schedule');
      assert.deepEqual(runs[0].counts, { items: 1 });
      d = await doc(name);
      assert.equal(d.nextRunAt.toISOString(), '2027-03-03T03:00:00.000Z');
      assert.equal(d.lease, null);
      assert.equal(d.lastRun.status, 'ok');
      assert.deepEqual(notes.map((n) => n.kind), ['resolve'], 'an ok run resolves the alert');
    });

    await t.test('two runners race for one lease: one run each time, one record', async () => {
      const name = newName();
      let calls = 0;
      const def = task(name, async () => {
        calls += 1;
        await new Promise((r) => setTimeout(r, 5));
        return { items: 1 };
      });
      const a = runner('app:a');
      const b = runner('app:b');
      a.register(def);
      b.register(def);
      await a.ensureAsync(def);
      for (let i = 1; i <= 20; i++) {
        now = new Date(now.getTime() + 24 * 60 * MIN);
        await due(name);
        await Promise.all([a.tick(), b.tick()]);
        assert.equal(calls, i, 'run once on round ' + i);
        assert.equal(await TaskRun.countDocuments({ task: name }), i);
      }
    });

    await t.test('a lease that expired is cleared and recorded once, with one retry used; the old holder then writes nothing', async () => {
      const name = newName();
      now = at('2027-04-01T03:00:00Z');
      const aStarted = deferred();
      let aReason;
      let call = 0;
      const def = task(name, async (ctx) => {
        call += 1;
        if (call === 1) {
          aStarted.resolve();
          await new Promise((r) => ctx.signal.addEventListener('abort', r, { once: true }));
          aReason = ctx.signal.reason;
          return { done: 2 };
        }
        return { done: 5 };
      });
      const a = runner('app:a');
      const b = runner('app:b');
      a.register(def);
      b.register(def);
      await a.ensureAsync(def);
      await due(name);
      const aTick = a.tick();
      await aStarted.promise;
      const aRunId = (await doc(name)).lease.runId;
      // A stalls: no heartbeat, and the lease runs out. B's check records it
      now = new Date(now.getTime() + 11 * MIN);
      notes.length = 0;
      await b.tick();
      let d = await doc(name);
      assert.equal(d.lease, null);
      assert.deepEqual(d.failures, { count: 1, retries: 1 }, 'one retry used');
      assert.equal(d.nextRunAt.toISOString(), '2027-04-01T04:11:00.000Z');
      assert.equal(d.lastRun.runId, aRunId);
      const cutOff = await TaskRun.findById(aRunId).lean();
      assert.equal(cutOff.status, 'interrupted');
      assert.equal(cutOff.reason, 'lease expired');
      assert.equal(notes.filter((n) => n.kind === 'notify').length, 1);
      // A wakes up: past its own deadline (or finding the lease gone) it
      // stops, and its end matches nothing
      await a.beatAsync();
      await aTick;
      assert.ok(['lease would expire', 'lease lost'].includes(aReason), aReason);
      assert.deepEqual(await doc(name), d, 'nothing written by the old holder');
      assert.equal((await TaskRun.findById(aRunId).lean()).reason, 'lease expired');
      assert.equal(await TaskRun.countDocuments({ task: name }), 1);
      // The retry, an hour later
      now = at('2027-04-01T04:11:00Z');
      await b.tick();
      const runs = await records(name);
      assert.equal(runs.length, 2);
      assert.equal(runs[1].trigger, 'retry');
      assert.equal(runs[1].status, 'ok');
      d = await doc(name);
      assert.deepEqual(d.failures, { count: 0, retries: 0 });
    });

    await t.test('a recovery does not clear a lease renewed after it was read as expired', async () => {
      const name = newName();
      now = at('2027-04-03T03:00:00Z');
      const aStarted = deferred();
      const def = task(name, async (ctx) => {
        aStarted.resolve();
        await new Promise((r) => ctx.signal.addEventListener('abort', r, { once: true }));
        return {};
      });
      const a = runner('app:a');
      a.register(def);
      await a.ensureAsync(def);
      await due(name);
      const aTick = a.tick();
      await aStarted.promise;
      const aRunId = (await doc(name)).lease.runId;
      now = new Date(now.getTime() + 11 * MIN);
      // B reads the lease as expired; the holder renews it just after
      // B's last read, before B's update
      let expiredReads = 0;
      const findById = (id) => ({
        lean: async () => {
          const d = await ScheduledTask.findById(id).lean();
          if (d && d.lease && d.lease.expiresAt < clock() && ++expiredReads === 2)
            await ScheduledTask.updateOne({ _id: id }, { $set: { 'lease.expiresAt': new Date(now.getTime() + 10 * MIN) } });
          return d;
        },
      });
      const proxy = new Proxy(ScheduledTask, {
        get: (target, prop) => (prop === 'findById' ? findById : typeof target[prop] === 'function' ? target[prop].bind(target) : target[prop]),
      });
      const b = createRunner({
        owner: 'app:b',
        clock,
        notifications: fakeNotifications,
        mailReady: () => true,
        options: { heartbeatMs: 0 },
        models: () => ({ ScheduledTask: proxy, TaskRun, AdminAudit: require(path.join(SRC, 'models', 'admin-audit')) }),
      });
      b.register(def);
      await b.tick();
      assert.equal(expiredReads, 2);
      const d = await doc(name);
      assert.equal(d.lease && d.lease.runId, aRunId, 'the renewed lease stays');
      assert.equal(await TaskRun.countDocuments({ _id: aRunId }), 0, 'not recorded as cut off');
      await a.stopAsync();
      await aTick;
    });

    await t.test('the forecast shown holds the known fields only', () => {
      const shown = tasks.forecastOf({
        comingUp: { 7: { warnings: 1, 'someone@example.test': 2 }, 12345: { warnings: 9 } },
        backlog: { accounts: 3, finished: true, extra: 4, busiestDayEmails: 'x' },
      });
      assert.deepEqual(Object.keys(shown.comingUp), ['7', '30', '90']);
      assert.deepEqual(shown.comingUp[7], { warnings: 1 });
      assert.deepEqual(shown.comingUp[30], {});
      assert.deepEqual(shown.backlog, { accounts: 3, finished: true });
    });

    await t.test('runs cut off again and again use the retries once each, then wait for the run time', async () => {
      const name = newName();
      now = at('2027-04-11T03:00:00Z');
      const r = runner('app:a');
      r.register(task(name, async () => ({})));
      await r.ensureAsync(r.get(name));
      await ScheduledTask.updateOne({ _id: name }, { $set: { enabled: true, nextRunAt: at('2027-04-12T03:00:00Z') } });
      const crash = (runId) =>
        ScheduledTask.updateOne({ _id: name }, { $set: { lease: { owner: 'app:gone', runId, mode: 'apply', trigger: 'schedule', startedAt: clock(), heartbeatAt: clock(), expiresAt: new Date(now.getTime() - 1) } } });
      const seen = [];
      for (const runId of ['c0ffee0000000001', 'c0ffee0000000002', 'c0ffee0000000003']) {
        await crash(runId);
        await r.tick();
        const d = await doc(name);
        seen.push([d.failures.count, d.failures.retries, d.nextRunAt.toISOString()]);
        now = new Date(now.getTime() + MIN);
      }
      assert.deepEqual(seen, [
        [1, 1, '2027-04-11T04:00:00.000Z'],
        [2, 2, '2027-04-11T04:01:00.000Z'],
        [3, 0, '2027-04-12T03:00:00.000Z'],
      ]);
      assert.equal(await TaskRun.countDocuments({ task: name, reason: 'lease expired' }), 3);
    });

    await t.test('the old holder finishing while the take-over is still writing its record: the record is the take-over\'s', async () => {
      const name = newName();
      now = at('2027-04-12T03:00:00Z');
      const aStarted = deferred();
      const aFinish = deferred();
      const def = task(name, async (ctx) => {
        aStarted.resolve();
        await aFinish.promise;
        return { done: 9 };
      });
      const a = runner('app:a');
      const b = runner('app:b');
      a.register(def);
      b.register(def);
      await a.ensureAsync(def);
      await due(name);
      const aTick = a.tick();
      await aStarted.promise;
      const aRunId = (await doc(name)).lease.runId;
      now = new Date(now.getTime() + 11 * MIN);
      // Hold the take-over's record insert until A has finished
      const realCreate = TaskRun.create;
      const insertGate = deferred();
      let held = false;
      TaskRun.create = async function (record, ...rest) {
        // Only the take-over's own insert is held: A may copy the same
        // record from the task's document meanwhile
        if (!held && record && record._id === aRunId && record.reason === 'lease expired') {
          held = true;
          aFinish.resolve();
          await aTick;
          await insertGate.promise;
        }
        return realCreate.call(this, record, ...rest);
      };
      try {
        const bTick = b.tick();
        // A has finished; its end matched nothing
        await aTick;
        // A may have copied the take-over's record from the task's document
        const early = await TaskRun.findById(aRunId).lean();
        assert.ok(!early || early.reason === 'lease expired', 'A wrote no record of its own');
        insertGate.resolve();
        await bTick;
      } finally {
        TaskRun.create = realCreate;
      }
      const run = await TaskRun.findById(aRunId).lean();
      assert.equal(run.status, 'interrupted');
      assert.equal(run.reason, 'lease expired');
      const d = await doc(name);
      assert.equal(d.lastRun.status, 'interrupted');
      assert.deepEqual(d.failures, { count: 1, retries: 1 });
    });

    await t.test('a heartbeat that hangs: the run stops by its own deadline before its next side effect', async () => {
      const name = newName();
      now = at('2027-04-13T03:00:00Z');
      const started = deferred();
      let effects = 0;
      let stoppedAt = null;
      const r = runner('app:a');
      r.register(task(name, async (ctx) => {
        started.resolve();
        for (;;) {
          await new Promise((res) => setTimeout(res, 2));
          if (!ctx.live()) {
            stoppedAt = clock();
            return { effects };
          }
          effects += 1;
        }
      }));
      await r.ensureAsync(r.get(name));
      await due(name);
      const real = ScheduledTask.updateOne;
      const hung = [];
      ScheduledTask.updateOne = function (filter, update, ...rest) {
        if (update && update.$set && update.$set['lease.heartbeatAt']) return new Promise((res) => hung.push(res));
        return real.call(this, filter, update, ...rest);
      };
      try {
        const ticking = r.tick();
        await started.promise;
        now = new Date(now.getTime() + MIN);
        r.beatAsync();
        await new Promise((res) => setTimeout(res, 20));
        assert.equal(stoppedAt, null, 'still running a minute in');
        // Eight minutes since the last renewal: past leaseMs less the margin
        now = new Date(now.getTime() + 7 * MIN);
        await ticking;
      } finally {
        ScheduledTask.updateOne = real;
        for (const res of hung) res({ matchedCount: 1 });
      }
      assert.equal(stoppedAt.toISOString(), '2027-04-13T03:08:00.000Z');
      const [run] = await records(name);
      assert.equal(run.status, 'interrupted');
      assert.equal(run.reason, 'lease would expire');
    });

    await t.test('a schedule change, or off and on again, while a run ends: the next run follows the settings as they are', async () => {
      for (const change of ['hour', 'off-on']) {
        const name = newName();
        now = at('2027-04-14T03:00:00Z');
        const r = runner('app:a');
        let armed = false;
        r.register(task(name, async () => {
          armed = true;
          return { done: 1 };
        }));
        await r.ensureAsync(r.get(name));
        await due(name);
        const realFind = ScheduledTask.findById;
        ScheduledTask.findById = function (...args) {
          const query = realFind.apply(this, args);
          if (!armed) return query;
          armed = false;
          return {
            lean: async () => {
              const stale = await query.lean();
              // The admin acts after the end read the settings
              if (change === 'hour') await r.setHourAsync(name, { hourUtc: 5, version: stale.version, by: 'admin-user' });
              else {
                await r.setEnabledAsync(name, { enabled: false, version: stale.version, by: 'admin-user' });
                await r.setEnabledAsync(name, { enabled: true, version: stale.version + 1, by: 'admin-user' });
              }
              return stale;
            },
          };
        };
        try {
          await r.tick();
        } finally {
          ScheduledTask.findById = realFind;
        }
        const d = await doc(name);
        assert.equal(d.enabled, true, change);
        assert.equal(d.lease, null, change);
        assert.equal(d.nextRunAt.toISOString(), change === 'hour' ? '2027-04-14T05:00:00.000Z' : '2027-04-15T03:00:00.000Z', change);
        assert.equal((await records(name))[0].status, 'ok');
      }
    });

    await t.test('the run records and the audit entries expire: both TTL indexes exist', async () => {
      const AdminAudit = require(path.join(SRC, 'models', 'admin-audit'));
      await TaskRun.createIndexes();
      await AdminAudit.createIndexes();
      const ttl = async (model) =>
        (await model.collection.indexes()).filter((i) => typeof i.expireAfterSeconds === 'number').map((i) => [Object.keys(i.key)[0], i.expireAfterSeconds]);
      assert.deepEqual(await ttl(TaskRun), [['finishedAt', 400 * 24 * 60 * 60]]);
      assert.deepEqual(await ttl(AdminAudit), [['at', 2 * 365 * 24 * 60 * 60]]);
    });

    await t.test('heartbeat writes failing: the run stops before its lease could expire', async () => {
      const name = newName();
      now = at('2027-04-02T03:00:00Z');
      const started = deferred();
      const r = runner('app:a');
      r.register(task(name, async (ctx) => {
        started.resolve();
        await new Promise((res) => ctx.signal.addEventListener('abort', res, { once: true }));
        return {};
      }));
      await r.ensureAsync(r.get(name));
      await due(name);
      const ticking = r.tick();
      await started.promise;
      const real = ScheduledTask.updateOne;
      ScheduledTask.updateOne = function (filter, update, ...rest) {
        if (update && update.$set && update.$set['lease.heartbeatAt']) return Promise.reject(new Error('database went away'));
        return real.call(this, filter, update, ...rest);
      };
      try {
        now = new Date(now.getTime() + 7 * MIN);
        await r.beatAsync();
        assert.equal(r.running !== null, true, 'still running at 7 minutes');
        now = new Date(now.getTime() + 1 * MIN);
        await r.beatAsync();
      } finally {
        ScheduledTask.updateOne = real;
      }
      await ticking;
      const [run] = await records(name);
      assert.equal(run.status, 'interrupted');
      assert.equal(run.reason, 'lease would expire');
    });

    await t.test('a run lasting the whole sending window keeps its lease throughout', async () => {
      const name = newName();
      now = at('2027-04-03T03:00:00Z');
      const started = deferred();
      const release = deferred();
      const def = task(name, async () => {
        started.resolve();
        await release.promise;
        return { sent: 160 };
      });
      const a = runner('app:a');
      const b = runner('app:b');
      a.register(def);
      b.register(def);
      await a.ensureAsync(def);
      await due(name);
      const ticking = a.tick();
      await started.promise;
      for (let minute = 1; minute <= 4 * 60; minute++) {
        now = new Date(now.getTime() + MIN);
        await a.beatAsync();
        if (minute % 30 === 0) {
          await b.tick();
          const d = await doc(name);
          assert.equal(d.lease.owner, 'app:a', 'still held after ' + minute + ' minutes');
          assert.ok(d.lease.expiresAt > clock());
        }
      }
      release.resolve();
      await ticking;
      const runs = await records(name);
      assert.equal(runs.length, 1);
      assert.equal(runs[0].status, 'ok');
    });

    await t.test('shutdown during a run (waiting for a send slot): interrupted, released, still due, no alert; a fresh runner carries on', async () => {
      const name = newName();
      now = at('2027-04-04T03:00:00Z');
      const started = deferred();
      let calls = 0;
      const def = task(name, async (ctx) => {
        calls += 1;
        if (calls === 1) {
          started.resolve();
          ctx.progress({ sent: 4 });
          await sleepAsync(60 * MIN, ctx.signal);
          return { sent: 4 };
        }
        return { sent: 6 };
      });
      const a = runner('app:a');
      a.register(def);
      await a.ensureAsync(def);
      await due(name);
      const dueAt = (await doc(name)).nextRunAt;
      notes.length = 0;
      const ticking = a.tick();
      await started.promise;
      const t0 = Date.now();
      await a.stopAsync();
      await ticking;
      assert.ok(Date.now() - t0 < 2000, 'stopped at once');
      const [run] = await records(name);
      assert.equal(run.status, 'interrupted');
      assert.equal(run.reason, 'app stopped');
      assert.deepEqual(run.counts, { sent: 4 });
      const d = await doc(name);
      assert.equal(d.lease, null);
      assert.equal(d.nextRunAt.toISOString(), dueAt.toISOString(), 'still due');
      assert.deepEqual(d.failures, { count: 0, retries: 0 });
      assert.equal(notes.length, 0, 'no alert for a shutdown');
      const fresh = runner('app:fresh');
      fresh.register(def);
      await fresh.tick();
      assert.equal(calls, 2);
      assert.deepEqual((await records(name)).map((x) => x.status).sort(), ['interrupted', 'ok']);
    });

    await t.test('shutdown while a run is being claimed: it is recorded as stopped before anything is done, and stays due', async () => {
      const name = newName();
      now = at('2027-04-15T03:00:00Z');
      let calls = 0;
      const a = runner('app:a');
      a.register(task(name, async () => {
        calls += 1;
        return {};
      }));
      await a.ensureAsync(a.get(name));
      await due(name);
      const dueAt = (await doc(name)).nextRunAt;
      const realClaim = ScheduledTask.findOneAndUpdate;
      const claimed = deferred();
      const gate = deferred();
      ScheduledTask.findOneAndUpdate = function (...args) {
        const query = realClaim.apply(this, args);
        if (!(args[1] && args[1].$set && args[1].$set.lease)) return query;
        return {
          lean: async () => {
            const before = await query.lean();
            claimed.resolve();
            await gate.promise;
            return before;
          },
        };
      };
      try {
        const ticking = a.tick();
        await claimed.promise;
        const stopping = a.stopAsync();
        gate.resolve();
        await stopping;
        await ticking;
      } finally {
        ScheduledTask.findOneAndUpdate = realClaim;
      }
      assert.equal(calls, 0, 'the task never started');
      const [run] = await records(name);
      assert.equal(run.status, 'interrupted');
      assert.equal(run.reason, 'app stopped');
      const d = await doc(name);
      assert.equal(d.lease, null);
      assert.equal(d.nextRunAt.toISOString(), dueAt.toISOString());
    });

    await t.test('shutdown during an email or a deletion that cannot stop in time: the lease is left to expire, nothing more is done', async () => {
      const name = newName();
      now = at('2027-04-16T03:00:00Z');
      const inFlight = deferred();
      const finishSend = deferred();
      let effects = 0;
      const a = runner('app:a', { options: { stopWaitMs: 50 } });
      a.register(task(name, async (ctx) => {
        if (!ctx.live()) return {};
        effects += 1;
        inFlight.resolve();
        // An SMTP submission (or a deletion) that does not listen to the signal
        await finishSend.promise;
        if (!ctx.live()) return { effects };
        effects += 1;
        return { effects };
      }));
      await a.ensureAsync(a.get(name));
      await due(name);
      const ticking = a.tick();
      await inFlight.promise;
      await a.stopAsync();
      // Timed out: the lease is still held, nothing recorded yet
      const held = await doc(name);
      assert.ok(held.lease, 'not released while work is in flight');
      assert.equal(await TaskRun.countDocuments({ task: name }), 0);
      finishSend.resolve();
      await ticking;
      assert.equal(effects, 1, 'no side effect after the stop');
    });

    await t.test('a failed run is retried after an hour, twice, then waits for its run time; each failure alerts', async () => {
      const name = newName();
      now = at('2027-04-05T03:00:00Z');
      const r = runner('app:a');
      r.register(task(name, async () => {
        throw new TypeError('something broke for someone@example.test');
      }));
      await r.ensureAsync(r.get(name));
      await due(name);
      notes.length = 0;
      await r.tick();
      let d = await doc(name);
      assert.equal(d.nextRunAt.toISOString(), '2027-04-05T04:00:00.000Z');
      assert.deepEqual(d.failures, { count: 1, retries: 1 });
      now = at('2027-04-05T04:00:00Z');
      await r.tick();
      d = await doc(name);
      assert.equal(d.nextRunAt.toISOString(), '2027-04-05T05:00:00.000Z');
      now = at('2027-04-05T05:00:00Z');
      await r.tick();
      d = await doc(name);
      assert.equal(d.nextRunAt.toISOString(), '2027-04-06T03:00:00.000Z');
      assert.deepEqual(d.failures, { count: 3, retries: 0 });
      const runs = await records(name);
      assert.deepEqual(runs.map((x) => x.trigger), ['schedule', 'retry', 'retry']);
      assert.deepEqual(runs.map((x) => x.reason), ['unexpected error', 'unexpected error', 'unexpected error'], 'a fixed text, never the message');
      assert.ok(!JSON.stringify(runs).includes('example.test'));
      assert.equal(notes.filter((n) => n.kind === 'notify').length, 3);
      assert.deepEqual(notes.map((n) => n.facts && n.facts.failures), [1, 2, 3]);
    });

    await t.test('mail settings missing: switching on refused; a run refused, recorded and alerted; a dry run works', async () => {
      const name = newName();
      now = at('2027-04-06T03:00:00Z');
      let calls = 0;
      const r = runner('app:a', { mailReady: () => false });
      r.register(task(name, async () => ({ items: ++calls }), { needs: ['mail'] }));
      await r.ensureAsync(r.get(name));
      await assert.rejects(r.setEnabledAsync(name, { enabled: true, version: 0, by: 'admin-user' }), (e) => e instanceof TaskRequestError && e.status === 409);
      assert.equal((await doc(name)).enabled, false);
      await due(name);
      notes.length = 0;
      await r.tick();
      assert.equal(calls, 0);
      const [run] = await records(name);
      assert.equal(run.status, 'refused');
      assert.equal(run.reason, 'no mail settings');
      assert.equal(notes[0].kind, 'notify');
      assert.equal(notes[0].facts.reason, 'no mail settings');
      await r.requestRunAsync(name, { mode: 'dry', by: 'admin-user' });
      await r.tick();
      assert.equal(calls, 1);
      const dry = (await records(name)).find((x) => x.mode === 'dry');
      assert.equal(dry.status, 'ok');
    });

    await t.test('a cap that does not parse refuses the run (bad limit)', async () => {
      const name = newName();
      now = at('2027-04-07T03:00:00Z');
      const r = runner('app:a');
      r.register(task(name, async () => ({}), { limits: () => { throw new tasks.LimitError('INACTIVE_SEND_PER_HOUR must be a whole number from 1 upwards'); } }));
      await r.ensureAsync(r.get(name));
      await due(name);
      await r.tick();
      const [run] = await records(name);
      assert.equal(run.status, 'refused');
      assert.equal(run.reason, 'bad limit');
      const status = await r.statusAsync();
      assert.match(status.tasks.find((x) => x.name === name).limitError, /INACTIVE_SEND_PER_HOUR/);
    });

    await t.test('run records are trimmed to 100 per task; one task does not trim another', async () => {
      const busy = newName();
      const quiet = newName();
      const old = [];
      for (let i = 0; i < 105; i++)
        old.push({ _id: busy + '-old-' + i, task: busy, mode: 'apply', trigger: 'schedule', status: 'ok', startedAt: new Date(at('2026-01-01').getTime() + i * MIN), finishedAt: new Date(at('2026-01-01').getTime() + i * MIN) });
      for (let i = 0; i < 3; i++)
        old.push({ _id: quiet + '-old-' + i, task: quiet, mode: 'apply', trigger: 'schedule', status: 'ok', startedAt: at('2025-01-01'), finishedAt: at('2025-01-01') });
      await TaskRun.insertMany(old);
      now = at('2027-04-08T03:00:00Z');
      const r = runner('app:a');
      r.register(task(busy, async () => ({ items: 1 })));
      r.register(task(quiet, async () => ({ items: 1 })));
      await r.ensureAsync(r.get(busy));
      await r.ensureAsync(r.get(quiet));
      await due(busy);
      await r.tick();
      assert.equal(await TaskRun.countDocuments({ task: busy }), 100);
      assert.equal(await TaskRun.countDocuments({ task: busy, startedAt: { $gte: at('2027-01-01') } }), 1, 'the newest kept');
      assert.equal(await TaskRun.countDocuments({ task: quiet }), 3);
    });

    await t.test('records and the status hold counts and fixed texts only', async () => {
      const name = newName();
      now = at('2027-04-09T03:00:00Z');
      const r = runner('app:a');
      r.register(task(name, async () => ({ sent: 2, who: 'someone@example.test', id: { $oid: 'x' } })));
      await r.ensureAsync(r.get(name));
      await due(name);
      await r.tick();
      const [run] = await records(name);
      assert.deepEqual(run.counts, { sent: 2 });
      const status = JSON.stringify(await r.statusAsync());
      assert.ok(!status.includes('someone@example.test'));
    });

    await t.test('the event loop stays free during a run over a few thousand accounts', async () => {
      const job = require(path.join(SRC, 'services', 'inactive-accounts'));
      const { Account } = fixtures;
      const docs = [];
      for (let i = 0; i < 3000; i++)
        docs.push({ username: 'loop-' + i + '-' + Date.now().toString(36), email: 'loop-' + i + '@example.test', isVerified: true, created: at('2019-01-01'), active: true });
      const inserted = await Account.collection.insertMany(docs);
      const ids = Object.values(inserted.insertedIds);
      let worst = 0;
      let last = Date.now();
      const timer = setInterval(() => {
        const t1 = Date.now();
        worst = Math.max(worst, t1 - last - 10);
        last = t1;
      }, 10);
      try {
        const limits = { perHour: 40, windowStart: 180, windowEnd: 420, maxEmails: 160, maxDeletions: 50 };
        const scope = { _id: { $in: ids } };
        const counts = await job.runAsync({ now: at('2027-12-01T03:00Z'), limits, scope });
        assert.equal(counts.checked, 3000);
        assert.equal(counts.warnings, 160);
        assert.equal(counts.deferredWarnings, 2840);
        const forecast = await job.forecastAsync({ now: at('2027-12-01T03:00Z'), limits, scope });
        assert.equal(forecast.backlog.accounts, 3000);
      } finally {
        clearInterval(timer);
        await Account.collection.deleteMany({ _id: { $in: ids } });
      }
      assert.ok(worst < 100, 'a 10 ms timer was ' + worst + ' ms late');
    });
  } finally {
    await ScheduledTask.deleteMany({ _id: /^test-task-/ });
    await TaskRun.deleteMany({ task: /^test-task-/ });
  }
};
