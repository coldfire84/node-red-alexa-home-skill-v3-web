'use strict';
const config = require('../config/settings');
///////////////////////////////////////////////////////////////////////////
// Deleting an account: one deletion for a person deleting their own
// account in My Account (routes/default.js, DELETE /account/:user_id), the
// unused-account task (services/inactive-accounts.js) and Admin, Data
// requests (services/data-requests.js), so all three reach the same end
// state. What is removed is declared in the personal-data registry
// (services/personal-data.js):
//   1. the account is marked as being deleted (deleting.at, .reason:
//      'self', 'inactive' or 'admin'): the point of no return. The task
//      marks it only while the state it checked is unchanged (markAsync's
//      guard);
//   2. Alexa gets a DeleteReport for every device and Google an
//      agentUsers.delete, when each is active for the account
//      (platform-unlink.js; best effort, a few seconds at most). Then the
//      registry's 'before' stores, while the record is still there:
//      nothing more is published to its Node-RED, the retained
//      notification is cleared (notify.js accountDeletedAsync) and so are
//      the retained availability messages of its installs
//      (node-red-clients.js). Each is tried a few times and the deletion
//      carries on if they fail (logged as a count);
//   3. the registry's 'records' stores: the Login with Amazon grant and
//      tokens, this site's OAuth codes and tokens, devices with their
//      state, the MQTT topics document, verification and password reset
//      links, email send records and sign-in sessions;
//   4. the account record itself, last (with its MQTT password and
//      lastSeen dates), only while it carries this deletion's mark;
//   5. step 3 once more, for anything created while it ran (with the
//      account as read before the mark was checked).
// A deletion stopped part way leaves the account marked; the unused-account
// task finishes it (finishAsync), and so can Admin, Data requests. MQTT
// ACLs are shared patterns (%u), not per account.
// Before step 2 the account's id is recorded (models/deleted-account.js),
// so a backup restored later can have the deletion made again.
///////////////////////////////////////////////////////////////////////////
const Account = require('../models/account');
const DeletedAccount = require('../models/deleted-account');
const personalData = require('./personal-data');
const { CASE_INSENSITIVE } = require('./account-indexes');
// Loaded when first used: it loads the platform clients
const platformUnlink = () => require('./platform-unlink');

// The MQTT service account's username (MQTT_USER), or null
function serviceUsername() {
  const name = config.get().MQTT_USER;
  return typeof name === 'string' && name !== '' ? name : null;
}

/**
 * Why account may never be deleted, or null: 'admin' (a superuser or an
 * admin account) or 'service' (the MQTT service account: type 'service',
 * or its username in any letter case).
 * Every deletion checks it, whoever asks, so the web app never loses its
 * own broker login.
 */
function protectedReason(account) {
  if (!account) return null;
  if (account.superuser === true || account.admin === true) return 'admin';
  if (account.type === 'service' || isServiceUsername(account.username))
    return 'service';
  return null;
}

// The comparison the account indexes make (CASE_INSENSITIVE: locale en,
// strength 2, so letter case is ignored and accents are not), here and in
// MongoDB alike, so the two never disagree on a lookalike name
function isServiceUsername(username) {
  const service = serviceUsername();
  return (
    Boolean(service) &&
    typeof username === 'string' &&
    username.localeCompare(service, CASE_INSENSITIVE.locale, {
      sensitivity: 'accent',
    }) === 0
  );
}

/**
 * The same rule as a database filter. Every query that uses it runs with
 * the CASE_INSENSITIVE collation (COLLATION below).
 */
function notProtected() {
  const filter = {
    superuser: { $ne: true },
    admin: { $ne: true },
    type: { $ne: 'service' },
  };
  const service = serviceUsername();
  if (service) filter.username = { $ne: service };
  return filter;
}
const COLLATION = { collation: CASE_INSENSITIVE };

// filter, the caller's guard and the protected-account rule, all at once
const guarded = (guard, filter) => ({
  $and: [guard || {}, notProtected(), filter],
});

/**
 * Marks account as being deleted, only while it is not already marked, is
 * not protected (protectedReason) and matches guard (a further filter: the
 * state the caller checked). Resolves true when marked.
 */
async function markAsync(account, { reason, at = new Date(), guard = {} }) {
  const result = await Account.updateOne(
    guarded(guard, { _id: account._id, 'deleting.at': null }),
    { $set: { deleting: { at, reason } } },
    COLLATION
  );
  return result.matchedCount === 1;
}

const sameTime = (a, b) =>
  a instanceof Date && b instanceof Date
    ? a.getTime() === b.getTime()
    : String(a) === String(b);

/**
 * Removes what belongs to account (step 3). Repeating it is harmless.
 * again: the pass after the account record has gone (step 5).
 */
function removeRecordsAsync(account, { again = false, requested } = {}) {
  return personalData.removeStageAsync('records', account, {
    again,
    requested,
  });
}

/**
 * Removes what belongs to a marked account, then the account record if it
 * still carries the mark at (deleting.at), then what belongs to it once
 * more. Resolves true only when this call removed the account record.
 * Repeating it is harmless. The second pass is made only by the call that
 * removed the record: another call that finds it gone (two deletions of
 * the same account at once) leaves it to that one.
 */
