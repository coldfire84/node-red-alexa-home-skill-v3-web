'use strict';
///////////////////////////////////////////////////////////////////////////
// The language menus (header and footer) post here: the choice is kept in
// this browser (cookie) and, when signed in, on the account, so emails use
// it too. Then back to the page the menu was on (a path on this site only),
// so an account linking page keeps its place in the flow.
///////////////////////////////////////////////////////////////////////////
const express = require('express');
const router = express.Router();
const Account = require('../models/account');
const logger = require('../loaders/logger');
const i18n = require('../services/i18n');
const { COOKIE, cookieOptions } = require('../services/request-language');
const { isLocalPath } = require('../services/web-utils');
const { defaultLimiter } = require('../loaders/limiter');

router.post('/', defaultLimiter, async (req, res) => {
  const next = isLocalPath(req.body.next) ? req.body.next : '/';
  const code = i18n.supported(req.body.lang);
  if (!code) return res.redirect(303, next);
  res.cookie(COOKIE, code, cookieOptions(req.app.get('env') === 'production'));
  if (req.user) {
    try {
      await Account.updateOne({ _id: req.user._id }, { $set: { language: code } });
    } catch (e) {
      // The cookie still holds the choice for this browser
      logger.log('warn', '[Language] Could not save the language on the account: ' + e.name);
    }
  }
  res.redirect(303, next);
});

module.exports = router;
