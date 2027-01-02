'use strict';
// Unused accounts (services/inactive-accounts.js): warned 30 days before
// one year without use, reminded 7 days before, then deleted the same way
// as a person deleting their own account, with a confirmation. Any use
// since the warning keeps the account; a warning is always sent at least
// 30 days before a deletion, however late the job runs. Dry runs change
// nothing; preview mode refuses; logs hold counts only.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { app, fixtures, SRC }) => {
  // The job's rules are tested with new work allowed: the flag
  // unused-account-emails on, as from the notice date
  require('../flags').set('unused-account-emails', 'on');
  const job = require(path.join(SRC, 'services', 'inactive-accounts'));
  const preview = require(path.join(SRC, 'services', 'preview'));
  const logger = require(path.join(SRC, 'loaders', 'logger'));
  const AlexaAuth = fixtures.model('alexa-auth');
  const Topics = fixtures.model('topics');
  const { Account, Devices, oauthModels, SITE_ORIGIN } = fixtures;
  const at = (s) => new Date(s);

  // A fake mailer that records what it was given
  function fakeMailer({ fail = false } = {}) {
    const sent = [];
    return {
      sent,
      send(to, from, subject, text, html, callback, options) {
        sent.push({ to, subject, text, html, options });
        callback(!fail);
      },
    };
  }

  // Runs the job on the given accounts only (other tests' accounts stay out)
  const run = (users, options) =>
    job.runAsync(
      Object.assign({ scope: { _id: { $in: users.map((u) => u._id) } } }, options)
    );

  async function user(fields = {}) {
    const account = await fixtures.createUser();
    await Account.collection.updateOne({ _id: account._id }, { $set: fields });
    return Account.findById(account._id);
  }
  const state = async (u) => (await Account.findById(u._id).lean()).inactivity;

  await t.test('the timeline: warning 30 days before one year, reminder 7 days before, deletion, confirmation', async () => {
    const u = await user({ lastSeen: { portal: at('2028-03-10') }, language: 'de' });
    await fixtures.createDevice(u);
    const mailer = fakeMailer();
    const go = (now) => run([u], { apply: true, now: at(now), mailer });

    let c = await go('2029-02-07T03:00Z');
    assert.equal(c.warnings, 0, 'not yet: 31 days before');
    c = await go('2029-02-08T03:00Z');
    assert.equal(c.warnings, 1);
    const s = await state(u);
    assert.equal(s.warnedAt.toISOString(), '2029-02-08T03:00:00.000Z');
    // At least 30 days after the warning, rounded up to the run time
    assert.equal(s.deleteOn.toISOString(), '2029-03-10T03:00:00.000Z');
    assert.equal(mailer.sent.length, 1);
    const warning = mailer.sent[0];
    assert.equal(warning.to, u.email);
    assert.deepEqual(warning.options, { hideAddress: true, lane: 'operational' });
    assert.match(warning.subject, /10\. März 2029/, 'in the account language, with the date');
    assert.ok(warning.text.includes(u.username));
    assert.match(warning.text, /https:\/\/red\.example\.test\/de\/login/, 'how to keep it, in the account language');
    assert.match(warning.text, /Alexa, Google Home oder Node-RED/);
    assert.match(warning.text, /Konto löschen/, 'how to delete it now');
    assert.match(warning.html, /<a href="https:\/\/red\.example\.test\/de\/login"/);

    c = await go('2029-02-09T03:00Z');
    assert.equal(c.warnings + c.reminders, 0, 'each email once');
    c = await go('2029-03-02T03:00Z');
    assert.equal(c.reminders, 0, '8 days before: no reminder yet');
    c = await go('2029-03-03T03:00Z');
    assert.equal(c.reminders, 1);
    assert.equal((await state(u)).deleteOn.toISOString(), '2029-03-10T03:00:00.000Z', 'on time: the day stays');
    assert.ok((await state(u)).remindedAt);
    assert.match(mailer.sent[1].subject, /wenn Sie es nicht nutzen$/);
    c = await go('2029-03-04T03:00Z');
    assert.equal(c.reminders, 0, 'one reminder');
    c = await go('2029-03-10T02:59Z');
    assert.equal(c.deletions, 0, 'not before the day');
    assert.ok(await Account.exists({ _id: u._id }));
    c = await go('2029-03-10T03:00Z');
    assert.equal(c.deletions, 1);
    assert.equal(c.confirmations, 1);
    assert.equal(await Account.exists({ _id: u._id }), null);
    assert.equal(await Devices.countDocuments({ username: u.username }), 0);
    assert.equal(mailer.sent.length, 3);
    assert.equal(mailer.sent[2].to, u.email);
    assert.match(mailer.sent[2].text, /gelöscht/);
  });

  await t.test('English by default; the date in the account language format', async () => {
    const u = await user({ lastSeen: { alexa: at('2028-03-10') } });
    const mailer = fakeMailer();
    await run([u], { apply: true, now: at('2029-02-10T03:00Z'), mailer });
    assert.equal(mailer.sent[0].subject, 'Your Test Brand account will be deleted on 12 March 2029');
    assert.match(mailer.sent[0].text, /Your Test Brand account, username \S+, is due to be deleted on 12 March 2029\./);
    assert.match(mailer.sent[0].text, /open My Account and select Delete account/);
    assert.ok(!/&#39;|&amp;/.test(mailer.sent[0].text), 'plain text is not HTML-escaped');
  });

  await t.test('any use after the warning keeps the account and clears the warning', async () => {
    for (const source of ['alexa', 'google', 'nodeRed', 'portal']) {
      const u = await user({ lastSeen: { portal: at('2028-03-10') } });
      const mailer = fakeMailer();
      await run([u], { apply: true, now: at('2029-02-08T03:00Z'), mailer });
      assert.ok((await state(u)).warnedAt);
      // Used on the day of the warning (the day is all lastSeen records)
      await Account.updateOne({ _id: u._id }, { $set: { ['lastSeen.' + source]: at('2029-02-08') } });
      const c = await run([u], { apply: true, now: at('2029-03-20T03:00Z'), mailer });
      assert.equal(c.cleared, 1, source);
      assert.equal(c.deletions, 0, source);
      assert.ok(await Account.exists({ _id: u._id }), source);
      assert.equal(await state(u), undefined, source + ': warning cleared');
      assert.equal(mailer.sent.length, 1, source + ': no more email');
    }
  });

  await t.test('a job that did not run for a while never skips the 30-day warning or the reminder', async () => {
    const u = await user({ lastSeen: { nodeRed: at('2028-01-01') } });
    const mailer = fakeMailer();
    const go = (now) => run([u], { apply: true, now: at(now), mailer });
    // First run five months after the year
    let c = await go('2029-06-01T03:00Z');
    assert.equal(c.warnings, 1);
    assert.equal(c.deletions, 0);
    assert.equal((await state(u)).deleteOn.toISOString(), '2029-07-01T03:00:00.000Z');
    c = await go('2029-07-01T03:00Z');
    assert.equal(c.deletions, 0);
    assert.equal(c.reminders, 1, 'the reminder still comes');
    // Sent six days late: the day moves to 7 days after it
    assert.equal((await state(u)).deleteOn.toISOString(), '2029-07-08T03:00:00.000Z');
    // A deletion day set too early (by hand) does not shorten the notice
    await Account.updateOne({ _id: u._id }, { $set: { 'inactivity.deleteOn': at('2029-06-05') } });
    c = await go('2029-07-01T23:00Z');
    assert.equal(c.deletions, 0, '30 days after the warning at the earliest');
    c = await go('2029-07-08T02:59Z');
    assert.equal(c.deletions, 0, '7 days after the reminder at the earliest');
    c = await go('2029-07-08T03:00Z');
    assert.equal(c.deletions, 1);
  });

  await t.test('a warning that could not be sent is not recorded and no deletion follows', async () => {
    const u = await user({ lastSeen: { portal: at('2028-01-01') } });
    // The mail server cannot be reached: sending stops for the run
    await assert.rejects(run([u], { apply: true, now: at('2029-06-01T03:00Z'), mailer: fakeMailer({ fail: true }) }), (e) => {
      assert.equal(e.reason, 'mail unavailable');
      assert.equal(e.counts.failedWarnings, 1);
      return true;
    });
    const after = await state(u);
    assert.equal(after && after.warnedAt, undefined, 'no warning recorded');
    assert.equal(after && after.sending, undefined, 'the claim is released');
    const c = await run([u], { apply: true, now: at('2029-08-01T03:00Z'), mailer: fakeMailer() });
    assert.equal(c.deletions, 0);
    assert.equal(c.warnings, 1, 'warned (late), not deleted');
  });

  await t.test('without lastSeen the clock starts at tracking start or the created day, whichever is later', async () => {
    assert.equal(job.SETTINGS.trackingStart.toISOString(), '2026-12-24T00:00:00.000Z');
    assert.equal(job.SETTINGS.months, 12);
    const old = await user({ created: at('2019-05-01') });
    await Account.collection.updateOne({ _id: old._id }, { $unset: { lastSeen: 1 } });
    const recent = await user({ created: at('2027-05-05T10:00Z') });
    const noCreated = await user({});
    await Account.collection.updateOne({ _id: noCreated._id }, { $unset: { created: 1 } });
    const plan = async (u, now) => job.planFor(await Account.findById(u._id).lean(), at(now)).action;
    assert.equal(await plan(old, '2027-11-23T23:00Z'), 'none');
    assert.equal(await plan(old, '2027-11-24T03:00Z'), 'warn');
    assert.equal(await plan(noCreated, '2027-11-24T03:00Z'), 'warn');
    assert.equal(await plan(recent, '2027-11-24T03:00Z'), 'none');
    // Created 10:00: the year runs from 10:00, not from midnight
    assert.equal(await plan(recent, '2028-04-05T09:59Z'), 'none');
    assert.equal(await plan(recent, '2028-04-05T10:00Z'), 'warn');
    // Nothing is deleted before tracking start plus one year
    const mailer = fakeMailer();
    await run([old], { apply: true, now: at('2027-11-24T03:00Z'), mailer });
    assert.equal((await state(old)).deleteOn.toISOString(), '2027-12-24T03:00:00.000Z');
    const c = await run([old], { apply: true, now: at('2027-12-23T23:59Z'), mailer });
    assert.equal(c.deletions, 0);
    // The reminder came late, so the day moved on with it: 7 days after
    // it, rounded up to the run time
    assert.equal(c.reminders, 1);
    assert.equal((await state(old)).deleteOn.toISOString(), '2027-12-31T03:00:00.000Z');
  });

  await t.test('superusers are never warned or deleted', async () => {
    const su = await user({ superuser: true, created: at('2019-01-01') });
    await Account.collection.updateOne({ _id: su._id }, { $unset: { lastSeen: 1 } });
    const mailer = fakeMailer();
    const c = await run([su], { apply: true, now: at('2031-01-01T03:00Z'), mailer });
    assert.equal(c.checked, 0);
    assert.equal(mailer.sent.length, 0);
    assert.equal(job.planFor(await Account.findById(su._id).lean(), at('2031-01-01')).action, 'excluded');
    // Even with a warning state written by hand
    await Account.collection.updateOne({ _id: su._id }, { $set: { inactivity: { warnedAt: at('2030-01-01'), deleteOn: at('2030-02-01') } } });
    await run([su], { apply: true, now: at('2031-01-01T03:00Z'), mailer });
    assert.ok(await Account.exists({ _id: su._id }));
  });

  await t.test('accounts without an email address are counted and kept', async () => {
    const u = await user({ email: '', lastSeen: { portal: at('2028-01-01') } });
    const c = await run([u], { apply: true, now: at('2030-01-01T03:00Z'), mailer: fakeMailer() });
    assert.equal(c.noAddress, 1);
    assert.equal(await state(u), undefined);
  });

  // Everything an account owns, per collection
  async function footprint(u) {
    return {
      account: await Account.countDocuments({ _id: u._id }),
      devices: await Devices.countDocuments({ username: u.username }),
      grantCodes: await oauthModels.GrantCode.countDocuments({ user: u._id }),
      accessTokens: await oauthModels.AccessToken.countDocuments({ user: u._id }),
      refreshTokens: await oauthModels.RefreshToken.countDocuments({ user: u._id }),
      lwaGrants: await AlexaAuth.AlexaAuthGrantCode.countDocuments({ user: u._id }),
      lwaAccess: await AlexaAuth.AlexaAuthAccessToken.countDocuments({ user: u._id }),
      lwaRefresh: await AlexaAuth.AlexaAuthRefreshToken.countDocuments({ user: u._id }),
      topics: await Topics.countDocuments({ _id: u.topics }),
    };
  }
  let topicId = 900000;
  async function fullAccount() {
    topicId += 1;
    await Topics.collection.insertOne({ _id: topicId, topics: ['command/%u/#'] });
    const u = await user({ lastSeen: { google: at('2028-01-01') }, topics: topicId });
    await fixtures.createDevice(u);
    await fixtures.createDevice(u);
    await fixtures.bearerToken(u);
    await oauthModels.RefreshToken.create({ user: u._id });
    const grant = await AlexaAuth.AlexaAuthGrantCode.create({ code: 'lwa-code-' + u._id, user: u._id });
    await AlexaAuth.AlexaAuthAccessToken.create({ token: 'lwa-access-' + u._id, user: u._id, grant: grant._id });
    await AlexaAuth.AlexaAuthRefreshToken.create({ token: 'lwa-refresh-' + u._id, user: u._id });
    return u;
  }

  await t.test('deletion removes exactly what deleting your own account in My Account removes', async () => {
    const self = await fullAccount();
    const unused = await fullAccount();
    const before = await footprint(self);
    assert.deepEqual(await footprint(unused), before);
    assert.ok(Object.values(before).every((n) => n > 0), 'something of each kind to delete');
    const browser = await fixtures.login(app, self);
    const res = await fixtures.deleteAccount(browser, self._id);
    assert.equal(res.status, 202);
    const mailer = fakeMailer();
    await run([unused], { apply: true, now: at('2028-12-10T03:00Z'), mailer });
    await run([unused], { apply: true, now: at('2029-01-03T03:00Z'), mailer });
    const c = await run([unused], { apply: true, now: at('2029-01-11T03:00Z'), mailer });
    assert.equal(c.deletions, 1);
    const after = await footprint(self);
    assert.deepEqual(await footprint(unused), after);
    assert.ok(Object.values(after).every((n) => n === 0));
  });

  await t.test('a dry run changes nothing and sends nothing; it counts what is due', async () => {
    const warned = await user({ lastSeen: { portal: at('2028-01-01') } });
    const fresh = await user({ lastSeen: { portal: at('2028-01-01') } });
    await run([warned], { apply: true, now: at('2028-12-10T03:00Z'), mailer: fakeMailer() });
    await run([warned], { apply: true, now: at('2029-01-03T03:00Z'), mailer: fakeMailer() });
    const snapshot = async () => JSON.stringify(await Account.find({ _id: { $in: [warned._id, fresh._id] } }).sort({ _id: 1 }).lean());
    const before = await snapshot();
    const mailer = fakeMailer();
    const c = await run([warned, fresh], { now: at('2029-01-15T03:00Z'), mailer });
    assert.equal(c.deletions, 1);
    assert.equal(c.warnings, 1);
    assert.equal(mailer.sent.length, 0);
    assert.equal(await snapshot(), before);
    // Without a mailer, too
    await run([warned, fresh], { now: at('2029-01-15T03:00Z') });
    assert.equal(await snapshot(), before);
  });

  await t.test('limits: deletions and emails per run; the rest wait for a later run', async () => {
    const users = [];
    for (let i = 0; i < 3; i++) users.push(await user({ lastSeen: { portal: at('2028-01-01') } }));
    const mailer = fakeMailer();
    let c = await run(users, { apply: true, now: at('2028-12-10T03:00Z'), mailer, maxEmails: 2 });
    assert.equal(c.warnings, 2);
    assert.equal(c.deferredWarnings, 1);
    c = await run(users, { apply: true, now: at('2028-12-11T03:00Z'), mailer, maxEmails: 2 });
    assert.equal(c.warnings, 1);
    c = await run(users, { apply: true, now: at('2029-01-05T03:00Z'), mailer });
    assert.equal(c.reminders, 3, 'each reminded before any deletion');
    c = await run(users, { apply: true, now: at('2029-03-01T03:00Z'), mailer, limit: 2 });
    assert.equal(c.deletions, 2);
    assert.equal(c.deferredDeletions, 1);
    c = await run(users, { apply: true, now: at('2029-03-02T03:00Z'), mailer, limit: 2 });
    assert.equal(c.deletions, 1);
  });

  await t.test('preview mode refuses', async () => {
    const real = preview.enabled;
    preview.enabled = () => true;
    try {
      await assert.rejects(job.runAsync({ now: at('2029-01-01') }), /preview mode/);
      await assert.rejects(job.runAsync({ apply: true, now: at('2029-01-01'), mailer: fakeMailer() }), /preview mode/);
    } finally {
      preview.enabled = real;
    }
  });

  await t.test('log lines hold counts only: no user names, addresses or ids', async () => {
    const u = await fullAccount();
    const lines = [];
    const realLog = logger.log;
    logger.log = function (...args) {
      lines.push(JSON.stringify(args));
      return realLog.apply(this, args);
    };
    try {
      const mailer = fakeMailer();
      await run([u], { apply: true, now: at('2028-12-10T03:00Z'), mailer });
      await run([u], { apply: true, now: at('2029-01-05T03:00Z'), mailer });
      // The reminder was two days late: the day moved to 12 January
      await run([u], { apply: true, now: at('2029-01-12T03:00Z'), mailer });
      assert.equal(mailer.sent.length, 3);
    } finally {
      logger.log = realLog;
    }
    assert.ok(lines.length >= 3);
    const all = lines.join('\n');
    for (const value of [u.username, u.email, String(u._id)]) assert.ok(!all.includes(value));
  });
};
