'use strict';
///////////////////////////////////////////////////////////////////////////
// The alert sent when an admin password is reset (services/email-change.js
// resetAdminPasswordAsync), by a reset link or by
// scripts/reset-admin-password.js: one email to each distinct admin
// address, the account reset included, every time (no repeat
// suppression). English, like the Admin pages.
//
// The audit entry (models/admin-audit.js, subject admin-password) is the
// durable record: each address's state is kept on it as a keyed hash of
// the address, never the address. The alert is sent straight after the
// reset, and again by the sweep (at start-up and every 10 minutes) for
// any entry still pending or partly sent:
// - the recipients are fixed when the reset starts;
// - an entry still 'started' after 10 minutes is settled by the account's
//   passwordResetAudits, added with the password: holding the entry's id,
//   the password was written (done, and the alert is sent); otherwise
//   failed, and no alert;
// - an address that failed 3 times is given up, and an Admin notification
//   (on the Admin pages, not emailed) says how many addresses it reached.
// Mail goes through the mail queue (services/mail), on the operational lane of the
// hourly budget (services/mail-budget.js). Preview mode sends nothing.
///////////////////////////////////////////////////////////////////////////
const crypto = require('crypto');
const config = require('../config/settings');
const logger = require('../loaders/logger');
const notifications = require('./notifications');
const { dayText, timeText } = notifications;

const SWEEP_MS = 10 * 60 * 1000;
const STALE_MS = 10 * 60 * 1000;
const MAX_TRIES = 3;

notifications.defineType('admin.password-alert', {
  severity: 'info',
  facts: { reached: 'number', total: 'number', at: 'date' },
  link: '/admin/users',
  linkText: 'Open Accounts',
  subject: () => 'Admin password reset: alert not sent to every admin',
  summary: (f) =>
    'Admin password reset at ' + timeText(f.at) + ': the alert email reached ' + f.reached + ' of ' + f.total + ' admin addresses.',
  text: (f) =>
    'The alert email for an admin password reset at ' + timeText(f.at) + ' reached ' + f.reached + ' of ' + f.total + ' admin addresses.',
});
notifications.defineType('admin.password-cleanup', {
  severity: 'info',
  facts: { step: new Set(['links', 'sessions', 'both']), at: 'date' },
  link: '/admin/users',
  linkText: 'Open Accounts',
  subject: () => 'Admin password reset: clean-up not finished',
  summary: (f) =>
    'Admin password reset at ' + timeText(f.at) + ': ' +
    (f.step === 'links' ? 'the old reset links could not all be deleted' : f.step === 'sessions' ? 'sessions could not all be ended' : 'old reset links and sessions could not all be removed') +
    '. They no longer work: links and admin sessions are checked against the password revision.',
  text: () => 'An admin password reset could not finish its clean-up.',
});

const auditModel = () => require('../models/admin-audit');
const accountModel = () => require('../models/account');

/** A keyed hash of an address, kept on the audit entry instead of it. */
function addressKey(email) {
  const secret = config.get().MAIL_LIMIT_SECRET || config.get().COOKIE_SECRET || '';
  return crypto
    .createHmac('sha256', secret)
    .update('admin-alert:' + String(email).trim().toLowerCase())
    .digest('hex')
    .slice(0, 24);
}

/** Every distinct admin address, as { key, email }. */
async function adminAddressesAsync() {
  const filter = {
    admin: true,
    superuser: { $ne: true },
    type: { $ne: 'service' },
    email: { $type: 'string', $ne: '' },
  };
  const service = config.get().MQTT_USER;
  if (service) filter.username = { $ne: service };
  const rows = await accountModel().find(filter).select('email').lean();
  const seen = new Map();
  for (const r of rows) {
    const key = addressKey(r.email);
    if (!seen.has(key)) seen.set(key, { key, email: r.email });
  }
  return [...seen.values()];
}

/**
 * The recipients of a reset's alert, fixed when the reset starts: one
 * entry per admin address, { key, state: 'pending', tries: 0 }.
 */
async function recipientsAsync() {
  return (await adminAddressesAsync()).map(({ key }) => ({ key, state: 'pending', tries: 0 }));
}

