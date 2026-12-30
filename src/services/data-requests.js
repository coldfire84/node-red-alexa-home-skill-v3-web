'use strict';
///////////////////////////////////////////////////////////////////////////
// Admin, Data requests: find an account by username or email address,
// download its data (services/account-export.js) and delete it with the
// same deletion as My Account and the unused-account task
// (services/account-deletion.js, services/personal-data.js).
//
// The admin checks by hand that the request came from the account's email
// address. Refused here: superusers and the MQTT service account (export
// and deletion), an account being deleted (export: the page offers to
// finish the deletion), and deletion in preview mode, which shares the
// live database.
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
  'username email emailChange created isVerified active superuser lastSeen deleting';

/** A refusal with its HTTP status and a fixed text for the page. */
class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const TEXT = {
  query: 'Enter a username or email address.',
  id: 'There is no account with this ID. It may have been deleted.',
  protected: 'Admin and service accounts cannot be exported or deleted here.',
  deleting: 'This account is being deleted. Finish the deletion instead.',
  confirm: 'The username you typed does not match this account.',
  changed: 'This account was deleted or changed. Find it again.',
  preview: 'Accounts can be deleted only on the live site.',
};

const iso = (d) =>
  d && !isNaN(new Date(d)) ? new Date(d).toISOString() : null;

/** Why export and deletion are refused for account, or null. */
function protectedReason(account) {
  if (account.superuser === true) return 'admin';
  const service = process.env.MQTT_USER;
  if (
    typeof service === 'string' &&
    service !== '' &&
    String(account.username).toLowerCase() === service.toLowerCase()
  )
    return 'service';
  return null;
}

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

async function auditAsync(by, action, outcome) {
  try {
    await AdminAudit.create({
      subject: SUBJECT,
      at: new Date(),
      by,
      action,
      outcome,
    });
  } catch (e) {
    logger.log('warn', '[Data requests] Record not written', {
      error: e && e.name,
    });
  }
}

const fileName = (at) =>
  'data-export-' +
  at.toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-') +
  'Z.json';

/** The account's data and a file name: { data, fileName }. by: the admin. */
async function exportAsync({ id, by }, now = new Date()) {
  const account = await readAsync(id);
  if (protectedReason(account)) throw new RequestError(403, TEXT.protected);
  if (account.deleting && account.deleting.at)
    throw new RequestError(409, TEXT.deleting);
  try {
    const data = await exportAccountAsync({ id: String(account._id) }, now);
    await auditAsync(by, 'export', 'done');
    return { data, fileName: fileName(now) };
  } catch (e) {
    await auditAsync(by, 'export', 'failed');
    throw e;
  }
}

/**
 * Deletes the account when username is its username, exactly, and it is
 * neither a superuser nor the service account (checked again as it is
 * marked). An account being deleted is finished. Resolves { at, removed }:
 * what each store held just before.
 */
async function deleteAsync({ id, username, by }) {
  if (preview.enabled()) throw new RequestError(409, TEXT.preview);
  const account = await readAsync(id);
  if (protectedReason(account)) throw new RequestError(403, TEXT.protected);
  if (typeof username !== 'string' || username !== account.username)
    throw new RequestError(400, TEXT.confirm);
  const removed = await personalData.countsAsync(account);
  let deleted;
  try {
    deleted = await accountDeletion.deleteAccountAsync(account, {
      reason: 'admin',
      guard: { username: account.username, superuser: { $ne: true } },
    });
  } catch (e) {
    await auditAsync(by, 'delete', 'failed');
    throw e;
  }
  if (!deleted) throw new RequestError(409, TEXT.changed);
  await auditAsync(by, 'delete', 'done');
  return { at: new Date().toISOString(), removed };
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
  }));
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
};
