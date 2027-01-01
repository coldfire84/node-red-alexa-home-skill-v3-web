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
const { dayText, timeText } = require('../services/notifications');
const report = require('../services/mail-report');
// The Admin pages' checks and notices
const { adminPage, adminNoticesAsync } = require('./admin-settings');

const router = express.Router();

router.get('/mail', ...adminPage, async (req, res) => {
  try {
    const adminNotices = await adminNoticesAsync();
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
});

module.exports = router;
