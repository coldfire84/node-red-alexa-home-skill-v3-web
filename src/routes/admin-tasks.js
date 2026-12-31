'use strict';
const config = require('../config/settings');
///////////////////////////////////////////////////////////////////////////
// Admin: scheduled tasks (services/scheduled-tasks.js), a list with a page
// for each task, the admins' alerts
// (services/notifications.js). Delete unused accounts shows what it would
// do now from the last Find unused accounts run (services/
// unused-accounts-report.js). Mounted under /admin, in English
// like the other Admin pages.
//
// Every route: signed in (else to the sign-in page) and an admin (else
// 403). Actions are JSON from the page's script, with an Origin or Referer
// (pageRequestOnly), and answer JSON with fixed texts. A change names the
// task's version it was based on; a stale one is refused (409), so two
// admins cannot overwrite each other. Each change writes an audit entry.
// Preview mode: the pages are read-only and every action answers 409.
///////////////////////////////////////////////////////////////////////////
const express = require('express');
const logger = require('../loaders/logger');
const defaultLimiter = require('../loaders/limiter').defaultLimiter;
const tasks = require('../services/scheduled-tasks');
const notifications = require('../services/notifications');
const report = require('../services/unused-accounts-report');
const preview = require('../services/preview');
const { dayText, timeText } = notifications;

const PREVIEW_REFUSAL = 'Tasks run only on the live site.';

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
// JSON from a page on this site only (as /admin/resend): a plain HTML form
// from another site cannot send JSON, and a request naming no origin at
// all is not from a browser on this site
function pageRequestOnly(req, res, next) {
  if (!req.is('application/json'))
    return res.status(415).json({ error: 'JSON only' });
  if (!req.get('origin') && !req.get('referer'))
    return res.status(403).json({ error: 'Request origin not allowed' });
  return next();
}
const guard = [defaultLimiter, ensureAuthenticated, adminOnly];

// Every Admin page shows the alerts that are not resolved or dismissed
router.use(async (req, res, next) => {
  if (req.method === 'GET' && req.user && adminRole.isAdmin(req.user)) {
    try {
      res.locals.adminNotices = await notifications.activeAsync();
    } catch (e) {
      res.locals.adminNotices = [];
    }
  }
  next();
});

/** Dates and times as the Admin pages write them, in UTC. */
const when = (d) => (d ? dayText(d) + ', ' + timeText(d) : '');
const view = Object.assign({}, require('../services/admin-format'), {
  when,
  dayText,
  timeText,
  reasonText: tasks.reasonText,
});

// The change's own outcome is the answer; the status after it is extra
// (null when it cannot be read), so a change that was made never looks
// failed and is not repeated
const action = (fn) => async (req, res) => {
  let result;
  try {
    result = (await fn(req)) || {};
  } catch (e) {
    if (e instanceof tasks.TaskRequestError)
      return res.status(e.status).json({ error: e.message });
    logger.log('error', '[Admin Tasks] Action failed', { error: e && e.name });
    return res
      .status(500)
      .json({ error: 'The server had a problem. Check the app log.' });
  }
  let status = null;
  try {
    status = await tasks.statusAsync();
  } catch (e) {
    logger.log('warn', '[Admin Tasks] Status not read after a change', {
      error: e && e.name,
    });
  }
  res.json(Object.assign({ ok: true, status }, result));
};

// The list of tasks, one row each
router.get('/tasks', ...guard, async (req, res) => {
  try {
    res.render('pages/admin-tasks', {
      user: req.user,
      status: await tasks.statusAsync({ runs: 10 }),
      view,
      brand: config.get().BRAND,
      title: 'Scheduled tasks | ' + config.get().BRAND,
    });
  } catch (e) {
    logger.log('error', '[Admin Tasks] Error rendering page', {
      error: e && e.name,
    });
    res.status(500).send('Error rendering page!');
  }
});

router.get('/tasks/status', ...guard, async (req, res) => {
  try {
    res.json({ status: await tasks.statusAsync() });
  } catch (e) {
    res
      .status(500)
      .json({ error: 'The server had a problem. Check the app log.' });
  }
});

// One task's page: its status, actions, runs and changes. A name that is
// not a registered task goes on to the site's 404 page
router.get('/tasks/:name', ...guard, async (req, res, next) => {
  try {
    const status = await tasks.statusAsync();
    const task = status.tasks.find((t) => t.name === req.params.name);
    if (!task) return next();
    // Delete unused accounts: what it would do now, from the last Find
    // unused accounts run (counts only)
    let found = null;
    if (task.confirmCounts) {
      const stored = await report.store.readAsync();
      const finder = status.tasks.find((t) => t.name === 'find-unused-accounts');
      const { SETTINGS } = require('../services/inactive-accounts');
      found = {
        warnDays: SETTINGS.warnDays,
        remindDays: SETTINGS.remindDays,
        at: stored ? stored.at : null,
        preview: stored && stored.value ? stored.value.deletionPreview || null : null,
        task: finder || null,
      };
    }
    res.render('pages/admin-task', {
      user: req.user,
      status,
      task,
      found,
      view,
      brand: config.get().BRAND,
      title: task.title + ' | Scheduled tasks | ' + config.get().BRAND,
    });
  } catch (e) {
    logger.log('error', '[Admin Tasks] Error rendering page', {
      error: e && e.name,
    });
    res.status(500).send('Error rendering page!');
  }
});

router.post(
  '/tasks/:name/enabled',
  ...guard,
  pageRequestOnly,
  action((req) =>
    tasks.setEnabledAsync(req.params.name, {
      enabled: req.body.enabled,
      version: req.body.version,
      by: req.user.username,
      byId: String(req.user._id),
    })
  )
);

router.post(
  '/tasks/:name/schedule',
  ...guard,
  pageRequestOnly,
  action((req) =>
    tasks.setHourAsync(req.params.name, {
      hourUtc: req.body.hourUtc,
      version: req.body.version,
      by: req.user.username,
      byId: String(req.user._id),
    })
  )
);

router.post(
  '/tasks/:name/run',
  ...guard,
  pageRequestOnly,
  action((req) =>
    tasks.requestRunAsync(req.params.name, {
      mode: req.body.mode,
      expect: req.body.expect,
      by: req.user.username,
      byId: String(req.user._id),
    })
  )
);

router.post(
  '/notifications/:id/dismiss',
  ...guard,
  pageRequestOnly,
  async (req, res) => {
    if (preview.enabled())
      return res.status(409).json({ error: PREVIEW_REFUSAL });
    try {
      if (!(await notifications.dismissAsync(req.params.id, req.user.username)))
        return res
          .status(404)
          .json({ error: 'There is no alert with this ID.' });
      res.json({ dismissed: true });
    } catch (e) {
      res
        .status(500)
        .json({ error: 'The server had a problem. Check the app log.' });
    }
  }
);


module.exports = router;