function bodyOf(audit, username) {
  const how = audit.action === 'reset-script' ? 'the server script (scripts/reset-admin-password.js)' : 'a password reset link sent by email';
  const site = 'https://' + (config.get().WEB_HOSTNAME || 'localhost');
  return [
    'The password of the admin account ' + username + ' was reset with ' + how + ' on ' + dayText(audit.at) + ' at ' + timeText(audit.at) + '.',
    '',
    'If an admin did this, there is nothing to do.',
    '',
    'If no admin did it:',
    '1. Reset the password again with the server script, which works without the mailbox: docker exec -it red node scripts/reset-admin-password.js --email <address> --apply',
    '2. Check that the account\'s email address and mailbox are still yours. Whoever reset it with a link may control the mailbox.',
    '3. Read Admin, Accounts and the audit entries: ' + site + '/admin/users',
  ].join('\n');
}

function sendOne(to, subject, text) {
  return new Promise((resolve) => {
    try {
      const Mailer = require('./mail').mailerClass('admin-alert');
      new Mailer().send(
        to,
        require('./mail-from').fromAddress(),
        subject,
        text,
        undefined,
        (ok) => resolve(ok === true),
        { hideAddress: true, lane: 'operational' }
      );
    } catch (e) {
      resolve(false);
    }
  });
}

const mailAvailable = () => Boolean(config.get().MAIL_SERVER && config.get().MAIL_USER);

// Longer than one send can take (the mail client's socket timeout is 10
// minutes), and renewed before each send
const LEASE_MS = 15 * 60 * 1000;

/** Another delivery took the entry over. */
class LeaseLost extends Error {}
const OPEN = ['pending', 'failed', 'sending'];

/**
 * Sends the alert of one audit entry to its recipients (fixed when the
 * reset started) not yet sent or given up. Only the process that claims
 * the entry (leaseUntil) sends, so two deliveries never send at once.
 * Each attempt is recorded before its send: an attempt cut short by a
 * crash counts, and is tried again. Without mail settings an attempt
 * fails, so the alert ends with the Admin notification instead of waiting
 * for ever. A recipient whose address is no longer an admin address is
 * 'gone'. Resolves { sent, total }.
 */
async function deliverAsync(auditId, now = Date.now()) {
  const AdminAudit = auditModel();
  // A preview copy sends nothing and leaves the alert to the live app
  if (require('./preview').enabled()) {
    const audit = await AdminAudit.findById(auditId).select('alerts').lean();
    const list = (audit && audit.alerts) || [];
    return { sent: list.filter((s) => s.state === 'sent').length, total: list.length };
  }
  // Each delivery holds its own lease: every write checks it, so a delivery
  // whose lease ran out (another took over) stops and changes nothing more
  const lease = require('crypto').randomUUID();
  const held = { _id: auditId, lease };
  const renew = async () => {
    const r = await AdminAudit.updateOne(held, { $set: { leaseUntil: new Date(Date.now() + LEASE_MS) } });
    if (!r.matchedCount) throw new LeaseLost();
  };
  const claimed = await AdminAudit.findOneAndUpdate(
    {
      _id: auditId,
      subject: 'admin-password',
      outcome: 'done',
      alert: { $in: ['pending', 'partial', 'notify'] },
      $or: [{ leaseUntil: null }, { leaseUntil: { $lte: new Date(now) } }],
    },
    { $set: { leaseUntil: new Date(now + LEASE_MS), lease } },
    { returnDocument: 'after' }
  ).lean();
  if (!claimed) {
    const audit = await AdminAudit.findById(auditId).select('alerts').lean();
    const list = (audit && audit.alerts) || [];
    return { sent: list.filter((s) => s.state === 'sent').length, total: list.length };
  }
  try {
    const list = (claimed.alerts || []).map((s) => Object.assign({}, s));
    if (claimed.alert !== 'notify') {
      const account = await accountModel().findById(claimed.accountId).select('username').lean();
      const username = account ? account.username : 'an admin account';
      const addresses = new Map((await adminAddressesAsync()).map((a) => [a.key, a.email]));
      const mail = mailAvailable();
      for (const state of list) {
        if (!OPEN.includes(state.state)) continue;
        const email = addresses.get(state.key);
        if (!email) {
          state.state = 'gone';
        } else if ((state.tries || 0) >= MAX_TRIES) {
          // Its last try was cut short (left 'sending'): no try past the limit
          state.state = 'gave-up';
        } else {
          state.tries = (state.tries || 0) + 1;
          await renew();
          // The attempt is recorded before it is made, and only while this
          // delivery still holds the lease: otherwise nothing is sent
          const recorded = await AdminAudit.updateOne(
            { _id: claimed._id, lease, 'alerts.key': state.key },
            { $set: { 'alerts.$.state': 'sending', 'alerts.$.tries': state.tries } }
          );
          if (!recorded.matchedCount) throw new LeaseLost();
          const ok = mail ? await sendOne(email, 'Admin password reset', bodyOf(claimed, username)) : false;
          state.state = ok ? 'sent' : state.tries >= MAX_TRIES ? 'gave-up' : 'failed';
        }
        const r = await AdminAudit.updateOne(
          { _id: claimed._id, lease, 'alerts.key': state.key },
          { $set: { 'alerts.$.state': state.state } }
        );
        if (!r.matchedCount) throw new LeaseLost();
      }
    }
    const sent = list.filter((s) => s.state === 'sent').length;
    const open = list.filter((s) => OPEN.includes(s.state)).length;
    let alert = open ? 'partial' : sent === list.length ? 'sent' : 'notify';
    if (alert === 'notify') {
      // The Admin notification first, then the entry is closed: a crash in
      // between leaves 'notify', which the next sweep finishes
      const Notification = require('../models/notification');
      const id = 'admin.password-alert:' + String(claimed._id);
      if (!(await Notification.findById(id).lean()))
        await notifications.notify({
          type: 'admin.password-alert',
          key: String(claimed._id),
          facts: { reached: sent, total: list.length, at: claimed.at },
        });
      if (await Notification.findById(id).lean()) alert = 'gave-up';
    }
    await AdminAudit.updateOne(held, { $set: { alert }, $unset: { leaseUntil: '', lease: '' } });
    logger.log('info', '[Admin alerts] Admin password reset alert', { sent, total: list.length });
    return { sent, total: list.length };
  } catch (e) {
    // Only this delivery's own lease is given back
    await AdminAudit.updateOne(held, { $unset: { leaseUntil: '', lease: '' } }).catch(() => {});
    if (e instanceof LeaseLost) {
      const audit = await AdminAudit.findById(auditId).select('alerts').lean();
      const now2 = (audit && audit.alerts) || [];
      return { sent: now2.filter((s) => s.state === 'sent').length, total: now2.length };
    }
    throw e;
  }
}

