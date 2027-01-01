'use strict';
///////////////////////////////////////////////////////////////////////////
// The mail queue: every email the web app sends is written to one queue in
// MongoDB (models/mail-message.js) and sent from it by one sender
// (services/mail/sender.js) through one SMTP adapter (services/mail/
// smtp.js), within the hourly limits and lanes (services/mail-budget.js),
// with bounded retries and back-off. There is no other path.
//
//   send(kind, input)          queues; resolves { message, joined } once
//                              written, before the caller answers
//   sendAndWait(kind, input, { waitMs })  queues, then resolves the outcome:
//                              'sent', 'refused', 'limit', 'unavailable',
//                              'suppressed' or 'not sent'
//   mailerClass(kind)          a mailer with the send(to, from, subject,
//                              text, html, callback) the jobs use, through
//                              sendAndWait (services/inactive-accounts.js,
//                              duplicate-installs.js, admin-alerts.js,
//                              notifications.js)
// input: { to, account, signup, generation, params, locale, key,
// admission, body } (body: { subject, text, html } for held kinds only).
// The recipient and purpose come from fixed route and job code: no admin
// route, page or script can queue, retarget or retry a message.
// Preview mode (PREVIEW_MODE=1) shares the live database: nothing is
// written or sent, and the count goes up.
///////////////////////////////////////////////////////////////////////////
const logger = require('../../loaders/logger');
const defaults = require('../../config/mail-defaults');
const preview = require('../preview');
const kinds = require('./kinds');
const queue = require('./queue');
const MailMessage = require('../../models/mail-message');
const { createSender } = require('./sender');
const notifications = require('../notifications');
const { timeText } = notifications;

// Sent and failed by lane since start, and what the limits held back
const stats = {
  account: { sent: 0, failed: 0, limited: 0 },
  operational: { sent: 0, failed: 0, limited: 0 },
};

const sender = createSender({
  onFinish: (message, state) => {
    const lane = stats[message.lane];
    if (!lane) return;
    if (state === 'sent') lane.sent += 1;
    else if (state === 'failed') lane.failed += 1;
  },
});

notifications.defineType('mail.backlog', {
  severity: 'warning',
  facts: { since: 'date' },
  link: '/admin/mail',
  linkText: 'Open Mail',
  subject: () => 'Mail: account emails are waiting',
  summary: (f) =>
    'Account emails have been waiting in the mail queue since ' +
    timeText(f.since) +
    '.',
  text: (f) =>
    'Account emails (sign-up, verification, password reset) have been waiting in the mail queue since ' +
    timeText(f.since) +
    '. Check Admin, Mail.',
});
notifications.defineType('mail.failing', {
  severity: 'warning',
  facts: { count: 'number' },
  link: '/admin/mail',
  linkText: 'Open Mail',
  subject: () => 'Mail: the mail server is not taking email',
  summary: (f) =>
    'The mail server did not take the last ' + f.count + ' emails.',
  text: (f) =>
    'The mail server did not take the last ' +
    f.count +
    ' emails. They are tried again. Check the mail settings and Admin, Mail.',
});

function previewSkip(kind) {
  preview.counts.emailNotSent += 1;
  logger.log('info', '[Mail] Preview mode: email not queued', {
    kind,
    notSent: preview.counts.emailNotSent,
  });
}

/** Queues one email of kind; see above. */
async function send(kind, input = {}) {
  const definition = kinds.get(kind);
  if (preview.enabled()) {
    previewSkip(kind);
    return { message: null, joined: false, preview: true };
  }
  const queued = await queue.enqueueAsync(kind, definition, input);
  sender.nudge();
  return queued;
}

/** Queues one email of kind and waits for its outcome, at most waitMs. */
async function sendAndWait(kind, input = {}, { waitMs } = {}) {
  const definition = kinds.get(kind);
  if (preview.enabled()) {
    previewSkip(kind);
    return 'sent';
  }
  // A held body lives in this process only: a process that is not the
  // sender (a script) does not queue one, and the caller's own retry
  // applies (admin-alerts.js: the web app tries again)
  if (definition.held && !(await sender.leaseAsync())) return 'unavailable';
  // A job's email with no room this hour: 'limit' at once, so the job
  // stops its run as before
  if (
    definition.lane === 'operational' &&
    !require('../mail-budget')
      .shared()
      .room(Date.now(), { lane: 'operational' })
  ) {
    stats.operational.limited += 1;
    return 'limit';
  }
  // The body is in place before the message can be claimed
  const id = new MailMessage.base.Types.ObjectId();
  if (definition.held && input.body) sender.held.set(String(id), input.body);
  const outcome = sender.outcomeOf({ _id: id });
  let queued;
  try {
    queued = await queue.enqueueAsync(
      kind,
      definition,
      Object.assign({}, input, { _id: id })
    );
  } catch (e) {
    sender.forget(id);
    if (e instanceof queue.QueueFull) return 'not sent';
    throw e;
  }
  const { message } = queued;
  sender.nudge();
  const limit = waitMs || Math.min(definition.maxAgeMs, defaults.MAIL_CLAIM_MS);
  let timer;
  const late = new Promise((resolve) => {
    timer = setTimeout(() => resolve('timeout'), limit);
  });
  const result = await Promise.race([outcome, late]);
  clearTimeout(timer);
  if (result !== 'timeout') return result;
  // Still queued: cancelled. Already being sent: it may still arrive
  await sender.cancelAsync(message).catch(() => false);
  sender.forget(message._id);
  return 'not sent';
}

/**
 * A mailer class for the jobs: new (mailerClass(kind))().send(to, from,
 * subject, text, html, callback(ok, { outcome })). from is the app's.
 */
function mailerClass(kind) {
  kinds.get(kind);
  return class QueuedMailer {
    send(to, from, subject, text, html, callback) {
      sendAndWait(kind, { to, body: { subject, text, html } }).then(
        (outcome) =>
          outcome === 'sent' ? callback(true) : callback(false, { outcome }),
        (e) => {
          logger.log('error', '[Mail] Could not queue an email', {
            kind,
            error: e && e.name,
          });
          callback(false, { outcome: 'unavailable' });
        }
      );
    }
  };
}

module.exports = {
  send,
  sendAndWait,
  mailerClass,
  stats,
  start: () => (preview.enabled() ? Promise.resolve() : sender.startAsync()),
  stopAsync: () => sender.stopAsync(),
  whenIdle: () => sender.whenIdle(),
  status: () => sender.status(),
  sender,
  QueueFull: queue.QueueFull,
  NOT_NEEDED: kinds.NOT_NEEDED,
};
