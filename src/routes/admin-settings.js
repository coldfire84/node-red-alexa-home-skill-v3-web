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

const lower = (v) => (typeof v === 'boolean' ? (v ? 'on' : 'off') : String(v));
const accounts = (n) => n + ' early-access ' + (n === 1 ? 'account' : 'accounts');
const CHIP = { Off: 'off', 'Dry run': 'unk', 'Early access': 'info', On: 'ok' };

/**
 * The flags as the page shows them, from decide() (config/features.js):
 * one position (Off, Dry run, Early access, On: the widest audience that
 * gets it), one line on who gets it and what happens next, and the
 * impact labels. Display only: nothing here decides.
 */
function flagRows() {
  const features = require('../config/features');
  return features.describeFlags().map((row) => {
    const d = row.decision;
    const spec = row.spec;
    const off = Object.hasOwn(spec, 'off') ? spec.off : false;
    const place = (v) => (v === off ? 'Off' : Object.hasOwn(spec, 'dryRun') && v === spec.dryRun ? 'Dry run' : 'On');
    const everyone = place(d.value);
    const n = row.earlyCount;
    const early = row.early && row.early.why === 'early' ? row.early.value : undefined;
    const group = early === undefined ? 'Off' : place(early);
    const detail = (v) => (spec.detail && spec.detail[v] ? ': ' + spec.detail[v] : '');
    // A kill switch (switched off in the file, or overridden to off)
    const operator = d.why === 'disabled' || (d.why === 'override' && d.value === off);
    let position;
    let line;
    let warn = false;
    if (operator) {
      position = 'Off';
      line = 'Switched off by the operator';
      warn = true;
    } else if (d.why === 'error') {
      position = 'Off';
      line = 'Not readable or not accepted: off is used';
      warn = true;
    } else if (d.why === 'preview') {
      position = 'Off';
      line = 'Off in the preview';
    } else if (everyone === 'On') {
      position = 'On';
      line = (spec.account === false ? 'The whole site' : 'Everyone') + detail(d.value);
      if (group === 'On' && early !== d.value) line += '. ' + accounts(n) + ': ' + lower(early) + detail(early);
    } else if (group === 'On') {
      position = 'Early access';
      line = accounts(n) + (typeof early === 'boolean' ? '' : ': ' + lower(early) + detail(early));
      if (everyone === 'Dry run') line += '. Everyone else: dry run';
    } else if (everyone === 'Dry run') {
      position = 'Dry run';
      line = 'Everyone: it runs and changes nothing';
    } else {
      position = 'Off';
      if (spec.account === false) line = 'Nobody: the earlier behaviour';
      else if (row.early && row.early.why === 'date') line = 'Nobody yet: early-access accounts are only counted in the log';
      else line = 'Nobody';
    }
    // What happens next, and when: its own column on the page
    const next = !operator && row.startsLater && spec.notice && position !== 'On' ? { text: 'On for everyone', at: row.rule.from } : null;
    if (d.why === 'override' && !operator) line += '. Set by override';
    const needs = spec.alsoNeeds && position !== 'On' ? 'Also needs ' + spec.alsoNeeds + '.' : '';
    return Object.assign({}, row, {
      name: spec.name || row.key,
      impact: (spec.impact || []).map((k) => Object.assign({ key: k }, features.IMPACTS[k])),
      position,
      positionClass: warn ? 'warn' : CHIP[position],
      line: line + '.',
      next,
      needs,
    });
  });
}

/** The impact labels and what each means, for the key on the page. */
const impactKey = () => Object.entries(require('../config/features').IMPACTS).map(([key, v]) => Object.assign({ key }, v));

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
      impactKey: impactKey(),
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
