'use strict';
///////////////////////////////////////////////////////////////////////////
// The one sender of the mail queue (services/mail). It holds a lease
// (models/mail-lock.js) renewed every MAIL_LOCK_RENEW_MS, so only one
// process sends, also while an old and a new container run side by side.
//
// Each turn claims the next due message (account lane first) in a lane
// with room in the hourly limits (services/mail-budget.js), no sooner
// than 1 / MAIL_PER_SECOND after the last send, then:
//   - past its age limit: expired, not sent;
//   - the kind's prepare() re-reads what the email depends on and gives
//     { to, subject, text, html } or NOT_NEEDED (cancelled); prepare
//     throwing is a poison record: failed at once, never tried again;
//   - an address suppressed after a permanent refusal: suppressed;
//   - sent through services/mail/smtp.js within MAIL_SEND_DEADLINE_MS.
// Outcomes: sent; refused (the recipient refused for good): failed, and
// the address suppressed for SUPPRESSION_KEEP_MS; limit or unavailable:
// tried again after RETRY_DELAYS_MS with RETRY_JITTER while attempts are
// left, the sender held for SENDER_HOLD_MS after a limit reply, otherwise
// failed. A message whose send was cut short (the process stopped after
// the mail server may have taken it) is tried again: a duplicate is then
// possible, never more than the kind's attempts.
//
// At start and on each lease renewal, messages left sending past their
// claim are recovered (queue.js recoverAsync), and queued messages past
// their age limit are expired, whether or not any lane has room. Each
// time this process takes the lease (at start, or from another process),
// the hour's sends and final failures are counted again from the queue, so
// a restart or a takeover does not give a fresh hour (a send put back for
// a retry is not counted: the count can be a little low). The lease is
// checked again just before each SMTP send: a sender that lost it puts the
// message back and stops its turn.
// Alerts (services/notifications.js): mail.backlog when the oldest queued
// account-lane message is older than MAIL_BACKLOG_ALERT_MS, mail.failing
// after SENDER_FAILURES_TO_ALERT sends in a row not taken. Admin alert
// mail never counts towards them, so a failing provider cannot cause an
// alert loop.
///////////////////////////////////////////////////////////////////////////
const crypto = require('crypto');
const defaults = require('../../config/mail-defaults');
const logger = require('../../loaders/logger');
const MailLock = require('../../models/mail-lock');
const MailMessage = require('../../models/mail-message');
const MailSuppression = require('../../models/mail-suppression');
const queue = require('./queue');
const kinds = require('./kinds');
const { keyOf, releaseAsync } = require('./admission');
const mailBudget = require('../mail-budget');
const { isDuplicateKeyError } = require('../account-indexes');

const LOCK_ID = 'sender';
const LANES = mailBudget.LANES;
const HOUR_MS = defaults.HOUR_MS;
// Final states in which nothing was sent: the address's place is given back
const NOT_SENT = new Set(['cancelled', 'suppressed', 'expired']);
// Failures the mail server certainly did not take (as before the queue,
// one that may have gone keeps its place)
const CERTAINLY_NOT_TAKEN = new Set(['refused', 'limit', 'failed']);
// No alerts, until a notifications module is given
const NO_ALERTS = Object.freeze({ notify() {}, resolve() {} });
// Queued messages past their age limit expired in one maintenance pass
const EXPIRE_BATCH = 100;

/** The wait before attempt number attempts + 1, with jitter. */
function retryDelay(attempts, d = defaults, random = Math.random) {
  const list = d.RETRY_DELAYS_MS;
  const base = list[Math.min(Math.max(attempts - 1, 0), list.length - 1)];
  const spread = base * d.RETRY_JITTER;
  return Math.round(base - spread + random() * 2 * spread);
}

/**
 * A sender. smtp(): services/mail/smtp.js (read when sending, so the tests
 * can replace it); budget(): the hourly limits; clock(): the time.
 */
