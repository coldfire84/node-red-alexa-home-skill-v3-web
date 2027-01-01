'use strict';
// Admin, Mail (routes/admin-mail.js): read-only, admins only, English, and
// no address, body or token on the page.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

module.exports = async (t, { app, fixtures, SRC }) => {
  const MailMessage = fixtures.model('mail-message');
  const MailDailyTotal = fixtures.model('mail-daily-total');
  const report = require(path.join(SRC, 'services', 'mail-report'));
  const secretAddress = 'stuck-' + Date.now() + '@example.test';

  await t.test(
    'counts, room, stuck messages and totals, with no address',
    async () => {
      const now = new Date();
      const old = new Date(now.getTime() - 60 * 60 * 1000);
      await MailMessage.create({
        kind: 'verify',
        lane: 'account',
        state: 'queued',
        to: secretAddress,
        params: {},
        attempts: 2,
        maxAttempts: 5,
        nextAttemptAt: new Date(now.getTime() + 60000),
        expiresAt: new Date(now.getTime() + 3600000),
        createdAt: old,
      });
      await MailDailyTotal.updateOne(
        { _id: '2026-12-31|verify|sent' },
        {
          $set: {
            day: '2026-12-31',
            kind: 'verify',
            lane: 'account',
            outcome: 'sent',
          },
          $inc: { count: 3 },
        },
        { upsert: true }
      );
      const r = await report.reportAsync({}, now);
      assert.ok(r.oldest.account >= 59 * 60 * 1000);
      assert.ok(
        r.hour.account.queued === undefined || r.day.account.queued >= 1
      );
      assert.ok(r.stuck.some((m) => m.kind === 'verify' && m.attempts === 2));
      assert.ok(
        !JSON.stringify(r).includes(secretAddress),
        'no address in the report'
      );
      assert.ok(
        r.monthly.some(
          (m) => m.month === '2026-12' && m.kind === 'verify' && m.count >= 3
        )
      );
      assert.ok(
        r.room.account <= r.room.perHour && r.room.operational <= r.room.account
      );
      // The room is the sender's own count: every attempt, failed or not
      const mailBudget = require(path.join(SRC, 'services', 'mail-budget'));
      const budget = mailBudget.create({
        perHour: 5,
        operationalPerHour: 2,
        warn() {},
      });
      budget.take(now.getTime(), { lane: 'account' });
      budget.take(now.getTime(), { lane: 'operational' });
      assert.deepEqual(await report.roomAsync(now, budget), {
        perHour: 5,
        account: 3,
        operational: 1,
      });
    }
  );

  await t.test(
    'the page: admins only, not cached, no address, no form',
    async () => {
      const admin = await fixtures.createUser({ admin: true });
      const user = await fixtures.createUser();
      const asAdmin = await fixtures.login(app, admin);
      const page = await asAdmin.get('/admin/mail').set('Accept', 'text/html');
      assert.equal(page.status, 200);
      assert.equal(page.headers['cache-control'], 'no-store');
      assert.match(page.text, /<h1>Mail<\/h1>/);
      assert.match(page.text, /data-lane="account"/);
      assert.ok(!page.text.includes(secretAddress));
      assert.doesNotMatch(
        page.text.split('<main')[1].split('</main>')[0],
        /<form/
      );
      assert.match(page.text, /href="\/admin\/mail"/, 'in the Admin menu');
      const asUser = await fixtures.login(app, user);
      assert.equal(
        (await asUser.get('/admin/mail').set('Accept', 'text/html')).status,
        403
      );
      assert.equal((await request(app).get('/admin/mail')).status, 302);
      await MailMessage.deleteMany({ to: secretAddress });
    }
  );
};
