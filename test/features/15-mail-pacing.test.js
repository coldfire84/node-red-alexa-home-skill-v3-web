'use strict';
// Paced sending for the unused-account task: the mail outcome classes, the
// caps from the environment, the pace (slots, window, budget), a run that
// meets a full backlog, a provider limit part way, addresses that refuse
// the warning, and the backlog forecast against runs day by day.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { fixtures, SRC }) => {
  // The job's rules are tested with new work allowed: the flag
  // unused-account-emails on, as from the notice date
  require('../flags').set('unused-account-emails', 'on');
  const job = require(path.join(SRC, 'services', 'inactive-accounts'));
  const task = require(path.join(SRC, 'services', 'tasks', 'inactive-accounts'));
  const pace = require(path.join(SRC, 'services', 'mail-pace'));
  const Mailer = require(path.join(SRC, 'services', 'mail-outcome'));
  const { LimitError } = require(path.join(SRC, 'services', 'scheduled-tasks'));
  const DeletionNotice = require(path.join(SRC, 'models', 'deletion-notice'));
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
      send(to, from, subject, text, html, callback, options) {
        const n = sent.length + 1;
        const r = answer(to, n);
        sent.push({ to, subject, ok: r === true, lane: options && options.lane });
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

  await t.test('mail outcomes: only a recipient refused for good at RCPT TO counts; any other 5xx or 4xx stops the run', () => {
    const o = (command, responseCode, response, code) => Mailer.outcomeOf({ command, responseCode, response, code });
    // The recipient, refused for good, at RCPT TO
    assert.equal(o('RCPT TO', 550, '550 5.1.1 User unknown', 'EENVELOPE'), 'refused');
    assert.equal(o('RCPT TO', 550, '550-5.1.1 The email account does not exist'), 'refused');
    assert.equal(o('RCPT TO', 553, '553 5.1.3 Bad address syntax'), 'refused');
    assert.equal(o('RCPT TO', 550, '550 5.1.10 Null MX'), 'refused');
    assert.equal(o('RCPT TO', 550, '550 5.2.1 Mailbox disabled'), 'refused');
    // Enhanced codes parsed strictly: exactly three parts
    assert.equal(o('RCPT TO', 550, '550 5.1.1.9 User unknown'), 'limit');
    assert.equal(o('RCPT TO', 550, '550 5.1.1x User unknown'), 'limit');
    assert.equal(o('RCPT TO', 550, '550 5.1.1'), 'refused');
    // The same codes for another command: the sender or the message
    assert.equal(o('MAIL FROM', 550, '550 5.1.1 Sender unknown'), 'limit');
    assert.equal(o('DATA', 550, '550 5.1.1 User unknown'), 'limit');
    assert.equal(o('', 550, '550 5.1.1 User unknown', 'EENVELOPE'), 'limit');
    // At RCPT TO but not clearly this recipient for good
    assert.equal(o('RCPT TO', 552, '552 5.2.2 Mailbox full'), 'limit');
    assert.equal(o('RCPT TO', 550, '550 5.7.1 Relaying denied'), 'limit');
    assert.equal(o('RCPT TO', 554, '554 5.7.1 Daily sending limit exceeded'), 'limit');
    assert.equal(o('RCPT TO', 550, '550 Rejected', 'EENVELOPE'), 'limit');
    assert.equal(o('RCPT TO', 452, '452 4.2.2 Mailbox full'), 'limit');
    // Size, policy and limits
    assert.equal(o('DATA', 552, '552 5.3.4 Message too big'), 'limit');
    assert.equal(o('RCPT TO', 421, '421 4.7.0 Try again later'), 'limit');
    // Sign-in and connection
    assert.equal(o('AUTH PLAIN', 535, '535 5.7.8 Authentication failed', 'EAUTH'), 'unavailable');
    assert.equal(Mailer.outcomeOf({ code: 'ECONNECTION' }), 'unavailable');
    assert.equal(Mailer.outcomeOf(new Error('socket hang up')), 'unavailable');
    assert.equal(Mailer.outcomeOf(undefined), 'unavailable');
  });

  await t.test('caps from the environment: defaults, overrides, and values that refuse the run', () => {
    assert.deepEqual(task.limitsFrom({}), { windowStart: 180, windowEnd: 420, perHour: 30, maxDeletions: 50, maxEmails: 120 });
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
    // A smaller cap for the run
    const q = pace.createPace(Object.assign({}, limits, { maxEmails: 2 }), fakeTime('2028-06-01T03:00:00Z'));
    assert.equal(await q.slotAsync(), true);
    assert.equal(await q.slotAsync(), true);
    assert.equal(await q.slotAsync(), false);
    // The send state is shared: a second run (a restart, a take-over, the
    // script) keeps the gap and the day's budget of the first
    const shared = pace.memoryStore();
    const t1 = fakeTime('2028-06-01T03:00:00Z');
    const first = pace.createPace(Object.assign({}, limits, { maxEmails: 2 }), Object.assign({ store: shared }, t1));
    assert.equal(await first.slotAsync(), true);
    assert.equal(await first.slotAsync(), true);
    assert.equal(t1.now.toISOString(), '2028-06-01T03:01:30.000Z');
    const t2 = fakeTime('2028-06-01T03:01:31Z');
    const second = pace.createPace(limits, Object.assign({ store: shared }, t2));
    assert.equal(await second.slotAsync(), true);
    assert.equal(t2.now.toISOString(), '2028-06-01T03:03:00.000Z', 'the gap from the other run');
    const small = { perHour: 40, windowStart: 180, windowEnd: 185, maxEmails: 160 };
    const third = pace.createPace(small, Object.assign({ store: pace.memoryStore() }, fakeTime('2028-06-01T03:00:00Z')));
    let n = 0;
    while (await third.slotAsync()) n += 1;
    assert.equal(n, 3, 'the day budget of a short window');
    // At the hand-off to the mail server the window is checked again
    const lateTime = fakeTime('2028-06-01T06:59:30Z');
    const latePace = pace.createPace(limits, Object.assign({ store: pace.memoryStore() }, lateTime));
    assert.equal(await latePace.slotAsync(), true);
    lateTime.set('2028-06-01T07:00:00Z');
    assert.equal(await latePace.handoffAsync(), false, 'the window closed meanwhile (a slow database)');
    // and the next slot counts from the hand-off, not from the slot
    const slow = fakeTime('2028-06-01T04:00:00Z');
    const slowPace = pace.createPace(limits, Object.assign({ store: pace.memoryStore() }, slow));
    assert.equal(await slowPace.slotAsync(), true);
    slow.set('2028-06-01T04:00:40Z');
    assert.equal(await slowPace.handoffAsync(), true);
    assert.equal(await slowPace.slotAsync(), true);
    assert.equal(slow.now.toISOString(), '2028-06-01T04:02:10.000Z', 'the gap from the hand-off');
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

  await t.test('a full backlog: 120 warnings sent through the window, the rest wait, nothing sent outside it', async () => {
    const ids = await unused(200);
    const time = fakeTime('2028-06-01T03:00:00Z');
    const m = mailer();
    const limits = task.limitsFrom({});
    const counts = await job.runAsync({ apply: true, clock: time.clock, sleep: time.sleep, mailer: m, limits, scope: scopeOf(ids) });
    assert.equal(counts.warnings, 120);
    assert.equal(counts.deferredWarnings, 80);
    assert.equal(m.sent.length, 120);
    assert.ok(m.sent.every((s) => s.lane === 'operational'), 'sent in the operational lane, so account mail keeps its room');
    assert.ok(time.now < at('2028-06-01T07:00:00Z'));
    assert.equal(await Account.countDocuments({ _id: { $in: ids }, 'inactivity.warnedAt': { $exists: true } }), 120);
    // Each deletion day comes from that account's own warning time
    const warned = await Account.find({ _id: { $in: ids }, 'inactivity.warnedAt': { $exists: true } }).lean();
    for (const a of warned) {
      const day = job.ceilRun(a.inactivity.warnedAt.getTime() + 30 * DAY).getTime();
      assert.equal(a.inactivity.deleteOn.getTime(), Math.max(day, at('2028-06-02').getTime()));
      assert.equal(a.inactivity.deleteOn.toISOString(), job.ceilRun(a.inactivity.warnedAt.getTime() + 30 * DAY).toISOString(), 'rounded up to the run time');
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
    assert.equal(a.deleteOn.toISOString(), '2028-07-01T03:00:00.000Z', '30 days from the first attempt, rounded up');
    assert.equal(a.undeliverable.warning, true);
    assert.equal(a.refused, undefined);
    await Account.deleteOne({ _id: id });
  });

  // Refusals as the mail server gives them: RCPT TO, 550 5.1.1
  const gone = () => Mailer.outcomeOf({ command: 'RCPT TO', responseCode: 550, response: '550 5.1.1 User unknown', code: 'EENVELOPE' });
  const runOn = (ids, when, m) => {
    const time = fakeTime(when);
    return job.runAsync({ apply: true, clock: time.clock, sleep: time.sleep, mailer: m, limits: task.limitsFrom({}), scope: scopeOf(ids) });
  };
  const inactivity = async (id) => ((await Account.findById(id).lean()) || {}).inactivity || {};

  await t.test('a refusal for the sender, the message or a policy stops the run and counts nothing towards undeliverable', async () => {
    const [id] = await unused(1);
    const m = mailer(() => Mailer.outcomeOf({ command: 'MAIL FROM', responseCode: 550, response: '550 5.1.0 Sender rejected' }));
    await assert.rejects(runOn([id], '2028-06-01T03:00:00Z', m), (e) => e.reason === 'mail limit');
    const s = await inactivity(id);
    assert.equal(s.refused, undefined);
    assert.equal(s.warnedAt, undefined);
    await Account.deleteOne({ _id: id });
  });

  await t.test('the refusal streak belongs to one address: a new address starts it again; a temporary error in between leaves it', async () => {
    const [id] = await unused(1);
    await runOn([id], '2028-06-01T03:00:00Z', mailer(gone));
    await runOn([id], '2028-06-02T03:00:00Z', mailer(gone));
    assert.equal((await inactivity(id)).refused.count, 2);
    await Account.updateOne({ _id: id }, { $set: { email: 'new-address-' + id + '@example.test' } });
    await runOn([id], '2028-06-03T03:00:00Z', mailer(gone));
    let s = await inactivity(id);
    assert.equal(s.refused.count, 1, 'a new address: a new streak');
    assert.equal(s.refused.firstAt.toISOString(), '2028-06-03T03:00:00.000Z');
    assert.ok(!JSON.stringify(s.refused).includes('example.test'), 'a fingerprint, not the address');
    // A temporary error: the run stops, the streak stays
    await assert.rejects(runOn([id], '2028-06-04T03:00:00Z', mailer(() => 'limit')), (e) => e.reason === 'mail limit');
    assert.equal((await inactivity(id)).refused.count, 1);
    await runOn([id], '2028-06-05T03:00:00Z', mailer(gone));
    await runOn([id], '2028-06-06T03:00:00Z', mailer(gone));
    s = await inactivity(id);
    assert.equal(s.warnedAt.toISOString(), '2028-06-03T03:00:00.000Z', 'from the first refusal at this address');
    assert.equal(s.undeliverable.warning, true);
    await Account.deleteOne({ _id: id });
  });

  await t.test('an address changed while the email was being refused: the refusal is not counted', async () => {
    const [id] = await unused(1);
    const m = mailer(() => 'refused');
    const send = m.send;
    m.send = function (to, ...rest) {
      Account.updateOne({ _id: id }, { $set: { email: 'changed-' + id + '@example.test' } }).then(() => send.call(this, to, ...rest));
    };
    await runOn([id], '2028-06-01T03:00:00Z', m);
    const s = await inactivity(id);
    assert.equal(s.refused, undefined);
    assert.equal(s.sending, undefined, 'the claim is released');
    await Account.deleteOne({ _id: id });
  });

  await t.test('a dead address all the way: warning and reminder recorded from their first attempts, then the deletion', async () => {
    const [id] = await unused(1);
    for (const day of ['01', '02', '03']) await runOn([id], '2028-06-' + day + 'T03:00:00Z', mailer(gone));
    let s = await inactivity(id);
    assert.equal(s.warnedAt.toISOString(), '2028-06-01T03:00:00.000Z');
    assert.equal(s.deleteOn.toISOString(), '2028-07-01T03:00:00.000Z');
    for (const day of ['24', '25']) {
      const c = await runOn([id], '2028-06-' + day + 'T03:00:00Z', mailer(gone));
      assert.equal(c.refusedReminders, 1);
    }
    const c = await runOn([id], '2028-06-26T03:00:00Z', mailer(gone));
    assert.equal(c.undeliverableReminders, 1);
    s = await inactivity(id);
    assert.equal(s.remindedAt.toISOString(), '2028-06-24T03:00:00.000Z');
    assert.equal(s.deleteOn.toISOString(), '2028-07-01T03:00:00.000Z');
    assert.equal(s.undeliverable.reminder, true);
    let d = await runOn([id], '2028-07-01T02:59:00Z', mailer(gone));
    assert.equal(d.deletions, 0);
    d = await runOn([id], '2028-07-01T03:00:00Z', mailer(gone));
    assert.equal(d.deletions, 1);
    assert.equal(d.refusedConfirmations, 1, 'counted, not retried');
    assert.equal(await Account.countDocuments({ _id: id }), 0);
  });

  await t.test('send times across runs and confirmations keep the gap, from the shared send state', async () => {
    const [due] = await unused(1, {
      inactivity: { warnedAt: at('2028-05-01T03:00:00Z'), remindedAt: at('2028-05-25T03:00:00Z'), deleteOn: at('2028-06-01T03:00:00Z') },
    });
    const ids = (await unused(3)).concat(due);
    const store = pace.memoryStore();
    const time = fakeTime('2028-06-01T03:00:00Z');
    const times = [];
    const m = mailer(() => {
      times.push(time.now.getTime());
      return true;
    });
    const limits = Object.assign(task.limitsFrom({}), { maxEmails: 2 });
    const runOnce = () => job.runAsync({ apply: true, clock: time.clock, sleep: time.sleep, mailer: m, limits, scope: scopeOf(ids), paceStore: store });
    let c = await runOnce();
    assert.equal(c.deletions + c.confirmations + c.warnings, 1 + 1 + 1);
    // Straight after, another run (the script, or a process that took over)
    c = await runOnce();
    assert.equal(c.warnings, 2);
    assert.equal(times.length, 4);
    for (let i = 1; i < times.length; i++) assert.ok(times[i] - times[i - 1] >= 90 * 1000, 'gap ' + i + ': ' + (times[i] - times[i - 1]));
    await Account.deleteMany({ _id: { $in: ids } });
  });

  await t.test('a stopped deletion is finished; a confirmation that cannot be sent stops the run (mail unavailable)', async () => {
    const [id] = await unused(1, { deleting: { at: at('2028-05-31T00:00:00Z'), reason: 'inactive' } });
    await assert.rejects(runOn([id], '2028-06-01T03:00:00Z', mailer(() => 'unavailable')), (e) => {
      assert.equal(e.reason, 'mail unavailable');
      assert.equal(e.counts.resumedDeletions, 1);
      assert.equal(e.counts.failedConfirmations, 1);
      return true;
    });
    // The account is gone; the queue holds what the confirmation needs
    assert.equal(await Account.countDocuments({ _id: id }), 0);
    const held = await DeletionNotice.findById(id).lean();
    assert.deepEqual(Object.keys(held).sort(), ['_id', 'deletedAt', 'email', 'expiresAt', 'username']);
    assert.equal(held.expiresAt.toISOString(), '2028-06-30T00:00:00.000Z', '30 days after the deletion started');
    const m = mailer();
    const c = await runOn([id], '2028-06-02T03:00:00Z', m);
    assert.equal(c.confirmations, 1);
    assert.equal(m.sent.length, 1);
    assert.equal(await DeletionNotice.countDocuments({ _id: id }), 0, 'removed once sent');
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

  await t.test('after the wait for a slot the account is read again: the address now, and none if used meanwhile', async () => {
    const [moved, used] = await unused(2);
    const newAddress = 'moved-' + String(moved) + '@example.test';
    // Before the window: each email waits for its slot
    const time = fakeTime('2028-06-01T02:59:00Z');
    let waits = 0;
    const sleep = async (ms) => {
      waits += 1;
      await Account.collection.updateOne({ _id: moved }, { $set: { email: newAddress } });
      await Account.collection.updateOne({ _id: used }, { $set: { 'lastSeen.portal': time.clock() } });
      return time.sleep(ms);
    };
    const m = mailer();
    await job.runAsync({ apply: true, clock: time.clock, sleep, mailer: m, limits: task.limitsFrom({}), scope: scopeOf([moved, used]) });
    assert.ok(waits >= 1);
    assert.deepEqual(m.sent.map((s) => s.to), [newAddress]);
    assert.ok((await inactivity(moved)).warnedAt);
    assert.deepEqual(await inactivity(used), {}, 'used during the wait: nothing sent, the claim released');
  });

  await t.test('a refusal: the first attempt is the hand-off time; a new address or use meanwhile starts again', async () => {
    const [id] = await unused(1);
    const time = fakeTime('2028-06-01T02:59:00Z');
    await job.runAsync({ apply: true, clock: time.clock, sleep: time.sleep, mailer: mailer(() => 'refused'), limits: task.limitsFrom({}), scope: scopeOf([id]) });
    let s = await inactivity(id);
    assert.equal(s.refused.count, 1);
    assert.equal(s.refused.firstAt.toISOString(), '2028-06-01T03:00:00.000Z', 'at the hand-off, not at the claim');
    // A to B and back to A: the old refusals are not reused
    const doc = await Account.findById(id);
    const first = doc.email;
    doc.email = 'other-' + String(id) + '@example.test';
    await doc.save();
    doc.email = first;
    await doc.save();
    assert.equal((await inactivity(id)).refused, undefined);
    // Used while the email was with the mail server: the refusal is not counted
    const usedMeanwhile = {
      send(to, from, subject, text, html, callback) {
        Account.collection
          .updateOne({ _id: id }, { $set: { 'lastSeen.portal': at('2028-06-02T03:00:00Z') } })
          .then(() => callback(false, { outcome: 'refused' }));
      },
    };
    await runOn([id], '2028-06-02T03:00:00Z', usedMeanwhile);
    s = await inactivity(id);
    assert.equal(s.refused, undefined);
    assert.equal(s.sending, undefined);
  });

  await t.test('a deletion whose lease is lost before its confirmation: the queue holds it; a later run sends it', async () => {
    const [id] = await unused(1, {
      inactivity: { warnedAt: at('2028-04-01T03:00:00Z'), remindedAt: at('2028-04-25T03:00:00Z'), deleteOn: at('2028-05-01T03:00:00Z') },
    });
    const time = fakeTime('2028-06-01T03:00:00Z');
    // The lease holds for the mark, then is lost
    let checks = 0;
    const live = () => ++checks <= 2;
    const m = mailer();
    const c = await job.runAsync({ apply: true, clock: time.clock, sleep: time.sleep, mailer: m, live, limits: task.limitsFrom({}), scope: scopeOf([id]) });
    assert.equal(c.deletions, 1);
    assert.equal(c.pendingConfirmations, 1);
    assert.equal(m.sent.length, 0, 'nothing sent without the lease');
    assert.equal(await Account.countDocuments({ _id: id }), 0, 'the account is removed all the same');
    assert.ok(await DeletionNotice.findById(id).lean(), 'the queue holds the confirmation');
    const later = mailer();
    const d = await runOn([id], '2028-06-02T03:00:00Z', later);
    assert.equal(d.confirmations, 1);
    assert.equal(later.sent.length, 1);
    assert.equal(await DeletionNotice.countDocuments({ _id: id }), 0);
  });

  await t.test('a deletion that fails after its confirmation is queued: nothing is sent until the account is gone', async () => {
    const accountDeletion = require(path.join(SRC, 'services', 'account-deletion'));
    const [id] = await unused(1, { deleting: { at: at('2028-05-31T00:00:00Z'), reason: 'inactive' } });
    const finishAsync = accountDeletion.finishAsync;
    accountDeletion.finishAsync = async () => {
      throw new Error('database unavailable');
    };
    const m = mailer();
    try {
      const c = await runOn([id], '2028-06-01T03:00:00Z', m);
      assert.equal(c.failedDeletions, 1);
      assert.equal(c.confirmations, 0);
    } finally {
      accountDeletion.finishAsync = finishAsync;
    }
    assert.equal(m.sent.length, 0, 'no confirmation for an account that still exists');
    assert.equal(await Account.countDocuments({ _id: id }), 1);
    assert.ok(await DeletionNotice.findById(id).lean(), 'the queue keeps it');
    const later = mailer();
    const d = await runOn([id], '2028-06-02T03:00:00Z', later);
    assert.equal(d.resumedDeletions, 1);
    assert.equal(d.confirmations, 1);
    assert.equal(later.sent.length, 1);
    assert.equal(await DeletionNotice.countDocuments({ _id: id }), 0);
  });

  await t.test('the forecast rounds to the 03:00 UTC run as the job does: a day due at 03:00 is that day', async () => {
    const [id] = await unused(1, {
      inactivity: { warnedAt: at('2028-04-01T03:00:00Z'), remindedAt: at('2028-04-04T03:00:00Z'), deleteOn: at('2028-06-11T03:00:00Z') },
    });
    const start = at('2028-06-01T03:00:00Z');
    const limits = { perHour: 40, windowStart: 180, windowEnd: 420, maxEmails: 100, maxDeletions: 10 };
    const f = await job.forecastAsync({ now: start, limits, scope: scopeOf([id]) });
    assert.equal(f.backlog.lastDeletionDay, 10);
    // and the job deletes it on that run
    const c = await runOn([id], '2028-06-11T03:00:00Z', mailer());
    assert.equal(c.deletions, 1);
  });
};
