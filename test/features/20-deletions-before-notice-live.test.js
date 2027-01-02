'use strict';
const testFlags = require('../flags');
// Before the one-year texts are live (NOTICE_LIVE false), a real run of
// the unused-account job starts nothing new: no warning, no reminder, no
// deletion for inactivity. It still finishes deletions already started,
// such as one its owner asked for in My Account. A finished deletion for
// inactivity removes the account at once, whatever happens to the email;
// only the address, language and username wait in a queue, for 30 days.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { fixtures, SRC }) => {
  const job = require(path.join(SRC, 'services', 'inactive-accounts'));
  const unusedTask = require(path.join(SRC, 'services', 'tasks', 'inactive-accounts'));
  const DeletionNotice = require(path.join(SRC, 'models', 'deletion-notice'));
  const { Account, Devices } = fixtures;
  const at = (s) => new Date(s);
  const when = at('2028-06-01T03:00:00Z');
  const mailer = (answer = () => true) => {
    const sent = [];
    return {
      sent,
      send(to, from, subject, text, html, cb) {
        sent.push(to);
        const r = answer(to);
        if (r === true) cb(true);
        else cb(false, { outcome: r });
      },
    };
  };
  async function account(fields) {
    const u = await fixtures.createUser();
    await Account.collection.updateOne({ _id: u._id }, { $set: Object.assign({ created: at('2026-01-01'), lastSeen: { portal: at('2027-01-01') } }, fields) });
    return u;
  }

  await t.test('the task asks for no new deletions while the texts are not live', async () => {
    assert.equal(job.NOTICE_LIVE, false);
    const saved = job.runAsync;
    let given;
    job.runAsync = async (options) => ((given = options), {});
    try {
      await unusedTask.task.run({ apply: true, clock: () => when, limits: {}, live: () => true });
      assert.equal(given.newDeletions.on, false);
      assert.deepEqual(given.newDeletions.filter, { _id: { $in: [] } }, 'off selects no account');
      assert.equal(unusedTask.task.applyBlocked, undefined, 'real runs are not refused');
    } finally {
      job.runAsync = saved;
    }
  });

  await t.test('a real run before then: nothing new, an owner deletion finished', async () => {
    const warnDue = await account({});
    const deleteDue = await account({ inactivity: { warnedAt: at('2028-04-01T03:00:00Z'), remindedAt: at('2028-04-25T03:00:00Z'), deleteOn: at('2028-05-01T03:00:00Z') } });
    const owner = await account({ deleting: { at: at('2028-05-31T00:00:00Z'), reason: 'self' } });
    await fixtures.createDevice(owner);
    const ids = [warnDue._id, deleteDue._id, owner._id];
    const m = mailer();
    const c = await job.runAsync({ apply: true, now: when, mailer: m, scope: { _id: { $in: ids } } });
    assert.equal(c.resumedDeletions, 1);
    assert.equal(c.warnings + c.reminders + c.deletions, 0);
    assert.deepEqual(m.sent, []);
    assert.equal(await Account.countDocuments({ _id: owner._id }), 0);
    assert.equal(await Devices.countDocuments({ username: owner.username }), 0);
    assert.equal((await Account.findById(warnDue._id).lean()).inactivity, undefined, 'no warning');
    assert.ok(await Account.findById(deleteDue._id), 'not deleted');
    // A dry run follows the same decision: nothing new before then, what is
    // due once the flag is on
    const dry = await job.runAsync({ now: when, scope: { _id: { $in: ids } } });
    assert.equal(dry.warnings + dry.deletions, 0);
    testFlags.set('unused-account-emails', 'on');
    try {
      const later = await job.runAsync({ now: when, scope: { _id: { $in: ids } } });
      assert.equal(later.warnings, 1);
      assert.equal(later.deletions, 1);
    } finally {
      testFlags.reset();
    }
    await Account.deleteMany({ _id: { $in: ids } });
  });

  await t.test('a deletion for inactivity with the mail server down: the account is gone, the queue keeps three fields', async () => {
    // From the notice date
    testFlags.set('unused-account-emails', 'on');
    const due = await account({ language: 'de', inactivity: { warnedAt: at('2028-04-01T03:00:00Z'), remindedAt: at('2028-04-25T03:00:00Z'), deleteOn: at('2028-05-01T03:00:00Z') } });
    const down = mailer(() => 'unavailable');
    await assert.rejects(job.runAsync({ apply: true, now: when, mailer: down, scope: { _id: due._id } }), (e) => e.reason === 'mail unavailable');
    assert.equal(await Account.countDocuments({ _id: due._id }), 0, 'removed whatever the email');
    const notice = await DeletionNotice.findById(due._id).lean();
    assert.deepEqual(
      { email: notice.email, language: notice.language, username: notice.username },
      { email: due.email, language: 'de', username: due.username }
    );
    assert.equal(notice.expiresAt.getTime() - notice.deletedAt.getTime(), 30 * 24 * 60 * 60 * 1000);
    const indexes = await DeletionNotice.collection.indexes();
    assert.ok(indexes.some((i) => i.key.expiresAt === 1 && i.expireAfterSeconds === 0), 'expires');
    // Sent on a later run, then removed
    const up = mailer();
    const c = await job.runAsync({ apply: true, now: at('2028-06-02T03:00:00Z'), mailer: up, scope: { _id: due._id } });
    assert.equal(c.confirmations, 1);
    assert.deepEqual(up.sent, [due.email]);
    assert.equal(await DeletionNotice.countDocuments({ _id: due._id }), 0);
    testFlags.reset();
  });
};
