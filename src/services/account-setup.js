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

/**
 * The topics document of username, found or made: safe to repeat, so a
 * second request or the start-up repair (repairAsync) finds the first.
 */
async function ensureTopicsAsync(username) {
  const topics = userTopics(username);
  const found = await Topics.findOne({ topics });
  if (found) return found;
  return new Topics({ topics }).save();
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

/** Writes the account's topics document and links it to the account. */
async function attachTopicsAsync(account) {
  const topics = await ensureTopicsAsync(account.username);
  await Account.updateOne(
    { _id: account._id },
    { $set: { topics: topics._id } }
  );
  account.topics = topics._id;
  return topics;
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
  repairAsync,
};
