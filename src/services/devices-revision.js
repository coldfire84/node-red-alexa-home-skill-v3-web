'use strict';
///////////////////////////////////////////////////////////////////////////
// The device-list revision of an account (accounts.devicesRevision)
///////////////////////////////////////////////////////////////////////////
// A counter raised by one after every write to an account's devices, by
// the code that made the write and before it answers: create, edit and
// delete in the portal, a delete by an administrator (on the owner), the
// devices API's bulk update and account deletion. State updates never
// raise it. The add-in learns it from GET /api/v1/devices (read before
// the list, so the list is at least as new as its label) and from the
// retained notification the service publishes when it changes
// (services/bridge-notifications.js). A raise that fails is logged; the
// add-in then refreshes its list at the next change.
///////////////////////////////////////////////////////////////////////////
const logger = require('../loaders/logger');
const Account = require('../models/account');

/**
 * Raises the revision of the account filter names ({ _id } or
 * { username }). Never rejects; resolves whether it was raised.
 */
async function bumpAsync(filter) {
  try {
    const result = await Account.updateOne(filter, {
      $inc: { devicesRevision: 1 },
    });
    return result.matchedCount === 1;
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

module.exports = { bumpAsync, readAsync, revisionOf };
