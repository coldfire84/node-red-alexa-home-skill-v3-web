'use strict';
const config = require('../config/settings');
///////////////////////////////////////////////////////////////////////////
// Who may use the Admin pages, and which accounts are for running the
// service rather than for a smart home.
//
// - An admin account is a person's own account with accounts.admin true,
//   set only by scripts/grant-admin.js. It signs in to the website, has
//   no broker password, and has no devices, links or Node-RED.
// - The service account (accounts.type 'service', the MQTT_USER account)
//   is the web app's own broker login. The broker reads its superuser
//   flag; the website does not.
// - isAdmin(user): an admin account (admin true, not a superuser, not the
//   service account). While the cutover is open (no admin account has
//   signed in since the grant, and grant-admin.js --finish-cutover has not
//   been run), the service account counts as an admin too, so the Admin
//   pages stay reachable between the deploy and the grant. The end of the
//   cutover is stored in the settings collection and never undone: once
//   it has ended, the service account cannot sign in to the website, and
//   its sessions end on their next request.
// - isOperator(user): an admin account or the service account. Neither
//   may have devices, link to Alexa or Google, or use the device APIs.
//
// Accounts with the superuser flag other than the service account are
// neither: they are treated as ordinary accounts by the website.
///////////////////////////////////////////////////////////////////////////
const logger = require('../loaders/logger');
const { userRef } = require('./platform-http');

const CUTOVER_ID = 'admin-cutover';
// As last read: null (not read yet), false (open) or true (ended). Every
// request and sign-in of the service account reads it again first; once
// true it stays true, as the stored end is never undone
let cutoverEnded = null;

function serviceUsername() {
  const name = config.get().MQTT_USER;
  return typeof name === 'string' && name !== '' ? name : null;
}

/** The service account: type 'service', or the MQTT_USER username. */
function isServiceAccount(user) {
  if (!user) return false;
  if (user.type === 'service') return true;
  const service = serviceUsername();
  return Boolean(service) && user.username === service;
}

/** An admin account by its flag: admin true, not a superuser, not the service account. */
function hasAdminFlag(user) {
  return (
    Boolean(user) &&
    user.admin === true &&
    user.superuser !== true &&
    !isServiceAccount(user)
  );
}

/** An admin account or the service account (admin true counts, whatever else it holds). */
function isOperator(user) {
  return Boolean(user) && (user.admin === true || isServiceAccount(user));
}

/**
 * Whether user may use the Admin pages. The service account only while
 * the cutover is known to be open: as last read, which the session and
 * sign-in checks below do on every request of the service account.
 */
function isAdmin(user) {
  if (hasAdminFlag(user)) return true;
  return isServiceAccount(user) && cutoverEnded === false;
}

function settingModel() {
  return require('../models/setting');
}

/**
 * Reads whether the cutover has ended. Rejects when the database cannot
 * be read: callers refuse the service account then (fail closed).
 */
async function cutoverEndedAsync() {
  if (cutoverEnded === true) return true;
  const doc = await settingModel().findById(CUTOVER_ID).lean();
  // An end recorded meanwhile (endCutoverAsync) is never undone by a read
  // that started before it
  cutoverEnded = cutoverEnded === true || Boolean(doc && doc.endedAt);
  return cutoverEnded;
}

/**
 * Ends the cutover (idempotent: the first end is kept). by: 'sign-in' or
 * 'script'. Resolves true when this call ended it.
 */
async function endCutoverAsync(by, now = new Date()) {
  const res = await settingModel()
    .updateOne(
      { _id: CUTOVER_ID, endedAt: null },
      { $set: { endedAt: now, endedBy: by } },
      { upsert: true }
    )
    .catch((e) => {
      // Another writer ended it at the same moment (duplicate _id on upsert)
      if (e && e.code === 11000) return { upsertedCount: 0, modifiedCount: 0 };
      throw e;
    });
  cutoverEnded = true;
  const ended = Boolean(res.upsertedCount || res.modifiedCount);
  if (ended)
    logger.log(
      'info',
      '[Admin role] The service account no longer signs in to the website (' +
        by +
        ')'
    );
  return ended;
}

/**
 * Whether the service account may sign in to the website now: only while
 * the cutover is open. Resolves false when it cannot be read.
 */
async function serviceSignInAllowedAsync() {
  try {
    return !(await cutoverEndedAsync());
  } catch (e) {
    logger.log(
      'warn',
      '[Admin role] Cutover state not read, service account refused',
      {
        error: e && e.name,
      }
    );
    return false;
  }
}

/**
 * After a successful website sign-in: an admin account's sign-in ends the
 * cutover. Never rejects; a failed write is logged and tried again on the
 * next sign-in.
 */
async function afterSignInAsync(user) {
  if (!hasAdminFlag(user)) return;
  if (cutoverEnded === true) return;
  try {
    await endCutoverAsync('sign-in');
  } catch (e) {
    logger.log('warn', '[Admin role] Cutover end not stored', {
      error: e && e.name,
    });
  }
}

