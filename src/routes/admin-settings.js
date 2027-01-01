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
function flagRows() {
  const features = require('../config/features');
  const preview = require('../services/preview').enabled();
  const decided = features.NOTICE_DECISIONS;
  return require('../config/flags')
    .flags()
    .describe()
    .map((f) => {
      let value = typeof f.value === 'boolean' ? (f.value ? 'On' : 'Off') : String(f.value);
      let reason = REASONS[f.reason] || f.reason;
      if (decided[f.key]) {
        const on = decided[f.key]();
        if (on !== (f.value === true)) {
          value = on ? 'On' : 'Off';
          reason = preview ? 'off in the preview' : 'off until the privacy notice date';
        }
      }
      // Test accounts: how many are named, never who
      const fullest = features.fullestOf(f.key);
      const named = features.testAccounts().length;
      if (fullest !== undefined && named)
        reason += '; ' + named + ' test ' + (named === 1 ? 'account gets ' : 'accounts get ') + (fullest === true ? 'on' : fullest);
      return Object.assign({}, f, { shown: value, reasonText: reason });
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
