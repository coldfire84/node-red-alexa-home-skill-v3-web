'use strict';
// When an account is deleted from My Account or erased on Admin, Privacy
// requests, its owner gets one email confirming it, to the verified
// address read before the deletion. Nothing that holds or is keyed by the
// address is stored for it, and a finished email record keeps neither.
// A send that fails still leaves the deletion done, and the Admin page says
// the email was not sent; it is not tried again later.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { app, mail, fixtures, SRC }) => {
  const { Account, SITE_ORIGIN } = fixtures;
  const mongoose = require(require.resolve('mongoose', { paths: [SRC] }));
  const accountMail = require(path.join(SRC, 'services', 'account-mail'));
  // A confirmation the mail server does not take in this time is not sent
  accountMail.settings.deletedWaitMs = 1500;

  const admin = await fixtures.createUser({ admin: true });
  const adminAgent = await fixtures.login(app, admin);
  const pageRes = await adminAgent.get('/admin/data-requests');
  const csrf = (/data-csrf="([^"]+)"/.exec(pageRes.text) || [])[1];
  const erase = (u) =>
    adminAgent
      .post('/admin/data-requests/delete')
      .set('Origin', SITE_ORIGIN)
      .set('X-CSRF-Token', csrf)
      .send({ id: String(u._id), username: u.username, email: u.email });
  const sentTo = (address) => mail.filter((m) => m.to === address);

  // Every collection, searched for the address in any form
  async function nothingHolds(address) {
    const keyed = accountMail.keyOf(address);
    const db = mongoose.connection.db;
    for (const { name } of await db.listCollections().toArray()) {
      const docs = await db.collection(name).find({}).toArray();
      const text = JSON.stringify(docs).toLowerCase();
      assert.ok(
        !text.includes(address.toLowerCase()),
        name + ' holds the address'
      );
      assert.ok(!text.includes(keyed), name + ' holds the keyed address');
    }
  }

  await t.test(
    'an erasure sends one confirmation to the address, after the account has gone',
    async () => {
      const u = await fixtures.createUser();
      const res = await erase(u);
      assert.equal(res.status, 200);
      assert.equal(res.body.confirmation, 'sent');
      const sent = sentTo(u.email);
      assert.equal(sent.length, 1);
      assert.match(sent[0].subject, /has been deleted/);
      assert.match(sent[0].text, new RegExp(u.username.replace(/[.]/g, '\\.')));
      assert.match(sent[0].text, /privacy@cb-net\.co\.uk/);
      assert.match(
        sent[0].text,
        /Copies in our backups are not used and are deleted within 30 days\./
      );
      assert.equal(await Account.exists({ _id: u._id }), null);
      await nothingHolds(u.email);
    }
  );

  await t.test(
    'a deletion from My Account sends one confirmation, after the answer',
    async () => {
      const u = await fixtures.createUser();
      const agent = await fixtures.login(app, u);
      const res = await fixtures.deleteAccount(agent, u._id);
      assert.equal(res.status, 202);
      await fixtures.mailSettled();
      assert.equal(sentTo(u.email).length, 1);
      assert.equal(await Account.exists({ _id: u._id }), null);
      await nothingHolds(u.email);
    }
  );

  await t.test(
    'an erasure sends nothing when the address the admin ticked is not the verified one',
    async () => {
      const u = await fixtures.createUser();
      // A change to a new address, not verified yet: the verified one is
      // the previous address, which the admin did not confirm
      const fresh = 'new-' + u.email;
      await Account.updateOne(
        { _id: u._id },
        {
          $set: {
            email: fresh,
            emailChange: { previous: u.email, at: new Date() },
          },
        }
      );
      const res = await adminAgent
        .post('/admin/data-requests/delete')
        .set('Origin', SITE_ORIGIN)
        .set('X-CSRF-Token', csrf)
        .send({ id: String(u._id), username: u.username, email: fresh });
      assert.equal(res.status, 200);
      assert.equal(res.body.confirmation, 'skipped');
      assert.equal(sentTo(u.email).length + sentTo(fresh).length, 0);
      assert.equal(await Account.exists({ _id: u._id }), null);
    }
  );

  await t.test('an unverified address gets no email', async () => {
    const u = await fixtures.createUser();
    await Account.updateOne({ _id: u._id }, { $set: { isVerified: false } });
    const res = await erase(u);
    assert.equal(res.status, 200);
    assert.equal(res.body.confirmation, 'skipped');
    assert.equal(sentTo(u.email).length, 0);
    assert.equal(await Account.exists({ _id: u._id }), null);
  });

  await t.test(
    'a send that fails still completes the erasure and reports not sent',
    async () => {
      const u = await fixtures.createUser();
      let tries = 0;
      mail.respond = (m) => {
        if (m.to === u.email) tries += 1;
        return m.to === u.email
          ? { outcome: 'unavailable' }
          : { outcome: 'sent' };
      };
      let res;
      try {
        res = await erase(u);
        await fixtures.mailSettled();
      } finally {
        mail.respond = () => ({ outcome: 'sent' });
      }
      assert.equal(res.status, 200);
      assert.equal(res.body.confirmation, 'not sent');
      assert.equal(
        tries,
        1,
        'tried, then cancelled: it is not tried again later'
      );
      assert.equal(await Account.exists({ _id: u._id }), null);
      await nothingHolds(u.email);
    }
  );
};
