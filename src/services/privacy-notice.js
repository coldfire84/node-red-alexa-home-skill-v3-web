'use strict';
///////////////////////////////////////////////////////////////////////////
// The Privacy Policy's effective date, and the site notice that tells
// signed-in users about a change to the policy before it takes effect.
//
// EFFECTIVE is the day the current policy takes effect (YYYY-MM-DD, UTC).
// The release that changes the policy sets it, 30 days after the release
// (docs/operations/release-0.58.md). While it holds no date, the policy
// page shows a dash for the date and the site notice is not shown.
//
// The notice is published NOTICE_DAYS before the effective date and shown
// until NOTICE_DAYS after it, on every page, to signed-in users whose
// account was created before it was published. Closing it (its Dismiss
// form, which checks the CSRF token) sets a cookie holding EFFECTIVE in
// this browser. The policy page itself does not show it. Nothing is stored
// on the account. A later policy has a new date, so its notice
// shows again to people who closed an earlier one. REVISION counts
// corrections made to a policy before it takes effect, keeping its date:
// above 1 the cookie holds EFFECTIVE and ".<REVISION>", so the notice shows
// again to people who closed it before the correction, and to accounts
// created after the first notice.
///////////////////////////////////////////////////////////////////////////
const { readCookie } = require('./request-language');

const EFFECTIVE = '2027-01-05';
// 2: account activity history and add-in installs added before 5 Jan 2027
// 3: Node-RED bridge records, and the purpose of account history; its
// notice is shown to everyone again, with text saying what changes
const REVISION = 3;
const NOTICE_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const COOKIE = 'privacy_notice';
const COOKIE_MAX_AGE_MS = 400 * DAY_MS;

/** The effective date as a Date (UTC midnight), or null while it is unset. */
function effectiveDate() {
  const value = module.exports.EFFECTIVE;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return null;
  const at = new Date(value + 'T00:00:00Z');
  return Number.isNaN(at.getTime()) ? null : at;
}

/** When the notice is published and when it stops, or null while unset. */
function noticeWindow() {
  const effective = effectiveDate();
  if (!effective) return null;
  return {
    from: new Date(effective.getTime() - NOTICE_DAYS * DAY_MS),
    until: new Date(effective.getTime() + NOTICE_DAYS * DAY_MS),
  };
}

/** What the dismiss cookie holds for the current notice. */
function noticeVersion() {
  const revision = Number(module.exports.REVISION) || 1;
  return module.exports.EFFECTIVE + (revision > 1 ? '.' + revision : '');
}

/** True when the signed-in user of req should see the notice. */
function pending(req) {
  const user = req && req.user;
  const window = noticeWindow();
  if (!user || !window) return false;
  const now = module.exports.now();
  if (now < window.from || now >= window.until) return false;
  // Accounts created after it was published agreed to the new policy. A
  // correction (REVISION above 1) is published later than that, so every
  // signed-in user sees it
  const revision = Number(module.exports.REVISION) || 1;
  if (revision === 1 && user.created && new Date(user.created) > window.from)
    return false;
  return readCookie(req.headers.cookie, COOKIE) !== noticeVersion();
}

/** The cookie's options: a little over a year, sent to this site only. */
function cookieOptions(production) {
  return {
    maxAge: COOKIE_MAX_AGE_MS,
    httpOnly: true,
    sameSite: 'lax',
    secure: production,
    path: '/',
  };
}

/** Hides the notice in this browser for the current policy. */
function markSeen(req, res) {
  if (!pending(req)) return false;
  const production = req.app.get('env') === 'production';
  res.cookie(COOKIE, noticeVersion(), cookieOptions(production));
  return true;
}

module.exports = {
  EFFECTIVE,
  REVISION,
  NOTICE_DAYS,
  COOKIE,
  now: () => new Date(),
  effectiveDate,
  noticeVersion,
  noticeWindow,
  pending,
  markSeen,
};
