'use strict';
///////////////////////////////////////////////////////////////////////////
// Admin, Data requests: find an account by username or email address,
// download its data (services/account-export.js) and delete it with the
// same deletion as My Account and the unused-account task
// (services/account-deletion.js, services/personal-data.js).
//
// The admin checks by hand that the request came from the account's email
// address. Refused here: superusers, admin accounts and the MQTT service
// account (export and deletion), an account being deleted (export: the
// page offers to finish the deletion), and deletion in preview mode,
// which shares the live database.
//
// Each export and deletion writes an AdminAudit record (subject
// data-request): when, which admin, export or delete, done or failed. It
// holds no username, address or id of the account. Nothing here logs a
// username, an address or exported data.
///////////////////////////////////////////////////////////////////////////
const Account = require('../models/account');
const AdminAudit = require('../models/admin-audit');
const { CASE_INSENSITIVE } = require('./account-indexes');
const personalData = require('./personal-data');
const accountDeletion = require('./account-deletion');
const { exportAccountAsync } = require('./account-export');
const lastSeen = require('./last-seen');
const preview = require('./preview');
const logger = require('../loaders/logger');

const SUBJECT = 'data-request';
const MAX_MATCHES = 10;
const MAX_QUERY = 254;
const RECENT = 20;
const OBJECT_ID = /^[0-9a-fA-F]{24}$/;
const SUMMARY_FIELDS =
  'username email emailChange created isVerified active superuser admin type lastSeen deleting';

/** A refusal with its HTTP status and a fixed text for the page. */
class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const TEXT = {
  query: 'Enter a username or email address.',
  id: 'No account has this ID. It may have been erased.',
  protected: 'Admin and service accounts cannot be exported or erased.',
  deleting:
    'This account is part way through a deletion. Finish the erasure instead.',
  confirm: 'The username does not match.',
  changed: 'The account has changed since you opened it. Search again.',
  preview: 'Accounts can only be erased on the live site.',
};

const iso = (d) =>
  d && !isNaN(new Date(d)) ? new Date(d).toISOString() : null;

/** Why export and deletion are refused for account, or null. */
// Admin and service accounts: the rule every deletion applies
const { protectedReason } = accountDeletion;

function cleanQuery(query) {
  if (typeof query !== 'string') throw new RequestError(400, TEXT.query);
  const q = query.trim();
  if (q === '' || q.length > MAX_QUERY || /[\x00-\x1f\x7f]/.test(q))
    throw new RequestError(400, TEXT.query);
  return q;
}

function checkId(id) {
  if (typeof id !== 'string' || !OBJECT_ID.test(id))
    throw new RequestError(404, TEXT.id);
  return id;
}

/** What the page shows about an account. */
function summary(account) {
  const deleting =
    account.deleting && account.deleting.at ? account.deleting : null;
  return {
    id: String(account._id),
    username: account.username,
    email: account.email || null,
    previousEmail:
      (account.emailChange && account.emailChange.previous) || null,
    created: iso(account.created),
    verified: account.isVerified === true,
    status: deleting
      ? 'deleting'
      : account.active === false
        ? 'disabled'
        : 'active',
    deletingSince: deleting ? iso(deleting.at) : null,
    lastUsed: iso(lastSeen.latestOf(account.lastSeen)),
    protected: protectedReason(account),
  };
}

/**
 * Accounts whose username, email address or previous address (while a
 * change is unverified) is query, in any letter case: { matches, more }.
 */
async function findAsync(query) {
  const q = cleanQuery(query);
  const accounts = await Account.find({
    $or: [{ username: q }, { email: q }, { 'emailChange.previous': q }],
  })
    .collation(CASE_INSENSITIVE)
    .select(SUMMARY_FIELDS)
    .sort({ created: 1, _id: 1 })
    .limit(MAX_MATCHES + 1)
    .lean();
  return {
    matches: accounts.slice(0, MAX_MATCHES).map(summary),
    more: accounts.length > MAX_MATCHES,
  };
}

async function readAsync(id) {
  const account = await Account.findById(checkId(id))
    .select(SUMMARY_FIELDS + ' topics')
    .lean();
  if (!account) throw new RequestError(404, TEXT.id);
  return account;
}

/**
 * One account: its summary, what each store holds for it (with counts)
 * and what is kept after a deletion.
 */
async function detailAsync(id) {
  const account = await readAsync(id);
  return {
    account: summary(account),
    holds: await personalData.countsAsync(account),
    kept: personalData.STORES.filter((s) => s.kept)
      .map((s) => ({ label: s.label, kept: s.kept }))
      .concat(
        personalData.OUTSIDE.map((o) => ({ label: o.label, kept: o.kept }))
      ),
  };
}

// The request record is written before the action ('started'): when it
// cannot be written, nothing is exported or deleted
async function startAsync(by, action, accountId, byId) {
  const record = await AdminAudit.create({
    subject: SUBJECT,
    at: new Date(),
    by,
    byId: byId ? String(byId) : undefined,
    action,
    outcome: 'started',
    accountId: String(accountId),
  });
  return record._id;
}

// Never rejects: the record then stays 'started', shown as not finished
async function endAsync(recordId, outcome) {
  try {
    await AdminAudit.updateOne({ _id: recordId }, { $set: { outcome } });
  } catch (e) {
    logger.log('warn', '[Data requests] Record not updated', {
      error: e && e.name,
    });
  }
}