async function finishAsync(account, at, { requested } = {}) {
  // Every field the registry reads, whatever the caller selected. A record
  // that has gone, or no longer carries this mark, was deleted by another
  // call: nothing is removed by username here, as the name may already
  // belong to a new account
  const full = await personalData.readAsync(account._id);
  if (!full || !full.deleting || !sameTime(full.deleting.at, at)) return false;
  // A protected account is never deleted, even if marked before this rule
  if (protectedReason(full)) return false;
  // A deletion asked for (the mark's reason, or the caller's) keeps no
  // address: also when the unused-account task resumes it
  requested = requested || full.deleting.reason;
  // With the Home Graph delete marked pending from the start: tellAsync
  // clears the mark once it knows the delete is done or not needed, so a
  // stop or a failed write in between leaves it to the hourly retry
  const mark = platformUnlink().startingMark();
  await DeletedAccount.updateOne(
    { _id: full._id },
    Object.assign(
      { $setOnInsert: { at, reason: full.deleting.reason || null } },
      Object.keys(mark).length ? { $set: mark } : {}
    ),
    { upsert: true }
  );
  // Alexa and Google are told the devices are gone while the devices and
  // tokens are still there; at most a few seconds, whatever the outcome
  // (platform-unlink.js)
  await platformUnlink().tellAsync(full);
  await personalData.removeStageAsync('before', full);
  await removeRecordsAsync(full, { requested });
  // Checked again in the delete itself: an account made a superuser or
  // renamed since it was read is not removed
  const result = await Account.deleteOne(
    Object.assign(notProtected(), { _id: account._id, 'deleting.at': at }),
    COLLATION
  );
  if (result.deletedCount !== 1) return false;
  await removeRecordsAsync(full, { again: true, requested });
  return true;
}

/**
 * Deletes account (an account document) now: marks it with reason (or
 * takes the mark of a deletion stopped part way) and finishes. guard: a
 * further filter the account must still match to be marked or finished
 * (Admin: the username confirmed, not a superuser). Resolves false when
 * the account had gone already, no longer matches guard, or is protected
 * (a superuser or the MQTT service account: never deleted, whoever asks).
 */
async function deleteAccountAsync(
  account,
  { reason = 'self', guard = {} } = {}
) {
  let at = new Date();
  if (!(await markAsync(account, { reason, at, guard }))) {
    const marked = await Account.findOne(guarded(guard, { _id: account._id }))
      .collation(CASE_INSENSITIVE)
      .select('deleting')
      .lean();
    if (!marked || !marked.deleting || !marked.deleting.at) return false;
    at = marked.deleting.at;
    // Taking over a deletion the unused-account task started: the mark
    // now carries this reason, so a resume after a stop is an erasure too
    // (no confirmation email, no address kept)
    if (marked.deleting.reason === 'inactive' && reason !== 'inactive') {
      await Account.updateOne(
        {
          _id: account._id,
          'deleting.at': at,
          'deleting.reason': marked.deleting.reason,
        },
        { $set: { 'deleting.reason': reason } }
      );
    }
  }
  // requested: the reason asked for now, so a deletion asked for keeps no
  // address even when it finishes one the unused-account task started
  await finishAsync(account, at, { requested: reason });
  return true;
}

// Loaded when first used: it loads the mail settings
const accountMail = () => require('./account-mail');

/**
 * deleteAccountAsync, then the email confirming it to the account's
 * verified address (My Account, Admin). The address is read before the
 * deletion and held only in memory. confirm: 'wait' (resolves once sent
 * or given up) or 'later' (sent after the answer). Resolves { deleted,
 * confirmation }: confirmation is 'sent', 'not sent', 'later' or 'skipped'
 * (no verified address, or nothing deleted). onlyTo (Admin): the address
 * the admin confirmed the request came from; the email goes only when it
 * is the verified address.
 */
async function deleteAndConfirmAsync(account, options = {}) {
  const { confirm = 'wait', onlyTo } = options;
  const before = await Account.findById(account._id)
    .select('username email isVerified emailChange language superuser admin type')
    .lean();
  let snapshot =
    before && !protectedReason(before)
      ? accountMail().deletedSnapshot(before)
      : null;
  if (
    snapshot &&
    onlyTo !== undefined &&
    String(onlyTo || '').toLowerCase() !== snapshot.to.toLowerCase()
  )
    snapshot = null;
  const deleted = await deleteAccountAsync(account, options);
  // Sent only once the account record is gone
  if (!deleted || !snapshot || (await Account.exists({ _id: account._id })))
    return { deleted, confirmation: 'skipped' };
  if (confirm === 'later') {
    accountMail().later(() => accountMail().deletedAsync(snapshot));
    return { deleted, confirmation: 'later' };
  }
  return { deleted, confirmation: await accountMail().deletedAsync(snapshot) };
}

module.exports = {
  protectedReason,
  deleteAndConfirmAsync,
  notProtected,
  CASE_INSENSITIVE,
  deleteAccountAsync,
  markAsync,
  finishAsync,
  removeRecordsAsync,
};
