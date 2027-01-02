'use strict';
///////////////////////////////////////////////////////////////////////////
// Admin: Settings. Read-only: the settings as the display allowlist in
// config/settings.js shows them (never a secret's value), the feature
// flags and how each was decided, the add-in versions, and the retired
// environment variables still set. Admin role only, English like the
// other Admin pages, not cached. This process's state: another instance
// may differ.
///////////////////////////////////////////////////////////////////////////
const express = require('express');
const config = require('../config/settings');
const logger = require('../loaders/logger');
const defaultLimiter = require('../loaders/limiter').defaultLimiter;
const adminRole = require('../services/admin-role');
const notifications = require('../services/notifications');
const { dayText, timeText } = notifications;

const router = express.Router();
const STARTED = new Date();

function ensureAuthenticated(req, res, next) {
  if (req.isAuthenticated()) return next();
  return res.redirect('/login');
}
// Others get 403 (services/admin-role.js refuseNonAdmin)
const adminOnly = adminRole.adminOnly;

const REASONS = {
  STATIC: 'Set in the flags file',
  TARGETING_MATCH: 'Follows its start date',
  DISABLED: 'Switched off in the flags file',
  OVERRIDE: 'Set by FLAG_OVERRIDES',
  ERROR: 'Not readable: the default is used',
};

/** The flags as the page shows them, with each decision the code makes. */
// Why decide() (config/features.js) gave its value
const WHY = {
  preview: 'Off in the preview',
  disabled: 'Switched off in the flags file',
  error: 'Not readable or not accepted: off is used',
  override: 'Set by FLAG_OVERRIDES',
  date: 'Waits for the privacy notice date',
};
const valueText = (v) =>
  typeof v === 'boolean' ? (v ? 'On' : 'Off') : String(v).charAt(0).toUpperCase() + String(v).slice(1);

/**
 * The flags as the page shows them, each from decide(): the value, state
 * chips, who it applies to and why, in one line each.
 */
function flagRows() {
  const features = require('../config/features');
  return features.describeFlags().map((row) => {
    const d = row.decision;
    const spec = row.spec;
    const off = Object.hasOwn(spec, 'off') ? spec.off : false;
    // The flag's own reason when decide() agrees with it (a date rule
    // still off), otherwise why decide() differs
    const own = d.why === 'flag' || (d.why === 'date' && d.value === row.value);
    let reason = own ? REASONS[row.reason] || row.reason : WHY[d.why] || d.why;
    if (own && d.why === 'date') reason = WHY.date;
    else if (own && row.reason === 'TARGETING_MATCH' && spec.notice) reason = 'On since the privacy notice date';
    const isOn = d.value !== off;
    const chips = [{ text: valueText(d.value), cls: isOn ? 'ok' : 'off' }];
    if (d.why === 'disabled') chips.push({ text: 'Switched off', cls: 'warn' });
    if (d.why === 'override') chips.push({ text: 'Override', cls: 'warn' });
    if (d.why === 'error') chips.push({ text: 'Not readable', cls: 'crit' });
    if (d.why === 'preview') chips.push({ text: 'Preview', cls: 'unk' });
    // Early-access accounts: how many are matched, never who
    const n = row.earlyCount;
    const early = row.early && row.early.why === 'early';
    if (early) chips.push({ text: 'Early access', cls: 'info' });
    if (row.startsLater && !['disabled', 'override', 'error'].includes(d.why))
      chips.push({ text: 'Starts ' + dayText(row.rule.from), cls: 'unk' });
    let who;
    if (spec.account === false) who = isOn ? 'The whole site' : 'Nobody: the earlier behaviour';
    else if (isOn) who = 'Every account';
    else if (early) who = n + ' early-access ' + (n === 1 ? 'account gets ' : 'accounts get ') + valueText(row.early.value).toLowerCase() + ' now';
    else if (row.early && row.early.why === 'date') who = 'Nobody yet: early-access accounts are only counted in the log';
    else who = 'Nobody';
    if (isOn && early && row.early.value !== d.value)
      who += '; ' + n + ' early-access ' + (n === 1 ? 'account gets ' : 'accounts get ') + valueText(row.early.value).toLowerCase();
    return Object.assign({}, row, {
      name: spec.name || row.key,
      changes: spec.changes || '',
      shown: valueText(d.value),
      chips,
      who,
      reasonText: reason,
    });
  });
}

// What every Admin page runs first
const adminPage = [defaultLimiter, ensureAuthenticated, adminOnly];

/** The admins' active notices, or none: the page shows without them. */
async function adminNoticesAsync() {
  try {
    return await notifications.activeAsync();
  } catch (e) {
    return [];
  }
}

router.get('/settings', ...adminPage, async (req, res) => {
  try {
    const adminNotices = await adminNoticesAsync();
    res.set('Cache-Control', 'no-store');
    res.render('pages/admin-settings', {
      user: req.user,
      adminNotices,
      settingsRows: config.describe(),
      flagRows: flagRows(),
      releases: require('../config/add-in-releases').releases(),
      retired: config.loaded().legacy,
      release: require('../../package.json').version,
      started: STARTED,
      dayText,
      timeText,
      brand: config.get().BRAND,
      title: 'Settings | ' + config.get().BRAND,
    });
  } catch (e) {
    logger.log('error', '[Admin Settings] Error rendering page', { error: e && e.name });
    res.status(500).send('Error rendering page!');
  }
});

module.exports = router;
module.exports.flagRows = flagRows;
module.exports.adminPage = adminPage;
module.exports.adminNoticesAsync = adminNoticesAsync;
