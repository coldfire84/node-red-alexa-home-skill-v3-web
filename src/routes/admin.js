///////////////////////////////////////////////////////////////////////////
// Depends
///////////////////////////////////////////////////////////////////////////
const config = require('../config/settings');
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
const presenceFormat = require('../services/presence-format');
const adminResend = require('../services/admin-resend');
const { parseRedirectUrls } = require('../services/web-utils');
const { countryOptions } = require('../services/countries');
///////////////////////////////////////////////////////////////////////////W
// Variables
///////////////////////////////////////////////////////////////////////////
// MQTT Settings  =========================================
const mqtt_user = config.get().MQTT_USER;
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
        const [apps, stored] = await Promise.all([
          oauthModels.Application.find({}),
          adminStats.storedAsync(),
        ]);
        res.render('pages/services', {
          user: req.user,
          services: apps,
          oauth: stored && stored.oauth ? Object.assign({ at: stored.computedAt }, stored.oauth) : null,
          F: require('../services/admin-format'),
          secretEnding,
          brand: config.get().BRAND,
          title: 'OAuth services | ' + config.get().BRAND,
        });
      } else {
        adminRole.refuseNonAdmin(req, res);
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
// Accounts: the summary from the last Refresh analytics run, views with
// their counts, search, filters, a sortable table (live), and a detail row
// per account with its last 30 days. The service account has no actions
///////////////////////////////////////////////////////////////////////////
const ACCOUNT_VIEWS = ['all', 'active', 'unverified', 'unused', 'deleting', 'operators'];
// The longest a count on the Accounts and Devices pages may run, as the
// list queries
const COUNT_MS = 20000;
const ACCOUNT_SORTS = { account: 'username', created: 'created', active: 'lastActive' };
// A query value that names one of the map's own keys (not an array, not
// an inherited name such as constructor)
const ownKey = (map, value) => typeof value === 'string' && Object.prototype.hasOwnProperty.call(map, value);
const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function accountFilters(now) {
  const DAY = 24 * 60 * 60 * 1000;
  const since = (days) => new Date(now.getTime() - days * DAY);
  const seenSince = (date) => ({
    $or: lastSeen.SOURCES.map((s) => ({ ['lastSeen.' + s]: { $gte: date } })),
  });
  const year = since(365);
  return {
    all: {},
    active: seenSince(since(30)),
    unverified: { isVerified: { $ne: true } },
    // Set up over a year ago and not seen in the last year (as Find unused
    // accounts counts them)
    unused: {
      $and: [
        { created: { $lt: year } },
        ...lastSeen.SOURCES.map((s) => ({ ['lastSeen.' + s]: { $not: { $gte: year } } })),
      ],
    },
    deleting: { 'deleting.at': { $exists: true } },
    operators: {
      $or: [{ admin: true }, { type: 'service' }, { superuser: true }].concat(
        mqtt_user ? [{ username: mqtt_user }] : []
      ),
    },
  };
}
// One account's edit fields, for Edit on the Accounts page (the list
// itself carries no full email address)
router.get('/user/:id/edit', defaultLimiter, ensureAuthenticated, async (req, res) => {
  if (!adminRole.isAdmin(req.user)) return adminRole.refuseNonAdmin(req, res);
  if (!/^[0-9a-f]{24}$/i.test(String(req.params.id))) return res.status(404).send('Not found');
  const account = await Account.findById(req.params.id).select('username email country type admin superuser').lean();
  if (!account) return res.status(404).send('Not found');
  res.set('Cache-Control', 'no-store');
  return res.json({
    _id: String(account._id),
    username: account.username,
    email: account.email,
    country: account.country,
    role: adminRole.isServiceAccount(account) ? 'service' : account.admin === true ? 'admin' : account.superuser === true ? 'superuser' : 'user',
  });
});
///////////////////////////////////////////////////////////////////////////
// Searches of the Accounts and Devices pages: the form sends the term in a
// POST body, and the page keeps it in the admin's session under a random
// id (s=), so an email address is not put in a URL, a proxy log or the
// browser history. q= in a URL still works when typed.
///////////////////////////////////////////////////////////////////////////
const SEARCHES_KEPT = 20;
const SEARCH_ID = /^[0-9a-f]{16}$/;
function searchIdFor(req, q) {
  if (!q || !req.session) return '';
  const kept = Object.assign({}, req.session.adminSearches);
  const id = crypto.randomBytes(8).toString('hex');
  kept[id] = q;
  const ids = Object.keys(kept);
  while (ids.length > SEARCHES_KEPT) delete kept[ids.shift()];
  req.session.adminSearches = kept;
  return id;
}
function searchOf(req) {
  const s = String(req.query.s || '');
  const kept = (req.session && req.session.adminSearches) || {};
  if (SEARCH_ID.test(s) && ownKey(kept, s)) return { s, q: String(kept[s]) };
  // A q= typed in the address bar is used as it is: a GET writes nothing
  // to the session, so the page's links carry q= (the form posts instead)
  return { s: '', q: String(req.query.q || '').trim().slice(0, 100) };
}
function searchPost(path, keep) {
  return (req, res) => {
    if (!adminRole.isAdmin(req.user)) return adminRole.refuseNonAdmin(req, res);
    const body = req.body || {};
    const params = [];
    for (const k of keep) {
      const v = typeof body[k] === 'string' ? body[k].trim().slice(0, 100) : '';
      if (v) params.push(encodeURIComponent(k) + '=' + encodeURIComponent(v));
    }
    const s = searchIdFor(req, typeof body.q === 'string' ? body.q.trim().slice(0, 100) : '');
    if (s) params.push('s=' + s);
    return res.redirect(303, '/admin/' + path + (params.length ? '?' + params.join('&') : ''));
  };
}
router.post('/users', defaultLimiter, ensureAuthenticated, searchPost('users', ['view', 'linked', 'sort', 'dir', 'density']));
router.post('/user-devices', defaultLimiter, ensureAuthenticated, searchPost('user-devices', ['view', 'account', 'category', 'sort', 'dir', 'density']));

router.get('/users', defaultLimiter, ensureAuthenticated, async (req, res) => {
  try {
    if (!adminRole.isAdmin(req.user)) return adminRole.refuseNonAdmin(req, res);
    const now = new Date();
    const filters = accountFilters(now);
    const view = ACCOUNT_VIEWS.includes(req.query.view) ? req.query.view : 'all';
    const { s, q } = searchOf(req);
    const linked = ['alexa', 'google', 'none'].includes(req.query.linked) ? req.query.linked : '';
    const sort = ownKey(ACCOUNT_SORTS, req.query.sort) ? req.query.sort : 'active';
    const dir = req.query.dir === 'asc' || req.query.dir === 'desc' ? req.query.dir : sort === 'account' ? 'asc' : 'desc';
    const compact = req.query.density === 'compact';
    const limit = compact ? 100 : 50;
    const match = [filters[view]];
    if (q) {
      const re = new RegExp('^' + escapeRegExp(q), 'i');
      match.push({ $or: [{ username: re }, { email: re }] });
    }
    if (linked === 'alexa') match.push({ activeServices: 'Amazon' });
    if (linked === 'google') match.push({ activeServices: 'Google' });
    if (linked === 'none') match.push({ activeServices: { $nin: ['Amazon', 'Google'] } });
    const where = { $and: match };
    const [total, counts, stored] = await Promise.all([
      Account.countDocuments(where).maxTimeMS(COUNT_MS),
      Promise.all(ACCOUNT_VIEWS.map((v) => Account.countDocuments(filters[v]).maxTimeMS(COUNT_MS))),
      adminStats.storedAsync(),
    ]);
    const pages = Math.max(1, Math.ceil(total / limit));
    const page = Math.min(pages, Math.max(1, parseInt(req.query.page, 10) || 1));
    const rows = await Account.aggregate([
      { $match: where },
      { $project: PRIVATE_ACCOUNT_PROJECTION },
      {
        $addFields: {
          lastActive: {
            $max: lastSeen.SOURCES.map((s) => '$lastSeen.' + s),
          },
        },
      },
      { $sort: { [ACCOUNT_SORTS[sort]]: dir === 'asc' ? 1 : -1, _id: 1 } },
      { $skip: (page - 1) * limit },
      { $limit: limit },
    ]).option({ maxTimeMS: 20000 });
    // Devices and the last 30 days of commands, for this page only
    const names = rows.map((a) => a.username);
    const devices = await Devices.aggregate([
      { $match: { username: { $in: names } } },
      { $group: { _id: '$username', n: { $sum: 1 } } },
    ]);
    const deviceCount = new Map(devices.map((d) => [d._id, d.n]));
    const history = await require('../services/account-days').pageAsync(
      rows.map((a) => String(a._id)),
      now
    );
    // Bridge records for this page only (services/bridges.js), null while
    // recording is off
    const bridgeRows = await require('../services/bridges').forAccountsAsync(rows.map((a) => a._id));
    for (const account of rows) {
      account.devices = deviceCount.get(account.username) || 0;
      account.bridges = bridgeRows ? bridgeRows.get(String(account._id)) || [] : null;
      account.history = history.get(String(account._id)) || null;
      // The version group only: the stored text came from the bridge
      account.addInGroup = !account.addInVersion
        ? null
        : presenceFormat.BUCKETS.includes(account.addInVersion)
          ? account.addInVersion
          : presenceFormat.versionBucket(account.addInVersion);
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
      users: rows,
      count: await refreshStateAsync('/admin/users'),
      F: require('../services/admin-format'),
      viz: require('../services/analytics-charts'),
      summary: stored ? { at: stored.computedAt, accounts: stored.accounts } : null,
      stats: stored,
      charts,
      newIn30: await Account.countDocuments({
        $and: [{ created: { $gte: new Date(now.getTime() - 30 * 864e5) } }, adminRole.notOperatorFilter()],
      }).maxTimeMS(COUNT_MS),
      counts: Object.fromEntries(ACCOUNT_VIEWS.map((v, i) => [v, counts[i]])),
      list: { view, q, s, linked, sort, dir, compact, page, pages, total, limit },
      now,
      // The Edit dialog's country field
      countrySelect: true,
      countries: countryOptions('en-GB'),
      brand: config.get().BRAND,
      title: 'Accounts | ' + config.get().BRAND,
    });
  } catch (e) {
    logger.log('error', '[Admin Users] Error rendering page', { error: e && e.name });
    res.status(500).send('Error rendering page!');
  }
});
///////////////////////////////////////////////////////////////////////////
// Refresh now beside the figures from Refresh analytics
// (fragments/count-refresh.ejs): the task's state, or null (no button)
async function refreshStateAsync(page) {
  if (require('../services/preview').enabled()) return null;
  try {
    const state = await require('../services/scheduled-tasks').runStateAsync('refresh-analytics');
    return state ? { task: 'refresh-analytics', page, busy: state.running || state.waiting } : null;
  } catch (e) {
    return null;
  }
}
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
  const range = ownKey(analytics.RANGES, req.query.range) ? req.query.range : '7';
  const view = analytics.viewOf(stats && stats.analytics, range, { runtime });
  // The busiest accounts, read from the account history now, so an expired
  // or erased account is never kept in a stored copy
  try {
    const top = await analytics.topAccountsAsync(
      () => require('mongoose').connection.collection('accountdays'),
      new Date()
    );
    view.top = top[range] || [];
  } catch (e) {
    view.top = [];
  }
  const SORTS = { requests: 'n', failed: 'failedShare', p95: 'p95ms' };
  const sort = ownKey(SORTS, req.query.sort) ? req.query.sort : 'requests';
  const ids = view.top.map((r) => r.id).filter((id) => /^[0-9a-f]{24}$/i.test(id));
  const found = ids.length
    ? await Account.find({ $and: [{ _id: { $in: ids } }, adminRole.notOperatorFilter()] })
        .select('_id username')
        .limit(ids.length)
        .lean()
    : [];
  const names = new Map(found.map((a) => [String(a._id), a.username]));
  // Read: the 25 busiest by id; shown: the 10 busiest left once admin,
  // service and deleted accounts are taken out
  const top = view.top
    .filter((r) => names.has(r.id))
    .slice(0, 10)
    .map((r) =>
      Object.assign({}, r, {
        username: names.get(r.id),
        failedShare: r.n ? r.failed / r.n : 0,
        p95ms: r.p95 ? r.p95.ms : -1,
      })
    )
    .sort((x, y) => y[SORTS[sort]] - x[SORTS[sort]] || y.n - x.n);
  // Stored bridge records (services/bridges.js), null while recording is
  // off or the count fails
  let fleet = null;
  try {
    fleet = await require('../services/bridges').fleetAsync();
  } catch (e) {
    fleet = null;
  }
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
    fleet,
    latest: require('../services/bridge-view').latestRelease(),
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
  locals: analyticsLocalsAsync,
});
router.get('/analytics', defaultLimiter, ensureAuthenticated, (req, res) => {
  if (!adminRole.isAdmin(req.user)) return adminRole.refuseNonAdmin(req, res);
  return statsPage(req, res);
});
router.get(['/', '/stats'], defaultLimiter, ensureAuthenticated, (req, res) => {
  if (!adminRole.isAdmin(req.user)) return adminRole.refuseNonAdmin(req, res);
  return res.redirect(req.path === '/' ? 302 : 301, '/admin/analytics');
});
///////////////////////////////////////////////////////////////////////////
// Sync devices to Alexa and Google, a resend of every active account's
// device list (services/admin-resend.js): counts only
///////////////////////////////////////////////////////////////////////////
// Admins only; others get 403 (services/admin-role.js refuseNonAdmin; a
// visitor not logged in is sent to log in)
const adminOnly = adminRole.adminOnly;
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
        brand: config.get().BRAND,
        title: 'Sync devices to Alexa and Google | ' + config.get().BRAND,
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
    const kinds = Object.values(adminResend.KINDS);
    await adminResend.previewAsync(
      kinds.includes(body.kind) ? body.kind : adminResend.KINDS.all
    );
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
        adminRole.refuseNonAdmin(req, res);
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
        return adminRole.refuseNonAdmin(req, res);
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
// Devices: the figures from the last Refresh analytics run, views, search,
// a category filter and a sortable table (live), newest first. No device
// state on the page
///////////////////////////////////////////////////////////////////////////
const DEVICE_VIEWS = ['all', 'reporting', 'silent'];
const DEVICE_SORTS = { id: 'endpointId', account: 'username', name: 'friendlyName' };
router.get('/user-devices', defaultLimiter, ensureAuthenticated, async (req, res) => {
  try {
    if (!adminRole.isAdmin(req.user)) return adminRole.refuseNonAdmin(req, res);
    const filters = { all: {}, reporting: { reportState: true }, silent: { reportState: { $ne: true } } };
    const view = DEVICE_VIEWS.includes(req.query.view) ? req.query.view : 'all';
    const { s, q } = searchOf(req);
    const account = String(req.query.account || '').trim().slice(0, 100);
    const category = /^[A-Z_]{1,40}$/.test(String(req.query.category || '')) ? String(req.query.category) : '';
    const sort = ownKey(DEVICE_SORTS, req.query.sort) ? req.query.sort : 'id';
    const dir = req.query.dir === 'asc' || req.query.dir === 'desc' ? req.query.dir : sort === 'id' ? 'desc' : 'asc';
    const compact = req.query.density === 'compact';
    const limit = compact ? 100 : 50;
    const match = [filters[view]];
    if (q) {
      const re = new RegExp('^' + escapeRegExp(q), 'i');
      match.push({ $or: [{ username: re }, { friendlyName: re }] });
    }
    if (account) match.push({ username: account });
    if (category) match.push({ displayCategories: category });
    const where = { $and: match };
    const [total, counts, stored] = await Promise.all([
      Devices.countDocuments(where).maxTimeMS(COUNT_MS),
      Promise.all(DEVICE_VIEWS.map((v) => Devices.countDocuments(filters[v]).maxTimeMS(COUNT_MS))),
      adminStats.storedAsync(),
    ]);
    const pages = Math.max(1, Math.ceil(total / limit));
    const page = Math.min(pages, Math.max(1, parseInt(req.query.page, 10) || 1));
    const devices = await Devices.find(where, {
      username: 1,
      endpointId: 1,
      friendlyName: 1,
      capabilities: 1,
      displayCategories: 1,
      reportState: 1,
    })
      .sort({ [DEVICE_SORTS[sort]]: dir === 'asc' ? 1 : -1, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .maxTimeMS(20000)
      .lean();
    res.render('pages/user-devices', {
      user: req.user,
      devices,
      count: await refreshStateAsync('/admin/user-devices'),
      F: require('../services/admin-format'),
      stats: stored,
      charts,
      categories: stored && stored.devices ? stored.devices.categories.map((c) => c.name).filter((n) => /^[A-Z_]+$/.test(n)) : [],
      counts: Object.fromEntries(DEVICE_VIEWS.map((v, i) => [v, counts[i]])),
      list: { view, q, s, account, category, sort, dir, compact, page, pages, total, limit },
      brand: config.get().BRAND,
      title: 'Devices | ' + config.get().BRAND,
    });
  } catch (e) {
    logger.log('error', '[Admin Devices] Error rendering page', { error: e && e.name });
    res.status(500).send('Error rendering page!');
  }
});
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
        adminRole.refuseNonAdmin(req, res);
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
        adminRole.refuseNonAdmin(req, res);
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
        adminRole.refuseNonAdmin(req, res);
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
