'use strict';
const config = require('../config/settings');
///////////////////////////////////////////////////////////////////////////
// Admin, Data requests (services/data-requests.js): find an account, show
// what is held about it, download its data and delete it. Mounted under
// /admin, in English like the other Admin pages.
//
// Every route: signed in (else to the sign-in page) and an admin (else
// 403). Searches and actions are POSTs, so no username or address is in a
// URL or the access log. They are JSON from this site's page (Origin or
// Referer, as the other Admin actions) and carry the session's CSRF token
// in the X-CSRF-Token header (services/csrf.js). Answers are not cached.
///////////////////////////////////////////////////////////////////////////
const express = require('express');
const logger = require('../loaders/logger');
const defaultLimiter = require('../loaders/limiter').defaultLimiter;
const csrf = require('../services/csrf');
const preview = require('../services/preview');
const dataRequests = require('../services/data-requests');
const notifications = require('../services/notifications');

const adminRole = require('../services/admin-role');
const router = express.Router();

function ensureAuthenticated(req, res, next) {
  if (req.isAuthenticated()) return next();
  return res.redirect('/login');
}
function adminOnly(req, res, next) {
  if (req.user && adminRole.isAdmin(req.user)) return next();
  return res.status(403).send('Forbidden');
}
function noStore(req, res, next) {
  res.set('Cache-Control', 'no-store');
  next();
}
// JSON from a page on this site, with the session's token in the header
// (a token in the body is not accepted here)
function pageRequestOnly(req, res, next) {
  if (!req.is('application/json'))
    return res.status(415).json({ error: 'JSON only' });
  if (!req.get('origin') && !req.get('referer'))
    return res.status(403).json({ error: 'Request origin not allowed' });
  const body = req.body || {};
  if (
    typeof req.get(csrf.HEADER) !== 'string' ||
    body[csrf.FIELD] !== undefined ||
    !csrf.valid(req)
  )
    return res
      .status(403)
      .json({ error: 'This page has expired. Reload it and try again.' });
  return next();
}
const guard = [defaultLimiter, ensureAuthenticated, adminOnly, noStore];
const post = [...guard, pageRequestOnly];

const SERVER_ERROR = 'The server had a problem. Check the app log.';
const action = (name, fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (e) {
    if (e instanceof dataRequests.RequestError)
      return res.status(e.status).json({ error: e.message });
    logger.log('error', '[Data requests] ' + name + ' failed', {
      error: e && e.name,
    });
    return res.status(500).json({ error: SERVER_ERROR });
  }
};
const body = (req) => req.body || {};

router.get('/data-requests', ...guard, async (req, res) => {
  try {
    let adminNotices = res.locals.adminNotices;
    if (!adminNotices) {
      try {
        adminNotices = await notifications.activeAsync();
      } catch (e) {
        adminNotices = [];
      }
    }
    res.render('pages/admin-data-requests', {
      user: req.user,
      adminNotices,
      recent: await dataRequests.recentAsync(),
      livePreview: preview.enabled(),
      brand: config.get().BRAND,
      title: 'Data requests | ' + config.get().BRAND,
    });
  } catch (e) {
    logger.log('error', '[Data requests] Error rendering page', {
      error: e && e.name,
    });
    res.status(500).send('Error rendering page!');
  }
});

router.post(
  '/data-requests/find',
  ...post,
  action('Find', async (req, res) => {
    res.json(await dataRequests.findAsync(body(req).query));
  })
);

router.post(
  '/data-requests/detail',
  ...post,
  action('Detail', async (req, res) => {
    res.json(await dataRequests.detailAsync(body(req).id));
  })
);

router.post(
  '/data-requests/export',
  ...post,
  action('Export', async (req, res) => {
    const out = await dataRequests.exportAsync({
      id: body(req).id,
      email: body(req).email,
      by: req.user.username,
      byId: String(req.user._id),
    });
    res.set(
      'Content-Disposition',
      'attachment; filename="' + out.fileName + '"'
    );
    res.type('application/json').send(JSON.stringify(out.data, null, 2) + '\n');
  })
);

router.post(
  '/data-requests/delete',
  ...post,
  action('Delete', async (req, res) => {
    const out = await dataRequests.deleteAsync({
      id: body(req).id,
      username: body(req).username,
      email: body(req).email,
      by: req.user.username,
      byId: String(req.user._id),
    });
    res.json(Object.assign(out, { recent: await dataRequests.recentAsync() }));
  })
);

module.exports = router;
