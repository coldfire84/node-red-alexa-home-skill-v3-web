'use strict';
const config = require('../config/settings');
///////////////////////////////////////////////////////////////////////////
// Changing an account's email address (POST /account/:user_id). The new
// address is not verified until its owner opens the link sent to it, with
// the same verification links as sign-up (models/verifyEmail.js, 12
// hours). Each link holds the account, the address and the account's
// emailRevision when it was made. emailRevision is raised only when a
// new address is verified (promotion) and by a reset that cancels a
// change. A link verifies the account only while the account still has
// that address and revision, and is used up once it has (routes/
// default.js POST /verify).
// Verifying a changed address promotes the address only (promoteAsync):
// the account's MQTT password and topics, set up at its first
// verification, are never touched by it.
//
// The account keeps signing in while the new address is unverified.
// account.emailChange records that the account was verified before the
// change: previous is the last verified address and at is when the latest
// change was made. Both are removed once the new address is verified.
// Password reset uses that address meanwhile, and a reset cancels the
// change (resetWithLinkAsync). It is told about each change, before the
// change is saved, with the new address masked.
//
// Password reset links (models/lostPassword.js) hold the account's
// emailRevision too, and a reset writes the new password only while the
// account still has the link's revision. Starting or replacing a change
// leaves the links to the last verified address working: they are
// cancelled only when a new address is verified (links of a lower
// revision) and by a reset (every one of them). A link made before
// links held a revision works only while no change is pending and the
// account's revision is still the first one. A
// change is saved only while the account's passwordRevision (raised by
// every password change and reset) is the one read before the current
// password was checked.
///////////////////////////////////////////////////////////////////////////
const linkTokens = require('./link-tokens');
const VerifyEmail = require('../models/verifyEmail');
const LostPassword = require('../models/lostPassword');
const Account = require('../models/account');
const logger = require('../loaders/logger');
const i18n = require('./i18n');
const templates = require('./email-templates');
const { addressesOf } = require('./address-index');

// Where the owner of the old address can ask for help: SUPPORT_EMAIL, read
// when an email is made (docs/operations/email-address-changes.md)
const DEFAULT_SUPPORT_EMAIL = 'support@cb-net.co.uk';
const supportEmail = () => config.get().SUPPORT_EMAIL || DEFAULT_SUPPORT_EMAIL;
// How long a verification link works: the lifetime of its document
const LINK_LIFETIME_MS =
  VerifyEmail.schema.path('createdAt').options.expires * 1000;

// How long a password reset link works: the lifetime of its document
const RESET_LIFETIME_MS =
  LostPassword.schema.path('createdDate').options.expires * 1000;

/** True when a reset link is past its lifetime, or has no creation time. */
function isResetExpired(link, now = Date.now()) {
  return (
    !link.createdDate ||
    new Date(link.createdDate).getTime() + RESET_LIFETIME_MS <= now
  );
}

/**
 * True when a and b are the same address. Only the same text counts: a
 * mail server may treat a local part in other case as another mailbox.
 */
function sameAddress(a, b) {
  return typeof a === 'string' && a === b;
}

/** An address with its local part hidden: "***@example.com". */
function maskAddress(address) {
  const text = String(address || '');
  const at = text.lastIndexOf('@');
  if (at < 1) return '***';
  return '***' + text.slice(at);
}

/**
 * True when the account may sign in with its email address unverified:
 * it was verified before the address was changed.
 */
function verifiedBeforeChange(account) {
  return Boolean(
    account && account.emailChange && account.emailChange.previous
  );
}

/** The last verified address of account, or null. */
function lastVerifiedAddress(account) {
  if (verifiedBeforeChange(account)) return account.emailChange.previous;
  return account.isVerified ? account.email : null;
}

/** The account's emailRevision (0 before its first change). */
const revisionOf = (doc) =>
  doc && Number.isInteger(doc.emailRevision) ? doc.emailRevision : 0;
/** The account's passwordRevision (0 before its first password change). */
const passwordRevisionOf = (doc) =>
  doc && Number.isInteger(doc.passwordRevision) ? doc.passwordRevision : 0;
// A filter for a revision: 0 also matches documents without the field
const revisionFilter = (revision) =>
  revision === 0 ? { $in: [null, 0] } : revision;

// The MQTT password the broker checks, made from the account's password
const mqttPasswordOf = (salt, hash) => 'PBKDF2$sha256$901$' + salt + '$' + hash;
// Update pipeline expressions: a change is pending; a counter plus one
const PENDING = { $eq: [{ $type: '$emailChange.previous' }, 'string'] };
const plusOne = (field) => ({ $add: [{ $ifNull: [field, 0] }, 1] });