// The address the admin checked the request against is still the
// account's (the page sends the one it showed)
function sameAddress(account, email) {
  return (account.email || null) === (typeof email === 'string' ? email : null);
}

// The account, read again, may still be exported: not protected, not being
// deleted, the same address
async function stillExportableAsync(account) {
  const now = await Account.findById(account._id)
    .select('username email superuser admin type deleting')
    .lean();
  return Boolean(
    now &&
    !protectedReason(now) &&
    !(now.deleting && now.deleting.at) &&
    sameAddress(now, account.email)
  );
}

const fileName = (at) =>
  'data-export-' +
  at.toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-') +
  'Z.json';

/**
 * The account's data and a file name: { data, fileName }. email: the
 * address the page showed; by: the admin.
 */
async function exportAsync({ id, email, by, byId }, now = new Date()) {
  const account = await readAsync(id);
  if (protectedReason(account)) throw new RequestError(403, TEXT.protected);
  if (account.deleting && account.deleting.at)
    throw new RequestError(409, TEXT.deleting);
  if (!sameAddress(account, email)) throw new RequestError(409, TEXT.changed);
  const record = await startAsync(by, 'export', account._id, byId);
  let data;
  try {
    data = await exportAccountAsync({ id: String(account._id) }, now);
  } catch (e) {
    await endAsync(record, 'failed');
    throw e;
  }
  // Changed while it was read: no file
  let still = false;
  try {
    still = await stillExportableAsync(account);
  } catch (e) {
    await endAsync(record, 'failed');
    throw e;
  }
  if (!still) {
    await endAsync(record, 'failed');
    throw new RequestError(409, TEXT.changed);
  }
  await endAsync(record, 'done');
  return { data, fileName: fileName(now) };
}

/**
 * Deletes the account when username is its username, exactly, and it is
 * neither a superuser nor the service account (checked again as it is
 * marked). An account being deleted is finished. Resolves { at, removed }:
 * what each store held just before.
 */
async function deleteAsync({ id, username, email, by, byId }) {
  if (preview.enabled()) throw new RequestError(409, TEXT.preview);
  const account = await readAsync(id);
  if (protectedReason(account)) throw new RequestError(403, TEXT.protected);
  if (typeof username !== 'string' || username !== account.username)
    throw new RequestError(400, TEXT.confirm);
  if (!sameAddress(account, email)) throw new RequestError(409, TEXT.changed);
  const removed = await personalData.countsAsync(account);
  const record = await startAsync(by, 'delete', account._id, byId);
  let deleted;
  let confirmation;
  try {
    ({ deleted, confirmation } = await accountDeletion.deleteAndConfirmAsync(
      account,
      {
        reason: 'admin',
        // The address the admin ticked: the request came from it
        onlyTo: email || null,
        guard: {
          username: account.username,
          email: account.email || null,
          superuser: { $ne: true },
          admin: { $ne: true },
          type: { $ne: 'service' },
        },
      }
    ));
  } catch (e) {
    await endAsync(record, 'failed');
    throw e;
  }
  if (!deleted) {
    await endAsync(record, 'failed');
    throw new RequestError(409, TEXT.changed);
  }
  await endAsync(record, 'done');
  return { at: new Date().toISOString(), removed, confirmation };
}

/** The latest data requests handled: [{ at, by, action, outcome }]. */
async function recentAsync() {
  const rows = await AdminAudit.find({ subject: SUBJECT })
    .sort({ at: -1 })
    .limit(RECENT)
    .lean();
  return rows.map((r) => ({
    at: iso(r.at),
    by: r.by,
    action: r.action,
    outcome: r.outcome,
    accountId: r.accountId || null,
  }));
}

/**
 * For erasure records written before they held the account id: the id of
 * the account deleted by an admin within 2 seconds of the record, when
 * exactly one was. apply false: counts only. Resolves { checked, matched,
 * ambiguous, unmatched, updated }.
 */
async function backfillAccountIdsAsync({ apply = false } = {}) {
  const DeletedAccount = require('../models/deleted-account');
  const WINDOW_MS = 2000;
  const counts = {
    checked: 0,
    matched: 0,
    ambiguous: 0,
    unmatched: 0,
    updated: 0,
  };
  const records = await AdminAudit.find({
    subject: SUBJECT,
    action: 'delete',
    accountId: { $exists: false },
  }).lean();
  for (const record of records) {
    counts.checked += 1;
    const at = new Date(record.at).getTime();
    const found = await DeletedAccount.find({
      reason: 'admin',
      at: { $gte: new Date(at - WINDOW_MS), $lte: new Date(at + WINDOW_MS) },
    })
      .select('_id')
      .limit(2)
      .lean();
    if (found.length === 0) {
      counts.unmatched += 1;
      continue;
    }
    if (found.length > 1) {
      counts.ambiguous += 1;
      continue;
    }
    counts.matched += 1;
    if (!apply) continue;
    const res = await AdminAudit.updateOne(
      { _id: record._id, accountId: { $exists: false } },
      { $set: { accountId: String(found[0]._id) } }
    );
    counts.updated += res.modifiedCount;
  }
  return counts;
}

module.exports = {
  RequestError,
  TEXT,
  SUBJECT,
  protectedReason,
  findAsync,
  detailAsync,
  exportAsync,
  deleteAsync,
  recentAsync,
  backfillAccountIdsAsync,
};
