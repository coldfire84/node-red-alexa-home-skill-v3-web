'use strict';
// The scheduled task runner keeps every run's record: the record is kept
// in the task's document in the same update that releases the lease, and
// copied to the history by the next check if the process stopped in
// between. Alerts are not waited for by the run and have a time limit.
// The unused-account job checks the lease and the stop signal after each
// database wait before an email. On shutdown the runner stops before the
// database connection is closed.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { fixtures, SRC }) => {
  const tasks = require(path.join(SRC, 'services', 'scheduled-tasks'));
  const job = require(path.join(SRC, 'services', 'inactive-accounts'));
  const shutdown = require(path.join(SRC, 'loaders', 'shutdown'));
  const ScheduledTask = require(path.join(SRC, 'models', 'scheduled-task'));
  const TaskRun = require(path.join(SRC, 'models', 'task-run'));
  const { Account } = fixtures;
  const now = new Date('2027-05-01T03:00:00Z');
  const clock = () => new Date(now);
  let count = 0;
  const newName = () => 'recorded-task-' + ++count + '-' + Date.now().toString(36);
  const quiet = { notify: async () => {}, resolve: async () => {} };
  const clean = (name) => Promise.all([ScheduledTask.deleteOne({ _id: name }), TaskRun.deleteMany({ task: name })]);

  await t.test('a process stopping after the lease is released: the next check writes the run record', async () => {
    const name = newName();
    const runner = tasks.createRunner({ clock, notifications: quiet, options: { heartbeatMs: 0 } });
    runner.register({ name, title: 'T', description: 'T', hourUtc: 3, run: async () => ({ items: 4 }) });
    const create = TaskRun.create;
    try {
      await runner.ensureAsync(runner.get(name));
      await ScheduledTask.updateOne({ _id: name }, { $set: { enabled: true, nextRunAt: clock() } });
      // The history write fails, as if the process stopped there
      TaskRun.create = async () => {
        throw new Error('process stopped');
      };
      await runner.tick();
      TaskRun.create = create;
      let doc = await ScheduledTask.findById(name).lean();
      assert.equal(doc.lease, null, 'released');
      assert.equal(doc.unrecorded.status, 'ok');
      assert.equal(await TaskRun.countDocuments({ task: name }), 0);
      // The next check (any process) copies it
      await runner.tick();
      const runs = await TaskRun.find({ task: name }).lean();
      assert.equal(runs.length, 1);
      assert.equal(runs[0].status, 'ok');
      assert.equal(runs[0].counts.items, 4);
      doc = await ScheduledTask.findById(name).lean();
      assert.equal(doc.unrecorded, null);
    } finally {
      TaskRun.create = create;
      await clean(name);
    }
  });

  await t.test('an alert that never answers does not hold up the run; it is given up after its time limit', async () => {
    const name = newName();
    const pending = [];
    const stuck = {
      notify: () => new Promise((resolve) => pending.push(resolve)),
      resolve: () => new Promise((resolve) => pending.push(resolve)),
    };
    const runner = tasks.createRunner({ clock, notifications: stuck, options: { heartbeatMs: 0, alertMs: 50 } });
    runner.register({ name, title: 'T', description: 'T', hourUtc: 3, run: async () => ({}) });
    try {
      await runner.ensureAsync(runner.get(name));
      await ScheduledTask.updateOne({ _id: name }, { $set: { enabled: true, nextRunAt: clock() } });
      const started = Date.now();
      await runner.tick();
      assert.equal(pending.length, 1, 'the alert was started');
      assert.equal((await TaskRun.findOne({ task: name }).lean()).status, 'ok', 'recorded without waiting');
      await runner.alertsSettledAsync();
      assert.ok(Date.now() - started < 2000);
    } finally {
      await clean(name);
    }
  });

  await t.test('the lease lost during the wait at the hand-off: no email', async () => {
    const u = await fixtures.createUser();
    await Account.collection.updateOne({ _id: u._id }, { $set: { created: new Date('2026-01-01'), lastSeen: { portal: new Date('2027-01-01') } } });
    const sent = [];
    const mailer = { send: (to, from, subject, text, html, cb) => (sent.push(to), cb(true)) };
    // Holds for the slot, then is lost by the hand-off
    let checks = 0;
    const live = () => ++checks <= 1;
    const c = await job.runAsync({ apply: true, now: new Date('2028-06-01T03:00:00Z'), mailer, live, scope: { _id: u._id } });
    assert.equal(sent.length, 0);
    assert.equal(c.warnings, 0);
    const after = await Account.findById(u._id).lean();
    assert.equal((after.inactivity || {}).warnedAt, undefined);
    assert.equal((after.inactivity || {}).sending, undefined, 'the claim is released');
    // Stopped by the signal at the same point: no email either
    const controller = new AbortController();
    const stopping = { send: (to, from, subject, text, html, cb) => (sent.push(to), cb(true)) };
    let reads = 0;
    const live2 = () => {
      if (++reads === 2) controller.abort('app stopped');
      return true;
    };
    await job.runAsync({ apply: true, now: new Date('2028-06-01T03:00:00Z'), mailer: stopping, live: live2, signal: controller.signal, scope: { _id: u._id } });
    assert.equal(sent.length, 0);
    await Account.deleteOne({ _id: u._id });
  });

  await t.test('shutdown: the database is closed only after the runner has stopped', async () => {
    const order = [];
    await shutdown.shutdownAsync({
      tasks: [async () => {
        await new Promise((resolve) => setTimeout(resolve, 30));
        order.push('runner stopped');
      }],
      budgetMs: 1000,
      close: async () => order.push('database closed'),
    });
    assert.deepEqual(order, ['runner stopped', 'database closed']);
  });
};
