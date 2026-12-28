'use strict';
///////////////////////////////////////////////////////////////////////////
// Deleting an account, for a person deleting their own account in My
// Account (routes/default.js, DELETE /account/:user_id) and for the
// unused-account job (services/inactive-accounts.js), so both reach the
// same end state:
//   1. the account is marked as being deleted (deleting.at, .reason): the
//      point of no return. The job marks it only while the state it
//      checked is unchanged (markAsync's guard);
//   2. what belongs to it is removed: the Login with Amazon grant and
//      tokens (the Alexa event gateway), this site's OAuth grant codes,
//      access and refresh tokens (the Alexa and Google Home links), its
//      devices with their state, its MQTT topics document, the records of
//      its Node-RED installs (services/clients.js), and any verification
//      or password reset codes;
//   3. the account record itself, last (with its MQTT password and
//      lastSeen dates);
//   4. step 2 once more, for anything created while it ran (by the ids
//      read before the mark).
// A deletion stopped part way leaves the account marked; the unused-account
// job finishes it (finishAsync). MQTT ACLs are shared patterns (%u), not
// per account, so there is nothing of the account's in them.
///////////////////////////////////////////////////////////////////////////
const Account = require('../models/account');
const oauthModels = require('../models/oauth');
const Devices = require('../models/devices');
const Topics = require('../models/topics');
const Client = require('../models/client');
const clients = require('./clients');
const VerifyEmail = require('../models/verifyEmail');
const LostPassword = require('../models/lostPassword');
const alexaGateway = require('./alexa-gateway');

/**
 * Marks account as being deleted, only while it is not already marked and
 * matches guard (a further filter: the state the caller checked). Resolves
 * true when marked.
 */
async function markAsync(account, { reason, at = new Date(), guard = {} }) {
  const result = await Account.updateOne(
    Object.assign({}, guard, { _id: account._id, 'deleting.at': null }),
    { $set: { deleting: { at, reason } } }
  );
  return result.matchedCount === 1;
}

/** Removes what belongs to account (step 2). Repeating it is harmless. */
async function removeRecordsAsync(account) {
  const userId = account._id;
  await alexaGateway.unlinkAsync(userId);
  await oauthModels.GrantCode.deleteMany({ user: userId });
  await oauthModels.AccessToken.deleteMany({ user: userId });
  await oauthModels.RefreshToken.deleteMany({ user: userId });
  if (typeof account.username === 'string' && account.username !== '') {
    await Devices.deleteMany({ username: account.username });
    // Presence changes not written yet. A write that found the account
    // before it went can still land: that record is marked offline after
    // the web app next reconnects to the broker, and expires 90 days later
    clients.forget(account.username);
  }
  await Client.deleteMany({ accountId: userId });
  // Unverified accounts have no topics document (an unset _id filter
  // would match any account's)
  if (account.topics !== undefined && account.topics !== null)
    await Topics.deleteOne({ _id: account.topics });
  await VerifyEmail.deleteMany({ user: userId });
  await LostPassword.deleteMany({ user: userId });
}

/**
 * Removes what belongs to a marked account, then the account record if it
 * still carries the mark at (deleting.at), then what belongs to it once
 * more. Resolves true only when this call removed the account record.
 * Repeating it is harmless.
 */
async function finishAsync(account, at) {
  await removeRecordsAsync(account);
  const result = await Account.deleteOne({
    _id: account._id,
    'deleting.at': at,
  });
  await removeRecordsAsync(account);
  return result.deletedCount === 1;
}

/**
 * Deletes account (an account document) now, as My Account does: marks
 * it (or takes the mark of a deletion stopped part way) and finishes.
 */
async function deleteAccountAsync(account, { reason = 'self' } = {}) {
  let at = new Date();
  if (!(await markAsync(account, { reason, at }))) {
    const marked = await Account.findById(account._id)
      .select('deleting')
      .lean();
    if (!marked || !marked.deleting || !marked.deleting.at) return false;
    at = marked.deleting.at;
  }
  await finishAsync(account, at);
  return true;
}

module.exports = { deleteAccountAsync, markAsync, finishAsync };