// The fields a broker login needs (go-auth reads password and superuser).
// An admin account holds none: its broker password is empty and it is no
// superuser, so the broker refuses it
const ADMIN_BROKER_FIELDS = { superuser: false, password: '', mqttPass: '' };

/**
 * Start-up clean-up: accounts with admin true (never the service account)
 * get no superuser flag and an empty broker password, removing what a
 * rollback to an earlier release may have written. Resolves the count
 * changed; logged as a count only.
 */
async function cleanAdminAccountsAsync(Account = require('../models/account')) {
  const filter = {
    admin: true,
    type: { $ne: 'service' },
    $or: [
      { superuser: true },
      { password: { $nin: ['', null] } },
      { mqttPass: { $nin: ['', null] } },
    ],
  };
  const service = serviceUsername();
  if (service) filter.username = { $ne: service };
  const res = await Account.updateMany(filter, { $set: ADMIN_BROKER_FIELDS });
  const changed = res.modifiedCount || 0;
  if (changed)
    logger.log(
      'warn',
      '[Admin role] Admin accounts given back an empty broker password and no superuser flag: ' +
        changed
    );
  return changed;
}

/** A database filter for accounts that are neither admin accounts nor the service account. */
function notOperatorFilter() {
  const filter = { admin: { $ne: true }, type: { $ne: 'service' } };
  const service = serviceUsername();
  if (service) filter.username = { $ne: service };
  return filter;
}

/**
 * Answers a request an admin or service account may not make (devices,
 * the device APIs, account linking): 403 with one plain message, as a
 * page or (kind 'text') as text for a page's script. linking: in the
 * linking layout.
 */
function refuse(req, res, { kind = 'page', linking = false } = {}) {
  const brand = config.get().BRAND;
  res.status(403);
  if (kind === 'text')
    return res.type('text/plain').send(req.t('errors.operator.text'));
  return res.render('pages/error', {
    user: req.user,
    brand,
    status: 403,
    linking,
    title: req.t('errors.operator.heading') + ' | ' + brand,
    heading: req.t('errors.operator.heading'),
    text: req.t('errors.operator.text'),
  });
}

/**
 * Answers a signed-in account without the admin role that asks for an admin
 * page or action: 403 and fixed text, never a redirect (OWASP Error
 * Handling Cheat Sheet: no error hidden in a redirect; fixed text). A
 * browser opening a page gets the site's error page, naming the account it
 * is signed in as, with links to My Devices and Sign out (after signing in
 * as another account in another tab, say). A page's script gets JSON, a
 * form without JSON plain text. Each refusal is logged once (OWASP
 * Authorization Cheat Sheet), with the account's reference, the method and
 * the route as the code names it (never the path asked for). The page names
 * the account and carries a sign-out form, so it is never cached.
 */
function refuseNonAdmin(req, res) {
  logger.log('warn', '[Admin role] Admin request refused: not an admin', {
    user: userRef(req.user),
    method: req.method,
    route: req.baseUrl + (req.route ? String(req.route.path) : ''),
  });
  // Read by people who are not admins: in their own language
  require('./request-language').visitorLanguage(req, res);
  const brand = config.get().BRAND;
  const text = req.t('errors.adminOnly.short');
  res.status(403).set('Cache-Control', 'private, no-store');
  const read = req.method === 'GET' || req.method === 'HEAD';
  // A browser asks for HTML first; a page's fetch() asks for anything
  if (read && req.accepts(['json', 'html']) === 'html')
    return res.render('pages/error', {
      user: req.user,
      brand,
      status: 403,
      signOut: true,
      title: req.t('errors.adminOnly.heading') + ' | ' + brand,
      heading: req.t('errors.adminOnly.heading'),
      text: req.t('errors.adminOnly.text', { username: req.user.username }),
    });
  if (!read && !req.is('application/json'))
    return res.type('text/plain').send(text);
  return res.json({ error: text });
}

/**
 * Express middleware for every admin route, after sign-in is checked:
 * refuseNonAdmin() for an account without the admin role.
 */
function adminOnly(req, res, next) {
  return req.user && isAdmin(req.user) ? next() : refuseNonAdmin(req, res);
}

/** Express middleware: refuse() for an admin or service account. */
function noOperators(options) {
  return (req, res, next) =>
    req.user && isOperator(req.user) ? refuse(req, res, options) : next();
}

// For tests: forget what was read
function resetForTests() {
  cutoverEnded = null;
}

module.exports = {
  CUTOVER_ID,
  ADMIN_BROKER_FIELDS,
  isServiceAccount,
  hasAdminFlag,
  isOperator,
  isAdmin,
  cutoverEndedAsync,
  endCutoverAsync,
  serviceSignInAllowedAsync,
  afterSignInAsync,
  cleanAdminAccountsAsync,
  notOperatorFilter,
  refuse,
  refuseNonAdmin,
  adminOnly,
  noOperators,
  resetForTests,
};
