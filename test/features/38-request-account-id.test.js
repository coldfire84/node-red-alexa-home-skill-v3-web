'use strict';
// Privacy requests are keyed by the account's internal ID: the page shows
// it, each request record keeps it, and the recent requests list it.
// Records written before they held it get it from the deleted-account
// record of the same moment (scripts/backfill-request-account-id.js).
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { app, fixtures, SRC }) => {
  const { SITE_ORIGIN } = fixtures;
  const AdminAudit = fixtures.model('admin-audit');
  const DeletedAccount = fixtures.model('deleted-account');
  const dataRequests = require(path.join(SRC, 'services', 'data-requests'));
  const { parse } = require(
    path.join(SRC, '..', 'scripts', 'backfill-request-account-id')
  );

  const admin = await fixtures.createUser({ superuser: true });
  const agent = await fixtures.login(app, admin);
  const page = await agent.get('/admin/data-requests');
  const csrf = (/data-csrf="([^"]+)"/.exec(page.text) || [])[1];
  const call = (route, body) =>
    agent
      .post('/admin/data-requests/' + route)
      .set('Origin', SITE_ORIGIN)
      .set('X-CSRF-Token', csrf)
      .send(body);

  await t.test(
    'export and erase keep the account ID, and the recent requests show it',
    async () => {
      const a = await fixtures.createUser();
      const b = await fixtures.createUser();
      assert.equal(
        (await call('export', { id: String(a._id), email: a.email })).status,
        200
      );
      const erased = await call('delete', {
        id: String(b._id),
        username: b.username,
        email: b.email,
      });
      assert.equal(erased.status, 200);
      const ids = erased.body.recent.map((r) => r.accountId);
      assert.ok(ids.includes(String(a._id)) && ids.includes(String(b._id)));
      const again = await agent.get('/admin/data-requests');
      assert.match(again.text, /<th scope="col">Account ID<\/th>/);
      assert.match(
        again.text,
        new RegExp('<td class="dr-id">' + String(b._id) + '</td>')
      );
      assert.ok(!again.text.includes(b.email));
    }
  );

  await t.test('a record without one shows a dash', async () => {
    await AdminAudit.create({
      subject: 'data-request',
      at: new Date(),
      by: admin.username,
      action: 'export',
      outcome: 'done',
    });
    const res = await agent.get('/admin/data-requests');
    assert.match(res.text, /<td class="dr-id">-<\/td>/);
  });

  await t.test(
    'the backfill sets the ID only for exactly one admin deletion within 2 seconds',
    async () => {
      const base = Date.now() - 10 * 86400000;
      const id = () =>
        new (require(
          require.resolve('mongoose', { paths: [SRC] })
        ).Types.ObjectId)();
      const one = id();
      await DeletedAccount.create({
        _id: one,
        at: new Date(base + 1500),
        reason: 'admin',
      });
      // Two admin deletions near the second record: ambiguous
      await DeletedAccount.create({
        _id: id(),
        at: new Date(base + 60000),
        reason: 'admin',
      });
      await DeletedAccount.create({
        _id: id(),
        at: new Date(base + 60500),
        reason: 'admin',
      });
      // A self-deletion near the third: not taken
      await DeletedAccount.create({
        _id: id(),
        at: new Date(base + 120000),
        reason: 'self',
      });
      const rec = (ms) =>
        AdminAudit.create({
          subject: 'data-request',
          at: new Date(base + ms),
          by: admin.username,
          action: 'delete',
          outcome: 'done',
        });
      const r1 = await rec(0);
      const r2 = await rec(60200);
      const r3 = await rec(120000);
      const dry = await dataRequests.backfillAccountIdsAsync();
      assert.equal(dry.updated, 0);
      assert.equal(
        (await AdminAudit.findById(r1._id).lean()).accountId,
        undefined,
        'a dry run changes nothing'
      );
      const done = await dataRequests.backfillAccountIdsAsync({ apply: true });
      assert.ok(
        done.matched >= 1 && done.ambiguous >= 1 && done.unmatched >= 1
      );
      assert.equal(
        (await AdminAudit.findById(r1._id).lean()).accountId,
        String(one)
      );
      assert.equal(
        (await AdminAudit.findById(r2._id).lean()).accountId,
        undefined
      );
      assert.equal(
        (await AdminAudit.findById(r3._id).lean()).accountId,
        undefined
      );
      assert.ok(!parse([]).apply);
      assert.equal(parse(['--apply']).apply, true);
    }
  );
};
