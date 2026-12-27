'use strict';
///////////////////////////////////////////////////////////////////////////
// The language menus (header and footer) post here: the choice is kept in
// this browser (cookie) and, when signed in, on the account, so emails use
// it too. Then back to the page the menu was on (a path on this site only),
// so an account linking page keeps its place in the flow. A page comes back
// at its address in the chosen language ("/de/help" chosen in French is
// "/fr/help").
///////////////////////////////////////////////////////////////////////////
const express = require('express');
const router = express.Router();
const Account = require('../models/account');
const logger = require('../loaders/logger');
const i18n = require('../services/i18n');
const {
  COOKIE,
  PENDING_COOKIE,
  cookieOptions,
  pendingCookieOptions,
} = require('../services/request-language');
const { isLocalPath } = require('../services/web-utils');
const { swapLanguage } = require('../services/site-address');
const { defaultLimiter } = require('../loaders/limiter');

router.post('/', defaultLimiter, async (req, res) => {
  const body = req.body || {};
  const next = isLocalPath(body.next) ? body.next : '/';
  const code = i18n.supported(body.lang);
  if (!code) return res.redirect(303, next);
  const back = swapLanguage(next, code);
  const production = req.app.get('env') === 'production';
  res.cookie(COOKIE, code, cookieOptions(production));
  // Signed out: the next sign in saves this choice on the account; signed
  // in, it is saved now and replaces any earlier pending choice
  if (!req.user) res.cookie(PENDING_COOKIE, code, pendingCookieOptions(production));
  else res.clearCookie(PENDING_COOKIE, pendingCookieOptions(production));
  if (req.user) {
    try {
      await Account.updateOne({ _id: req.user._id }, { $set: { language: code } });
    } catch (e) {
      // The cookie still holds the choice for this browser
      logger.log('warn', '[Language] Could not save the language on the account: ' + e.name);
    }
  }
  res.redirect(303, isLocalPath(back) ? back : '/');
});

module.exports = router;
