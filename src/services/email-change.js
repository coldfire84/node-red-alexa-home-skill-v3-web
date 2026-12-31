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
const crypto = require('crypto');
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

/** Sends one email; resolves true when the mailer accepted it. */
function sendAsync(mailer, to, subject, body) {
  return new Promise((resolve) => {
    try {
      mailer.send(
        to,
        require('./mail-from').fromAddress(),
        subject,
        body.text,
        body.html,
        (ok) => resolve(ok === true),
        { hideAddress: true }
      );
    } catch (e) {
      resolve(false);
    }
  });
}

/**
 * The email to the last verified address about a change to newAddress at
 * the time at. Resolves true when sent. Never rejects.
 */
async function sendNotice(account, to, newAddress, at, { mailer, locale }) {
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
    return await sendAsync(mailer, to, subject, body);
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
 * A verification link for account's current address and revision. Links
 * of the account's older revisions are removed; a newer revision's links
 * are left alone (a delayed send for an older change must not remove
 * them).
 */
async function newToken(account) {
  const revision = revisionOf(account);
  const older = [{ revision: { $lt: revision } }];
  if (revision > 0) older.push({ revision: { $exists: false } });
  await VerifyEmail.deleteMany({ user: account._id, $or: older });
  return VerifyEmail.create({
    user: account._id,
    email: account.email,
    revision,
    token: crypto.randomBytes(16).toString('hex'),
  });
}

/**
 * After a change has been saved: a verification link to the new address.
 * Resolves true when sent. Never rejects.
 */
async function sendVerification(account, { mailer, locale }) {
  try {
    const words = i18n.translator(account.language || locale);
    const token = await newToken(account);
    // Still the account's address and revision? A newer change sends its
    // own link: this one is removed and nothing is sent
    const now = await Account.findById(account._id)
      .select('email emailRevision')
      .lean();
    if (
      !now ||
      now.email !== account.email ||
      revisionOf(now) !== revisionOf(account)
    ) {
      await VerifyEmail.deleteOne({ _id: token._id });
      return false;
    }
    const body = mailer.buildVerifyEmail(
      token.token,
      account.username,
      config.get().WEB_HOSTNAME,
      words,
      { change: true }
    );
    return await sendAsync(
      mailer,
      account.email,
      words.t('email.verify.changeSubject', { brand: config.get().BRAND }),
      body
    );
  } catch (e) {
    logger.log('error', '[Update User] Verification email not sent', {
      error: e.name,
    });
    return false;
  }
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
async function writePasswordAsync(filter, { salt, hash }, { reset } = {}) {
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
  if (Number.isInteger(link.revision))
    return { emailRevision: revisionFilter(link.revision) };
  return {
    emailRevision: revisionFilter(0),
    'emailChange.previous': { $exists: false },
  };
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
  const account = await Account.findById(accountId);
  if (!account) return 'stale';
  await account.setPassword(password);
  const before = await writePasswordAsync(
    Object.assign({ _id: accountId }, linkFilter(link)),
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
  isExpired,
  redeemFilter,
  promoteAsync,
  resetWithLinkAsync,
  changePasswordAsync,
};