function createSender({
  smtp = () => require('./smtp'),
  budget = () => mailBudget.shared(),
  // Where its alerts go (services/mail/index.js passes them on)
  notifications = () => NO_ALERTS,
  clock = () => new Date(),
  // Called with (message, state) when a message reaches a final state
  onFinish = null,
  d = defaults,
} = {}) {
  const holder = crypto.randomBytes(8).toString('hex');
  // Bodies of the kinds that carry their own (kinds.js held), in memory
  // only, by message id
  const held = new Map();
  // Callers of sendAndWait, by message id
  const waiters = new Map();
  let turn = null;
  let again = false;
  let timers = [];
  let holdUntil = 0;
  let lastSendAt = 0;
  let failuresInRow = 0;
  let lastError = null;
  let leased = false;
  let seeded = false;

  const perSecond = () =>
    require('../../config/settings').get().MAIL_PER_SECOND || d.MAIL_PER_SECOND;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  async function leaseAsync(now = clock()) {
    try {
      const lock = await MailLock.findOneAndUpdate(
        { _id: LOCK_ID, $or: [{ holder }, { until: { $lt: now } }] },
        { $set: { holder, until: new Date(now.getTime() + d.MAIL_CLAIM_MS) } },
        { upsert: true, returnDocument: 'after', lean: true }
      );
      leased = Boolean(lock && lock.holder === holder);
    } catch (e) {
      // Another process holds it
      if (isDuplicateKeyError(e)) leased = false;
      else throw e;
    }
    // Just taken (at start, or from another process): the hour so far
    if (leased && !seeded) {
      seeded = true;
      await seedAsync(now);
    }
    if (!leased) seeded = false;
    return leased;
  }

  // The hour's sends and final failures from the queue, into the budget
  async function seedAsync(now) {
    const done = await MailMessage.find({
      state: { $in: ['sent', 'failed'] },
      finishedAt: { $gt: new Date(now.getTime() - HOUR_MS) },
    })
      .select('lane finishedAt')
      .sort({ finishedAt: 1 })
      .lean();
    for (const m of done)
      budget().seed(m.finishedAt.getTime(), { lane: m.lane });
  }

  function settle(message, outcome) {
    const id = String(message._id);
    held.delete(id);
    const list = waiters.get(id) || [];
    waiters.delete(id);
    for (const resolve of list) resolve(outcome);
  }

  async function finish(message, state, result = {}) {
    const now = clock();
    if (!(await queue.finishAsync(message, state, result, now))) return false;
    if (
      NOT_SENT.has(state) ||
      (state === 'failed' && CERTAINLY_NOT_TAKEN.has(result.outcome))
    )
      await releaseAsync(message.admission).catch(() => {});
    if (onFinish) onFinish(message, state);
    settle(message, state === 'sent' ? 'sent' : result.outcome || state);
    return true;
  }

  function noteFailure(message, code) {
    if (kinds.get(message.kind).alerts === false) return;
    failuresInRow += 1;
    lastError = { code: code || null, at: clock() };
    if (failuresInRow === d.SENDER_FAILURES_TO_ALERT)
      notifications().notify({
        type: 'mail.failing',
        key: 'sender',
        facts: { count: failuresInRow },
      });
  }
  function noteSuccess(message) {
    if (kinds.get(message.kind).alerts === false) return;
    if (failuresInRow >= d.SENDER_FAILURES_TO_ALERT)
      notifications().resolve({ type: 'mail.failing', key: 'sender' });
    failuresInRow = 0;
  }

  // The kind's email for message, or a final state reached instead:
  // { email } or { done } (finish's result)
  async function prepareStep(message) {
    try {
      const email = await kinds.get(message.kind).prepare(message, {
        held: held.get(String(message._id)),
      });
      if (email === kinds.NOT_NEEDED)
        return { done: await finish(message, 'cancelled') };
      return { email };
    } catch (e) {
      // A poison record: never tried again
      logger.log('error', '[Mail] Could not prepare an email', {
        kind: message.kind,
        error: e && e.name,
      });
      return {
        done: await finish(message, 'failed', { outcome: 'failed' }),
      };
    }
  }

  // Whether the email may go to the mail server now: 'go', 'lost' (no
  // lease: put back, the turn stops) or 'wait' (no room: put back)
  async function gateStep(message, now) {
    if (!(await leaseAsync())) {
      await queue.requeueAsync(message, 0, now, { countAttempt: false });
      return 'lost';
    }
    if (!budget().take(now.getTime(), { lane: message.lane })) {
      await queue.requeueAsync(message, 0, now, { countAttempt: false });
      return 'wait';
    }
    return 'go';
  }

  function sendStep(email) {
    lastSendAt = Date.now();
    return smtp().send(
      {
        to: email.to,
        from: require('../mail-from').fromAddress(),
        subject: email.subject,
        text: email.text,
        html: email.html,
      },
      { deadlineMs: d.MAIL_SEND_DEADLINE_MS }
    );
  }

  // A recipient refused for good: suppressed, and the message failed
  async function suppressStep({ message, email, sentAs, result, after }) {
    await MailSuppression.updateOne(
      { _id: keyOf(email.to) },
      {
        $set: {
          reason: 'refused',
          at: after,
          expiresAt: new Date(after.getTime() + d.SUPPRESSION_KEEP_MS),
        },
      },
      { upsert: true }
    );
    logger.log('warn', '[Mail] Refused for good: address suppressed', {
      kind: sentAs,
    });
    return finish(message, 'failed', {
      kind: sentAs,
      outcome: 'refused',
      code: result.code,
    });
  }

  // A send not taken: tried again after a back-off while attempts and its
  // age allow, otherwise failed
  async function retryOrFailStep(message, sentAs, result, after) {
    if (result.outcome === 'limit')
      holdUntil = after.getTime() + d.SENDER_HOLD_MS;
    // A permanent refusal of the message: trying again gives the same
    const retries =
      result.outcome !== 'refused' && message.attempts < message.maxAttempts;
    const delay = retryDelay(message.attempts, d);
    if (retries && after.getTime() + delay < message.expiresAt.getTime()) {
      await queue.requeueAsync(message, delay, after, {
        outcome: result.outcome,
        code: result.code,
      });
      return;
    }
    return finish(message, 'failed', {
      kind: sentAs,
      outcome: result.outcome,
      code: result.code,
    });
  }

  // What the mail server's answer means for message
  function outcomeStep(message, email, sentAs, result) {
    const after = clock();
    if (result.outcome === 'sent') {
      noteSuccess(message);
      const account = email.account || message.account;
      logger.log('info', '[Mail] Sent', {
        kind: sentAs,
        account: account ? String(account) : undefined,
      });
      return finish(message, 'sent', { kind: sentAs, outcome: 'sent' });
    }
    noteFailure(message, result.code);
    if (result.recipientGone)
      return suppressStep({ message, email, sentAs, result, after });
    return retryOrFailStep(message, sentAs, result, after);
  }

  /** One claimed message: expired, prepared, checked, sent and settled. 'lost' when the lease was. */
  async function processAsync(message) {
    const now = clock();
    if (message.expiresAt <= now) return finish(message, 'expired');
    const prepared = await prepareStep(message);
    if (!prepared.email) return prepared.done;
    const { email } = prepared;
    const sentAs = email.kind || message.kind;
    if (
      kinds.get(sentAs).honoursSuppression &&
      (await MailSuppression.exists({ _id: keyOf(email.to) }))
    )
      return finish(message, 'suppressed', { kind: sentAs });
    // Still this process's lease, just before the mail server
    const gate = await gateStep(message, now);
    if (gate === 'lost') return 'lost';
    if (gate !== 'go') return;
    const result = await sendStep(email);
    return outcomeStep(message, email, sentAs, result);
  }

  function lanesWithRoom(now) {
    return LANES.filter((lane) => budget().room(now.getTime(), { lane }));
  }

  async function runTurn() {
    if (!(await leaseAsync())) return;
    for (;;) {
      const now = clock();
      if (holdUntil > now.getTime()) return;
      const lanes = lanesWithRoom(now);
      if (!lanes.length) return;
      const wait = lastSendAt + 1000 / perSecond() - Date.now();
      if (wait > 0) await sleep(wait);
      const message = await queue.claimAsync(lanes, clock(), d);
      if (!message) return;
      if ((await processAsync(message)) === 'lost') return;
    }
  }

  /** Starts a turn now, or once the running one ends. */
  function nudge() {
    if (turn) {
      again = true;
      return turn;
    }
    turn = runTurn()
      .catch((e) =>
        logger.log('error', '[Mail] Sender turn failed: ' + (e && e.name))
      )
      .finally(() => {
        turn = null;
        if (again) {
          again = false;
          nudge();
        }
      });
    return turn;
  }

  /** Recovery and expiry (start and lease renewal); the hour's count when the lease is taken. */
  async function maintainAsync() {
    const now = clock();
    if (!(await leaseAsync(now))) return;
    for (const message of await queue.recoverAsync(now))
      settle(message, 'interrupted');
    for (const message of await queue.expiredAsync(now, EXPIRE_BATCH))
      await finish(message, 'expired');
    await backlogCheckAsync(now);
  }

  async function backlogCheckAsync(now = clock()) {
    const oldest = await MailMessage.findOne({
      state: 'queued',
      lane: 'account',
    })
      .sort({ createdAt: 1 })
      .select('createdAt')
      .lean();
    const late =
      oldest &&
      now.getTime() - oldest.createdAt.getTime() > d.MAIL_BACKLOG_ALERT_MS;
    if (late)
      notifications().notify({
        type: 'mail.backlog',
        key: 'account',
        facts: { since: oldest.createdAt },
      });
    else notifications().resolve({ type: 'mail.backlog', key: 'account' });
  }

  /** Starts sending: recovery, the hour's count, the poll and the lease renewal. */
  async function startAsync() {
    if (timers.length) return;
    timers = [
      setInterval(() => nudge(), d.MAIL_POLL_MS),
      setInterval(() => maintainAsync().catch(() => {}), d.MAIL_LOCK_RENEW_MS),
    ];
    for (const timer of timers) if (timer.unref) timer.unref();
    await maintainAsync().catch((e) =>
      logger.log('error', '[Mail] Sender start failed: ' + (e && e.name))
    );
    nudge();
  }

  /** Stops the timers and waits for the turn under way; gives up the lease. */
  async function stopAsync() {
    for (const timer of timers) clearInterval(timer);
    timers = [];
    if (turn) await turn;
    if (leased)
      await MailLock.deleteOne({ _id: LOCK_ID, holder }).catch(() => {});
    leased = false;
  }

  /** Resolves once nothing due can be sent now (tests, and shutdown). */
  async function whenIdle() {
    for (let i = 0; i < 1000; i += 1) {
      if (turn) await turn;
      const now = clock();
      if (holdUntil > now.getTime()) return;
      const lanes = lanesWithRoom(now);
      if (!lanes.length || !(await queue.dueAsync(lanes, now))) return;
      await nudge();
    }
  }

  /** Cancels a message still queued; true when it was. */
  function cancelAsync(message) {
    return finish(
      {
        _id: message._id,
        kind: message.kind,
        lane: message.lane,
        admission: message.admission,
      },
      'cancelled'
    );
  }

  /** The outcome of a message, once it is final. */
  function outcomeOf(message) {
    return new Promise((resolve) => {
      const id = String(message._id);
      waiters.set(id, (waiters.get(id) || []).concat(resolve));
    });
  }

  return {
    nudge,
    startAsync,
    stopAsync,
    whenIdle,
    outcomeOf,
    cancelAsync,
    /** Drops the held body and waiters of a message that was not queued. */
    forget: (id) => {
      held.delete(String(id));
      waiters.delete(String(id));
    },
    held,
    leaseAsync,
    processAsync,
    status: () => ({ holdUntil, failuresInRow, lastError, leased }),
    /** Forgets the hold after a limit reply (tests). */
    clearHold: () => {
      holdUntil = 0;
    },
  };
}

module.exports = { createSender, retryDelay };
