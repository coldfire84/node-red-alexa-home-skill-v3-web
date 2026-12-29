'use strict';
// The last verified address kept while a change is pending
// (account.emailChange.previous) belongs to one account: a unique index,
// ignoring case. A verification send for an older change neither removes
// a newer change's links nor goes out. If a password reset ever matches
// two accounts (one's address is another's last verified one), nothing is
// sent and the support address is shown.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

module.exports = async (t, { app, mail, fixtures, SRC }) => {
  const { SITE_ORIGIN } = fixtures;
  const Account = require(path.join(SRC, 'models', 'account'));
  const VerifyEmail = require(path.join(SRC, 'models', 'verifyEmail'));
  const LostPassword = require(path.join(SRC, 'models', 'lostPassword'));
  const emailChange = require(path.join(SRC, 'services', 'email-change'));
  const Mailer = require(path.join(SRC, 'services', 'sendemail'));
  const stamp = Date.now().toString(36);
  await Account.init();

  await t.test('two accounts cannot hold the same last verified address, in any case', async () => {
    const a = await fixtures.createUser();
    const b = await fixtures.createUser();
    const kept = 'kept-' + stamp + '@example.test';
    await Account.updateOne({ _id: a._id }, { $set: { emailChange: { previous: kept, at: new Date() } } });
    await assert.rejects(
      Account.updateOne({ _id: b._id }, { $set: { emailChange: { previous: kept.toUpperCase(), at: new Date() } } }),
      (e) => e.code === 11000
    );
    // Accounts without a pending change are not in the index
    await Account.updateOne({ _id: a._id }, { $unset: { emailChange: 1 } });
    await Account.updateOne({ _id: b._id }, { $set: { emailChange: { previous: kept, at: new Date() } } });
  });

  await t.test('a delayed send for an older change keeps the newer links and sends nothing', async () => {
    const user = await fixtures.createUser();
    const first = 'first-' + stamp + '@new.example';
    const second = 'second-' + stamp + '@new.example';
    const older = await emailChange.saveChange(await Account.findById(user._id), first, new Date());
    const newer = await emailChange.saveChange(older, second, new Date());
    const link = await emailChange.newToken(newer);
    const since = mail.length;
    // The older change's send comes late
    assert.equal(await emailChange.sendVerification(older, { mailer: new Mailer(), locale: 'en' }), false);
    assert.equal(mail.length, since, 'nothing sent');
    const links = await VerifyEmail.find({ user: user._id }).lean();
    assert.deepEqual(links.map((l) => [l.token, l.revision]), [[link.token, 0]]);
  });

  await t.test('a password reset that matches two accounts sends no link, and emails the support address to it', async () => {
    const shared = 'shared-' + stamp + '@example.test';
    const holder = await fixtures.createUser({ email: shared });
    const other = await fixtures.createUser();
    await Account.updateOne({ _id: other._id }, { $set: { emailChange: { previous: shared, at: new Date() } } });
    const since = mail.length;
    const res = await request(app).post('/lost-password').set('Origin', SITE_ORIGIN).type('form').send({ email: shared });
    // The same answer as any address (109-email-enumeration)
    assert.equal(res.status, 202);
    assert.match(res.text, /^If shared-.* belongs to an account/);
    await fixtures.mailSettled();
    const sent = mail.slice(since);
    assert.deepEqual(sent.map((m) => m.to), [shared]);
    assert.ok(sent[0].text.includes('support@cb-net.co.uk'), 'the support address');
    assert.equal(await LostPassword.countDocuments({ user: { $in: [holder._id, other._id] } }), 0);
  });
};
