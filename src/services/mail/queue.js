'use strict';
///////////////////////////////////////////////////////////////////////////
// The mail queue's records (models/mail-message.js): enqueue, claim,
// finish. Every completion filters on the claim token, so a sender that
// lost its claim cannot overwrite a later outcome. The update that moves a
// message to a final state removes its address and parameters, and adds
// one to the day's total for its kind and outcome (models/mail-daily-
// total.js). Production MongoDB is a standalone server: nothing here
// relies on transactions.
///////////////////////////////////////////////////////////////////////////
const crypto = require('crypto');
const defaults = require('../../config/mail-defaults');
const MailMessage = require('../../models/mail-message');
const MailDailyTotal = require('../../models/mail-daily-total');

class QueueFull extends Error {
  constructor() {
    super('the mail queue is full');
    this.code = 'MAIL_QUEUE_FULL';
  }
}

const { isDuplicateKeyError: isDuplicate } = require('../account-indexes');
const newClaim = () => crypto.randomBytes(12).toString('hex');
const SCRUB = {
  to: 1,
  params: 1,
  live: 1,
  claim: 1,
  claimedUntil: 1,
  admission: 1,
};

/** The values of params that fit the kind's shape: text, numbers and dates. */
function checkParams(kind, params = {}) {
  const allowed = kind.params || [];
  for (const [name, value] of Object.entries(params)) {
    const scalar =
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean' ||
      value instanceof Date;
    if (!allowed.includes(name) || !scalar)
      throw new TypeError('mail parameter not allowed: ' + name);
  }
  return params;
}

/**
 * Queues one email of kind (a kinds.js definition named name): resolves
 * { message, joined }. A message with the same logical key still queued or
 * being sent is returned instead (joined). Throws QueueFull when the queue
 * is at its bound (kind.reserved may use the reserve).
 */
async function enqueueAsync(name, kind, input, now = new Date(), d = defaults) {
  const queued = await MailMessage.countDocuments({ state: 'queued' });
  const bound = d.MAIL_QUEUE_MAX + (kind.reserved ? d.MAIL_QUEUE_RESERVED : 0);
  if (queued >= bound) throw new QueueFull();
  const live = name + ':' + (input.key || newClaim());
  const maxAge = Math.min(kind.maxAgeMs, d.MAIL_MAX_QUEUED_AGE_MS);
  try {
    const message = await MailMessage.create({
      _id: input._id,
      kind: name,
      lane: kind.lane,
      state: 'queued',
      live,
      to: input.to,
      account: input.account,
      signup: input.signup,
      generation: input.generation,
      params: checkParams(kind, input.params),
      admission: input.admission,
      locale: input.locale,
      attempts: 0,
      maxAttempts: kind.attempts,
      nextAttemptAt: now,
      expiresAt: new Date(now.getTime() + maxAge),
      createdAt: now,
    });
    return { message: message.toObject(), joined: false };
  } catch (e) {
    if (!isDuplicate(e)) throw e;
    const existing = await MailMessage.findOne({ live }).lean();
    if (!existing) throw e;
    return { message: existing, joined: true };
  }
}

/**
 * Claims the next due message in one of lanes (the account lane first):
 * attempts + 1 and a new claim token. null when none is due.
 */
function claimAsync(lanes, now = new Date(), d = defaults) {
  return MailMessage.findOneAndUpdate(
    { state: 'queued', lane: { $in: lanes }, nextAttemptAt: { $lte: now } },
    {
      $set: {
        state: 'sending',
        claim: newClaim(),
        claimedUntil: new Date(now.getTime() + d.MAIL_CLAIM_MS),
      },
      $inc: { attempts: 1 },
    },
    { sort: { lane: 1, nextAttemptAt: 1 }, returnDocument: 'after', lean: true }
  );
}

const dayOf = (at) => at.toISOString().slice(0, 10);

/**
 * Moves message (claimed: matched by its claim; otherwise while queued) to
 * a final state, removing its address and parameters. result: { outcome,
 * code, kind (the kind it was sent as) }. Resolves true when it did.
 */
async function finishAsync(
  message,
  state,
  result = {},
  now = new Date(),
  d = defaults
) {
  const filter = message.claim
    ? { _id: message._id, claim: message.claim }
    : { _id: message._id, state: 'queued' };
  const kind = result.kind || message.kind;
  const set = {
    state,
    kind,
    outcome: result.outcome || state,
    finishedAt: now,
    purgeAt: new Date(now.getTime() + d.MAIL_RECORD_KEEP_MS),
  };
  if (Number.isInteger(result.code)) set.code = result.code;
  const done = await MailMessage.updateOne(filter, {
    $set: set,
    $unset: SCRUB,
  });
  if (done.modifiedCount !== 1) return false;
  const day = dayOf(now);
  await MailDailyTotal.updateOne(
    { _id: day + '|' + kind + '|' + state },
    {
      $setOnInsert: { day, kind, lane: message.lane, outcome: state },
      $inc: { count: 1 },
    },
    { upsert: true }
  ).catch(() => {});
  return true;
}

/**
 * Puts a claimed message back in the queue, to be tried at now + delayMs.
 * countAttempt false: it was not sent at all (no room), so the attempt is
 * given back. outcome and code: the last attempt's, for Admin, Mail.
 */
async function requeueAsync(
  message,
  delayMs,
  now = new Date(),
  { countAttempt = true, outcome, code } = {}
) {
  const update = {
    $set: { state: 'queued', nextAttemptAt: new Date(now.getTime() + delayMs) },
    $unset: { claim: 1, claimedUntil: 1 },
  };
  if (outcome) update.$set.outcome = outcome;
  if (code) update.$set.code = code;
  if (!countAttempt) update.$inc = { attempts: -1 };
  const done = await MailMessage.updateOne(
    { _id: message._id, claim: message.claim },
    update
  );
  return done.modifiedCount === 1;
}

/**
 * Messages left in sending past their claim (the process stopped, or a
 * sender lost its claim): each counts as an attempt that may have been
 * sent, and goes back to the queue, or to failed with no attempts left.
 * Resolves the messages made failed, for their waiters.
 */
async function recoverAsync(now = new Date()) {
  const stuck = await MailMessage.find({
    state: 'sending',
    claimedUntil: { $lt: now },
  }).lean();
  const failed = [];
  for (const message of stuck) {
    if (message.attempts >= message.maxAttempts) {
      if (await finishAsync(message, 'failed', { outcome: 'interrupted' }, now))
        failed.push(message);
    } else {
      await requeueAsync(message, 0, now);
    }
  }
  return failed;
}

/** Up to limit queued messages past their age limit, oldest first. */
function expiredAsync(now = new Date(), limit) {
  return MailMessage.find({ state: 'queued', expiresAt: { $lte: now } })
    .sort({ expiresAt: 1 })
    .limit(limit)
    .lean();
}

/** True when a message in one of lanes is due. */
async function dueAsync(lanes, now = new Date()) {
  return Boolean(
    await MailMessage.exists({
      state: 'queued',
      lane: { $in: lanes },
      nextAttemptAt: { $lte: now },
    })
  );
}

/** Cancels a message while it is still queued; true when it was. */
function cancelAsync(message, now = new Date()) {
  return finishAsync(
    { _id: message._id, kind: message.kind, lane: message.lane },
    'cancelled',
    {},
    now
  );
}

module.exports = {
  enqueueAsync,
  claimAsync,
  finishAsync,
  requeueAsync,
  recoverAsync,
  dueAsync,
  expiredAsync,
  cancelAsync,
  checkParams,
  QueueFull,
};
