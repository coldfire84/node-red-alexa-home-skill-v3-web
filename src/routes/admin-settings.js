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
  STATIC: 'from the file',
  TARGETING_MATCH: 'from its rule',
  DISABLED: 'switched off in the file',
  OVERRIDE: 'set by FLAG_OVERRIDES',
  ERROR: 'not readable, the default used',
};

/** The flags as the page shows them, with each decision the code makes. */
// Why decide() (config/features.js) gave its value
const WHY = {
  preview: 'off in the preview',
  disabled: 'switched off in the file',
  error: 'not readable or not accepted, off used',
  override: 'set by FLAG_OVERRIDES',
  date: 'off until the privacy notice date',
};
const valueText = (v) => (typeof v === 'boolean' ? (v ? 'On' : 'Off') : String(v));

/** The flags as the page shows them: each value and reason from decide(). */
function flagRows() {
  const features = require('../config/features');
  return features.describeFlags().map((f) => {
    const d = f.decision;
    // The flag's own reason when decide() agrees with it (a date rule
    // still off), otherwise why decide() differs
    const own = d.why === 'flag' || (d.why === 'date' && d.value === f.value);
    let reason = own ? REASONS[f.reason] || f.reason : WHY[d.why] || d.why;
    // Early-access accounts: how many are matched, never who
    const n = f.earlyCount;
    const accounts = n + ' early-access ' + (n === 1 ? 'account gets ' : 'accounts get ');
    if (f.early && f.early.why === 'early')
      reason += '; ' + accounts + (f.early.value === true ? 'on' : String(f.early.value)) + ' now';
    else if (f.early && f.early.why === 'date')
      reason += '; early-access accounts are only counted in the log';
    return Object.assign({}, f, { shown: valueText(d.value), reasonText: reason });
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
