'use strict';
// Notifications for the admins (services/notifications.js): a failed
// scheduled task emails each admin account with an address once a day at most,
// shows on every Admin page until resolved or dismissed, and holds no
// account data. Delivery is claimed in the database, so two processes send
// one email.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { app, fixtures, mail, SRC }) => {
  // The job's rules are tested with new work allowed: the flag
  // unused-account-emails on, as from the notice date
  require('../flags').set('unused-account-emails', 'on');
  const notifications = require(path.join(SRC, 'services', 'notifications'));
  const tasks = require(path.join(SRC, 'services', 'scheduled-tasks'));
  const job = require(path.join(SRC, 'services', 'inactive-accounts'));
  const logger = require(path.join(SRC, 'loaders', 'logger'));
  const Notification = require(path.join(SRC, 'models', 'notification'));
  const { Account } = fixtures;
  const at = (s) => new Date(s);
  const HOUR = 60 * 60 * 1000;
  let now = at('2027-11-24T03:00:00Z');
  const clock = () => new Date(now);
  let keyCount = 0;
  // Each key is a task with a title in the code, as the alerts need
  const titles = tasks.createRunner({ owner: 'app:titles' });
  const newKey = () => {
    const key = 'note-test-' + ++keyCount;
    titles.register({ name: key, title: 'Delete unused accounts', hourUtc: 3, run: async () => ({}) });
    return key;
  };

  /** A service as the app sets one up: the task alert and the email channel. */
  function service({ strict = true } = {}) {
    const s = notifications.createNotifications({ clock, strict });
    tasks.defineAlerts(s);
    s.addChannel(notifications.emailChannel());
    return s;
  }
  const facts = (key, extra = {}) =>
    Object.assign({ task: key, status: 'failed', reason: 'no mail settings', failures: 1, at: clock() }, extra);
  const withMail = async (fn) => {
    const saved = { MAIL_SERVER: process.env.MAIL_SERVER, MAIL_USER: process.env.MAIL_USER };
    process.env.MAIL_SERVER = 'mail.example.test';
    process.env.MAIL_USER = 'sender@example.test';
    try {
      return await fn();
    } finally {
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  };
  const admin = await fixtures.createUser();
  await Account.updateOne({ _id: admin._id }, { $set: { admin: true } });
  const plain = await fixtures.createUser();
  const adminAddresses = async () =>
    (await Account.find({ admin: true, superuser: { $ne: true }, type: { $ne: 'service' }, username: { $ne: process.env.MQTT_USER }, email: { $type: 'string', $ne: '' } }).lean()).map((a) => a.email).sort();
  const alertMail = (from) => mail.slice(from).filter((m) => / (failed|was refused|was interrupted)$/.test(m.subject));

  try {
    await t.test('one failed run: one email to each admin account with an address, none to others, and a notice on every Admin page', async () => {
      const s = service();
      const key = newKey();
      const before = mail.length;
      await withMail(() => s.notify({ type: 'task.failed', key, facts: facts(key) }));
      const sent = alertMail(before);
      assert.deepEqual(sent.map((m) => m.to).sort(), await adminAddresses());
      assert.ok(sent.every((m) => m.to !== plain.email));
      assert.match(sent[0].text, /Delete unused accounts failed at 03:00 UTC on 24 Nov 2027\.\n\nReason: Mail is not set up\./);
      assert.match(sent[0].text, /https:\/\/red\.example\.test\/admin\/tasks/);
      const active = await s.activeAsync();
      assert.ok(active.some((n) => n.id === 'task.failed:' + key));
      // The app's own service shows it on the Admin pages
      await notifications.notify({ type: 'task.failed', key, facts: facts(key) });
      const agent = await fixtures.login(app, admin);
      for (const url of ['/admin/tasks', '/admin/analytics', '/admin/users']) {
        const page = await agent.get(url);
        assert.equal(page.status, 200, url);
        assert.match(page.text, /id="admin-notices"/, url);
        assert.match(page.text, /Delete unused accounts failed at 03:00 UTC\. Mail is not set up\./, url);
      }
      const userAgent = await fixtures.login(app, plain);
      assert.doesNotMatch((await userAgent.get('/devices')).text, /admin-notices/);
      await notifications.resolve({ type: 'task.failed', key });
    });

    await t.test('a second failure the same day: no email, count 2 on the notice; the next day one email', async () => {
      const s = service();
      const key = newKey();
      const before = mail.length;
      await withMail(async () => {
        await s.notify({ type: 'task.failed', key, facts: facts(key) });
        now = new Date(now.getTime() + HOUR);
        await s.notify({ type: 'task.failed', key, facts: facts(key, { failures: 2 }) });
      });
      const admins = (await adminAddresses()).length;
      assert.equal(alertMail(before).length, admins, 'one email each');
      const notice = (await s.activeAsync()).find((n) => n.id === 'task.failed:' + key);
      assert.equal(notice.count, 2);
      assert.match(notice.summary, /2 failures since 24 Nov 2027/);
      now = new Date(now.getTime() + 24 * HOUR);
      await withMail(() => s.notify({ type: 'task.failed', key, facts: facts(key, { failures: 3 }) }));
      assert.equal(alertMail(before).length, 2 * admins);
    });

    await t.test('two processes notifying at once: one email', async () => {
      const a = service();
      const b = service();
      const key = newKey();
      const before = mail.length;
      await withMail(() =>
        Promise.all([
          a.notify({ type: 'task.failed', key, facts: facts(key) }),
          b.notify({ type: 'task.failed', key, facts: facts(key) }),
        ])
      );
      assert.equal(alertMail(before).length, (await adminAddresses()).length);
      assert.equal((await Notification.findById('task.failed:' + key).lean()).count, 2);
    });

    await t.test('an ok run resolves the notice; fail, recover and fail the same day: one email', async () => {
      const s = service();
      const key = newKey();
      const before = mail.length;
      await withMail(async () => {
        await s.notify({ type: 'task.failed', key, facts: facts(key) });
        await s.resolve({ type: 'task.failed', key });
        assert.ok(!(await s.activeAsync()).some((n) => n.id === 'task.failed:' + key), 'resolved');
        await s.notify({ type: 'task.failed', key, facts: facts(key) });
      });
      assert.equal(alertMail(before).length, (await adminAddresses()).length);
      const notice = (await s.activeAsync()).find((n) => n.id === 'task.failed:' + key);
      assert.equal(notice.count, 1, 'a new streak');
    });

    await t.test('dismiss hides the notice until the next failure', async () => {
      const s = service();
      const key = newKey();
      await s.notify({ type: 'task.failed', key, facts: facts(key) });
      assert.equal(await s.dismissAsync('task.failed:' + key, 'admin-user'), true);
      assert.ok(!(await s.activeAsync()).some((n) => n.id === 'task.failed:' + key));
      await s.notify({ type: 'task.failed', key, facts: facts(key) });
      assert.ok((await s.activeAsync()).some((n) => n.id === 'task.failed:' + key));
      assert.equal(await s.dismissAsync('task.failed:nothing-here', 'admin-user'), false);
    });

    await t.test('email delivery failing: logged, and the next occurrence sends', async () => {
      const s = notifications.createNotifications({ clock });
      tasks.defineAlerts(s);
      let ok = false;
      const delivered = [];
      s.addChannel({
        name: 'email',
        minSeverity: 'warning',
        available: () => true,
        async deliverAsync(notice) {
          if (!ok) throw new Error('mail server down');
          delivered.push(notice);
          return true;
        },
      });
      const lines = [];
      const real = logger.log;
      logger.log = function (...args) {
        lines.push(JSON.stringify(args));
        return real.apply(this, args);
      };
      const key = newKey();
      try {
        await s.notify({ type: 'task.failed', key, facts: facts(key) });
        assert.ok(lines.some((l) => l.includes('Delivery failed')));
        ok = true;
        await s.notify({ type: 'task.failed', key, facts: facts(key) });
      } finally {
        logger.log = real;
      }
      assert.equal(delivered.length, 1, 'the claim was put back');
    });

    await t.test('the email channel stops at the first failed send: no other admin is tried against a limited provider', async () => {
      await fixtures.createUser().then((u) => Account.updateOne({ _id: u._id }, { $set: { admin: true } }));
      assert.ok((await adminAddresses()).length >= 2);
      let attempts = 0;
      class LimitedMailer {
        send(to, from, subject, text, html, callback) {
          attempts += 1;
          callback(false, { outcome: 'limit' });
        }
      }
      const channel = notifications.emailChannel({ mailerClass: () => LimitedMailer });
      const ok = await channel.deliverAsync({ subject: 'x', text: 'y' });
      assert.equal(ok, 'hold', 'held back at a sending limit');
      assert.equal(attempts, 1);
      // A failure at a limit keeps the claim: the next failure today tries nothing
      const s = notifications.createNotifications({ clock });
      tasks.defineAlerts(s);
      s.addChannel(Object.assign({}, channel, { available: () => true }));
      const key = newKey();
      attempts = 0;
      await s.notify({ type: 'task.failed', key, facts: facts(key) });
      now = new Date(now.getTime() + HOUR);
      await s.notify({ type: 'task.failed', key, facts: facts(key, { failures: 2 }) });
      assert.equal(attempts, 1, 'no retry against the limited provider');
    });

    await t.test('no mail settings: no email attempted; the notice and the log line still carry it', async () => {
      const s = service();
      const key = newKey();
      const before = mail.length;
      const lines = [];
      const real = logger.log;
      logger.log = function (...args) {
        lines.push(JSON.stringify(args));
        return real.apply(this, args);
      };
      try {
        delete process.env.MAIL_SERVER;
        await s.notify({ type: 'task.failed', key, facts: facts(key) });
      } finally {
        logger.log = real;
      }
      assert.equal(alertMail(before).length, 0);
      assert.ok((await s.activeAsync()).some((n) => n.id === 'task.failed:' + key));
      assert.ok(lines.some((l) => l.includes('[Notifications] task.failed') && l.includes(key)));
    });

    await t.test('facts: undeclared, wrongly typed or address-shaped facts are dropped (and throw under the tests)', async () => {
      const { cleanFacts } = notifications;
      const shape = { task: 'name', title: 'text', failures: 'number', at: 'date' };
      const r = cleanFacts(shape, {
        task: 'someone@example.test',
        title: 'Delete unused accounts',
        failures: Infinity,
        at: 'yesterday',
        username: 'someone',
      });
      assert.deepEqual(r.facts, { title: 'Delete unused accounts' });
      assert.deepEqual(r.dropped.sort(), ['at', 'failures', 'task', 'username']);
      assert.deepEqual(cleanFacts(shape, { task: 'Has Space' }).facts, {});
      // A fixed list: only its own values
      const listed = { reason: new Set(['mail limit']), status: ['failed'] };
      assert.deepEqual(cleanFacts(listed, { reason: 'mail limit', status: 'failed' }).facts, { reason: 'mail limit', status: 'failed' });
      assert.deepEqual(cleanFacts(listed, { reason: 'for someone@example.test', status: 'odd' }).dropped.sort(), ['reason', 'status']);
      // The task alert takes no free text: an unknown reason or a title is refused
      const s = service({ strict: true });
      await assert.rejects(s.notify({ type: 'task.failed', key: newKey(), facts: { reason: 'anything at all' } }), notifications.FactError);
      await assert.rejects(s.notify({ type: 'task.failed', key: newKey(), facts: { title: 'Free text' } }), notifications.FactError);
      assert.throws(() => cleanFacts(shape, { username: 'x' }, { strict: true }), notifications.FactError);
      const strict = service({ strict: true });
      await assert.rejects(strict.notify({ type: 'task.failed', key: newKey(), facts: { username: 'someone' } }), notifications.FactError);
      const lenient = service({ strict: false });
      const key = newKey();
      await lenient.notify({ type: 'task.failed', key, facts: Object.assign(facts(key), { username: 'someone' }) });
      const saved = await Notification.findById('task.failed:' + key).lean();
      assert.equal(saved.facts.username, undefined);
      assert.equal(saved.facts.reason, 'no mail settings');
    });

    await t.test('after a run that failed part way through accounts, the email, the notice and the log hold no account data', async () => {
      const s = service();
      const users = [];
      for (let i = 0; i < 4; i++) {
        const u = await fixtures.createUser();
        await Account.collection.updateOne({ _id: u._id }, { $set: { created: at('2026-01-01'), lastSeen: { portal: at('2026-10-01') } } });
        users.push(await Account.findById(u._id));
      }
      // The mail provider answers 421 after two emails
      let sends = 0;
      const mailer = {
        send(to, from, subject, text, html, callback) {
          sends += 1;
          if (sends > 2) return callback(false, { outcome: 'limit' });
          callback(true);
        },
      };
      now = at('2027-11-24T03:00:00Z');
      const runner = tasks.createRunner({ owner: 'app:note', clock, notifications: s, mailReady: () => true, options: { heartbeatMs: 0 } });
      const name = 'note-test-task';
      runner.register({
        name,
        title: 'Delete unused accounts',
        hourUtc: 3,
        run: (ctx) =>
          job.runAsync({
            apply: ctx.apply,
            clock: ctx.clock,
            mailer,
            scope: { _id: { $in: users.map((u) => u._id) } },
            limits: { perHour: 3600, windowStart: 0, windowEnd: 1439, maxEmails: 100, maxDeletions: 10 },
            sleep: async (ms) => {
              now = new Date(now.getTime() + ms);
            },
          }),
      });
      await runner.ensureAsync(runner.get(name));
      await fixtures.model('scheduled-task').updateOne({ _id: name }, { $set: { enabled: true, nextRunAt: clock() } });
      const before = mail.length;
      const lines = [];
      const real = logger.log;
      logger.log = function (...args) {
        lines.push(JSON.stringify(args));
        return real.apply(this, args);
      };
      try {
        await withMail(() => runner.tick());
      } finally {
        logger.log = real;
      }
      const run = await fixtures.model('task-run').findOne({ task: name }).lean();
      assert.equal(run.status, 'failed');
      assert.equal(run.reason, 'mail limit');
      assert.equal(run.counts.warnings, 2);
      // At the provider's sending limit: the Admin notice only, no email
      const sent = alertMail(before);
      assert.equal(sent.length, 0);
      const notice = (await s.activeAsync()).find((n) => n.id === 'task.failed:' + name);
      assert.match(notice.summary, /mail provider limit was reached/);
      const all = JSON.stringify(sent) + JSON.stringify(notice) + lines.join('\n') + JSON.stringify(run);
      for (const u of users)
        for (const value of [u.username, u.email, String(u._id)]) assert.ok(!all.includes(value), 'no account data');
      await fixtures.model('scheduled-task').deleteOne({ _id: name });
      await fixtures.model('task-run').deleteMany({ task: name });
    });
  } finally {
    await Notification.deleteMany({ key: /^note-test-/ });
    process.env.MAIL_SERVER = process.env.MAIL_SERVER || '';
    delete process.env.MAIL_SERVER;
  }
};
