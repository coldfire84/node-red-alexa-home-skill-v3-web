'use strict';
///////////////////////////////////////////////////////////////////////////
// The device-list revision of an account (accounts.devicesRevision)
///////////////////////////////////////////////////////////////////////////
// A counter raised by one after each write to an account's devices, before
// the request is answered: create, edit and delete in the portal, a delete
// by an administrator (on the owner), the devices API's bulk update, a
// create undone for the device limit, and account deletion. State updates
// never raise it. The add-in learns it from GET /api/v1/devices (read
// before the list, so the list is at least as new as its label) and from
// the retained notification the service publishes when it changes
// (services/bridge-notifications.js).
//
// The device write comes first and the raise after it, in separate
// updates. If the raise fails, or matches no account, the route answers
// 500 but still tells Alexa, Google and Node-RED about the committed
// write. A process that stops between the write and the raise leaves the
// list newer than its revision until the next change, a Node-RED restart
// or the refresh button in the editor (docs/decisions/
// 0003-notification-topic.md).
///////////////////////////////////////////////////////////////////////////
const logger = require('../loaders/logger');
const Account = require('../models/account');

async function raise(filter) {
  const result = await Account.updateOne(filter, {
    $inc: { devicesRevision: 1 },
  });
  return result.matchedCount === 1;
}

/**
 * After a device write: raises the revision of the account filter names
 * ({ _id } or { username }). Rejects when the database fails or no account
 * matched.
 */
async function raiseAsync(filter) {
  if (!(await raise(filter))) {
    const e = new Error('Device-list revision not raised: no account matched');
    e.name = 'RevisionNotRaised';
    throw e;
  }
}

/**
 * As raiseAsync, but never rejects: resolves whether an account matched (an
 * account already removed is not an error); a database failure is logged
 * and resolves false.
 */
async function bumpAsync(filter) {
  try {
    return await raise(filter);
  } catch (e) {
    logger.log('error', '[Devices] Device-list revision not raised', {
      error: e.name,
    });
    return false;
  }
}

/** The account's revision (0 when it has none). Rejects on a read error. */
async function readAsync(id) {
  const account = await Account.findById(id, { devicesRevision: 1 }).lean();
  return revisionOf(account);
}

/** A stored revision as a whole number, 0 when unset or not one. */
const revisionOf = (account) =>
  account && Number.isSafeInteger(account.devicesRevision)
    ? Math.max(0, account.devicesRevision)
    : 0;

module.exports = { raiseAsync, bumpAsync, readAsync, revisionOf };