/**
 * The email to the last verified address about a change to newAddress at
 * the time at. Resolves true when sent. Never rejects.
 */
async function sendNotice(account, to, newAddress, at, { locale } = {}) {
  try {
    const words = i18n.translator(account.language || locale);
    const brand = config.get().BRAND;
    const subject = words.t('email.changed.subject', { brand });
    const body = templates.render(
      'emailChanged',
      {
        brand,
        subject,
        username: account.username,
        date: words.formatDateTime(at),
        masked: maskAddress(newAddress),
        contact: supportEmail(),
        fqdn: config.get().WEB_HOSTNAME,
      },
      words
    );
    // Saved only once the mail server has taken it, within
    // CHANGE_NOTICE_WAIT_MS (services/mail)
    const outcome = await require('./mail').sendAndWait(
      'change-notice',
      { to, account: account._id, body: { subject, text: body.text, html: body.html } },
      { waitMs: require('../config/mail-defaults').CHANGE_NOTICE_WAIT_MS }
    );
    return outcome === 'sent';
  } catch (e) {
    logger.log('error', '[Update User] Address change notice not sent', {
      error: e.name,
    });
    return false;
  }
}

/**
 * Saves a change of address, with set (other fields to write), only while
 * the account is as it was read: the same address, emailRevision,
 * verification and last verified address, and the same passwordRevision
 * (the password the change was allowed with). Resolves the updated
 * account, or null when it changed meanwhile. emailRevision is not
 * raised, and reset links sent to the last verified address keep working
 * (a reset cancels the change). The account's verification links made
 * before the save are removed, and so are its reset links when it has no
 * verified address (they went to an address it no longer holds).
 */
async function saveChange(account, newAddress, at, set = {}) {
  const previous = lastVerifiedAddress(account);
  const startedAt = new Date();
  const update = {
    $set: Object.assign({}, set, { email: newAddress, isVerified: false }),
  };
  if (previous) update.$set.emailChange = { previous, at };
  // Held by this account from now on: the unique index on addresses
  // refuses the write if another account holds either. An address it
  // shares from before the email index cutoff stays left out
  update.$set.addresses = addressesOf(
    newAddress,
    previous,
    account.sharedAddresses
  );
  const pending = verifiedBeforeChange(account);
  const saved = await Account.findOneAndUpdate(
    {
      _id: account._id,
      email: account.email,
      emailRevision: revisionFilter(revisionOf(account)),
      isVerified: account.isVerified === true ? true : { $ne: true },
      'emailChange.previous': pending
        ? account.emailChange.previous
        : { $exists: false },
      passwordRevision: revisionFilter(passwordRevisionOf(account)),
    },
    update,
    { returnDocument: 'after' }
  );
  if (!saved) return saved;
  // Verification links made before this change are for an address the
  // account no longer has pending; a link made after it is kept
  await VerifyEmail.deleteMany({
    user: account._id,
    createdAt: { $lte: startedAt },
  });
  if (!previous)
    await LostPassword.deleteMany({
      user: account._id,
      createdDate: { $lte: startedAt },
    });
  return saved;
}

/**
 * A verification link for account's current address and revision:
 * resolves { link, token }, the stored link (holding the code's hash) and
 * the code for the email (services/link-tokens.js). Links of the account's
 * older revisions are removed; a newer revision's links are left alone (a
 * delayed send for an older change must not remove them).
 */
async function newToken(account) {
  const revision = revisionOf(account);
  const older = [{ revision: { $lt: revision } }];
  if (revision > 0) older.push({ revision: { $exists: false } });
  await VerifyEmail.deleteMany({ user: account._id, $or: older });
  const { token, hash } = linkTokens.create();
  const link = await VerifyEmail.create({
    user: account._id,
    email: account.email,
    revision,
    token: hash,
  });
  return { link, token };
}

/**
 * After a change has been saved: a verification link to the new address,
 * queued (services/mail). Resolves true when queued. Never rejects.
 */
async function sendVerification(account, { locale } = {}) {
  try {
    const revision = revisionOf(account);
    await require('./mail').send('verify-change', {
      to: account.email,
      account: account._id,
      params: { revision },
      locale: account.language || locale,
      key: String(account._id) + ':' + revision,
    });
    return true;
  } catch (e) {
    logger.log('error', '[Update User] Verification email not queued', {
      error: e.name,
    });
    return false;
  }
}

/**
 * The verify-change kind's email (services/mail/kinds.js): a new link,
 * only while the account still has the address and revision the change
 * was saved with. A newer change sends its own link.
 */