/** Shows a clean-up step that failed on the Admin pages. Resolves once it is saved. */
async function cleanupFailed(cleanup) {
  const both = cleanup.links === 'failed' && cleanup.sessions === 'failed';
  await notifications.notify({
    type: 'admin.password-cleanup',
    key: 'cleanup',
    facts: { step: both ? 'both' : cleanup.links === 'failed' ? 'links' : 'sessions', at: new Date() },
  });
}

/**
 * One sweep: settles entries left 'started', then sends every alert still
 * pending or partly sent. Resolves the count of entries it looked at.
 */
async function sweepAsync(now = Date.now()) {
  const AdminAudit = auditModel();
  const stale = await AdminAudit.find({
    subject: 'admin-password',
    outcome: 'started',
    at: { $lte: new Date(now - STALE_MS) },
  }).lean();
  for (const entry of stale) {
    const account = await accountModel().findById(entry.accountId).select('passwordResetAudits').lean();
    const written = Boolean(account) && (account.passwordResetAudits || []).includes(String(entry._id));
    await AdminAudit.updateOne(
      { _id: entry._id, outcome: 'started' },
      { $set: written ? { outcome: 'done' } : { outcome: 'failed', alert: 'none' } }
    );
  }
  const open = await AdminAudit.find({
    subject: 'admin-password',
    outcome: 'done',
    alert: { $in: ['pending', 'partial', 'notify'] },
  })
    .select('_id')
    .lean();
  // One entry that fails does not hold the others back
  for (const entry of open)
    await deliverAsync(String(entry._id), now).catch((e) =>
      logger.log('warn', '[Admin alerts] An alert could not be sent', { error: e && e.name })
    );
  return stale.length + open.length;
}

let timer = null;
/** Sweeps now and every 10 minutes (not in preview mode). */
function start() {
  if (timer || require('./preview').enabled()) return;
  const run = () =>
    sweepAsync().catch((e) =>
      logger.log('warn', '[Admin alerts] Sweep failed', { error: e && e.name })
    );
  run();
  timer = setInterval(run, SWEEP_MS);
  if (timer.unref) timer.unref();
}

function stop() {
  if (timer) clearInterval(timer);
  timer = null;
}

module.exports = {
  recipientsAsync,
  deliverAsync,
  sweepAsync,
  cleanupFailed,
  start,
  stop,
  addressKey,
  MAX_TRIES,
  STALE_MS,
};
