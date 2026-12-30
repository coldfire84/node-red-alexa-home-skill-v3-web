'use strict';
///////////////////////////////////////////////////////////////////////////
// Deleting an account, for a person deleting their own account in My
// Account (routes/default.js, DELETE /account/:user_id) and for the
// unused-account job (services/inactive-accounts.js), so both reach the
// same end state:
//   1. the account is marked as being deleted (deleting.at, .reason): the
//      point of no return. The job marks it only while the state it
//      checked is unchanged (markAsync's guard). Nothing more is published
//      to its Node-RED: a pending notification is dropped and the retained
//      one cleared (notify.js accountDeletedAsync), with a few tries the
//      deletion waits for; if all fail it carries on (logged as a count);
//   2. what belongs to it is removed: the Login with Amazon grant and
//      tokens (the Alexa event gateway), this site's OAuth grant codes,
//      access and refresh tokens (the Alexa and Google Home links), its
//      devices with their state, its MQTT topics document, and any
//      verification or password reset codes;
//   3. the account record itself, last (with its MQTT password and
//      lastSeen dates);
//   4. step 2 once more, for anything created while it ran (by the ids
//      read before the mark).
// A deletion stopped part way leaves the account marked; the unused-account
// job finishes it (finishAsync). MQTT ACLs are shared patterns (%u), not
// per account, so there is nothing of the account's in them; its retained
// notification is cleared in step 1.
///////////////////////////////////////////////////////////////////////////
const Account = require('../models/account');
const oauthModels = require('../models/oauth');
const Devices = require('../models/devices');
const Topics = require('../models/topics');
const VerifyEmail = require('../models/verifyEmail');
const LostPassword = require('../models/lostPassword');
const alexaGateway = require('./alexa-gateway');
const devicesRevision = require('./devices-revision');
const notify = require('./notify');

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

/**
 * Removes what belongs to account (step 2). Repeating it is harmless.
 * again: the pass after the account record has gone (step 4), which has
 * no revision to raise.
 */
async function removeRecordsAsync(account, { again = false } = {}) {
  const userId = account._id;
  await alexaGateway.unlinkAsync(userId);
  await oauthModels.GrantCode.deleteMany({ user: userId });
  await oauthModels.AccessToken.deleteMany({ user: userId });
  await oauthModels.RefreshToken.deleteMany({ user: userId });
  if (typeof account.username === 'string' && account.username !== '') {
    await Devices.deleteMany({ username: account.username });
    // After every device write (services/devices-revision.js); nothing
    // once the account record is gone
    if (!again) await devicesRevision.bumpAsync({ _id: userId });
  }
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
 * Repeating it is harmless. The second pass is made only by the call that
 * removed the record: another call that finds it gone (two deletions of
 * the same account at once) leaves it to that one.
 */
async function finishAsync(account, at) {
  // First, while the record is still there: drop the account's pending
  // Node-RED notification and clear the retained one (notify.js)
  await notify.accountDeletedAsync(account);
  await removeRecordsAsync(account);
  const result = await Account.deleteOne({
    _id: account._id,
    'deleting.at': at,
  });
  if (result.deletedCount !== 1) return false;
  await removeRecordsAsync(account, { again: true });
  return true;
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

module.exports = {
  deleteAccountAsync,
  markAsync,
  finishAsync,
  removeRecordsAsync,
};
