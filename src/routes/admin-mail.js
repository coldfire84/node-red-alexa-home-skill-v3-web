'use strict';
///////////////////////////////////////////////////////////////////////////
// Admin: Mail. Read-only: the mail queue's counts, the room left this
// hour, stuck messages and the daily totals (services/mail-report.js).
// No address, body or token is shown, and there are no actions: an admin
// cannot send, re-send or release an email from here. Admin role only,
// English like the other Admin pages, not cached.
///////////////////////////////////////////////////////////////////////////
const express = require('express');
const config = require('../config/settings');
const logger = require('../loaders/logger');
const defaultLimiter = require('../loaders/limiter').defaultLimiter;
const adminRole = require('../services/admin-role');
const notifications = require('../services/notifications');
const report = require('../services/mail-report');
const { dayText, timeText } = notifications;

const router = express.Router();

function ensureAuthenticated(req, res, next) {
  if (req.isAuthenticated()) return next();
  return res.redirect('/login');
}

router.get(
  '/mail',
  defaultLimiter,
  ensureAuthenticated,
  adminRole.adminOnly,
  async (req, res) => {
    try {
      let adminNotices = [];
      try {
        adminNotices = await notifications.activeAsync();
      } catch (e) {
        // The page shows without them
      }
      res.set('Cache-Control', 'no-store');
      res.render('pages/admin-mail', {
        user: req.user,
        adminNotices,
        mailReport: await report.reportAsync(),
        dayText,
        timeText,
        brand: config.get().BRAND,
        title: 'Mail | ' + config.get().BRAND,
      });
    } catch (e) {
      logger.log('error', '[Admin Mail] Error rendering page', {
        error: e && e.name,
      });
      res.status(500).send('Error rendering page!');
    }
  }
);

module.exports = router;
