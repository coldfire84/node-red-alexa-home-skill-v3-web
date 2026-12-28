'use strict';
///////////////////////////////////////////////////////////////////////////
// Admin statistics: the "Health now" tiles and their thresholds
///////////////////////////////////////////////////////////////////////////
// Turns the counted statistics (admin-stats.js) into five tiles, each with
// a value, the change against the previous period where the data has one,
// a daily trend where the data has one, and a status. A tile takes a
// status colour only when its value crosses a threshold below; otherwise
// it stays neutral. Counts only: nothing here names an account or device.

/**
 * Every threshold on the page, in one place. "warning" asks for a look;
 * "critical" means people are noticing.
 */
const THRESHOLDS = {
  // Share of commands Node-RED acknowledged in time. Below 95% about one
  // command in twenty failed or was refused; below 90%, one in ten. Some
  // refusals are by design (a PIN asked for, a value outside the limits),
  // so a healthy service sits a little under 100%.
  acknowledgedShare: { warning: 0.95, critical: 0.9 },
  // Approximate p95 time to acknowledge, in ms. Alexa's Lambda stops
  // waiting at 1.5 s and tells the person the device is not responding,
  // so a p95 at 1.5 s or more is critical; at 1 s or more the slowest
  // twentieth of commands is close to that limit.
  p95Ms: { warning: 1000, critical: 1500 },
  // Share of commands with no answer in time or an error (timeouts, late
  // answers, Node-RED errors, failures in the service): 2% or more asks
  // for a look; at 5% or more one command in twenty fails.
  problemShare: { warning: 0.02, critical: 0.05 },
  // Share of devices discovery would leave out (invalid, or past an
  // account's 300 device limit): 1% or more asks for a look, 5% or more
  // means the device rules or the inventory builder need attention.
  leftOutShare: { warning: 0.01, critical: 0.05 },
  // With fewer commands than this in the window, the shares and the p95
  // say little, so those tiles show no status.
  minimumCommands: 50,
};

const MINUS = '−';
const fmt = (n) => Number(n || 0).toLocaleString('en-GB');
const percent = (share, digits = 1) =>
  share === null || share === undefined
    ? 'no commands'
    : (Math.round(share * 100 * 10 ** digits) / 10 ** digits).toLocaleString('en-GB', {
        minimumFractionDigits: digits,
      }) + '%';
const signed = (value, unit) =>
  value === 0 ? 'no change' : (value > 0 ? '+' : MINUS) + Math.abs(value).toLocaleString('en-GB') + unit;
const points = (delta) => signed(Math.round(delta * 1000) / 10, ' points');
/** An approximate percentile ({ ms } or { over }) as page text. */
function about(q) {
  if (!q) return 'no commands';
  if (q.over) return 'over ' + (q.over / 1000).toLocaleString('en-GB') + ' s';
  return 'about ' + fmt(q.ms) + ' ms';
}
/** For the status: a percentile's value in ms (over counts as its limit). */
const msOf = (q) => (!q ? null : q.over ? q.over : q.ms);

/** 'critical', 'warning', 'ok', or 'none' without a value; lower: lower is worse. */
function level(value, limits, lower) {
  if (value === null || value === undefined) return 'none';
  if (lower) {
    if (value < limits.critical) return 'critical';
    if (value < limits.warning) return 'warning';
  } else {
    if (value >= limits.critical) return 'critical';
    if (value >= limits.warning) return 'warning';
  }
  return 'ok';
}

const STATUS_TEXT = { ok: 'Inside its limit', warning: 'Needs a look', critical: 'Over its limit', none: '' };
const judged = (status, commands) =>
  status === 'none' ? (commands ? 'Too few commands to judge' : 'No commands yet') : STATUS_TEXT[status];

