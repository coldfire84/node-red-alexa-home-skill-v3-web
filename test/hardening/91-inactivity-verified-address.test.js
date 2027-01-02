'use strict';
// Unused-account emails go only to the account's last verified address:
// while a change of address is pending that is the address before the
// change, and an account that never verified an address gets none. The
// recorded warning holds a fingerprint of the address it went to: once
// the last verified address is another one, the warning is cleared and
// the next run warns the new address.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { fixtures, SRC }) => {
  // The job's rules are tested with new work allowed: the flag
  // unused-account-emails on, as from the notice date
  require('../flags').set('unused-account-emails', 'on');
  const job = require(path.join(SRC, 'services', 'inactive-accounts'));
  const { Account } = fixtures;
  const at = (s) => new Date(s);
  function fakeMailer() {
    const sent = [];
    return {
      sent,
      send(to, from, subject, text, html, callback) {
        sent.push({ to, subject });
        callback(true);
      },
    };
  }
  const run = (users, options) => job.runAsync(Object.assign({ scope: { _id: { $in: users.map((u) => u._id) } } }, options));
  async function user(fields = {}) {
    const account = await fixtures.createUser();
    await Account.collection.updateOne({ _id: account._id }, { $set: Object.assign({ lastSeen: { portal: at('2028-03-10') } }, fields) });
    return Account.findById(account._id);
  }
  const WARN = '2029-02-08T03:00Z';
  const REMIND = '2029-03-03T03:00Z';
  const DELETE = '2029-03-10T03:00Z';

  await t.test('while a change is pending, the warning goes to the last verified address', async () => {
    const u = await user();
    const verified = u.email;
    await Account.collection.updateOne(
      { _id: u._id },
      { $set: { email: 'pending-' + u.username + '@new.example', isVerified: false, emailChange: { previous: verified, at: at('2029-01-01') } } }
    );
    const mailer = fakeMailer();
    const c = await run([u], { apply: true, now: at(WARN), mailer });
    assert.equal(c.warnings, 1);
    assert.deepEqual(mailer.sent.map((m) => m.to), [verified]);
    assert.equal((await Account.findById(u._id).lean()).inactivity.warnedAddress, job.addressKey(verified));
  });

  await t.test('an account that never verified an address gets no warning', async () => {
    const u = await user({ isVerified: false });
    const mailer = fakeMailer();
    const c = await run([u], { apply: true, now: at(WARN), mailer });
    assert.equal(c.warnings, 0);
    assert.equal(c.noAddress, 1);
    assert.equal(mailer.sent.length, 0);
  });

  await t.test('a warning to an address the account no longer has is cleared, and the new address is warned', async () => {
    const u = await user();
    const mailer = fakeMailer();
    assert.equal((await run([u], { apply: true, now: at(WARN), mailer })).warnings, 1);
    const moved = 'moved-' + u.username + '@new.example';
    await Account.collection.updateOne({ _id: u._id }, { $set: { email: moved, isVerified: true } });
    const next = await run([u], { apply: true, now: at(REMIND), mailer });
    assert.equal(next.reminders, 0, 'no reminder to the new address for a warning it never got');
    assert.equal(next.cleared, 1);
    const again = await run([u], { apply: true, now: at(REMIND), mailer });
    assert.equal(again.warnings, 1);
    assert.deepEqual(mailer.sent.map((m) => m.to), [u.email, moved]);
  });

  await t.test('changing A to B and back to A clears the warning sent to A before', async () => {
    const u = await user();
    const mailer = fakeMailer();
    assert.equal((await run([u], { apply: true, now: at(WARN), mailer })).warnings, 1);
    assert.equal((await Account.findById(u._id).lean()).inactivity.warnedRevision, 0);
    // Two verified changes later the account is back on A
    await Account.collection.updateOne({ _id: u._id }, { $set: { emailRevision: 2 } });
    const next = await run([u], { apply: true, now: at(REMIND), mailer });
    assert.equal(next.reminders, 0);
    assert.equal(next.cleared, 1);
  });

  await t.test('a warning recorded without a revision stands only while its address still matches', async () => {
    const legacy = async (inactivity, fields = {}) => {
      const u = await user();
      await Account.collection.updateOne({ _id: u._id }, { $set: Object.assign({ inactivity: Object.assign({ warnedAt: at('2029-02-08T03:00Z'), deleteOn: at('2029-03-10T00:00Z') }, inactivity) }, fields) });
      return Account.findById(u._id);
    };
    const mailer = fakeMailer();
    const matching = await legacy({ warnedAddress: job.addressKey('placeholder') });
    await Account.collection.updateOne({ _id: matching._id }, { $set: { 'inactivity.warnedAddress': job.addressKey(matching.email), emailRevision: 2 } });
    const unchanged = await legacy({});
    const changed = await legacy({}, { emailRevision: 1 });
    const c = await run([matching, unchanged, changed], { apply: true, now: at(REMIND), mailer });
    assert.equal(c.reminders, 2, 'the matching fingerprint and the unchanged address stand');
    assert.equal(c.cleared, 1, 'no fingerprint and a changed address: cleared');
    assert.equal((await Account.findById(changed._id).lean()).inactivity, undefined);
  });

  await t.test('the deletion confirmation goes to the last verified address', async () => {
    const u = await user();
    const verified = u.email;
    const mailer = fakeMailer();
    assert.equal((await run([u], { apply: true, now: at(WARN), mailer })).warnings, 1);
    assert.equal((await run([u], { apply: true, now: at(REMIND), mailer })).reminders, 1);
    await Account.collection.updateOne(
      { _id: u._id },
      { $set: { email: 'late-' + u.username + '@new.example', isVerified: false, emailChange: { previous: verified, at: at('2029-03-05') } } }
    );
    const c = await run([u], { apply: true, now: at(DELETE), mailer });
    assert.equal(c.deletions, 1);
    assert.equal(c.confirmations, 1);
    assert.deepEqual(mailer.sent.map((m) => m.to), [verified, verified, verified]);
  });
};
