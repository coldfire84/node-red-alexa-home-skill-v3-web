///////////////////////////////////////////////////////////////////////////
// Depends
///////////////////////////////////////////////////////////////////////////
const express = require('express');
const bodyParser = require('body-parser');
const Account = require('../models/account');
const oauthModels = require('../models/oauth');
const Devices = require('../models/devices');
const Topics = require('../models/topics');
const { userTopics } = require('../services/mqtt-topics');
const logger = require('../loaders/logger');
const adminRole = require('../services/admin-role');
const defaultLimiter = require('../loaders/limiter').defaultLimiter;
const crypto = require('crypto');
const adminStats = require('../services/admin-stats');
const charts = require('../services/svg-charts');
const scheduledTasks = require('../services/scheduled-tasks');
const PRIVATE_ACCOUNT_PROJECTION =
  require('../services/web-utils').PRIVATE_ACCOUNT_PROJECTION;
const lastSeen = require('../services/last-seen');
const adminResend = require('../services/admin-resend');
const { parseRedirectUrls } = require('../services/web-utils');
const LAST_SEEN_LABELS = {
  alexa: 'Alexa',
  google: 'Google',
  nodeRed: 'Node-RED',
  portal: 'Website sign-in',
};
const dayText = (value) =>
  value && !isNaN(new Date(value))
    ? new Date(value).toISOString().slice(0, 10)
    : 'never';