async function prepareVerificationAsync(message) {
  const NOT_NEEDED = require('./mail/kinds').NOT_NEEDED;
  const account = await Account.findById(message.account)
    .select('email emailRevision username language')
    .lean();
  if (
    !account ||
    account.email !== message.to ||
    revisionOf(account) !== message.params.revision
  )
    return NOT_NEEDED;
  const words = i18n.translator(account.language || message.locale);
  const { token } = await newToken(account);
  const body = templates.render(
    'verifyEmail',
    {
      token,
      username: account.username,
      fqdn: config.get().WEB_HOSTNAME,
      brand: config.get().BRAND,
      change: true,
    },
    words
  );
  return Object.assign(
    {
      to: account.email,
      subject: words.t('email.verify.changeSubject', { brand: config.get().BRAND }),
    },
    body
  );
}

/**
 * Verifies the changed address of an account verified before the change:
 * its own update, matched by filter (redeemFilter) while the change is
 * still pending. Only the address is promoted: the account's MQTT
 * password, its topics and every other credential are left as they are.
 * emailRevision is raised, so a request that read the account before
 * cannot save a change from that state, and the account's password reset
 * links made before it (sent to the address it had before, of a lower
 * revision) are removed; a link made after it is kept. Resolves true when
 * this call verified it.
 */
async function promoteAsync(filter) {
  // The account holds its verified address only from now on
  const result = await Account.updateOne(
    Object.assign({}, filter, { 'emailChange.previous': { $exists: true } }),
    [
      {
        $set: {
          isVerified: true,
          emailRevision: plusOne('$emailRevision'),
          addresses: [{ $toLower: '$email' }],
        },
      },
      // The account no longer holds an address it shared
      { $unset: ['emailChange', 'sharedAddresses'] },
    ],
    { updatePipeline: true }
  );
  if (result.matchedCount !== 1) return false;
  const now = await Account.findById(filter._id).select('emailRevision').lean();
  await LostPassword.deleteMany(olderLinks(filter._id, revisionOf(now)));
  return true;
}

/** The account's reset links of a revision below revision (or none). */
function olderLinks(accountId, revision) {
  return {
    user: accountId,
    $or: [
      { revision: { $lt: revision } },
      { revision: { $exists: false } },
      { revision: null },
    ],
  };
}

/**
 * Writes a new password (the salt and hash passport-local-mongoose made
 * for it) and the MQTT password made from them, raising passwordRevision,
 * in one update matched by filter. With reset, a password reset by link:
 * a pending change of address is cancelled in the same update (the link
 * went to the last verified address), which gets the account the last
 * verified address back, verified, without emailChange and with
 * emailRevision raised, so no link made for the change can verify
 * anything. Resolves the account as it was before the write, or null when
 * filter matched nothing.
 */
async function writePasswordAsync(filter, { salt, hash }, { reset, appendAudit } = {}) {
  // An admin account keeps an empty broker password (services/
  // admin-role.js), decided in the same update
  const mqttPass = {
    $cond: [
      { $eq: ['$admin', true] },
      '',
      { $literal: mqttPasswordOf(salt, hash) },
    ],
  };
  const set = {
    salt,
    hash,
    password: mqttPass,
    mqttPass,
    passwordRevision: plusOne('$passwordRevision'),
  };
  // An admin password reset: its audit entry, in the same update
  if (appendAudit)
    // Not capped: an entry could otherwise lose its evidence before the
    // sweep reads it (one short id per admin reset)
    set.passwordResetAudits = {
      $concatArrays: [{ $ifNull: ['$passwordResetAudits', []] }, [{ $literal: appendAudit }]],
    };
  if (reset) {
    set.email = { $cond: [PENDING, '$emailChange.previous', '$email'] };
    set.isVerified = { $cond: [PENDING, true, '$isVerified'] };
    set.emailRevision = {
      $cond: [PENDING, plusOne('$emailRevision'), '$emailRevision'],
    };
    // Back to the last verified address, left out when the account
    // shares it from before the email index cutoff (address-index.js)
    set.addresses = {
      $cond: [
        PENDING,
        {
          $setDifference: [
            [{ $toLower: { $trim: { input: '$emailChange.previous' } } }],
            { $ifNull: ['$sharedAddresses', []] },
          ],
        },
        '$addresses',
      ],
    };
  }
  const stages = [{ $set: set }];
  if (reset) stages.push({ $unset: 'emailChange' });
  return Account.findOneAndUpdate(filter, stages, {
    updatePipeline: true,
    returnDocument: 'before',
    projection: { emailChange: 1, emailRevision: 1 },
  }).lean();
}

