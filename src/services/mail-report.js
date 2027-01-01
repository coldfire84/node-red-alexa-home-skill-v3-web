'use strict';
///////////////////////////////////////////////////////////////////////////
// What Admin, Mail shows (routes/admin-mail.js): counts and ages from the
// mail queue, the room left this hour, stuck messages and the daily
// totals. Read-only. No address, body, token or account id leaves here.
// Kept outside services/mail, so the Admin route reaches no part of the
// queue that could send (62-mail-queue checks it).
///////////////////////////////////////////////////////////////////////////
const MailMessage = require('../models/mail-message');
const MailDailyTotal = require('../models/mail-daily-total');
const mailBudget = require('./mail-budget');
const defaults = require('../config/mail-defaults');

const LANES = mailBudget.LANES;
const STUCK_SHOWN = 20;
const DAILY_DAYS = 30;
const { HOUR_MS, DAY_MS } = defaults;

const dayOf = (date) => date.toISOString().slice(0, 10);

/** Messages made since since, counted by lane and state. */
async function countsSince(since) {
  const rows = await MailMessage.aggregate([
    { $match: { createdAt: { $gte: since } } },
    { $group: { _id: { lane: '$lane', state: '$state' }, count: { $sum: 1 } } },
  ]);
  const counts = {};
  for (const lane of LANES) counts[lane] = {};
  for (const r of rows) {
    counts[r._id.lane] = counts[r._id.lane] || {};
    counts[r._id.lane][r._id.state] = r.count;
  }
  return counts;
}

/** Places left this hour per lane, from the sends the queue records. */
async function roomAsync(now, settings = mailBudget.settingsFrom()) {
  const rows = await MailMessage.aggregate([
    {
      $match: {
        finishedAt: { $gt: new Date(now.getTime() - HOUR_MS) },
        outcome: 'sent',
      },
    },
    { $group: { _id: '$lane', count: { $sum: 1 } } },
  ]);
  const used = { account: 0, operational: 0 };
  for (const r of rows) used[r._id] = r.count;
  const total = used.account + used.operational;
  const left = Math.max(0, settings.perHour - total);
  return {
    perHour: settings.perHour,
    account: left,
    operational: Math.min(
      left,
      Math.max(0, settings.operationalPerHour - used.operational)
    ),
  };
}

/** The oldest queued message's age in ms per lane, or null. */
async function oldestAsync(now) {
  const ages = {};
  for (const lane of LANES) {
    const oldest = await MailMessage.findOne(
      { state: 'queued', lane },
      { createdAt: 1 }
    )
      .sort({ createdAt: 1 })
      .lean();
    ages[lane] = oldest ? now.getTime() - oldest.createdAt.getTime() : null;
  }
  return ages;
}

/** Failed in the last day, or queued longer than the backlog alert. */
function stuckAsync(now) {
  return MailMessage.find(
    {
      $or: [
        {
          state: 'failed',
          finishedAt: { $gte: new Date(now.getTime() - DAY_MS) },
        },
        {
          state: 'queued',
          createdAt: {
            $lt: new Date(now.getTime() - defaults.MAIL_BACKLOG_ALERT_MS),
          },
        },
      ],
    },
    {
      kind: 1,
      lane: 1,
      state: 1,
      createdAt: 1,
      attempts: 1,
      outcome: 1,
      code: 1,
      _id: 0,
    }
  )
    .sort({ createdAt: 1 })
    .limit(STUCK_SHOWN)
    .lean();
}

/** Daily totals for the last DAILY_DAYS days and monthly totals. */
async function totalsAsync(now) {
  const from = dayOf(new Date(now.getTime() - (DAILY_DAYS - 1) * DAY_MS));
  const daily = await MailDailyTotal.find({ day: { $gte: from } }, { _id: 0 })
    .sort({ day: -1, kind: 1, outcome: 1 })
    .lean();
  const monthly = await MailDailyTotal.aggregate([
    {
      $group: {
        _id: {
          month: { $substrBytes: ['$day', 0, 7] },
          kind: '$kind',
          outcome: '$outcome',
        },
        count: { $sum: '$count' },
      },
    },
    { $sort: { '_id.month': -1, '_id.kind': 1, '_id.outcome': 1 } },
  ]);
  return {
    daily,
    monthly: monthly.map((m) => ({
      month: m._id.month,
      kind: m._id.kind,
      outcome: m._id.outcome,
      count: m.count,
    })),
  };
}

/** Everything the page shows. status: the sender's status(). */
async function reportAsync(
  status = require('./mail').status(),
  now = new Date()
) {
  const [hour, day, room, oldest, stuck, totals] = await Promise.all([
    countsSince(new Date(now.getTime() - HOUR_MS)),
    countsSince(new Date(now.getTime() - DAY_MS)),
    roomAsync(now),
    oldestAsync(now),
    stuckAsync(now),
    totalsAsync(now),
  ]);
  return {
    lanes: LANES,
    hour,
    day,
    room,
    oldest,
    stuck,
    lastError: status.lastError || null,
    failuresInRow: status.failuresInRow || 0,
    sending: status.leased === true,
    daily: totals.daily,
    monthly: totals.monthly,
    dailyDays: DAILY_DAYS,
    stuckShown: STUCK_SHOWN,
  };
}

module.exports = { reportAsync, STUCK_SHOWN, DAILY_DAYS };