// The users page shows the latest day an account was seen, with each
// source's day in a tooltip
function lastSeenColumn(seen) {
  const latest = lastSeen.latestOf(seen);
  return {
    lastSeenText: latest ? dayText(latest) : '—',
    lastSeenTitle: lastSeen.SOURCES.map(
      (source) =>
        LAST_SEEN_LABELS[source] + ': ' + dayText(seen && seen[source])
    ).join('\n'),
  };
}
///////////////////////////////////////////////////////////////////////////W
// Variables
///////////////////////////////////////////////////////////////////////////
// MQTT Settings  =========================================
const mqtt_user = process.env.MQTT_USER;
///////////////////////////////////////////////////////////////////////////
// Main
///////////////////////////////////////////////////////////////////////////
const router = express.Router();
router.use(bodyParser.urlencoded({ extended: true }));
router.use(bodyParser.json());
///////////////////////////////////////////////////////////////////////////
// Services
///////////////////////////////////////////////////////////////////////////
// A client secret never goes to the browser: the page and the save replies
// carry whether one is set and its last four characters, none of it when
// the secret is short
function secretEnding(secret) {
  return secret && String(secret).length >= 12 ? String(secret).slice(-4) : '';
}
function serviceReply(service) {
  const { oauth_secret: secret, ...rest } = service.toObject();
  return { ...rest, secret_set: Boolean(secret), secret_end: secretEnding(secret) };
}
router.get(
  '/services',
  defaultLimiter,
  ensureAuthenticated,
  async (req, res) => {
    try {
      if (adminRole.isAdmin(req.user)) {
        // sendPageViewUid(req.path, 'Services Admin', req.ip, req.user.username, req.headers['user-agent']);
        let apps = await oauthModels.Application.find({});
        res.render('pages/services', {
          user: req.user,
          services: apps,
          secretEnding,
          brand: process.env.BRAND,
          title: 'OAuth services | ' + process.env.BRAND,
        });
      } else {
        res.redirect(403, '/');
      }
    } catch (e) {
      logger.log(
        'error',
        '[Admin Services] Error rendering page, error: ' + e.stack
      );
      res.status(500).send('Error rendering page!');
    }
  }
);
///////////////////////////////////////////////////////////////////////////
// Users
///////////////////////////////////////////////////////////////////////////
router.get('/users', defaultLimiter, ensureAuthenticated, async (req, res) => {
  try {
    if (adminRole.isAdmin(req.user)) {
      // sendPageViewUid(req.path, 'User Admin', req.ip, req.user.username, req.headers['user-agent']);
      const count = await Account.countDocuments();
      // https://docs.mongodb.com/manual/reference/method/db.collection.find/#explicitly-excluded-fields
      const limit = 100;
      const page = req.query.page || 1;
      const offset = parseInt((page - 1) * limit);
      const pages = Math.ceil(count / limit);
      const current = Math.ceil(page);
      let usersAndDevs = await Account.aggregate([
        {
          $sort: { created: 1 },
        },
        {
          $skip: offset,
        },
        { $limit: limit },
        // Never send credential fields to the browser
        { $project: PRIVATE_ACCOUNT_PROJECTION },
        {
          $lookup: {
            from: 'devices',
            let: { username: '$username' },
            pipeline: [
              {
                $match: {
                  $expr: { $eq: ['$$username', '$username'] },
                },
              },
              { $count: 'count' },
            ],
            as: 'deviceCount',
          },
        },
        {
          $addFields: {
            countDevices: { $sum: '$deviceCount.count' },
          },
        },
      ]);
      for (const account of usersAndDevs) {
        Object.assign(account, lastSeenColumn(account.lastSeen));
        // What the account is (services/admin-role.js): the service
        // account has no actions here
        account.role = adminRole.isServiceAccount(account)
          ? 'service'
          : account.admin === true
            ? 'admin'
            : account.superuser === true
              ? 'superuser'
              : 'user';
      }
      res.render('pages/users', {
        user: req.user,
        users: usersAndDevs,
        usercount: count,
        brand: process.env.BRAND,
        title: 'Accounts | ' + process.env.BRAND,
        current,
        pages,
      });
    } else {
      res.redirect(403, '/');
    }
  } catch (e) {
    logger.log(
      'error',
      '[Admin Users] Error rendering page, error: ' + e.stack
    );
    res.status(500).send('Error rendering page!');
  }
});
///////////////////////////////////////////////////////////////////////////
// Service analytics: counts only, the last result of the Refresh analytics
// task in the live app (services/admin-stats.js, routes/count-page.js).
// Admin opens on it; the old Statistics address redirects to it
///////////////////////////////////////////////////////////////////////////
// What the page works out when it is opened: the range asked for, the
// live runtime and bridge figures, the names of the top accounts (admin
// and service accounts left out) and the state of the scheduled tasks
async function analyticsLocalsAsync(req, stats) {
  const analytics = require('../services/analytics');
  const runtime = require('../services/runtime-sampler').summary();
  const range = analytics.RANGES[req.query.range] ? req.query.range : '7';
  const view = analytics.viewOf(stats && stats.analytics, range, { runtime });
  const SORTS = { requests: 'n', failed: 'failedShare', p95: 'p95ms' };
  const sort = SORTS[req.query.sort] ? req.query.sort : 'requests';
  const ids = view.top.map((r) => r.id).filter((id) => /^[0-9a-f]{24}$/i.test(id));
  const found = ids.length
    ? await Account.find({ $and: [{ _id: { $in: ids } }, adminRole.notOperatorFilter()] })
        .select('_id username')
        .limit(ids.length)
        .lean()
    : [];
  const names = new Map(found.map((a) => [String(a._id), a.username]));
  const top = view.top
    .filter((r) => names.has(r.id))
    .map((r) =>
      Object.assign({}, r, {
        username: names.get(r.id),
        failedShare: r.n ? r.failed / r.n : 0,
        p95ms: r.p95 ? r.p95.ms : -1,
      })
    )
    .sort((x, y) => y[SORTS[sort]] - x[SORTS[sort]] || y.n - x.n);
  let tasks = null;
  try {
    tasks = (await scheduledTasks.statusAsync({ runs: 1 })).tasks;
  } catch (e) {
    tasks = null;
  }
  return {
    F: require('../services/admin-format'),
    charts,
    viz: require('../services/analytics-charts'),
    view,
    runtime,
    bridges: stats && stats.nodeRed,
    top,
    sort,
    tasks,
    uptimeS: Math.round(process.uptime()),
    nodeVersion: process.versions.node.split('.')[0],
  };
}
const statsPage = require('./count-page').countPage({
  service: adminStats,
  task: 'refresh-analytics',
  page: '/admin/analytics',
  heading: 'Service analytics',
  template: 'pages/admin-analytics',
  key: 'stats',
  atOf: (s) => s.computedAt,
  locals: analyticsLocalsAsync,
});
router.get('/analytics', defaultLimiter, ensureAuthenticated, (req, res) => {
  if (!adminRole.isAdmin(req.user)) return res.redirect(403, '/');
  return statsPage(req, res);
});
router.get(['/', '/stats'], defaultLimiter, ensureAuthenticated, (req, res) => {
  if (!adminRole.isAdmin(req.user)) return res.redirect(403, '/');
  return res.redirect(req.path === '/' ? 302 : 301, '/admin/analytics');
});
///////////////////////////////////////////////////////////////////////////
// Sync devices to Alexa and Google, a resend of every active account's
// device list (services/admin-resend.js): counts only
///////////////////////////////////////////////////////////////////////////
// Admins only; others get 403 (a visitor not logged in is sent to log in)
function adminOnly(req, res, next) {
  if (req.user && adminRole.isAdmin(req.user)) return next();
  return res.status(403).send('Forbidden');
}
// The actions are sent by the page's script: JSON, from this site. The
// app already refuses a POST whose Origin or Referer names another site;
// these also need one of them, so a request that names no origin at all
// (not a browser on this site) is refused, and JSON, which another site
// cannot send without the browser asking first
function pageRequestOnly(req, res, next) {
  if (!req.is('application/json'))
    return res.status(415).json({ error: 'JSON only' });
  if (!req.get('origin') && !req.get('referer'))
    return res.status(403).json({ error: 'Request origin not allowed' });
  return next();
}
const resendAction = (action) => async (req, res) => {
  try {
    res.json({ status: await action(req.body || {}) });
  } catch (e) {
    if (e instanceof adminResend.ResendError)
      return res.status(409).json({ error: e.message });
    logger.log('error', '[Admin Resend] Action failed', {
      error: e && e.name,
    });
    return res
      .status(500)
      .json({ error: 'The server had a problem. Check the app log.' });
  }
};
router.get(
  '/resend',
  defaultLimiter,
  ensureAuthenticated,
  adminOnly,
  async (req, res) => {
    try {
      res.render('pages/admin-resend', {
        user: req.user,
        status: await adminResend.statusAsync(),
        options: adminResend.options,
        brand: process.env.BRAND,
        title: 'Sync devices to Alexa and Google | ' + process.env.BRAND,
      });
    } catch (e) {
      logger.log('error', '[Admin Resend] Error rendering page', {
        error: e && e.name,
      });
      res.status(500).send('Error rendering page!');
    }
  }
);
router.get(
  '/resend/status',
  ensureAuthenticated,
  adminOnly,
  resendAction(() => adminResend.statusAsync())
);
router.post(
  '/resend/dry-run',
  defaultLimiter,
  ensureAuthenticated,
  adminOnly,
  pageRequestOnly,
  resendAction(async (body) => {
    await adminResend.previewAsync(body.kind === 'retry' ? 'retry' : 'all');
    return adminResend.statusAsync();
  })
);
router.post(
  '/resend/start',
  defaultLimiter,
  ensureAuthenticated,
  adminOnly,
  pageRequestOnly,
  resendAction((body) =>
    adminResend.startAsync({
      previewId: String(body.previewId || ''),
      toSend: body.toSend,
    })
  )
);
router.post(
  '/resend/resume',
  defaultLimiter,
  ensureAuthenticated,
  adminOnly,
  pageRequestOnly,
  resendAction(() => adminResend.resumeAsync())
);
///////////////////////////////////////////////////////////////////////////
// Users Topics
///////////////////////////////////////////////////////////////////////////
router.post(
  '/toggle-topics/:username',
  defaultLimiter,
  ensureAuthenticated,
  async (req, res) => {
    try {
      // Check req.user is super user
      if (adminRole.isAdmin(req.user)) {
        if (!req.params.username)
          return res.status(400).send('Username not supplied!');
        // The account first, so no topics are saved for a missing one
        let account = await Account.findByUsername(req.params.username, true);
        if (!account) return res.status(404).send('Account not found');
        // Get user-specific ACL
        let aclUser = await Topics.findOne({
          topics: userTopics(req.params.username),
        });
        if (!aclUser) {
          // Generate user-specific MQTT topics
          aclUser = new Topics({ topics: userTopics(req.params.username) });
          // Save new user-specific MQTT topics
          await aclUser.save();
        }
        // Apply topic change
        await Account.updateOne(
          { username: account.username },
          { $set: { topics: aclUser._id } }
        );
        logger.log(
          'debug',
          '[Reset Topics] Reset MQTT topics for user: ' +
            account.username +
            ', to: ' +
            JSON.stringify(aclUser)
        );
        return res.status(200).send();
      }
      // Not an admin, redirect
      else {
        res.redirect(403, '/');
      }
    } catch (e) {
      // Error handler
      logger.log(
        'error',
        '[Reset Topics] Failed to reset topics for user, error: ' + e.stack
      );
      return res.status(500).send('Error!');
    }
  }
);
///////////////////////////////////////////////////////////////////////////
// User Disable/ Enable
///////////////////////////////////////////////////////////////////////////
router.post(
  '/user/:id/:state',
  defaultLimiter,
  ensureAuthenticated,
  async (req, res) => {
    try {
      if (adminRole.isAdmin(req.user) && req.params.id && req.params.state) {
        // Convert string input to boolean
        let state = req.params.state === 'true';
        let result = await toggleUser(req.params.id, state);
        if (result == true) {
          return res.status(200).send('Updated Account State!');
        } else {
          return res.status(400).send('Error updating account state!');
        }
      } else if (!adminRole.isAdmin(req.user)) {
        return res.redirect(403, '/');
      } else if (!req.params.id && !req.params.state) {
        return res.status(400).send('Please supply user _id and account state');
      }
    } catch (e) {
      logger.log(
        'error',
        '[Admin Users] Error disabling/ enabling user, error: ' + e.stack
      );
      return res.status(400).send('Error updating account state!');
    }
  }
);
///////////////////////////////////////////////////////////////////////////
// User Devices
///////////////////////////////////////////////////////////////////////////
router.get(
  '/user-devices',
  defaultLimiter,
  ensureAuthenticated,
  async (req, res) => {
    try {
      if (adminRole.isAdmin(req.user)) {
        // sendPageViewUid(req.path, 'User Device Admin', req.ip, req.user.username, req.headers['user-agent']);
        const limit = 100;
        const page = req.query.page || 1;
        const offset = parseInt((page - 1) * limit);
        const devices = await Devices.find().skip(offset).limit(limit);
        const count = await Devices.countDocuments();
        const pages = Math.ceil(count / limit);
        const current = Math.ceil(page);
        res.render('pages/user-devices', {
          user: req.user,
          devices: devices,
          devicecount: count,
          brand: process.env.BRAND,
          title: 'Devices | ' + process.env.BRAND,
          current,
          pages,
        });
      } else {
        res.redirect(403, '/');
      }
    } catch (e) {
      logger.log(
        'error',
        '[Admin Devices] Error rendering page, error: ' + e.stack
      );
      res.status(500).send('Error rendering page!');
    }
  }
);
///////////////////////////////////////////////////////////////////////////
// Services (Put)
///////////////////////////////////////////////////////////////////////////
router.put(
  '/services',
  defaultLimiter,
  ensureAuthenticated,
  async (req, res) => {
    try {
      if (adminRole.isAdmin(req.user)) {
        const redirects = parseRedirectUrls(req.body && req.body.redirect_uris);
        if (redirects.error) {
          return res.status(400).type('text/plain').send(redirects.error);
        }
        let application = oauthModels.Application(
          Object.assign({}, req.body, { redirect_uris: redirects.uris })
        );
        await application.save();
        res.status(201).send(serviceReply(application));
      } else {
        //res.status(401).send();
        res.redirect(403, '/');
      }
    } catch (e) {
      logger.log(
        'error',
        '[Admin Services] Error saving new service, error: ' + e.stack
      );
      res.status(500).send('Unable to save service!');
    }
  }
);
///////////////////////////////////////////////////////////////////////////
// Service (Post)
///////////////////////////////////////////////////////////////////////////
router.post(
  '/service/:id',
  defaultLimiter,
  ensureAuthenticated,
  async (req, res) => {
    try {
      let service = req.body || {};
      if (adminRole.isAdmin(req.user)) {
        // The redirect URL list is checked before anything is changed
        const redirects =
          service.redirect_uris === undefined
            ? null
            : parseRedirectUrls(service.redirect_uris);
        if (redirects && redirects.error) {
          return res.status(400).type('text/plain').send(redirects.error);
        }
        var data = await oauthModels.Application.findOne({
          _id: req.params.id,
        });
        data.title = service.title;
        // The page never holds the stored secret: an empty or missing
        // secret keeps it, and only a new value replaces it
        if (
          typeof service.oauth_secret === 'string' &&
          service.oauth_secret.trim() !== ''
        ) {
          data.oauth_secret = service.oauth_secret;
        }
        // Fields left out keep their stored values
        if (service.domains !== undefined) data.domains = service.domains;
        if (redirects) data.redirect_uris = redirects.uris;
        await data.save();
        res.status(201).send(serviceReply(data));
      } else {
        res.redirect(403, '/');
      }
    } catch (e) {
      logger.log(
        'error',
        '[Admin Services] Error editing service, error: ' + e.stack
      );
      res.status(500).send('Unable to modify service!');
    }
  }
);
///////////////////////////////////////////////////////////////////////////
// Service (Delete)
///////////////////////////////////////////////////////////////////////////
router.delete(
  '/service/:id',
  defaultLimiter,
  ensureAuthenticated,
  async (req, res) => {
    try {
      if (adminRole.isAdmin(req.user)) {
        await oauthModels.Application.deleteOne({ _id: req.params.id });
        res.status(200).send();
      } else {
        res.redirect(403, '/');
      }
    } catch (e) {
      logger.log(
        'error',
        '[Admin Services] Error deleting service, error: ' + e.stack
      );
      res.status(500).send('Unable to delete service!');
    }
  }
);
///////////////////////////////////////////////////////////////////////////
// Functions
///////////////////////////////////////////////////////////////////////////
function ensureAuthenticated(req, res, next) {
  if (req.isAuthenticated()) {
    return next();
  } else {
    res.redirect('/login');
  }
}
// Disable/ enable user
const toggleUser = async (id, enabled) => {
  try {
    // Find User
    let user = await Account.findOne({ _id: id });
    let account = await Account.findByUsername(user.username, true);
    // Set Account Status
    if (
      enabled == true &&
      account.username != mqtt_user &&
      !adminRole.isServiceAccount(account)
    ) {
      // Enable account
      account.active = true;
      // Set MQTT password; an admin account has none (services/
      // admin-role.js)
      if (account.admin === true) {
        account.mqttPass = '';
        account.password = '';
      } else {
        account.mqttPass =
          'PBKDF2$sha256$901$' + account.salt + '$' + account.hash;
      }
      logger.log(
        'verbose',
        '[Admin] Enabling User Account: ' + account.username
      );
    } else if (
      enabled == false &&
      account.username != mqtt_user &&
      !adminRole.isServiceAccount(account) &&
      // Admin accounts are managed with scripts/grant-admin.js, so the
      // last admin cannot be disabled by mistake
      account.admin !== true
    ) {
      // Disable account
      account.active = false;
      // Randomise MQTT password
      account.mqttPass = crypto.randomBytes(16).toString('hex');
      logger.log(
        'verbose',
        '[Admin] Disabling User Account: ' + account.username
      );
    } else {
      logger.log(
        'error',
        '[Admin] toggleUser invalid state requested: ' + enabled
      );
      return false;
    }
    // Save Account
    await account.save();
    logger.log(
      'verbose',
      "[Admin] Account saved following 'active' element change: " +
        account.username
    );
    return true;
  } catch (e) {
    logger.log(
      'error',
      "[Admin] Unable to change user 'active' element, error: " + e
    );
    return false;
  }
};

module.exports = router;
