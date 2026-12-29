'use strict';
///////////////////////////////////////////////////////////////////////////
// The device-list revision of an account (accounts.devicesRevision)
///////////////////////////////////////////////////////////////////////////
// A counter raised by the code that writes an account's devices, before it
// answers: create, edit and delete in the portal, a delete by an
// administrator (on the owner), the devices API's bulk update and account
// deletion. State updates never raise it. The add-in learns it from GET
// /api/v1/devices (read before the list, so the list is at least as new as
// its label) and from the retained notification the service publishes
// when it changes (services/bridge-notifications.js).
//
// Without transactions, the routes raise it twice (raiseAsync): before
// the write, so that if the process stops after the write the account is
// still behind devicesRevisionPublished and the next sweep publishes it,
// and after the write, so that a list read after the first raise is never
// labelled with the newest revision. If either raise fails, the route
// answers an error.
///////////////////////////////////////////////////////////////////////////
const logger = require('../loaders/logger');
const Account = require('../models/account');

/**
 * Raises the revision of the account filter names ({ _id } or
 * { username }). Resolves whether an account matched; rejects when the
 * database fails.
 */
async function raiseAsync(filter) {
  const result = await Account.updateOne(filter, {
    $inc: { devicesRevision: 1 },
  });
  return result.matchedCount === 1;
}

/** As raiseAsync, but never rejects: a failure is logged (resolves false). */
async function bumpAsync(filter) {
  try {
    return await raiseAsync(filter);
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