/**
 * The account state a reset link works for: the emailRevision it was made
 * with. A link made before links held a revision (before 0.58) works only
 * while the account has no change pending and its revision is still the
 * first one (0, or none).
 */
function linkFilter(link) {
  // From 0.62 a link also holds the passwordRevision it was made with, and
  // works only while the account still has it; a link without one (made
  // before 0.62, at most 24 hours old at the release) is refused
  if (!Number.isInteger(link.passwordRevision)) return null;
  const password = { passwordRevision: revisionFilter(link.passwordRevision) };
  if (Number.isInteger(link.revision))
    return Object.assign({ emailRevision: revisionFilter(link.revision) }, password);
  return Object.assign(
    {
      emailRevision: revisionFilter(0),
      'emailChange.previous': { $exists: false },
    },
    password
  );
}

/**
 * A password reset with link (models/lostPassword.js) to password. The
 * write applies only while the account still has the emailRevision the
 * link was made with: a link made before the address changed (or before
 * a changed address was verified) resets nothing. A pending change is
 * cancelled with it (writePasswordAsync), and the account's verification
 * links are then removed, and every reset link of the account (this one
 * is already used up). Resolves 'reset', or 'stale' when the link no
 * longer matches the account.
 */
async function resetWithLinkAsync(link, password) {
  const accountId = link.user && link.user._id ? link.user._id : link.user;
  const filter = linkFilter(link);
  if (!filter) return 'stale';
  const account = await Account.findById(accountId);
  if (!account) return 'stale';
  await account.setPassword(password);
  const before = await writePasswordAsync(
    Object.assign({ _id: accountId }, filter),
    { salt: account.get('salt'), hash: account.get('hash') },
    { reset: true }
  );
  if (!before) return 'stale';
  if (before.emailChange && typeof before.emailChange.previous === 'string')
    await VerifyEmail.deleteMany({ user: accountId });
  // Every reset link of the account, whenever it was made: a link made
  // while this reset was being written would otherwise still work
  await LostPassword.deleteMany({ user: accountId });
  return 'reset';
}

/**
 * A password change by a signed-in user (who gave the current password).
 * Resolves true when written.
 */
async function changePasswordAsync(accountId, password) {
  const account = await Account.findById(accountId);
  if (!account) return false;
  await account.setPassword(password);
  const before = await writePasswordAsync(
    { _id: accountId },
    { salt: account.get('salt'), hash: account.get('hash') }
  );
  return Boolean(before);
}

/**
 * The filter an admin password reset writes with: everything that was
 * checked, as it was read. A change in between (another reset, the role
 * taken away, the address changed, a deletion started) matches nothing.
 */
function adminResetFilter(account) {
  const filter = {
    _id: account._id,
    email: account.email,
    admin: true,
    superuser: { $ne: true },
    type: { $ne: 'service' },
    active: { $ne: false },
    isVerified: true,
    'deleting.at': { $exists: false },
    'emailChange.previous': { $exists: false },
    passwordRevision: revisionFilter(passwordRevisionOf(account)),
  };
  const service = config.get().MQTT_USER;
  if (service) filter.username = { $ne: service };
  return filter;
}

/** Whether account may have its admin password reset (as it was read). */
function adminResettable(account) {
  return (
    Boolean(account) &&
    require('./admin-role').hasAdminFlag(account) &&
    account.active !== false &&
    account.isVerified === true &&
    !(account.deleting && account.deleting.at) &&
    !(account.emailChange && typeof account.emailChange.previous === 'string') &&
    typeof account.email === 'string' &&
    account.email !== ''
  );
}

/**
 * Resets an admin account's password, from a reset link or from the
 * server script (how: 'reset-link' or 'reset-script'). link: the claimed
 * reset link, for the link path; its revisions are required too.
 *
 * 1. An audit entry (started, alert pending) is written first: it is the
 *    durable record of the alert to send.
 * 2. One guarded write sets the password, raises passwordRevision and
 *    adds the entry's id to passwordResetAudits.
 * 3. The account's reset links and website sessions are removed; a failed
 *    step is recorded and shown on the Admin pages, and does not undo the
 *    reset (old links are dead by revision, admin sessions by the
 *    revision check).
 * 4. The alert to every admin address (services/admin-alerts.js): now, or
 *    with alertLater by the caller once it has answered.
 *
 * Resolves { outcome: 'reset' | 'stale' | 'refused', auditId, cleanup,
 * alert } where alert is { sent, total } when it was sent here.
 */
