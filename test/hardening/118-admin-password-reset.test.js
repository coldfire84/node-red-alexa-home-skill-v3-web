'use strict';
// Admin password reset (services/email-change.js resetAdminPasswordAsync,
// services/admin-alerts.js, scripts/reset-admin-password.js): one guarded
// write, reset links bound to the password revision, admin sessions ended
// and checked against the revision, an audit entry first, an alert to
// every admin address that survives a crash, and the rollback step in
// grant-admin.js.
const assert = require('assert/strict');
const crypto = require('crypto');
const path = require('path');
const { EventEmitter } = require('events');
const request = require('supertest');
const { tempDir, scriptDatabase, runScript } = require('../script-cli');

const NEW_PASSWORD = 'Reset-Horse-Battery-71';
// A third password for the same account: NEW_PASSWORD with another word
const THIRD_PASSWORD = NEW_PASSWORD.replace('Reset', 'Third');

module.exports = async (t, { app, fixtures, mail, SRC }) => {
  const { Account, SITE_ORIGIN, PASSWORD } = fixtures;
  const LostPassword = require(path.join(SRC, 'models', 'lostPassword'));
  const AdminAudit = require(path.join(SRC, 'models', 'admin-audit'));
  const emailChange = require(path.join(SRC, 'services', 'email-change'));
  const alerts = require(path.join(SRC, 'services', 'admin-alerts'));
  const uuid = () => crypto.randomBytes(21).toString('hex');
  const revisionOf = async (id) => (await Account.findById(id).lean()).passwordRevision || 0;
  const passwordIs = async (account, password) => {
    const doc = await Account.findByUsername(account.username, true);
    const result = await doc.authenticate(password);
    return Boolean(result && result.user);
  };
  const withMail = async (fn) => {
    const before = { s: process.env.MAIL_SERVER, u: process.env.MAIL_USER };
    process.env.MAIL_SERVER = 'mail.example.test';
    process.env.MAIL_USER = 'mailer';
    try {
      return await fn();
    } finally {
      if (before.s === undefined) delete process.env.MAIL_SERVER;
      else process.env.MAIL_SERVER = before.s;
      if (before.u === undefined) delete process.env.MAIL_USER;
      else process.env.MAIL_USER = before.u;
    }
  };
  const alertsTo = (since) => mail.slice(since).filter((m) => m.subject === 'Admin password reset');
  // The audit entry once its alert delivery has finished (closed: sent or
  // given up, its lease given back). Waits for that state, not for a set
  // time, and fails with the last state seen if it never comes.
  const alertSettled = async (filter, limitMs = 30000) => {
    const end = Date.now() + limitMs;
    let doc;
    for (;;) {
      doc = await AdminAudit.findOne(filter).lean();
      if (doc && ['sent', 'gave-up'].includes(doc.alert) && !doc.lease) return doc;
      if (Date.now() > end) throw new Error('the alert delivery did not finish: ' + JSON.stringify(doc && { alert: doc.alert, lease: Boolean(doc.lease) }));
      await new Promise((r) => setTimeout(r, 25));
    }
  };

  const admin = await fixtures.createUser({ admin: true });
  const other = await fixtures.createUser({ admin: true });

  await t.test('a reset writes the password, raises the revision, removes links and sessions, audits and alerts every admin address', async () => {
    const agent = await fixtures.login(app, admin);
    assert.equal((await agent.get('/admin/users')).status, 200);
    await LostPassword.create({ uuid: uuid(), user: admin._id, passwordRevision: await revisionOf(admin._id) });
    const before = await revisionOf(admin._id);
    const since = mail.length;
    const result = await withMail(() => emailChange.resetAdminPasswordAsync(admin._id, NEW_PASSWORD, { how: 'reset-script' }));
    assert.equal(result.outcome, 'reset');
    assert.ok(await passwordIs(admin, NEW_PASSWORD));
    assert.equal(await revisionOf(admin._id), before + 1);
    assert.equal(await LostPassword.countDocuments({ user: admin._id }), 0);
    assert.equal((await agent.get('/admin/users')).status, 302, 'the session ended');
    const audit = await AdminAudit.findById(result.auditId).lean();
    assert.equal(audit.subject, 'admin-password');
    assert.equal(audit.action, 'reset-script');
    assert.equal(audit.outcome, 'done');
    assert.equal(audit.alert, 'sent');
    assert.deepEqual(audit.cleanup, { links: 'done', sessions: 'done' });
    assert.ok(!JSON.stringify(audit).includes(admin.email), 'no address on the audit entry');
    assert.ok((await Account.findById(admin._id).lean()).passwordResetAudits.includes(result.auditId));
    const sent = alertsTo(since);
    const admins = await Account.find({ admin: true, superuser: { $ne: true }, type: { $ne: 'service' }, username: { $ne: 'service-account' } }).lean();
    assert.equal(sent.length, new Set(admins.map((a) => a.email.toLowerCase())).size);
    assert.deepEqual(result.alert, { sent: sent.length, total: sent.length });
    assert.equal(audit.alerts.length, sent.length, 'one recipient per admin address, fixed at the start');
    assert.ok(sent.some((m) => m.to === other.email) && sent.some((m) => m.to === admin.email));
    assert.match(sent[0].text, new RegExp('admin account ' + admin.username + ' was reset with the server script'));
    assert.match(sent[0].text, /reset-admin-password\.js/);
  });

  await t.test('refused for an ordinary account; a change between the check and the write writes nothing', async () => {
    const user = await fixtures.createUser();
    assert.equal((await emailChange.resetAdminPasswordAsync(user._id, NEW_PASSWORD, { how: 'reset-script' })).outcome, 'refused');
    const target = await fixtures.createUser({ admin: true });
    const setPassword = Account.prototype.setPassword;
    Account.prototype.setPassword = async function (...args) {
      const out = await setPassword.apply(this, args);
      // The role is taken away meanwhile
      await Account.collection.updateOne({ _id: this._id }, { $set: { admin: false } });
      return out;
    };
    let result;
    try {
      result = await emailChange.resetAdminPasswordAsync(target._id, NEW_PASSWORD, { how: 'reset-script' });
    } finally {
      Account.prototype.setPassword = setPassword;
    }
    assert.equal(result.outcome, 'stale');
    assert.ok(await passwordIs(target, PASSWORD));
    assert.equal((await AdminAudit.findById(result.auditId).lean()).outcome, 'failed');
  });

  await t.test('a link from before a later reset is refused even when its document is still there', async () => {
    const target = await fixtures.createUser({ admin: true });
    const link = await LostPassword.create({ uuid: uuid(), user: target._id, passwordRevision: await revisionOf(target._id) });
    const copy = await LostPassword.findById(link._id).lean();
    await emailChange.resetAdminPasswordAsync(target._id, NEW_PASSWORD, { how: 'reset-script' });
    await LostPassword.collection.insertOne(copy);
    const res = await request(app).post('/change-password').set('Origin', SITE_ORIGIN).send({ token: copy.uuid, password: THIRD_PASSWORD });
    assert.equal(res.status, 400);
    assert.ok(await passwordIs(target, NEW_PASSWORD));
  });

  await t.test('a reset link of an admin audits it and alerts after the answer; of a user, no alert', async () => {
    const target = await fixtures.createUser({ admin: true });
    const link = await LostPassword.create({ uuid: uuid(), user: target._id, passwordRevision: await revisionOf(target._id) });
    const since = mail.length;
    let audit;
    await withMail(async () => {
      const res = await request(app).post('/change-password').set('Origin', SITE_ORIGIN).send({ token: link.uuid, password: NEW_PASSWORD });
      assert.equal(res.status, 202);
      // The alert is sent after the answer, one mail per admin address.
      // Mail stays set up until that delivery has finished: its audit
      // entry is closed (sent, no lease), however slow the server is.
      audit = await alertSettled({ subject: 'admin-password', accountId: String(target._id) });
    });
    assert.equal(audit.action, 'reset-link');
    assert.equal(audit.alert, 'sent');
    assert.equal(alertsTo(since).length, audit.alerts.length, 'one mail per admin address');
    assert.match(alertsTo(since)[0].text, /with a password reset link sent by email/);
    const user = await fixtures.createUser();
    const userLink = await LostPassword.create({ uuid: uuid(), user: user._id, passwordRevision: 0 });
    const since2 = mail.length;
    await withMail(async () => {
      assert.equal((await request(app).post('/change-password').set('Origin', SITE_ORIGIN).send({ token: userLink.uuid, password: NEW_PASSWORD })).status, 202);
    });
    // A user's reset makes no audit entry, so no alert can follow it
    assert.equal(await AdminAudit.countDocuments({ subject: 'admin-password', accountId: String(user._id) }), 0);
    assert.equal(alertsTo(since2).length, 0);
  });

  await t.test('an admin session from before the password changed reaches no Admin page', async () => {
    const target = await fixtures.createUser({ admin: true });
    const agent = await fixtures.login(app, target);
    assert.equal((await agent.get('/admin/users')).status, 200);
    // As a session saved by a request in flight during a reset
    await Account.collection.updateOne({ _id: target._id }, { $inc: { passwordRevision: 1 } });
    assert.equal((await agent.get('/admin/users')).status, 302);
  });

  await t.test('the sweep: a written reset left started is sent; one never written is failed with no alert', async () => {
    const target = await fixtures.createUser({ admin: true });
    const old = new Date(Date.now() - alerts.STALE_MS - 1000);
    const recipients = await alerts.recipientsAsync();
    const written = await AdminAudit.create({ subject: 'admin-password', at: old, action: 'reset-script', accountId: String(target._id), outcome: 'started', alert: 'pending', alerts: recipients });
    // A later reset of the same account does not hide that this one was written
    await Account.collection.updateOne({ _id: target._id }, { $set: { passwordResetAudits: [String(written._id), 'a later reset'] } });
    const lost = await AdminAudit.create({ subject: 'admin-password', at: old, action: 'reset-link', accountId: String(admin._id), outcome: 'started', alert: 'pending', alerts: recipients });
    const since = mail.length;
    await withMail(() => alerts.sweepAsync());
    assert.equal((await AdminAudit.findById(written._id).lean()).outcome, 'done');
    assert.equal((await AdminAudit.findById(written._id).lean()).alert, 'sent');
    const failed = await AdminAudit.findById(lost._id).lean();
    assert.equal(failed.outcome, 'failed');
    assert.equal(failed.alert, 'none');
    assert.ok(alertsTo(since).some((m) => m.text.includes(target.username)), 'the written reset alerts');
    assert.ok(!alertsTo(since).some((m) => m.text.includes(admin.username + ' was reset with a password reset link')), 'the unwritten one does not');
  });

  await t.test('a partial delivery retries only the failed address, gives up after 3 tries and tells the Admin pages', async () => {
    const target = await fixtures.createUser({ admin: true });
    const entry = await AdminAudit.create({ subject: 'admin-password', at: new Date(), action: 'reset-script', accountId: String(target._id), outcome: 'done', alert: 'pending', alerts: await alerts.recipientsAsync() });
    const Mailer = require(path.join(SRC, 'services', 'sendemail'));
    const send = Mailer.prototype.send;
    const tries = new Map();
    Mailer.prototype.send = function (to, from, subject, text, html, cb, options) {
      tries.set(to, (tries.get(to) || 0) + 1);
      if (to === other.email) return cb(false, { outcome: 'failed' });
      return send.call(this, to, from, subject, text, html, cb, options);
    };
    try {
      await withMail(async () => {
        for (let i = 0; i < 4; i += 1) await alerts.deliverAsync(String(entry._id));
      });
    } finally {
      Mailer.prototype.send = send;
    }
    assert.equal(tries.get(other.email), alerts.MAX_TRIES);
    assert.equal(tries.get(admin.email), 1, 'sent once, not again');
    const done = await AdminAudit.findById(entry._id).lean();
    assert.equal(done.alert, 'gave-up');
    const Notification = require(path.join(SRC, 'models', 'notification'));
    for (let i = 0; i < 50; i += 1) {
      if (await Notification.findById('admin.password-alert:' + entry._id).lean()) break;
      await new Promise((r) => setTimeout(r, 20));
    }
    assert.ok(await Notification.findById('admin.password-alert:' + entry._id).lean());
  });

  await t.test('without mail settings the alert is not left waiting: 3 tries, then the Admin notification', async () => {
    const target = await fixtures.createUser({ admin: true });
    const entry = await AdminAudit.create({ subject: 'admin-password', at: new Date(), action: 'reset-script', accountId: String(target._id), outcome: 'done', alert: 'pending', alerts: await alerts.recipientsAsync() });
    for (let i = 0; i < 3; i += 1) await alerts.deliverAsync(String(entry._id));
    const done = await AdminAudit.findById(entry._id).lean();
    assert.equal(done.alert, 'gave-up');
    assert.ok(done.alerts.every((s) => s.state === 'gave-up' && s.tries === 3));
    // Two deliveries at once: only one sends
    const again = await AdminAudit.create({ subject: 'admin-password', at: new Date(), action: 'reset-script', accountId: String(target._id), outcome: 'done', alert: 'pending', alerts: await alerts.recipientsAsync() });
    const since = mail.length;
    await withMail(() => Promise.all([alerts.deliverAsync(String(again._id)), alerts.deliverAsync(String(again._id))]));
    assert.equal(alertsTo(since).length, (await AdminAudit.findById(again._id).lean()).alerts.length, 'each address once');
    // A last try cut short is not made again
    const cut = await AdminAudit.create({ subject: 'admin-password', at: new Date(), action: 'reset-script', accountId: String(target._id), outcome: 'done', alert: 'partial', alerts: (await alerts.recipientsAsync()).map((s) => Object.assign(s, { state: 'sending', tries: 3 })) });
    const before = mail.length;
    await withMail(() => alerts.deliverAsync(String(cut._id)));
    assert.equal(mail.length, before);
    assert.equal((await AdminAudit.findById(cut._id).lean()).alert, 'gave-up');
  });

  await t.test('a delivery that loses its lease before a send sends nothing and leaves the new lease', async () => {
    const target = await fixtures.createUser({ admin: true });
    const entry = await AdminAudit.create({ subject: 'admin-password', at: new Date(), action: 'reset-script', accountId: String(target._id), outcome: 'done', alert: 'pending', alerts: await alerts.recipientsAsync() });
    const real = AdminAudit.updateOne;
    let taken = false;
    AdminAudit.updateOne = function (filter, update, ...rest) {
      // Another delivery takes the entry over between the renewal and the
      // record of the attempt
      if (!taken && update && update.$set && update.$set['alerts.$.state'] === 'sending') {
        taken = true;
        return real.call(this, { _id: entry._id }, { $set: { lease: 'another delivery' } }).then(() => real.call(this, filter, update, ...rest));
      }
      return real.call(this, filter, update, ...rest);
    };
    const since = mail.length;
    try {
      await withMail(() => alerts.deliverAsync(String(entry._id)));
    } finally {
      AdminAudit.updateOne = real;
    }
    assert.ok(taken);
    assert.equal(alertsTo(since).length, 0);
    const after = await AdminAudit.findById(entry._id).lean();
    assert.equal(after.lease, 'another delivery');
    assert.ok(after.alerts.every((s) => s.state === 'pending'));
  });

  await t.test('a failed clean-up notification after the write is caught: the reset still reports reset', async () => {
    const target = await fixtures.createUser({ admin: true });
    const notifications = require(path.join(SRC, 'services', 'notifications'));
    const realNotify = notifications.notify;
    const realDelete = LostPassword.deleteMany;
    notifications.notify = async () => {
      throw new Error('notification store down');
    };
    LostPassword.deleteMany = () => Promise.reject(new Error('links store down'));
    let result;
    try {
      // It resolves only once the notification is saved, so its caller sees a failure
      const shown = alerts.cleanupFailed({ links: 'failed', sessions: 'done' });
      assert.equal(typeof shown.then, 'function');
      await assert.rejects(shown, /notification store down/);
      result = await emailChange.resetAdminPasswordAsync(target._id, NEW_PASSWORD, { how: 'reset-script', alertLater: true });
    } finally {
      notifications.notify = realNotify;
      LostPassword.deleteMany = realDelete;
    }
    assert.equal(result.outcome, 'reset');
    assert.equal(result.cleanup.links, 'failed');
    assert.ok(await passwordIs(target, NEW_PASSWORD));
  });

  await t.test('the script reads the password with echo off and puts echo back when it stops', async () => {
    const { askHidden } = require(path.join(SRC, '..', 'scripts', 'reset-admin-password'));
    const fake = () => {
      const input = new EventEmitter();
      input.isRaw = false;
      input.modes = [];
      input.setRawMode = (on) => {
        input.modes.push(on);
        input.isRaw = on;
      };
      input.setEncoding = () => {};
      input.resume = () => {};
      input.pause = () => {};
      return input;
    };
    const output = { write: () => {} };
    let input = fake();
    const typed = askHidden('Password: ', { input, output });
    input.emit('data', 'abc' + String.fromCharCode(127) + 'd\r');
    assert.equal(await typed, 'abd');
    assert.deepEqual(input.modes, [true, false]);
    input = fake();
    const stopped = askHidden('Password: ', { input, output });
    input.emit('data', 'ab' + String.fromCharCode(3));
    await assert.rejects(stopped, /stopped/);
    assert.deepEqual(input.modes, [true, false]);
    input = fake();
    const closed = askHidden('Password: ', { input, output });
    input.emit('close');
    await assert.rejects(closed, /stopped/);
    assert.deepEqual(input.modes, [true, false]);
    input = fake();
    const broken = askHidden('Password: ', { input, output });
    input.emit('error', new Error('EIO'));
    await assert.rejects(broken);
    assert.deepEqual(input.modes, [true, false]);
  });

  const cwd = tempDir('admin-password-');
  const db = await scriptDatabase(SRC);
  try {
    const accounts = db.db.collection('accounts');
    const base = { country: 'GB', active: true, isVerified: true, hash: 'h', salt: 's' };
    await accounts.insertMany([
      Object.assign({ username: 'cliadmin', email: 'cli-admin@example.test', admin: true }, base),
      Object.assign({ username: 'cliuser', email: 'cli-user@example.test' }, base),
      Object.assign({ username: 'cliservice', email: 'cli-service@example.test', type: 'service', admin: true }, base),
    ]);
    const env = Object.assign({}, db.env);
    const clean = (r) => {
      for (const v of ['cli-admin@example.test', 'cliadmin', 'cli-user@example.test', 'cliuser']) assert.ok(!(r.stdout + r.stderr).includes(v), 'no address or username');
    };

    await t.test('reset-admin-password.js: a dry run by default; refused for others and without a terminal', async () => {
      let r = await runScript('reset-admin-password.js', ['--email', 'CLI-Admin@example.test'], { cwd, env });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /Dry run: the account is an admin account and can be reset\. Nothing changed\./);
      clean(r);
      r = await runScript('reset-admin-password.js', ['--email', 'cli-user@example.test'], { cwd, env });
      assert.equal(r.status, 1);
      assert.match(r.stderr, /refused: it is not an admin account/);
      clean(r);
      r = await runScript('reset-admin-password.js', ['--email', 'cli-service@example.test'], { cwd, env });
      assert.match(r.stderr, /refused: it is the service account/);
      r = await runScript('reset-admin-password.js', ['--email', 'nobody@example.test'], { cwd, env });
      assert.match(r.stderr, /no account has this address/);
      r = await runScript('reset-admin-password.js', ['--email', 'cli-admin@example.test', '--apply'], { cwd, env });
      assert.equal(r.status, 1);
      assert.match(r.stderr, /--apply needs a terminal/);
      assert.equal((await accounts.findOne({ username: 'cliadmin' })).hash, 'h', 'nothing changed');
      r = await runScript('reset-admin-password.js', ['--email', 'a@example.test', '--password', 'x'], { cwd, env });
      assert.equal(r.status, 2, 'no password on the command line');
      assert.equal((await runScript('reset-admin-password.js', [], { cwd, env })).status, 2);
    });

    await t.test('grant-admin.js --prepare-rollback: refused without the session store, nothing removed', async () => {
      await db.db.collection('lostpasswords').insertOne({ uuid: uuid(), user: (await accounts.findOne({ username: 'cliuser' }))._id });
      const r = await runScript('grant-admin.js', ['--prepare-rollback', '--apply'], { cwd, env: Object.assign({ REDIS_SERVER: '127.0.0.1' }, env) });
      assert.equal(r.status, 1);
      assert.match(r.stderr, /the session store could not be reached\. Nothing was removed\./);
      assert.equal(await db.db.collection('lostpasswords').countDocuments(), 1);
      assert.equal((await runScript('grant-admin.js', ['--prepare-rollback', '--rollback'], { cwd, env })).status, 2);
    });
  } finally {
    await db.stop();
  }
};
