'use strict';
///////////////////////////////////////////////////////////////////////////
// Setting an account up for Node-RED: its MQTT topics document and the
// MQTT password made from its password. Used by the first verification of
// an account made before 0.66 (POST /verify) and by the end of email-first
// sign-up (services/signup.js), so both make the same kind of account.
///////////////////////////////////////////////////////////////////////////
const mongoose = require('../models/mongoose');
const Account = require('../models/account');
const Topics = require('../models/topics');
const logger = require('../loaders/logger');
const { userTopics } = require('./mqtt-topics');
const { addressesOf } = require('./address-index');

// The start-up repair looks at accounts made this recently, newest first,
// at most REPAIR_LIMIT at a time: a stop leaves at most a few
const REPAIR_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const REPAIR_LIMIT = 100;

/** The broker's password for an account: made from its password hash. */
const mqttPasswordOf = (account) =>
  account.admin === true
    ? ''
    : 'PBKDF2$sha256$901$' + account.salt + '$' + account.hash;

// One topics write at a time for each username in this process (the web
// app runs as one process), so calls at the same moment make one document
const making = new Map();

/**
 * The topics document of username, found or made: safe to repeat, so a
 * second request, the start-up repair (repairAsync) or a sign-in
 * (ensureForSignInAsync) finds the first (the oldest, if there are more).
 */
function ensureTopicsAsync(username) {
  if (making.has(username)) return making.get(username);
  const work = (async () => {
    const topics = userTopics(username);
    const found = await Topics.findOne({ topics }).sort({ _id: 1 });
    if (found) return found;
    return new Topics({ topics }).save();
  })().finally(() => making.delete(username));
  making.set(username, work);
  return work;
}

/**
 * A new account, verified and complete, in one write: the password hash,
 * the MQTT password made from it, addresses, country, region, language,
 * and a device-list revision of 0. Rejects with the database's error (a
 * duplicate username or address). Its topics are written after it
 * (attachTopicsAsync).
 */
async function createVerifiedAsync({
  username,
  email,
  country,
  region,
  language,
  password,
}) {
  const account = new Account({
    username,
    email,
    country,
    region,
    language,
    active: true,
    isVerified: true,
    addresses: addressesOf(email),
    devicesRevision: 0,
  });
  await account.setPassword(password);
  account.password = mqttPasswordOf(account);
  account.mqttPass = account.password;
  await account.save();
  return account;
}

/**
 * Writes the account's topics document and links it to the account,
 * unless it is linked already (then that link is kept): safe to repeat.
 */
async function attachTopicsAsync(account) {
  const topics = await ensureTopicsAsync(account.username);
  const linked = await Account.updateOne(
    { _id: account._id, topics: { $exists: false } },
    { $set: { topics: topics._id } }
  );
  if (linked.matchedCount === 0) {
    const now = await Account.findById(account._id).select('topics').lean();
    account.topics = now ? now.topics : undefined;
    return topics;
  }
  account.topics = topics._id;
  return topics;
}

// Accounts set up another way, or not set up for Node-RED
const setUpElsewhere = (account) =>
  !account ||
  account.type === 'service' ||
  account.admin === true ||
  account.superuser === true ||
  account.isVerified !== true ||
  Boolean(account.deleting && account.deleting.at);

/**
 * At sign-in: a verified account left with no topics document (a stop
 * between its creation and its topics, older than the start-up repair
 * reaches) gets them. Never throws; logged when it fails.
 */
async function ensureForSignInAsync(account) {
  if (setUpElsewhere(account) || account.topics !== undefined) return;
  try {
    await attachTopicsAsync(account);
    logger.log('warn', '[Account setup] Topics written at sign-in');
  } catch (e) {
    logger.log('warn', '[Account setup] Topics not written at sign-in', {
      error: e && e.name,
    });
  }
}

/**
 * At start: a verified account made in the last REPAIR_WINDOW_MS and left
 * with no topics document by a stop between its creation and its topics
 * gets them, newest first. Admin and service accounts are left alone, as
 * they are set up another way.
 */
async function repairAsync(now = new Date()) {
  const since = mongoose.Types.ObjectId.createFromTime(
    Math.floor((now.getTime() - REPAIR_WINDOW_MS) / 1000)
  );
  const left = await Account.find({
    _id: { $gte: since },
    isVerified: true,
    topics: { $exists: false },
    type: { $ne: 'service' },
    admin: { $ne: true },
    superuser: { $ne: true },
    'deleting.at': { $exists: false },
  })
    .select('username')
    .sort({ _id: -1 })
    .limit(REPAIR_LIMIT);
  for (const account of left) await attachTopicsAsync(account);
  if (left.length)
    logger.log('warn', '[Account setup] Topics written at start', {
      accounts: left.length,
    });
  return left.length;
}

module.exports = {
  mqttPasswordOf,
  ensureTopicsAsync,
  createVerifiedAsync,
  attachTopicsAsync,
  ensureForSignInAsync,
  repairAsync,
};
