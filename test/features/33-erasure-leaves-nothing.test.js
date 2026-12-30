'use strict';
// After an account is deleted at its owner's request (My Account) or by an
// admin on request (Admin, Privacy requests), nothing is left that a
// search by its username or email address could find: the account, its
// email send records and any queued deletion email are gone. Only records
// with no personal details stay (the deleted id, the request record).
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { app, fixtures, SRC }) => {
  const { Account, SITE_ORIGIN } = fixtures;
  const MailSend = fixtures.model('mail-send');
  const DeletionNotice = fixtures.model('deletion-notice');
  const DeletedAccount = fixtures.model('deleted-account');
  const accountMail = require(path.join(SRC, 'services', 'account-mail'));

  const admin = await fixtures.createUser({ superuser: true });
  const adminAgent = await fixtures.login(app, admin);
  const pageRes = await adminAgent.get('/admin/data-requests');
  const csrf = (/data-csrf="([^"]+)"/.exec(pageRes.text) || [])[1];
  const call = (route, body) =>
    adminAgent
      .post('/admin/data-requests/' + route)
      .set('Origin', SITE_ORIGIN)
      .set('X-CSRF-Token', csrf)
      .send(body);

  // An account with email send records and a queued deletion email
  async function seed() {
    const u = await fixtures.createUser();
    await accountMail.allowAsync(u.email, 'verify');
    await accountMail.allowAsync(u.email.toUpperCase(), 'reset');
    await DeletionNotice.create({
      _id: u._id,
      email: u.email,
      username: u.username,
      language: 'en',
      deletedAt: new Date(),
      expiresAt: new Date(Date.now() + 86400000),
    });
    assert.equal(await MailSend.countDocuments({ address: accountMail.keyOf(u.email) }), 2);
    return u;
  }

  async function nothingFindable(u) {
    const cases = (s) => [s, s.toUpperCase(), s.toLowerCase(), ' ' + s + ' '];
    for (const query of [...cases(u.username), ...cases(u.email)]) {
      const res = await call('find', { query });
      assert.equal(res.status, 200);
      assert.deepEqual(res.body.matches, [], 'nothing found for a search');
    }
    assert.equal(await Account.exists({ _id: u._id }), null);
    assert.equal(await MailSend.countDocuments({ address: accountMail.keyOf(u.email) }), 0, 'no send records');
    assert.equal(await DeletionNotice.exists({ _id: u._id }), null, 'no deletion email queued');
    const kept = await DeletedAccount.findById(u._id).lean();
    assert.ok(kept, 'the deleted id is kept');
    const text = JSON.stringify(kept).toLowerCase();
    assert.ok(!text.includes(u.username.toLowerCase()), 'the kept id holds no username');
    assert.ok(!text.includes(u.email.toLowerCase()), 'the kept id holds no address');
  }

  await t.test('an admin erase on request leaves nothing a search can find', async () => {
    const u = await seed();
    const found = await call('find', { query: u.email.toUpperCase() });
    assert.equal(found.body.matches.length, 1, 'found before the erase');
    const res = await call('delete', { id: String(u._id), username: u.username, email: u.email });
    assert.equal(res.status, 200);
    await nothingFindable(u);
  });

  await t.test('a deletion from My Account leaves nothing a search can find', async () => {
    const u = await seed();
    const agent = await fixtures.login(app, u);
    const res = await fixtures.deleteAccount(agent, u._id);
    assert.equal(res.status, 202);
    await nothingFindable(u);
  });

  await t.test('another account keeps its own send records', async () => {
    const other = await fixtures.createUser();
    await accountMail.allowAsync(other.email, 'verify');
    const u = await seed();
    await call('delete', { id: String(u._id), username: u.username, email: u.email });
    assert.equal(await MailSend.countDocuments({ address: accountMail.keyOf(other.email) }), 1);
  });

  await t.test('an address another account still holds keeps its send records', async () => {
    const u = await seed();
    const other = await fixtures.createUser();
    await Account.updateOne(
      { _id: other._id },
      { $set: { emailChange: { previous: u.email.toUpperCase(), at: new Date() } } }
    );
    await call('delete', { id: String(u._id), username: u.username, email: u.email });
    assert.equal(await Account.exists({ _id: u._id }), null);
    assert.equal(await MailSend.countDocuments({ address: accountMail.keyOf(u.email) }), 2);
  });
};
