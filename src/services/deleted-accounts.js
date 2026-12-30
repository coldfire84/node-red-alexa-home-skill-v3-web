'use strict';
///////////////////////////////////////////////////////////////////////////
// Deleting again, after a database backup is restored, the accounts that
// were deleted after that backup was made (models/deleted-account.js,
// scripts/reapply-deletions.js). Ids only: nothing here reads or logs a
// username or address.
///////////////////////////////////////////////////////////////////////////
const Account = require('../models/account');
const DeletedAccount = require('../models/deleted-account');
const accountDeletion = require('./account-deletion');

const OBJECT_ID = /^[0-9a-fA-F]{24}$/;
const REASONS = ['self', 'inactive', 'admin'];

/** Every recorded deletion: [{ id, at, reason }], oldest first. */
async function listAsync() {
  const rows = await DeletedAccount.find({}).sort({ at: 1, _id: 1 }).lean();
  return rows.map((r) => ({
    id: String(r._id),
    at: r.at ? new Date(r.at).toISOString() : null,
    reason: r.reason || null,
  }));
}

/**
 * For each entry of list ({ id, reason }), the account with that id, if
 * the database has it, is deleted again (apply) or counted (apply false).
 * Resolves { listed, invalid, present, deleted, failed }.
 */
async function reapplyAsync(list, { apply = false } = {}) {
  const counts = { listed: 0, invalid: 0, present: 0, deleted: 0, failed: 0 };
  for (const entry of Array.isArray(list) ? list : []) {
    counts.listed += 1;
    const id = entry && entry.id;
    if (typeof id !== 'string' || !OBJECT_ID.test(id)) {
      counts.invalid += 1;
      continue;
    }
    const account = await Account.findById(id).select('_id username').lean();
    if (!account) continue;
    counts.present += 1;
    if (!apply) continue;
    try {
      const reason = REASONS.includes(entry.reason) ? entry.reason : 'admin';
      if (await accountDeletion.deleteAccountAsync(account, { reason }))
        counts.deleted += 1;
    } catch (e) {
      counts.failed += 1;
    }
  }
  return counts;
}

module.exports = { listAsync, reapplyAsync };
