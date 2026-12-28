'use strict';
// Paced sending for the unused-account task: the mail outcome classes, the
// caps from the environment, the pace (slots, window, budget), a run that
// meets a full backlog, a provider limit part way, addresses that refuse
// the warning, and the backlog forecast against runs day by day.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { fixtures, SRC }) => {
  const job = require(path.join(SRC, 'services', 'inactive-accounts'));
  const task = require(path.join(SRC, 'services', 'tasks', 'inactive-accounts'));
  const pace = require(path.join(SRC, 'services', 'mail-pace'));
  const Mailer = require(path.join(SRC, 'services', 'mail-outcome'));
  const { LimitError } = require(path.join(SRC, 'services', 'scheduled-tasks'));
  const { Account } = fixtures;
  const at = (s) => new Date(s);
  const MIN = 60 * 1000;
  const DAY = 24 * 60 * MIN;

  // A clock moved by the pace's waits instead of real time
  function fakeTime(start) {
    let now = at(start).getTime();
    return {
      clock: () => new Date(now),
      sleep: async (ms) => {
        now += ms;
      },
      set: (s) => {
        now = at(s).getTime();
      },
      get now() {
        return new Date(now);
      },
    };
  }
  // A mailer answering with an outcome per send (true: accepted)
  function mailer(answer = () => true) {
    const sent = [];
    return {
      sent,
      send(to, from, subject, text, html, callback) {
        const n = sent.length + 1;
        const r = answer(to, n);
        sent.push({ to, subject, ok: r === true });
        if (r === true) callback(true);
        else callback(false, { outcome: r });
      },
    };
  }
  async function unused(n, fields = {}) {
    const docs = [];
    for (let i = 0; i < n; i++) {
      const u = await fixtures.createUser();
      docs.push(u._id);
    }
    await Account.collection.updateMany(
      { _id: { $in: docs } },
      { $set: Object.assign({ created: at('2026-01-01'), lastSeen: { portal: at('2027-01-01') } }, fields) }
    );
    return docs;
  }
  const scopeOf = (ids) => ({ _id: { $in: ids } });

  await t.test('mail outcomes: 4xx is a limit, 5.1.x and 5.2.x refuse the address, login failures make mail unavailable', () => {
    const o = (responseCode, response, code) => Mailer.outcomeOf({ responseCode, response, code });
    assert.equal(o(421, '421 4.7.0 Try again later'), 'limit');
    assert.equal(o(450, '450 4.2.1 Mailbox busy'), 'limit');
    assert.equal(o(550, '550 5.1.1 User unknown'), 'refused');
    assert.equal(o(552, '552 5.2.2 Mailbox full'), 'refused');
    assert.equal(o(554, '554 5.7.1 Daily sending limit exceeded'), 'limit');
    assert.equal(o(550, '550 Rejected'), 'limit');
    assert.equal(o(550, '550 Rejected', 'EENVELOPE'), 'refused');
    assert.equal(o(535, '535 5.7.8 Authentication failed', 'EAUTH'), 'unavailable');
    assert.equal(Mailer.outcomeOf({ code: 'ECONNECTION' }), 'unavailable');
    assert.equal(Mailer.outcomeOf(new Error('socket hang up')), 'unavailable');
    assert.equal(Mailer.outcomeOf(undefined), 'unavailable');
  });

  await t.test('caps from the environment: defaults, overrides, and values that refuse the run', () => {
    assert.deepEqual(task.limitsFrom({}), { windowStart: 180, windowEnd: 420, perHour: 40, maxDeletions: 50, maxEmails: 160 });
    assert.deepEqual(task.limitsFrom({ INACTIVE_SEND_WINDOW: '01:30-02:30', INACTIVE_SEND_PER_HOUR: '10', INACTIVE_MAX_DELETIONS: '5' }), {
      windowStart: 90,
      windowEnd: 150,
      perHour: 10,
      maxDeletions: 5,
      maxEmails: 10,
    });
    const bad = [
      { INACTIVE_SEND_WINDOW: '07:00-03:00' },
      { INACTIVE_SEND_WINDOW: '03:00-03:00' },
      { INACTIVE_SEND_WINDOW: '3:00-7:00' },
      { INACTIVE_SEND_WINDOW: '22:00-24:00' },
      { INACTIVE_SEND_WINDOW: '' },
      { INACTIVE_SEND_PER_HOUR: '0' },
      { INACTIVE_SEND_PER_HOUR: '-5' },
      { INACTIVE_SEND_PER_HOUR: '2.5' },
      { INACTIVE_SEND_PER_HOUR: '1e3' },
      { INACTIVE_SEND_PER_HOUR: '' },
      { INACTIVE_MAX_DELETIONS: 'lots' },
      { INACTIVE_MAX_DELETIONS: '0' },
    ];
    for (const env of bad) assert.throws(() => task.limitsFrom(env), LimitError, JSON.stringify(env));
    assert.throws(() => task.limitsFrom({ INACTIVE_SEND_PER_HOUR: 'x' }), /INACTIVE_SEND_PER_HOUR/);
    assert.throws(() => task.limitsFrom({ INACTIVE_SEND_WINDOW: 'x' }), /INACTIVE_SEND_WINDOW/);
  });

  await t.test('the pace: no slot before the window, one every 3600/perHour seconds, none after it or past the budget', async () => {
    const time = fakeTime('2028-06-01T02:00:00Z');
    const limits = { perHour: 40, windowStart: 180, windowEnd: 420, maxEmails: 160 };
    const p = pace.createPace(limits, time);
    assert.equal(p.budget, 160);
    const slots = [];
    while (await p.slotAsync()) slots.push(time.now.toISOString());
    assert.equal(slots.length, 160);
    assert.equal(slots[0], '2028-06-01T03:00:00.000Z', 'waits for the window');
    assert.equal(slots[1], '2028-06-01T03:01:30.000Z', '90 seconds apart');
    assert.ok(slots.at(-1) < '2028-06-01T07:00:00.000Z');
    // A smaller cap; a slot given back
    const q = pace.createPace(Object.assign({}, limits, { maxEmails: 2 }), fakeTime('2028-06-01T03:00:00Z'));
    assert.equal(await q.slotAsync(), true);
    q.giveBack();
    assert.equal(await q.slotAsync(), true);
    assert.equal(await q.slotAsync(), true);
    assert.equal(await q.slotAsync(), false);
    // Started after the window: no slot
    const late = pace.createPace(limits, fakeTime('2028-06-01T07:00:00Z'));
    assert.equal(await late.slotAsync(), false);
    // An aborted wait: no slot, at once
    const c = new AbortController();
    c.abort();
    assert.equal(await pace.createPace(limits, fakeTime('2028-06-01T02:00:00Z')).slotAsync(c.signal), false);
    assert.equal(pace.hourInWindow(3, limits), true);
    assert.equal(pace.hourInWindow(6, limits), true);
    assert.equal(pace.hourInWindow(7, limits), false);
    assert.equal(pace.hourInWindow(2, limits), false);
  });

  await t.test('a full backlog: 160 warnings sent through the window, the rest wait, nothing sent outside it', async () => {
    const ids = await unused(200);
    const time = fakeTime('2028-06-01T03:00:00Z');
    const m = mailer();
    const limits = task.limitsFrom({});
    const counts = await job.runAsync({ apply: true, clock: time.clock, sleep: time.sleep, mailer: m, limits, scope: scopeOf(ids) });
    assert.equal(counts.warnings, 160);
    assert.equal(counts.deferredWarnings, 40);
    assert.equal(m.sent.length, 160);
    assert.ok(time.now < at('2028-06-01T07:00:00Z'));
    assert.equal(await Account.countDocuments({ _id: { $in: ids }, 'inactivity.warnedAt': { $exists: true } }), 160);
    // Each deletion day comes from that account's own warning time
    const warned = await Account.find({ _id: { $in: ids }, 'inactivity.warnedAt': { $exists: true } }).lean();
    for (const a of warned) {
      const day = Math.ceil((a.inactivity.warnedAt.getTime() + 30 * DAY) / DAY) * DAY;
      assert.equal(a.inactivity.deleteOn.getTime(), Math.max(day, at('2028-06-02').getTime()));
    }
    await Account.deleteMany({ _id: { $in: ids } });
  });

  await t.test('a provider limit part way: the run stops at once and fails with mail limit; the rest wait for the next run', async () => {
    const ids = await unused(10);
    const time = fakeTime('2028-06-01T03:00:00Z');
    const m = mailer((to, n) => (n <= 4 ? true : 'limit'));
    const limits = task.limitsFrom({});
    await assert.rejects(
      job.runAsync({ apply: true, clock: time.clock, sleep: time.sleep, mailer: m, limits, scope: scopeOf(ids) }),
      (e) => {
        assert.equal(e.reason, 'mail limit');
        assert.equal(e.counts.warnings, 4);
        return true;
      }
    );
    assert.equal(m.sent.length, 5, 'nothing after the limit');
    assert.equal(await Account.countDocuments({ _id: { $in: ids }, 'inactivity.warnedAt': { $exists: true } }), 4);
    assert.equal(await Account.countDocuments({ _id: { $in: ids }, 'inactivity.sending': { $exists: true } }), 0, 'no claim left behind');
    time.set('2028-06-02T03:00:00Z');
    const counts = await job.runAsync({ apply: true, clock: time.clock, sleep: time.sleep, mailer: mailer(), limits, scope: scopeOf(ids) });
    assert.equal(counts.warnings, 6);
    await Account.deleteMany({ _id: { $in: ids } });
  });

  await t.test('an address refusing the warning on three runs: recorded as warned at the first attempt, marked undeliverable', async () => {
    const [id] = await unused(1);
    const time = fakeTime('2028-06-01T03:00:00Z');
    const limits = task.limitsFrom({});
    const refuse = () => mailer(() => 'refused');
    const go = () => job.runAsync({ apply: true, clock: time.clock, sleep: time.sleep, mailer: refuse(), limits, scope: scopeOf([id]) });
    let c = await go();
    assert.equal(c.refusedWarnings, 1);
    assert.equal(c.failedWarnings || 0, 0, 'a refused address is not a failed run');
    let a = (await Account.findById(id).lean()).inactivity;
    assert.equal(a.warnedAt, undefined);
    assert.equal(a.refused.count, 1);
    assert.equal(a.refused.firstAt.toISOString(), '2028-06-01T03:00:00.000Z');
    time.set('2028-06-02T03:00:00Z');
    await go();
    time.set('2028-06-03T03:00:00Z');
    c = await go();
    assert.equal(c.undeliverableWarnings, 1);
    a = (await Account.findById(id).lean()).inactivity;
    assert.equal(a.warnedAt.toISOString(), '2028-06-01T03:00:00.000Z');
    assert.equal(a.deleteOn.toISOString(), '2028-07-02T00:00:00.000Z', '30 days from the first attempt, rounded up');
    assert.equal(a.undeliverable.warning, true);
    assert.equal(a.refused, undefined);
    await Account.deleteOne({ _id: id });
  });

  await t.test('the backlog forecast matches runs day by day within two days', async () => {
    const ids = await unused(120);
    const limits = { perHour: 10, windowStart: 180, windowEnd: 300, maxEmails: 20, maxDeletions: 15 };
    const start = at('2028-06-01T03:00:00Z');
    const time = fakeTime(start.toISOString());
    const forecast = await job.forecastAsync({ clock: time.clock, now: start, limits, scope: scopeOf(ids) });
    assert.equal(forecast.backlog.accounts, 120);
    assert.equal(forecast.backlog.warningsDue, 120);
    let lastWarnDay = null;
    let lastDeletionDay = null;
    let busiest = 0;
    for (let day = 0; day <= 90; day++) {
      time.set(new Date(start.getTime() + day * DAY).toISOString());
      const m = mailer();
      const c = await job.runAsync({ apply: true, clock: time.clock, sleep: time.sleep, mailer: m, limits, scope: scopeOf(ids) });
      if (c.warnings) lastWarnDay = day;
      if (c.deletions) lastDeletionDay = day;
      busiest = Math.max(busiest, c.warnings + c.reminders);
      if (!(await Account.countDocuments({ _id: { $in: ids } }))) break;
    }
    assert.equal(await Account.countDocuments({ _id: { $in: ids } }), 0, 'all deleted within 90 days');
    assert.ok(busiest <= 20, 'never over the cap');
    assert.ok(Math.abs(forecast.backlog.daysToWarnAll - (lastWarnDay + 1)) <= 2, 'warned: ' + forecast.backlog.daysToWarnAll + ' vs ' + (lastWarnDay + 1));
    assert.ok(Math.abs(forecast.backlog.lastDeletionDay - lastDeletionDay) <= 2, 'deleted: ' + forecast.backlog.lastDeletionDay + ' vs ' + lastDeletionDay);
    assert.equal(forecast.backlog.finished, true);
  });
};
