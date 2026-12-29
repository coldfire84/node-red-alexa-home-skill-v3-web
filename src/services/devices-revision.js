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
// Without transactions, the routes raise it twice: before the write
// (beginAsync), which also marks the account devicesRevisionPending, and
// after it (endAsync), which clears the mark in the same update, so that
// a list read after the first raise is never labelled with the newest
// revision. If the process stops, or the second raise fails, after the
// write, the account keeps the mark: the sweep (services/
// bridge-notifications.js) raises it once more, clears the mark and
// publishes, so a revision a reader saw before the write is always
// followed by a newer one. If either raise fails, the route answers an
// error, but still tells Alexa and Google about a committed write.
///////////////////////////////////////////////////////////////////////////
const logger = require('../loaders/logger');
const Account = require('../models/account');

async function raise(filter, pending) {
  const update = pending
    ? { $inc: { devicesRevision: 1 }, $set: { devicesRevisionPending: true } }
    : { $inc: { devicesRevision: 1 }, $unset: { devicesRevisionPending: 1 } };
  const result = await Account.updateOne(filter, update);
  return result.matchedCount === 1;
}

/**
 * Before a device write: raises the revision of the account filter names
 * ({ _id } or { username }) and marks it pending. Resolves whether an
 * account matched; rejects when the database fails.
 */
const beginAsync = (filter) => raise(filter, true);

/** After a device write: raises it again and clears the mark. As beginAsync. */
const endAsync = (filter) => raise(filter, false);

/** As endAsync, but never rejects: a failure is logged (resolves false). */
async function bumpAsync(filter) {
  try {
    return await endAsync(filter);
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

module.exports = { beginAsync, endAsync, bumpAsync, readAsync, revisionOf };