async function resetAdminPasswordAsync(accountId, password, { how, link = null, alertLater = false } = {}) {
  const AdminAudit = require('../models/admin-audit');
  const account = await Account.findById(accountId);
  if (!adminResettable(account)) return { outcome: 'refused' };
  let filter = adminResetFilter(account);
  if (link) {
    // The link's revisions too, so a link made before a later reset or
    // change writes nothing
    const fromLink = linkFilter(link);
    if (!fromLink) return { outcome: 'stale' };
    filter = { $and: [fromLink, filter] };
  }
  const alerts = require('./admin-alerts');
  // Every admin address, fixed now: the alert goes to these
  const recipients = await alerts.recipientsAsync();
  const audit = await AdminAudit.create({
    subject: 'admin-password',
    at: new Date(),
    by: how === 'reset-script' ? 'server script' : 'reset link',
    action: how,
    accountId: String(account._id),
    revisionBefore: passwordRevisionOf(account),
    outcome: 'started',
    alert: 'pending',
    alerts: recipients,
  });
  const auditId = String(audit._id);
  await account.setPassword(password);
  const before = await writePasswordAsync(
    filter,
    { salt: account.get('salt'), hash: account.get('hash') },
    { appendAudit: auditId }
  );
  if (!before) {
    await AdminAudit.updateOne({ _id: audit._id }, { $set: { outcome: 'failed', alert: 'none' } }).catch(() => {});
    return { outcome: 'stale', auditId };
  }
  // The password is written: nothing after this undoes it or reports the
  // reset as failed. A step that fails is recorded, and the sweep sends
  // an alert still due (services/admin-alerts.js)
  const cleanup = { links: 'done', sessions: 'done' };
  // 'pending' when a step after the write failed: the sweep finishes it
  let recovery = 'none';
  try {
    await LostPassword.deleteMany({ user: account._id });
  } catch (e) {
    cleanup.links = 'failed';
  }
  try {
    await require('./sessions').removeForUsernameAsync(account.username);
  } catch (e) {
    cleanup.sessions = 'failed';
  }
  try {
    await AdminAudit.updateOne({ _id: audit._id }, { $set: { outcome: 'done', cleanup } });
  } catch (e) {
    recovery = 'pending';
    logger.log('warn', '[Change Password] Admin password reset audit not updated: the sweep settles it', { error: e && e.name });
  }
  if (cleanup.links === 'failed' || cleanup.sessions === 'failed') {
    try {
      await alerts.cleanupFailed(cleanup);
    } catch (e) {
      logger.log('warn', '[Change Password] Clean-up failure not shown in Admin', { error: e && e.name });
    }
  }
  if (alertLater) return { outcome: 'reset', auditId, cleanup, recovery };
  let alert;
  try {
    alert = await alerts.deliverAsync(auditId);
  } catch (e) {
    recovery = 'pending';
    alert = { sent: 0, total: recipients.length };
  }
  return { outcome: 'reset', auditId, cleanup, alert, recovery };
}

/** True when the link is past its lifetime (it may not be removed yet). */
function isExpired(token, now = Date.now()) {
  return (
    !token.createdAt ||
    new Date(token.createdAt).getTime() + LINK_LIFETIME_MS <= now
  );
}

/**
 * The filter that verifies account with token: the account as it was when
 * the link was made, still unverified. null when the link cannot verify
 * it: a link with no address (made before links held one) while a change
 * is pending.
 */
function redeemFilter(account, token) {
  const hasAddress = typeof token.email === 'string';
  if (!hasAddress && verifiedBeforeChange(account)) return null;
  const filter = {
    _id: account._id,
    isVerified: { $ne: true },
    emailRevision: revisionFilter(
      Number.isInteger(token.revision) ? token.revision : 0
    ),
  };
  if (hasAddress) filter.email = token.email;
  else filter['emailChange.previous'] = { $exists: false };
  return filter;
}

module.exports = {
  DEFAULT_SUPPORT_EMAIL,
  supportEmail,
  LINK_LIFETIME_MS,
  sameAddress,
  maskAddress,
  verifiedBeforeChange,
  lastVerifiedAddress,
  revisionOf,
  passwordRevisionOf,
  sendNotice,
  saveChange,
  newToken,
  sendVerification,
  prepareVerificationAsync,
  isExpired,
  isResetExpired,
  redeemFilter,
  promoteAsync,
  resetWithLinkAsync,
  changePasswordAsync,
  adminResettable,
  resetAdminPasswordAsync,
};

// The verify-change email is rendered here (services/mail/kinds.js)
require('./mail/kinds').provide('verify-change', (m) =>
  module.exports.prepareVerificationAsync(m)
);