/** The five tiles, in page order. */
function tiles(stats) {
  const h = stats.usage.health;
  const now = h.current;
  const before = h.previous;
  const enough = now.commands >= THRESHOLDS.minimumCommands;
  const vs = 'on the ' + h.windowDays + ' days before';
  const nr = stats.nodeRed;
  const d = stats.devices;
  const out = [];

  // Node-RED clients: live, from this web process; no history is kept.
  // None connected while some account whose Node-RED sends presence (add-in
  // 0.5 and later, seen in the last 24 hours) answered a command in the
  // last 24 hours (a response message seen by this web process; a state
  // report alone does not count) means the web app has lost the broker or
  // its presence subscription. Older add-ins send no presence, so they
  // alone never make it fail.
  // Counted only while the broker has granted the presence subscription on
  // this connection; a refusal or failure is over the limit, as nothing
  // connected can be seen.
  const grant = nr && nr.presenceAvailable ? nr.presenceSubscription : null;
  const counted = grant === 'granted';
  const notGranted = grant === 'refused' || grant === 'failed';
  const clients = notGranted
    ? 'critical'
    : !counted
      ? 'none'
      : nr.clientsOnline === 0 && nr.answeredWithPresence24h > 0
        ? 'critical'
        : 'ok';
  out.push({
    id: 'clients',
    label: 'Node-RED clients connected',
    value: counted ? fmt(nr.clientsOnline) : 'Not counted',
    sub: counted
      ? fmt(nr.accountsOnline) + ' accounts, now'
      : grant
        ? 'Presence subscription ' + grant
        : 'Presence messages are not read yet',
    delta: null,
    trend: null,
    trendNote: 'Counted live; no history is kept',
    status: clients,
    phrase: 'Node-RED clients connected',
    statusText: notGranted
      ? 'The broker did not grant the presence subscription'
      : clients === 'critical'
        ? 'None connected, though Node-RED with presence answered commands in the last 24 hours'
        : STATUS_TEXT[clients],
  });

  const share = level(enough ? now.acknowledgedShare : null, THRESHOLDS.acknowledgedShare, true);
  out.push({
    id: 'acknowledged',
    label: 'Commands acknowledged',
    value: percent(now.acknowledgedShare),
    sub: fmt(now.acknowledged) + ' of ' + fmt(now.commands) + ', last ' + h.windowDays + ' days',
    delta:
      now.acknowledgedShare !== null && before.acknowledgedShare !== null
        ? points(now.acknowledgedShare - before.acknowledgedShare) + ' ' + vs
        : null,
    trend: h.daily.map((r) => ({ day: r.day, value: r.acknowledgedShare, text: percent(r.acknowledgedShare) + ' acknowledged' })),
    status: share,
    phrase: 'commands acknowledged',
    statusText: judged(share, now.commands),
  });

  const p95 = level(enough ? msOf(now.p95) : null, THRESHOLDS.p95Ms, false);
  const p95Delta =
    now.p95 && before.p95 && now.p95.ms !== undefined && before.p95.ms !== undefined ? now.p95.ms - before.p95.ms : null;
  out.push({
    id: 'p95',
    label: 'Time to acknowledge, p95',
    value: about(now.p95),
    sub: 'Answered in time only, last ' + h.windowDays + ' days',
    delta: p95Delta === null ? null : signed(p95Delta, ' ms') + ' ' + vs,
    trend: h.daily.map((r) => ({ day: r.day, value: msOf(r.p95), text: 'p95 ' + about(r.p95) })),
    status: p95,
    phrase: 'time to acknowledge',
    statusText: judged(p95, now.commands),
  });

  const problems = level(enough ? now.problemShare : null, THRESHOLDS.problemShare, false);
  out.push({
    id: 'problems',
    label: 'No answer or an error',
    value: percent(now.problemShare),
    sub: fmt(now.problems) + ' commands, last ' + h.windowDays + ' days',
    delta:
      now.problemShare !== null && before.problemShare !== null
        ? points(now.problemShare - before.problemShare) + ' ' + vs
        : null,
    trend: h.daily.map((r) => ({ day: r.day, value: r.problemShare, text: percent(r.problemShare) + ' no answer or an error' })),
    status: problems,
    phrase: 'no answer or an error',
    statusText: judged(problems, now.commands),
  });

  const leftOut = d.leftOutOfDiscovery.total;
  const leftOutShare = d.total ? leftOut / d.total : null;
  const left = level(leftOutShare, THRESHOLDS.leftOutShare, false);
  out.push({
    id: 'left-out',
    label: 'Left out of Alexa discovery',
    value: fmt(leftOut),
    sub: (leftOutShare === null ? 'No devices' : (leftOut ? percent(leftOutShare, 2) + ' of ' : 'None of ') + fmt(d.total) + ' devices') + ', now',
    delta: null,
    trend: null,
    trendNote: 'Counted from the stored devices; no history is kept',
    status: left,
    phrase: 'left out of Alexa discovery',
    statusText: STATUS_TEXT[left],
  });
  return out;
}

/** One line that answers "is the service healthy right now?". */
function summary(list) {
  const critical = list.filter((t) => t.status === 'critical');
  const warning = list.filter((t) => t.status === 'warning');
  const names = (l) => l.map((t) => t.phrase).join(', ');
  if (critical.length) {
    return {
      status: 'critical',
      text: 'Over its limit: ' + names(critical) + '.' + (warning.length ? ' Needs a look: ' + names(warning) + '.' : ''),
    };
  }
  if (warning.length) return { status: 'warning', text: 'Needs a look: ' + names(warning) + '.' };
  return list.some((t) => t.status === 'ok')
    ? { status: 'ok', text: 'Every figure with a limit is inside it.' }
    : { status: 'none', text: 'Not enough data yet to judge.' };
}

module.exports = { THRESHOLDS, tiles, summary, level, about, percent };
