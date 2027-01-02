'use strict';
// The unused-account job's safety rules (services/inactive-accounts.js,
// services/account-deletion.js): the notice runs from when the warning was
// accepted; hard floors on when an account can go; no deletion once it is
// used again; one email per step, to the current address; deletions that
// stop part way are finished; no addresses or server text in mail logs;
// any PIN is left out of exports.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { app, fixtures, SRC }) => {
  // The job's rules are tested with new work allowed: the flag
  // unused-account-emails on, as from the notice date
  require('../flags').set('unused-account-emails', 'on');
  const job = require(path.join(SRC, 'services', 'inactive-accounts'));
  const accountDeletion = require(path.join(SRC, 'services', 'account-deletion'));
  const { exportAccountAsync } = require(path.join(SRC, 'services', 'account-export'));
  const logger = require(path.join(SRC, 'loaders', 'logger'));
  const AlexaAuth = fixtures.model('alexa-auth');
  const Topics = fixtures.model('topics');
  const VerifyEmail = fixtures.model('verifyEmail');
  const { Account, Devices, oauthModels, SITE_ORIGIN } = fixtures;
  const at = (s) => new Date(s);
  const DAY = 24 * 60 * 60 * 1000;

  function fakeMailer({ fail = false, delayMs = 0, onSend } = {}) {
    const sent = [];
    return {
      sent,
      send(to, from, subject, text, html, callback) {
        sent.push({ to, subject, text });
        const done = () => {
          if (onSend) onSend(to);
          callback(!fail);
        };
        if (delayMs) setTimeout(done, delayMs);
        else done();
      },
    };
  }
  const run = (users, options) =>
    job.runAsync(Object.assign({ scope: { _id: { $in: users.map((u) => u._id) } } }, options));
  async function user(fields = {}, unset = []) {
    const account = await fixtures.createUser();
    const change = { $set: fields };
    if (unset.length) change.$unset = Object.fromEntries(unset.map((f) => [f, 1]));
    await Account.collection.updateOne({ _id: account._id }, change);
    return Account.findById(account._id);
  }
  const raw = (u) => Account.collection.findOne({ _id: u._id });
  const plan = async (u, now) => job.planFor(await Account.findById(u._id).lean(), at(now));

  let topicId = 950000;
  async function fullAccount(fields = {}) {
    topicId += 1;
    await Topics.collection.insertOne({ _id: topicId, topics: ['command/x/#'] });
    const u = await user(Object.assign({ topics: topicId }, fields));
    await fixtures.createDevice(u);
    await fixtures.bearerToken(u);
    await AlexaAuth.AlexaAuthGrantCode.create({ code: 'lwa-safety-' + u._id, user: u._id });
    await VerifyEmail.create({ user: u._id, token: 'verify-' + u._id });
    return u;
  }
  const leftOf = async (u) => ({
    account: await Account.countDocuments({ _id: u._id }),
    devices: await Devices.countDocuments({ username: u.username }),
    grants: await oauthModels.GrantCode.countDocuments({ user: u._id }),
    tokens: await oauthModels.AccessToken.countDocuments({ user: u._id }),
    lwa: await AlexaAuth.AlexaAuthGrantCode.countDocuments({ user: u._id }),
    topics: await Topics.countDocuments({ _id: u.topics }),
    verify: await VerifyEmail.countDocuments({ user: u._id }),
  });

  await t.test('the 30 days run from when the mail server accepted the warning, across midnight UTC', async () => {
    const u = await user({ lastSeen: { portal: at('2028-01-01') } });
    let clockNow = at('2029-06-01T23:00Z');
    const clock = () => new Date(clockNow);
    // The mail server takes three hours to accept it, past midnight
    const mailer = fakeMailer({ onSend: () => (clockNow = at('2029-06-02T02:00Z')) });
    await run([u], { apply: true, clock, mailer });
    const s = (await raw(u)).inactivity;
    assert.equal(s.warnedAt.toISOString(), '2029-06-02T02:00:00.000Z');
    // The full 30 days from acceptance, rounded up to the next 03:00 UTC:
    // the day in the email, the stored day and the first deleting run agree
    assert.equal(s.deleteOn.toISOString(), '2029-07-02T03:00:00.000Z');
    assert.match(mailer.sent[0].subject, /2 July 2029/, 'the day stated in the email');
    // The reminder, on its day (7 days before)
    clockNow = at('2029-06-25T03:00Z');
    const reminder = fakeMailer();
    let c = await run([u], { apply: true, clock, mailer: reminder });
    assert.equal(c.reminders, 1);
    assert.match(reminder.sent[0].subject, /2 July 2029/);
    assert.equal((await raw(u)).inactivity.deleteOn.toISOString(), '2029-07-02T03:00:00.000Z');
    clockNow = at('2029-07-02T02:59Z');
    c = await run([u], { apply: true, clock, mailer: fakeMailer() });
    assert.equal(c.deletions, 0, 'under 30 days after acceptance');
    clockNow = at('2029-07-02T03:00Z');
    c = await run([u], { apply: true, clock, mailer: fakeMailer() });
    assert.equal(c.deletions, 1);
  });

  await t.test('a reminder accepted late states 7 full days, rounded up to the run time', async () => {
    const u = await user({ lastSeen: { portal: at('2028-01-01') }, inactivity: { warnedAt: at('2028-12-10T03:00Z'), deleteOn: at('2029-01-09T03:00Z') } });
    let clockNow = at('2029-01-02T06:59Z');
    const clock = () => new Date(clockNow);
    // Held back by the pace, accepted after the next run time has passed
    const mailer = fakeMailer({ onSend: () => (clockNow = at('2029-01-03T03:30Z')) });
    const c = await run([u], { apply: true, clock, mailer });
    assert.equal(c.reminders, 1);
    const s = (await raw(u)).inactivity;
    assert.equal(s.remindedAt.toISOString(), '2029-01-03T03:30:00.000Z');
    // Never earlier than the day stated, and 7 full days after acceptance
    assert.equal(s.deleteOn.toISOString(), '2029-01-11T03:00:00.000Z');
    const account = await Account.findById(u._id).lean();
    assert.equal(job.planFor(account, at('2029-01-11T02:59Z')).action, 'none');
    assert.equal(job.planFor(account, at('2029-01-11T03:00Z')).action, 'delete');
  });

  await t.test('tracking start: never before 2026-12-24, only later', async () => {
    assert.equal(job.trackingStartFrom('2020-01-01').toISOString(), '2026-12-24T00:00:00.000Z');
    assert.equal(job.trackingStartFrom('nonsense').toISOString(), '2026-12-24T00:00:00.000Z');
    assert.equal(job.trackingStartFrom(undefined).toISOString(), '2026-12-24T00:00:00.000Z');
    assert.equal(job.trackingStartFrom('2027-02-01').toISOString(), '2027-02-01T00:00:00.000Z');
    const old = await user({ created: at('2019-01-01') }, ['lastSeen']);
    const earlier = Object.assign({}, job.SETTINGS, { trackingStart: at('2019-01-01') });
    const account = await Account.findById(old._id).lean();
    assert.equal(job.planFor(account, at('2027-11-23T23:59Z'), earlier).action, 'none', 'the minimum holds even if the setting is moved earlier');
    assert.equal(job.planFor(account, at('2027-11-24T00:00Z'), earlier).action, 'warn');
  });

  await t.test('never before last use plus one year, whatever the warning state says', async () => {
    // A warning, reminder and deletion day written by hand, long before the year
    const u = await user({ created: at('2028-03-01T12:00Z'), inactivity: { warnedAt: at('2028-01-01'), remindedAt: at('2028-01-25'), deleteOn: at('2028-02-01') } }, ['lastSeen']);
    assert.notEqual((await plan(u, '2029-03-01T11:59Z')).action, 'delete');
    assert.notEqual((await plan(u, '2029-03-02T02:59Z')).action, 'delete', 'rounded up to the next run time');
    assert.equal((await plan(u, '2029-03-02T03:00Z')).action, 'delete');
  });

  await t.test('never without both emails: no deletion before the reminder, and 7 days after it', async () => {
    const u = await user({ lastSeen: { portal: at('2028-01-01') }, inactivity: { warnedAt: at('2028-12-10T03:00Z'), deleteOn: at('2029-01-10') } });
    // Long past the day: a reminder is due, not the deletion
    let p = await plan(u, '2029-05-01T03:00Z');
    assert.equal(p.action, 'remind');
    assert.equal(p.deleteOn.toISOString(), '2029-05-08T03:00:00.000Z', 'the day moves to 7 days after the reminder');
    await Account.updateOne({ _id: u._id }, { $set: { 'inactivity.remindedAt': at('2029-05-01T03:00Z'), 'inactivity.deleteOn': p.deleteOn } });
    assert.equal((await plan(u, '2029-05-08T02:59Z')).action, 'none');
    assert.equal((await plan(u, '2029-05-08T03:00Z')).action, 'delete');
    // A reminder on its day keeps the day the warning stated
    const v = await user({ lastSeen: { portal: at('2028-01-01') }, inactivity: { warnedAt: at('2028-12-10T03:00Z'), deleteOn: at('2029-01-10') } });
    p = await plan(v, '2029-01-03T03:00Z');
    assert.equal(p.action, 'remind');
    assert.equal(p.deleteOn.toISOString(), '2029-01-10T03:00:00.000Z', 'rounded up to the run time');
  });

  await t.test('a warned account without a deletion day gets one worked out, never "due now"', async () => {
    const u = await user({ lastSeen: { portal: at('2028-01-01') }, inactivity: { warnedAt: at('2029-01-01T05:00Z') } });
    assert.equal((await plan(u, '2029-01-31T12:00Z')).action, 'remind', 'not delete');
    let p = await plan(u, '2029-02-01T00:00Z');
    assert.equal(p.action, 'remind', 'never deleted without the reminder');
    await Account.updateOne({ _id: u._id }, { $set: { 'inactivity.remindedAt': at('2029-01-25T00:00Z') } });
    assert.equal((await plan(u, '2029-02-01T02:59Z')).action, 'none');
    p = await plan(u, '2029-02-01T03:00Z');
    assert.equal(p.action, 'delete');
    assert.equal(p.deleteOn.toISOString(), '2029-02-01T03:00:00.000Z');
    const broken = await user({ lastSeen: { portal: at('2028-01-01') }, inactivity: { warnedAt: at('2029-01-01T05:00Z'), deleteOn: 'not a date' } });
    assert.equal((await plan(broken, '2029-01-31T12:00Z')).action, 'remind');
  });

  await t.test('a created date in the future counts as now', async () => {
    const u = await user({ created: at('2040-01-01') }, ['lastSeen']);
    assert.equal((await plan(u, '2031-01-01T00:00Z')).action, 'none');
    assert.equal(job.lastUseOf(await Account.findById(u._id).lean(), at('2031-01-01')).toISOString(), '2031-01-01T00:00:00.000Z');
  });

  await t.test('used again just before the deletion: nothing is deleted, links included', async () => {
    const u = await fullAccount({ lastSeen: { alexa: at('2028-01-01') } });
    await run([u], { apply: true, now: at('2028-12-10T03:00Z'), mailer: fakeMailer() });
    await run([u], { apply: true, now: at('2029-01-03T03:00Z'), mailer: fakeMailer() });
    const before = await leftOf(u);
    const realMark = accountDeletion.markAsync;
    // A sign-in lands between the job's last check and its delete
    accountDeletion.markAsync = async (...args) => {
      await Account.updateOne({ _id: u._id }, { $set: { 'lastSeen.portal': at('2029-01-11') } });
      return realMark(...args);
    };
    let c;
    try {
      c = await run([u], { apply: true, now: at('2029-01-11T03:00Z'), mailer: fakeMailer() });
    } finally {
      accountDeletion.markAsync = realMark;
    }
    assert.equal(c.deletions, 0);
    assert.equal(c.becameActive, 1);
    assert.deepEqual(await leftOf(u), before, 'account, devices, links and tokens all kept');
    assert.equal((await raw(u)).deleting, undefined);
  });

  await t.test('two runs at once send one warning', async () => {
    const u = await user({ lastSeen: { portal: at('2028-01-01') } });
    const mailer = fakeMailer({ delayMs: 30 });
    const now = at('2028-12-10T03:00Z');
    const [a, b] = await Promise.all([
      run([u], { apply: true, now, mailer }),
      run([u], { apply: true, now, mailer }),
    ]);
    assert.equal(mailer.sent.length, 1);
    assert.equal(a.warnings + b.warnings, 1);
    assert.equal(a.claimedElsewhere + b.claimedElsewhere, 1);
  });

  await t.test('a claim left by a stopped run blocks a day, then is taken over', async () => {
    const recent = await user({ lastSeen: { portal: at('2028-01-01') }, inactivity: { sending: at('2028-12-10T01:00Z') } });
    const stale = await user({ lastSeen: { portal: at('2028-01-01') }, inactivity: { sending: at('2028-12-08T01:00Z') } });
    const mailer = fakeMailer();
    const c = await run([recent, stale], { apply: true, now: at('2028-12-10T03:00Z'), mailer });
    assert.equal(c.warnings, 1);
    assert.equal(c.claimedElsewhere, 1);
    assert.deepEqual(mailer.sent.map((m) => m.to), [stale.email]);
    assert.equal((await raw(stale)).inactivity.sending, undefined, 'claim cleared once recorded');
  });

  await t.test('warnedAt null counts as no warning', async () => {
    const u = await user({ lastSeen: { portal: at('2028-01-01') }, inactivity: { warnedAt: null } });
    const mailer = fakeMailer();
    let c = await run([u], { apply: true, now: at('2028-12-10T03:00Z'), mailer });
    assert.equal(c.warnings, 1);
    assert.ok((await raw(u)).inactivity.warnedAt instanceof Date);
    c = await run([u], { apply: true, now: at('2028-12-11T03:00Z'), mailer });
    assert.equal(c.warnings, 0);
    assert.equal(mailer.sent.length, 1);
  });

  await t.test('emails go to the address as it is when sent; a new verified address clears the warning', async () => {
    const first = await user({ lastSeen: { portal: at('2028-01-01') } });
    const second = await user({ lastSeen: { portal: at('2028-01-01') } });
    const changed = 'changed-' + Date.now() + '@example.test';
    // While the first is sent, the second account changes its address
    let done = false;
    const mailer = fakeMailer({
      onSend: async () => {
        if (done) return;
        done = true;
        await Account.updateOne({ _id: second._id }, { $set: { email: changed } });
      },
    });
    await run([first, second], { apply: true, now: at('2028-12-10T03:00Z'), mailer });
    assert.equal(mailer.sent.length, 2);
    await run([first], { apply: true, now: at('2029-01-03T03:00Z'), mailer: fakeMailer() });
    const toSecond = mailer.sent.find((m) => m.to !== first.email);
    assert.equal(toSecond.to, changed);
    // The warning and reminder went to another address than the one the
    // account has now: nothing is deleted, and the next run warns again
    const latest = 'latest-' + Date.now() + '@example.test';
    await Account.updateOne({ _id: first._id }, { $set: { email: latest } });
    const confirm = fakeMailer();
    const c = await run([first], { apply: true, now: at('2029-01-11T03:00Z'), mailer: confirm });
    assert.equal(c.deletions, 0);
    assert.equal(c.cleared, 1);
    assert.equal(confirm.sent.length, 0);
  });

  await t.test('a deletion that stops part way is finished by the next run; the account record goes last', async () => {
    const u = await fullAccount({ lastSeen: { portal: at('2028-01-01') } });
    const browser = await fixtures.login(app, u);
    const realDeleteMany = Devices.deleteMany;
    Devices.deleteMany = () => Promise.reject(new Error('database went away'));
    let res;
    try {
      res = await fixtures.deleteAccount(browser, u._id);
    } finally {
      Devices.deleteMany = realDeleteMany;
    }
    assert.equal(res.status, 500);
    const stopped = await raw(u);
    assert.ok(stopped, 'the account record is still there');
    assert.ok(stopped.deleting.at instanceof Date);
    assert.equal(stopped.deleting.reason, 'self');
    assert.equal(await oauthModels.GrantCode.countDocuments({ user: u._id }), 0, 'links went before the account');
    assert.equal(await Devices.countDocuments({ username: u.username }), 1);
    // The next run, a while later, finishes it (no confirmation: the
    // person deleted it themselves)
    const mailer = fakeMailer();
    const c = await run([u], { apply: true, now: new Date(stopped.deleting.at.getTime() + 20 * 60 * 1000), mailer });
    assert.equal(c.resumedDeletions, 1);
    assert.equal(mailer.sent.length, 0);
    assert.deepEqual(Object.values(await leftOf(u)), [0, 0, 0, 0, 0, 0, 0]);
  });

  await t.test('a deletion still in progress elsewhere is left alone', async () => {
    const u = await fullAccount({ lastSeen: { portal: at('2028-01-01') } });
    const mark = at('2029-01-01T00:00Z');
    assert.equal(await accountDeletion.markAsync(u, { reason: 'self', at: mark }), true);
    assert.equal(await accountDeletion.markAsync(u, { reason: 'self', at: mark }), false, 'marked once');
    const c = await run([u], { apply: true, now: at('2029-01-01T00:05Z'), mailer: fakeMailer() });
    assert.equal(c.resumedDeletions, 0);
    assert.equal(await Account.countDocuments({ _id: u._id }), 1);
  });

  await t.test('deleting an account with no topics document leaves every other one', async () => {
    const other = await fullAccount();
    const unverified = await user({}, ['topics']);
    const topicsBefore = await Topics.countDocuments({});
    const browser = await fixtures.login(app, unverified);
    const res = await fixtures.deleteAccount(browser, unverified._id);
    assert.equal(res.status, 202);
    assert.equal(await Topics.countDocuments({}), topicsBefore);
    assert.equal(await Topics.countDocuments({ _id: other.topics }), 1);
  });

  await t.test('mail logs hold no address and no server error or response text', async () => {
    // The real SMTP adapter, not the tests' stub (test/run.js)
    const mailerPath = path.join(SRC, 'services', 'mail', 'smtp.js');
    const stubbed = require.cache[mailerPath];
    const nodemailer = require(require.resolve('nodemailer', { paths: [SRC] }));
    const realTransport = nodemailer.createTransport;
    const victim = 'victim-' + Date.now() + '@example.test';
    const failures = [
      Object.assign(new Error('Can\'t send mail - all recipients were rejected: 550 5.1.1 <' + victim + '>: Recipient address rejected'), { code: 'EENVELOPE', command: 'RCPT TO', responseCode: 550, response: '550 5.1.1 <' + victim + '> rejected', rejected: [victim] }),
      new Error('connect ECONNREFUSED for ' + victim),
    ];
    let next;
    nodemailer.createTransport = () => ({ sendMail: (message, cb) => next(cb), close() {} });
    const lines = [];
    const realLog = logger.log;
    logger.log = function (...args) {
      lines.push(JSON.stringify(args));
      return realLog.apply(this, args);
    };
    try {
      delete require.cache[mailerPath];
      const smtp = require(mailerPath);
      const send = () => smtp.send({ to: victim, from: 'sender@example.test', subject: 'Subject', text: 'text', html: '<p>html</p>' });
      next = (cb) => cb(failures[0]);
      const refused = await send();
      assert.equal(refused.outcome, 'refused');
      assert.equal(refused.code, 550);
      assert.equal(refused.recipientGone, true);
      next = (cb) => cb(failures[1]);
      assert.equal((await send()).outcome, 'unavailable');
      next = (cb) => cb(null, { response: '250 2.0.0 OK queued for <' + victim + '>', accepted: [victim] });
      assert.deepEqual(await send(), { outcome: 'sent' });
      assert.ok(!JSON.stringify(refused).includes(victim), 'the outcome holds no address');
      smtp.close();
    } finally {
      logger.log = realLog;
      nodemailer.createTransport = realTransport;
      require.cache[mailerPath] = stubbed;
    }
    const all = lines.join('\n');
    assert.match(all, /Not sent: EENVELOPE, SMTP 550/);
    assert.match(all, /Not sent: Error/);
    assert.ok(!all.includes(victim), 'no address');
    assert.ok(!/Recipient address|queued/.test(all), 'no server text');
  });

  await t.test('a confirmation only from the run that removed the account record', async () => {
    const u = await fullAccount({ lastSeen: { portal: at('2028-01-01') } });
    const mark = at('2029-01-01T00:00Z');
    assert.equal(await accountDeletion.markAsync(u, { reason: 'inactive', at: mark }), true);
    // Two runs pick up the same stopped deletion at once
    const mailer = fakeMailer({ delayMs: 10 });
    const now = at('2029-01-01T01:00Z');
    const [a, b] = await Promise.all([
      run([u], { apply: true, now, mailer }),
      run([u], { apply: true, now, mailer }),
    ]);
    assert.equal(mailer.sent.length, 1, 'one confirmation');
    assert.equal(a.confirmations + b.confirmations, 1);
    assert.equal(await Account.countDocuments({ _id: u._id }), 0);
    // And directly: only the first finish removes the record
    const v = await fullAccount();
    await accountDeletion.markAsync(v, { reason: 'self', at: mark });
    assert.equal(await accountDeletion.finishAsync(v, mark), true);
    assert.equal(await accountDeletion.finishAsync(v, mark), false);
  });

  await t.test('use after a warning clears it past a stale send claim; a live claim waits a run', async () => {
    const stale = await user({ lastSeen: { portal: at('2029-12-20') }, inactivity: { warnedAt: at('2028-12-10T03:00Z'), deleteOn: at('2029-01-10'), sending: at('2028-12-15T03:00Z') } });
    const live = await user({ lastSeen: { portal: at('2029-12-20') }, inactivity: { warnedAt: at('2028-12-10T03:00Z'), deleteOn: at('2029-01-10'), sending: at('2028-12-20T02:00Z') } });
    await run([stale, live], { apply: true, now: at('2028-12-20T03:00Z'), mailer: fakeMailer() });
    assert.equal((await raw(stale)).inactivity, undefined, 'cleared, claim and all');
    assert.ok((await raw(live)).inactivity.warnedAt, 'left while its claim is live');
    await run([live], { apply: true, now: at('2028-12-21T01:00Z'), mailer: fakeMailer() });
    assert.ok((await raw(live)).inactivity.warnedAt, 'still live (under a day)');
    await run([live], { apply: true, now: at('2028-12-22T03:00Z'), mailer: fakeMailer() });
    assert.equal((await raw(live)).inactivity, undefined, 'cleared once the claim is stale');
  });

  // Creates a device and a token for u just before its account record is
  // removed (as a request arriving during the deletion would)
  async function withLateRecords(u, fn) {
    const realDeleteOne = Account.deleteOne;
    let created = false;
    Account.deleteOne = function (...args) {
      const filter = args[0] || {};
      if (!created && String(filter._id) === String(u._id)) {
        created = true;
        return Promise.all([fixtures.createDevice(u), fixtures.bearerToken(u)]).then(() => realDeleteOne.apply(this, args));
      }
      return realDeleteOne.apply(this, args);
    };
    try {
      await fn();
    } finally {
      Account.deleteOne = realDeleteOne;
    }
    assert.ok(created, 'the late records were made');
  }

  await t.test('records created during the deletion are removed too (job and My Account)', async () => {
    const byJob = await fullAccount({ lastSeen: { portal: at('2028-01-01') } });
    await run([byJob], { apply: true, now: at('2028-12-10T03:00Z'), mailer: fakeMailer() });
    await run([byJob], { apply: true, now: at('2029-01-03T03:00Z'), mailer: fakeMailer() });
    await withLateRecords(byJob, async () => {
      const c = await run([byJob], { apply: true, now: at('2029-01-11T03:00Z'), mailer: fakeMailer() });
      assert.equal(c.deletions, 1);
    });
    assert.deepEqual(Object.values(await leftOf(byJob)), [0, 0, 0, 0, 0, 0, 0]);

    const bySelf = await fullAccount();
    const browser = await fixtures.login(app, bySelf);
    await withLateRecords(bySelf, async () => {
      const res = await fixtures.deleteAccount(browser, bySelf._id);
      assert.equal(res.status, 202);
    });
    assert.deepEqual(Object.values(await leftOf(bySelf)), [0, 0, 0, 0, 0, 0, 0]);
  });

  await t.test('exports: any PIN value, 0 and "0" too, is left out', async () => {
    const u = await fixtures.createUser();
    const pins = [0, '0', '1234', '', null];
    for (const pin of pins)
      await fixtures.createDevice(u, { friendlyName: 'Lock ' + String(pin), attributes: { require2FA: true, pin } });
    const data = await exportAccountAsync({ username: u.username });
    const pinOf = (name) => data.devices.find((d) => d.friendlyName === name).attributes.pin;
    assert.equal(pinOf('Lock 0'), '(set; not included)');
    assert.equal(pinOf('Lock 1234'), '(set; not included)');
    assert.equal(data.devices.filter((d) => d.attributes.pin === '(set; not included)').length, 3, '0, "0" and 1234');
    assert.equal(pinOf('Lock '), '');
    assert.equal(pinOf('Lock null'), null);
  });
};
