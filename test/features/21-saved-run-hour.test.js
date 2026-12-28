'use strict';
// The unused-account task uses the run hour saved for it: the runner
// passes the saved hour to the task, and the task rounds deletion days up
// to that hour. The forecast stops when the run is stopped.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { fixtures, SRC }) => {
  const tasks = require(path.join(SRC, 'services', 'scheduled-tasks'));
  const job = require(path.join(SRC, 'services', 'inactive-accounts'));
  const unused = require(path.join(SRC, 'services', 'tasks', 'inactive-accounts'));
  const ScheduledTask = require(path.join(SRC, 'models', 'scheduled-task'));
  const TaskRun = require(path.join(SRC, 'models', 'task-run'));
  const now = new Date('2027-03-01T02:00:00Z');
  const quiet = { notify: async () => {}, resolve: async () => {} };

  await t.test('the runner gives the task the saved run hour', async () => {
    const name = 'saved-hour-' + Date.now().toString(36);
    const seen = [];
    const runner = tasks.createRunner({ clock: () => new Date(now), notifications: quiet, options: { heartbeatMs: 0 } });
    runner.register({ name, title: 'T', description: 'T', hourUtc: 3, run: async (ctx) => (seen.push(ctx.hourUtc), {}) });
    try {
      await runner.tick();
      await ScheduledTask.updateOne({ _id: name }, { $set: { enabled: true, hourUtc: 5, nextRunAt: new Date(now) } });
      await runner.tick();
      assert.deepEqual(seen, [5]);
    } finally {
      await ScheduledTask.deleteOne({ _id: name });
      await TaskRun.deleteMany({ task: name });
    }
  });

  await t.test('deletion days are rounded up to the saved hour', () => {
    const settings = unused.settingsFor({ hourUtc: 5 });
    assert.equal(settings.runHourUtc, 5);
    assert.equal(settings.months, job.SETTINGS.months);
    assert.equal(unused.settingsFor({}).runHourUtc, job.SETTINGS.runHourUtc);
    const day = job.warnDeleteOn(new Date('2028-06-01T04:00:00Z'), new Date('2028-05-01T00:00:00Z'), settings);
    assert.equal(day.toISOString(), '2028-06-01T05:00:00.000Z');
  });

  await t.test('the task passes the saved hour and the stop signal to the forecast', async () => {
    const saved = job.forecastAsync;
    let given;
    job.forecastAsync = async (options) => ((given = options), { comingUp: {}, backlog: {} });
    try {
      const signal = new AbortController().signal;
      await unused.task.forecast({ clock: () => new Date(now), limits: {}, signal, hourUtc: 6 });
      assert.equal(given.signal, signal);
      assert.equal(given.settings.runHourUtc, 6);
    } finally {
      job.forecastAsync = saved;
    }
  });

  await t.test('a stopped forecast reads no further', async () => {
    const accounts = [];
    for (let i = 0; i < 3; i++)
      accounts.push(await fixtures.createUser({ created: new Date('2020-01-01') }));
    const scope = { _id: { $in: accounts.map((a) => a._id) } };
    const controller = new AbortController();
    controller.abort('app stopped');
    const forecast = await job.forecastAsync({ now: new Date('2028-06-01T00:00:00Z'), scope, signal: controller.signal });
    assert.equal(forecast.backlog.accounts, 0);
    const whole = await job.forecastAsync({ now: new Date('2028-06-01T00:00:00Z'), scope });
    assert.equal(whole.backlog.accounts, 3);
    await fixtures.Account.deleteMany(scope);
  });
};
