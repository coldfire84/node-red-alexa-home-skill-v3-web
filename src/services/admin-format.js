'use strict';
///////////////////////////////////////////////////////////////////////////
// Formats shared by the Admin pages (English only, times in UTC): numbers,
// dates, durations, and the words for scheduled task runs. Code-owned
// texts and numbers only.
///////////////////////////////////////////////////////////////////////////

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 1,234 (en-GB grouping); a dash for a missing number. */
function num(n, digits = 0) {
  if (n === null || n === undefined || !isFinite(n)) return '–';
  return Number(n).toLocaleString('en-GB', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/** A share as a percentage: 0.1234 -> "12.3". */
function pct(share, digits = 1) {
  if (share === null || share === undefined || !isFinite(share)) return '–';
  return num(share * 100, digits);
}

const pad = (n) => String(n).padStart(2, '0');
const asDate = (d) => (d instanceof Date ? d : new Date(d));
const valid = (d) => d !== null && d !== undefined && !isNaN(asDate(d));

/** "30 Dec" (UTC). */
function day(d) {
  if (!valid(d)) return '';
  const t = asDate(d);
  return t.getUTCDate() + ' ' + MONTHS[t.getUTCMonth()];
}

/** "30 Dec 2025" (UTC). */
function longDay(d) {
  if (!valid(d)) return '';
  return day(d) + ' ' + asDate(d).getUTCFullYear();
}

/** "18:22" (UTC). */
function time(d) {
  if (!valid(d)) return '';
  const t = asDate(d);
  return pad(t.getUTCHours()) + ':' + pad(t.getUTCMinutes());
}

/** "30 Dec, 18:22" (UTC). */
function when(d) {
  return valid(d) ? day(d) + ', ' + time(d) : '';
}

/** "Today, 18:02", else "2 Mar 2021" for a day, relative to now (UTC). */
function lastActive(d, now = new Date()) {
  if (!valid(d)) return '';
  const t = asDate(d);
  const same = t.toISOString().slice(0, 10) === asDate(now).toISOString().slice(0, 10);
  if (same) return t.getUTCHours() || t.getUTCMinutes() ? 'Today, ' + time(t) : 'Today';
  return t.getUTCFullYear() === asDate(now).getUTCFullYear() ? day(t) : longDay(t);
}

/** "4 min 12 s", "38 s", "1 h 5 min". */
function duration(ms) {
  if (ms === null || ms === undefined || !isFinite(ms) || ms < 0) return '';
  const s = Math.round(ms / 1000);
  if (s < 60) return s + ' s';
  const m = Math.floor(s / 60);
  if (m < 60) return m + ' min' + (s % 60 ? ' ' + (s % 60) + ' s' : '');
  return Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : '');
}

const runMs = (r) =>
  r && r.startedAt && r.finishedAt ? asDate(r.finishedAt) - asDate(r.startedAt) : null;

/** A run's result as a status label: { text, cls }. */
function runResult(r) {
  if (!r) return { text: 'No runs', cls: 'unk' };
  if (!r.finishedAt || !r.status) return { text: 'Running', cls: 'unk' };
  if (r.mode === 'dry' && r.status === 'ok') return { text: 'Dry run', cls: 'unk' };
  return (
    {
      ok: { text: 'Succeeded', cls: 'ok' },
      failed: { text: 'Failed', cls: 'crit' },
      interrupted: { text: 'Interrupted', cls: 'warn' },
      refused: { text: 'Refused', cls: 'off' },
    }[r.status] || { text: 'Unknown', cls: 'unk' }
  );
}

const TRIGGER = { schedule: 'Scheduled', retry: 'Retry', cli: 'Script' };
/** Who or what started a run. */
function startedBy(r) {
  if (!r) return '';
  if (r.trigger === 'admin') return r.by || 'Admin';
  return TRIGGER[r.trigger] || 'Scheduled';
}

const plural = (n, one, many) => num(n) + ' ' + (n === 1 ? one : many);

/** One line on what a run did, from its counts (numbers only). */
function runSummary(task, r, reasonText) {
  if (!r || !r.finishedAt) return '';
  const c = r.counts || {};
  if (r.status !== 'ok' && r.reason) {
    const reason = reasonText ? reasonText(r.reason) : r.reason;
    if (r.reason === 'counts changed')
      return reason + '. Now ' + plural((c.warnings || 0) + (c.reminders || 0), 'email', 'emails') + ', ' + plural(c.deletions || 0, 'deletion', 'deletions');
    return reason;
  }
  if (task === 'refresh-analytics')
    return plural(c.accounts || 0, 'account', 'accounts') + ', ' + plural(c.devices || 0, 'device', 'devices');
  if (task === 'find-unused-accounts')
    return c.unusedForAYear === undefined
      ? plural(c.accounts || 0, 'account', 'accounts') + ' checked'
      : plural(c.unusedForAYear, 'account', 'accounts') + ' unused for a year';
  if (task === 'inactive-accounts') {
    const emails = (c.warnings || 0) + (c.reminders || 0);
    const deleted = c.deletions || 0;
    if (r.mode === 'dry')
      return 'Would send ' + plural(emails, 'email', 'emails') + ' and delete ' + plural(deleted, 'account', 'accounts');
    if (!emails && !deleted && !c.resumedDeletions) return 'No changes';
    return 'Sent ' + plural(emails, 'email', 'emails') + ', deleted ' + plural(deleted + (c.resumedDeletions || 0), 'account', 'accounts');
  }
  return '';
}

module.exports = {
  at: when,
  MONTHS,
  num,
  pct,
  day,
  longDay,
  time,
  when,
  lastActive,
  duration,
  runMs,
  runResult,
  startedBy,
  runSummary,
  plural,
};
