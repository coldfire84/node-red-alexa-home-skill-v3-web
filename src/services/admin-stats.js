'use strict';
const config = require('../config/settings');
///////////////////////////////////////////////////////////////////////////
// Admin statistics: aggregate counts for the superuser statistics page
///////////////////////////////////////////////////////////////////////////
// Counts only: no username, email address, device name or id leaves this
// module (the users and devices pages list those). Accounts are counted in
// one aggregation, devices in one pass over the collection, usage from the
// daily totals (usage.js). In the live app the Refresh analytics task
// (services/tasks/counts.js) counts them and keeps the last result in
// MongoDB (count-results.js), and the page shows it. In preview mode they
// are counted when the page is opened, and kept for ten minutes.
// Each long pass pauses every few items (pacer.js), so other requests are
// answered meanwhile, and stops at its next pause when the app stops. Its
// database reads stop waiting then too, and each has a server time limit.
const {
  createCountStore,
  createOnRequestCount,
  previewGate,
} = require('./count-results');
const {
  createPacer,
  createReads,
  STEPS,
  BATCH_SIZE,
  MAX_TIME_MS,
} = require('./pacer');
const deviceRules = require('./device-rules');
const alexaInventory = require('./alexa-inventory');
const usageModule = require('./usage');
const availabilityFormat = require('./presence-format');

const DAY_MS = 24 * 60 * 60 * 1000;
const CACHE_MS = 10 * 60 * 1000;
const USAGE_DAYS = 30;
// The health tiles compare the last HEALTH_DAYS UTC days (today included)
// with the HEALTH_DAYS before them; the trends compare the last USAGE_DAYS
// with the USAGE_DAYS before, so twice USAGE_DAYS of daily totals are read
const HEALTH_DAYS = 7;
// Outcomes that mean a command got no answer in time or an error: the
// person heard that the device did not respond or failed. Refusals by
// design (a value outside the limits, a PIN asked for) and a Node-RED that
// said it is offline are not counted as problems of the service.
const PROBLEM_OUTCOMES = ['timeout', 'late', 'nodeRedError', 'failed'];
const MONTHS_SHOWN = 24;
const TOP_COMMANDS = 20;
/** Where an account was last seen (accounts.lastSeen.<source>). */
const SOURCES = ['alexa', 'google', 'nodeRed', 'portal'];
const SEEN_BUCKETS = ['today', 'week', 'month', 'quarter', 'older', 'never'];
const DEVICE_THRESHOLDS = [100, 200, 300];
// Active accounts: seen on the current UTC day, or in the last 7 or 30 UTC
// days including today
const ACTIVE_WINDOWS = { day: 0, week: 6, month: 29 };
// Sources that mean someone used the account (Alexa or Google asked for
// something, or a sign-in to the portal); Node-RED messages are automatic
const USER_SOURCES = ['alexa', 'google', 'portal'];
const AUTOMATIC_SOURCES = ['nodeRed'];

/** Mail by lane since start, and the hourly limits (services/mail-budget.js). */
function mailLanes() {
  const budget = require('./mail-budget').shared();
  return {
    perHour: budget.perHour,
    operationalPerHour: budget.operationalPerHour,
    account: Object.assign({}, budget.stats.lanes.account),
    operational: Object.assign({}, budget.stats.lanes.operational),
  };
}

// Stored values outside the published lists are counted together, so text
// typed by a user never reaches the page
const KNOWN_CATEGORIES = new Set(deviceRules.DISPLAY_CATEGORIES);
const KNOWN_CAPABILITIES = new Set(deviceRules.CAPABILITIES);
// The device fields the counts and the rules read (device-rules.js
// problems and alexaDefaults, alexa-inventory.js alexaEligibility)
const DEVICE_FIELDS = {
  _id: 0,
  username: 1,
  endpointId: 1,
  friendlyName: 1,
  description: 1,
  displayCategories: 1,
  capabilities: 1,
  reportState: 1,
  cookie: 1,
  'attributes.temperatureScale': 1,
  'attributes.thermostatModes': 1,
  'attributes.temperatureRange': 1,
  'attributes.colorTemperatureRange': 1,
};
const NONE = '(none)';
const OTHER = '(other)';

/** An aggregation expression: which last-seen bucket a date falls in. */
function seenBucket(field, at) {
  const today = new Date(
    Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate())
  );
  // Whole UTC days, as last-seen dates are days (UTC midnight)
  const since = (days) => new Date(today.getTime() - days * DAY_MS);
  return {
    $switch: {
      branches: [
        { case: { $ne: [{ $type: field }, 'date'] }, then: 'never' },
        { case: { $gte: [field, today] }, then: 'today' },
        { case: { $gte: [field, since(7)] }, then: 'week' },
        { case: { $gte: [field, since(30)] }, then: 'month' },
        { case: { $gte: [field, since(90)] }, then: 'quarter' },
      ],
      default: 'older',
    },
  };
}

const countIf = (condition) => ({ $sum: { $cond: [condition, 1, 0] } });
const uses = (service) => ({
  $in: [service, { $ifNull: ['$activeServices', []] }],
});

async function accountStatsAsync(Account, at, reads = createReads()) {
  const lastSeen = (source) => '$lastSeen.' + source;
  // "any": the latest of the sources
  const fields = { any: { $max: SOURCES.map(lastSeen) } };
  for (const source of SOURCES) fields[source] = lastSeen(source);
  const seenProject = {};
  const group = { _id: null };
  for (const [key, expr] of Object.entries(fields)) {
    seenProject[key] = seenBucket(expr, at);
    for (const bucket of SEEN_BUCKETS) {
      group[key + '_' + bucket] = countIf({ $eq: ['$seen.' + key, bucket] });
    }
  }
  const startOfToday = Date.UTC(
    at.getUTCFullYear(),
    at.getUTCMonth(),
    at.getUTCDate()
  );
  const enabled = { $ne: ['$active', false] };
  const within = (field, days) => ({
    $gte: [field, new Date(startOfToday - days * DAY_MS)],
  });
  const activeCounts = {};
  for (const [window, days] of Object.entries(ACTIVE_WINDOWS)) {
    const used = within('$usedSeen', days);
    const automatic = within('$automaticSeen', days);
    activeCounts['used_' + window] = countIf({ $and: [enabled, used] });
    activeCounts['automatic_' + window] = countIf({
      $and: [enabled, automatic],
    });
    activeCounts['automaticOnly_' + window] = countIf({
      $and: [enabled, automatic, { $not: [used] }],
    });
    activeCounts['any_' + window] = countIf({
      $and: [enabled, { $or: [used, automatic] }],
    });
  }
  const pipeline = [
    // Admin and service accounts are not users of the service
    {
      $match: {
        superuser: { $ne: true },
        admin: { $ne: true },
        type: { $ne: 'service' },
      },
    },
    {
      $project: {
        _id: 0,
        created: 1,
        isVerified: 1,
        active: 1,
        activeServices: 1,
        seen: seenProject,
        addInVersion: 1,
        lastPresenceAt: 1,
        duplicateEmailAt: '$duplicateInstallNotice.sentAt',
        usedSeen: { $max: USER_SOURCES.map(lastSeen) },
        automaticSeen: { $max: AUTOMATIC_SOURCES.map(lastSeen) },
      },
    },
    {
      $facet: {
        totals: [
          {
            $group: {
              _id: null,
              total: { $sum: 1 },
              verified: countIf({ $eq: ['$isVerified', true] }),
              disabled: countIf({ $eq: ['$active', false] }),
              alexa: countIf({
                $and: [uses('Amazon'), { $not: [uses('Google')] }],
              }),
              google: countIf({
                $and: [uses('Google'), { $not: [uses('Amazon')] }],
              }),
              both: countIf({ $and: [uses('Amazon'), uses('Google')] }),
              // Emailed that two copies of one install replace each other
              duplicateEmails: countIf({
                $gte: [
                  '$duplicateEmailAt',
                  new Date(startOfToday - 29 * DAY_MS),
                ],
              }),
              ...activeCounts,
            },
          },
        ],
        created: [
          {
            $group: {
              _id: {
                $cond: [
                  { $eq: [{ $type: '$created' }, 'date'] },
                  { $dateToString: { format: '%Y-%m', date: '$created' } },
                  null,
                ],
              },
              count: { $sum: 1 },
            },
          },
        ],
        seen: [{ $group: group }],
        // Accounts by the add-in version group last reported, in the last
        // 30 days; a value outside the fixed list counts as unknown
        addIn: [
          { $match: { lastPresenceAt: { $gte: new Date(startOfToday - 29 * DAY_MS) } } },
          {
            $group: {
              _id: {
                $cond: [
                  { $in: ['$addInVersion', availabilityFormat.BUCKETS] },
                  '$addInVersion',
                  'unknown',
                ],
              },
              count: { $sum: 1 },
            },
          },
        ],
      },
    },
  ];
  const [result] = await reads.read(
    Account.aggregate(pipeline, { maxTimeMS: MAX_TIME_MS })
  );
  const totals = result.totals[0] || {
    total: 0,
    verified: 0,
    disabled: 0,
    alexa: 0,
    google: 0,
    both: 0,
  };
  const active = {};
  for (const kind of ['used', 'automatic', 'automaticOnly', 'any']) {
    active[kind] = {};
    for (const window of Object.keys(ACTIVE_WINDOWS)) {
      active[kind][window] = totals[kind + '_' + window] || 0;
    }
  }
  const seenCounts = result.seen[0] || {};
  const seen = {};
  for (const key of Object.keys(fields)) {
    seen[key] = {};
    for (const bucket of SEEN_BUCKETS) {
      seen[key][bucket] = seenCounts[key + '_' + bucket] || 0;
    }
  }
  // The last MONTHS_SHOWN months, oldest first; older months summed
  const monthOf = (back) =>
    new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() - back, 1))
      .toISOString()
      .slice(0, 7);
  const firstMonth = monthOf(MONTHS_SHOWN - 1);
  const byMonth = new Map();
  let earlier = 0;
  let unknownCreated = 0;
  for (const row of result.created) {
    if (row._id === null) unknownCreated += row.count;
    else if (row._id < firstMonth) earlier += row.count;
    else byMonth.set(row._id, row.count);
  }
  const months = [];
  for (let back = MONTHS_SHOWN - 1; back >= 0; back--) {
    const month = monthOf(back);
    months.push({ month, count: byMonth.get(month) || 0 });
  }
  return {
    total: totals.total,
    verified: totals.verified,
    unverified: totals.total - totals.verified,
    disabled: totals.disabled,
    // Last 30 days
    duplicateEmails: totals.duplicateEmails || 0,
    linked: {
      alexaOnly: totals.alexa,
      googleOnly: totals.google,
      both: totals.both,
      neither: totals.total - totals.alexa - totals.google - totals.both,
    },
    active,
    createdByMonth: months,
    createdEarlier: earlier,
    createdUnknown: unknownCreated,
    seen,
    // Every group, in the fixed order
    addInVersions: availabilityFormat.BUCKETS.map((version) => {
      const row = (result.addIn || []).find((r) => r._id === version);
      return { version, accounts: row ? row.count : 0 };
    }),
  };
}

/** Nearest-rank percentile of an ascending list. */
function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const index = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)
  );
  return sorted[index];
}

const increment = (map, key, n = 1) => map.set(key, (map.get(key) || 0) + n);
const sortedEntries = (map) =>
  [...map]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || (a.name < b.name ? -1 : 1));

async function deviceStatsAsync(Devices, { signal, reads } = {}) {
  if (!reads) {
    // On its own: its reads settle before it ends
    const own = createReads({ signal });
    try {
      return await deviceStatsAsync(Devices, { signal, reads: own });
    } finally {
      await own.settledAsync();
    }
  }
  const scan = createPacer({ signal, every: STEPS.devices });
  // account -> { devices, alexa: [{ endpointId, reasons, repaired }] }
  const perAccount = new Map();
  const categories = new Map();
  const capabilities = new Map();
  const problemCodes = new Map();
  const reportState = { on: 0, off: 0 };
  let total = 0;
  let withProblems = 0;
  const cursor = Devices.find({}, DEVICE_FIELDS, { maxTimeMS: MAX_TIME_MS })
    .lean()
    .cursor({ batchSize: BATCH_SIZE });
  for await (const device of reads.each(cursor)) {
    total += 1;
    if (scan.due()) await scan.pause();
    let account = perAccount.get(device.username);
    if (!account) {
      account = { devices: 0, alexa: [] };
      perAccount.set(device.username, account);
    }
    account.devices += 1;
    const shown = Array.isArray(device.displayCategories)
      ? [...new Set(device.displayCategories)]
      : [];
    if (shown.length === 0) increment(categories, NONE);
    for (const category of shown) {
      increment(categories, KNOWN_CATEGORIES.has(category) ? category : OTHER);
    }
    const caps = Array.isArray(device.capabilities)
      ? [...new Set(device.capabilities)]
      : [];
    if (caps.length === 0) increment(capabilities, NONE);
    for (const capability of caps) {
      increment(
        capabilities,
        KNOWN_CAPABILITIES.has(capability) ? capability : OTHER
      );
    }
    if (device.reportState === true) reportState.on += 1;
    else reportState.off += 1;
    const codes = new Set(deviceRules.problems(device).map((p) => p.code));
    if (codes.size > 0) withProblems += 1;
    for (const code of codes) increment(problemCodes, code);
    // What Alexa discovery would do with it, kept as a summary: the
    // selection below is the one discovery uses (alexa-inventory.js)
    const { fixes, reasons } = alexaInventory.alexaEligibility(device);
    account.alexa.push({
      endpointId: device.endpointId,
      reasons,
      repaired: fixes.repaired,
    });
  }
  const alexa = {
    sent: 0,
    withDefaults: 0,
    defaults: new Map(),
    invalid: 0,
    reasons: new Map(),
    accountsWithInvalid: 0,
    overLimit: 0,
    accountsOverLimit: 0,
  };
  // One pass over the accounts, with pauses: their sizes, and what Alexa
  // discovery would send for each
  const sizes = [];
  const pass = createPacer({ signal, every: STEPS.deviceAccounts });
  for (const account of perAccount.values()) {
    if (pass.due()) await pass.pause();
    sizes.push(account.devices);
    const { sent, invalid, overLimit } = alexaInventory.selectInventory(
      account.alexa
    );
    alexa.sent += sent.length;
    for (const entry of sent) {
      if (entry.repaired.length > 0) alexa.withDefaults += 1;
      for (const code of entry.repaired) increment(alexa.defaults, code);
    }
    alexa.invalid += invalid.length;
    if (invalid.length > 0) alexa.accountsWithInvalid += 1;
    for (const entry of invalid) {
      for (const code of entry.reasons) increment(alexa.reasons, code);
    }
    alexa.overLimit += overLimit.length;
    if (overLimit.length > 0) alexa.accountsOverLimit += 1;
  }
  // Numbers only: a sort of one number per account is quick
  sizes.sort((a, b) => a - b);
  const over = {};
  for (const threshold of DEVICE_THRESHOLDS) over[threshold] = 0;
  for (const n of sizes) {
    for (const threshold of DEVICE_THRESHOLDS) if (n > threshold) over[threshold] += 1;
  }
  return {
    total,
    accountsWithDevices: sizes.length,
    perAccount: {
      median: percentile(sizes, 50),
      p90: percentile(sizes, 90),
      max: sizes.length ? sizes[sizes.length - 1] : 0,
      over,
    },
    categories: sortedEntries(categories),
    capabilities: sortedEntries(capabilities),
    reportState,
    withProblems,
    problems: sortedEntries(problemCodes),
    sentToAlexa: {
      devices: alexa.sent,
      withDefaults: alexa.withDefaults,
      defaults: sortedEntries(alexa.defaults),
    },
    leftOutOfDiscovery: {
      invalid: alexa.invalid,
      accountsWithInvalid: alexa.accountsWithInvalid,
      reasons: sortedEntries(alexa.reasons),
      overLimit: alexa.overLimit,
      accountsOverLimit: alexa.accountsOverLimit,
      total: alexa.invalid + alexa.overLimit,
    },
  };
}

const read = (doc, path) =>
  path
    .split('.')
    .reduce((v, k) => (v && typeof v === 'object' ? v[k] : undefined), doc);
// Sum of the numbers in an object, at any depth
const sumOf = (object) =>
  Object.values(object || {}).reduce(
    (s, n) => s + (n && typeof n === 'object' ? sumOf(n) : Number(n) || 0),
    0
  );

// Upper bound (ms) of each acknowledgement bucket; Infinity: over 2 s or
// no answer
const BUCKET_BOUNDS = [
  ['lt250', 0, 250],
  ['lt500', 250, 500],
  ['lt1000', 500, 1000],
  ['lt1500', 1000, 1500],
  ['lt2000', 1500, 2000],
  ['over2000', 2000, Infinity],
  ['timeout', 2000, Infinity],
];

/**
 * Approximate percentiles from the bucket counts, as Prometheus'
 * histogram_quantile does: linear within the bucket the rank falls in.
 * Every command sent counts, timeouts included. deadlineMs is how long
 * the platform waits (Alexa 1.5 s): anything past it is one open bucket,
 * because the person was already told the device did not respond.
 * { ms }, or { over: deadline } when the rank falls past it; null with no
 * counts.
 */
function approximatePercentile(latency, p, deadlineMs = 2000) {
  const total = BUCKET_BOUNDS.reduce((s, b) => s + (latency[b[0]] || 0), 0);
  if (!total) return null;
  const rank = (p / 100) * total;
  let below = 0;
  for (const [field, low, high] of BUCKET_BOUNDS) {
    const n = latency[field] || 0;
    if (low >= deadlineMs) break;
    if (n > 0 && below + n >= rank) {
      if (high === Infinity) return { over: low };
      const ms = Math.round(low + ((rank - below) / n) * (high - low));
      return ms > deadlineMs ? { over: deadlineMs } : { ms };
    }
    below += n;
  }
  return { over: deadlineMs };
}
const SEPARATOR = '|';

/**
 * Command totals of one day: all, acknowledged, problems, and the latency
 * bucket counts of each platform (keys "<platform>.<bucket>"), from which
 * healthOf takes the answers that came in time.
 */
function dayTotals(doc) {
  const totals = { commands: 0, acknowledged: 0, problems: 0, latency: {} };
  for (const platform of usageModule.PLATFORMS) {
    for (const field of usageModule.LATENCY_FIELDS) totals.latency[platform + '.' + field] = 0;
  }
  if (!doc) return totals;
  for (const platform of usageModule.PLATFORMS) {
    const names = read(doc, 'commands.' + platform) || {};
    for (const byOutcome of Object.values(names)) {
      totals.commands += sumOf(byOutcome);
      totals.acknowledged += Number(byOutcome && byOutcome.success) || 0;
      for (const outcome of PROBLEM_OUTCOMES) {
        totals.problems += Number(byOutcome && byOutcome[outcome]) || 0;
      }
    }
    const latency = read(doc, 'latency.' + platform) || {};
    for (const field of usageModule.LATENCY_FIELDS) {
      totals.latency[platform + '.' + field] += Number(latency[field]) || 0;
    }
  }
  return totals;
}

function addTotals(target, source) {
  target.commands += source.commands;
  target.acknowledged += source.acknowledged;
  target.problems += source.problems;
  for (const field of Object.keys(source.latency)) {
    target.latency[field] = (target.latency[field] || 0) + source.latency[field];
  }
  return target;
}

/**
 * Approximate percentile of the answers that came in time, across the
 * platforms, from per-platform bucket counts ("<platform>.<bucket>").
 * A bucket is in time when it starts before the platform's deadline. One
 * that ends after it (a deadline set between bucket limits, such as Alexa
 * at 1.2 s) holds answers up to the deadline only, so a rank that falls in
 * it reads as the deadline itself: never below what was measured, never
 * past what was in time. Elsewhere it is linear within the bucket, as
 * approximatePercentile. { ms }, or null with no answer in time.
 */
function inTimePercentile(latency, p, deadlines) {
  const parts = [];
  for (const platform of usageModule.PLATFORMS) {
    const deadline = deadlines[platform];
    for (const [field, low, high] of BUCKET_BOUNDS) {
      if (high === Infinity || low >= deadline) continue;
      const n = Number(latency[platform + '.' + field]) || 0;
      if (n === 0) continue;
      // The platforms' counts for the same range are one bucket, so a rank
      // is placed across all of it, not within one platform's share
      const top = Math.min(high, deadline);
      const same = parts.find((x) => x.low === low && x.high === top);
      if (same) {
        same.n += n;
        same.capped = same.capped || high > deadline;
      } else parts.push({ low, high: top, capped: high > deadline, n });
    }
  }
  const total = parts.reduce((s, x) => s + x.n, 0);
  if (!total) return null;
  parts.sort((x, y) => x.low - y.low || x.high - y.high);
  const rank = (p / 100) * total;
  let below = 0;
  for (const part of parts) {
    if (below + part.n >= rank) {
      if (part.capped) return { ms: part.high };
      return { ms: Math.round(part.low + ((rank - below) / part.n) * (part.high - part.low)) };
    }
    below += part.n;
  }
  const last = parts[parts.length - 1];
  return { ms: last.high };
}

/**
 * The health figures of a run of days: the share acknowledged, the share
 * with no answer or an error, and the approximate p95 time to answer,
 * across both platforms. The p95 covers only answers that came before the
 * platform stopped waiting (DEADLINE_MS: Alexa 1.5 s, Google 2 s by
 * default); late answers and no answers count in the problem share
 * instead. Shares are null with no commands; the p95 is null with no
 * answer in time. deadlines: for tests, as DEADLINE_MS.
 */
function healthOf(totals, deadlines = usageModule.DEADLINE_MS) {
  const { commands, acknowledged, problems, latency } = totals;
  return {
    commands,
    acknowledged,
    problems,
    acknowledgedShare: commands ? acknowledged / commands : null,
    problemShare: commands ? problems / commands : null,
    p95: inTimePercentile(latency, 95, deadlines),
  };
}

async function usageStatsAsync(UsageDay, at, reads = createReads()) {
  const days = [];
  for (let i = USAGE_DAYS - 1; i >= 0; i--) {
    days.push(usageModule.dayOf(new Date(at.getTime() - i * DAY_MS)));
  }
  // The USAGE_DAYS before the ones shown, for the comparisons
  const previousDays = [];
  for (let i = 2 * USAGE_DAYS - 1; i >= USAGE_DAYS; i--) {
    previousDays.push(usageModule.dayOf(new Date(at.getTime() - i * DAY_MS)));
  }
  const docs = await reads.read(
    UsageDay.find(
      { _id: { $gte: previousDays[0], $lte: days[days.length - 1] } },
      null,
      { maxTimeMS: MAX_TIME_MS }
    ).lean()
  );
  const byDay = new Map(docs.map((d) => [String(d._id), d]));
  const platforms = usageModule.PLATFORMS;
  const blank = (fields) => Object.fromEntries(fields.map((f) => [f, 0]));
  const out = {
    days: [],
    daysWithData: 0,
    commands: blank(platforms),
    outcomes: {},
    latency: {},
    latencyApprox: {},
    deadlines: Object.assign({}, usageModule.DEADLINE_MS),
    discovery: {},
    notifications: {},
    stateReports: 0,
    top: [],
  };
  for (const platform of platforms) {
    out.outcomes[platform] = blank(usageModule.OUTCOMES);
    out.latency[platform] = blank(usageModule.LATENCY_FIELDS);
    out.discovery[platform] = blank(['calls', 'devices', 'leftOut']);
    out.notifications[platform] = blank(usageModule.NOTIFICATION_OUTCOMES);
  }
  const addAll = (target, source) => {
    for (const key of Object.keys(target)) {
      target[key] += Number(source && source[key]) || 0;
    }
  };
  const top = new Map();
  const acknowledged = new Map();
  for (const day of days) {
    const doc = byDay.get(day);
    const row = { day };
    for (const platform of platforms) {
      row[platform] = sumOf(read(doc, 'commands.' + platform));
    }
    out.days.push(row);
    if (!doc) continue;
    out.daysWithData += 1;
    out.stateReports += Number(read(doc, 'stateReports.received')) || 0;
    for (const platform of platforms) {
      out.commands[platform] += row[platform];
      addAll(out.latency[platform], read(doc, 'latency.' + platform));
      addAll(out.discovery[platform], read(doc, 'discovery.' + platform));
      addAll(
        out.notifications[platform],
        read(doc, 'notifications.' + platform)
      );
      const names = read(doc, 'commands.' + platform) || {};
      for (const [name, byOutcome] of Object.entries(names)) {
        addAll(out.outcomes[platform], byOutcome);
        increment(top, platform + SEPARATOR + name, sumOf(byOutcome));
        increment(
          acknowledged,
          platform + SEPARATOR + name,
          Number(byOutcome && byOutcome.success) || 0
        );
      }
    }
  }
  out.top = sortedEntries(top)
    .slice(0, TOP_COMMANDS)
    .map(({ name, count }) => {
      const at = name.indexOf(SEPARATOR);
      return {
        platform: name.slice(0, at),
        name: usageModule.displayName(name.slice(at + 1)),
        count,
        acknowledged: acknowledged.get(name) || 0,
      };
    });
  // The previous period: commands per platform, for the trends
  out.previous = { days: USAGE_DAYS, daysWithData: 0, commands: blank(platforms) };
  for (const day of previousDays) {
    const doc = byDay.get(day);
    if (!doc) continue;
    out.previous.daysWithData += 1;
    for (const platform of platforms) {
      out.previous.commands[platform] += sumOf(read(doc, 'commands.' + platform));
    }
  }
  // Health: each day's figures (the sparklines), and the last HEALTH_DAYS
  // against the HEALTH_DAYS before them
  const totalsOf = (list) =>
    list.reduce((sum, day) => addTotals(sum, dayTotals(byDay.get(day))), dayTotals(null));
  const allDays = previousDays.concat(days);
  out.health = {
    windowDays: HEALTH_DAYS,
    current: healthOf(totalsOf(allDays.slice(-HEALTH_DAYS))),
    previous: healthOf(totalsOf(allDays.slice(-2 * HEALTH_DAYS, -HEALTH_DAYS))),
    daily: days.map((day) => Object.assign({ day }, healthOf(dayTotals(byDay.get(day))))),
  };
  for (const platform of platforms) {
    const deadline = usageModule.DEADLINE_MS[platform];
    out.latencyApprox[platform] = {
      p50: approximatePercentile(out.latency[platform], 50, deadline),
      p95: approximatePercentile(out.latency[platform], 95, deadline),
      p99: approximatePercentile(out.latency[platform], 99, deadline),
    };
  }
  return out;
}

/**
 * The statistics. models(): { Account, Devices, UsageDay };
 * nodeRedClients: node-red-clients.js (counted live, not kept); now(): the
 * clock, a Date; store: where the last count is kept (count-results.js).
 */
// The admin and service accounts (services/admin-role.js): how many admin
// accounts there are, how many admin or service accounts hold devices,
// links or tokens, or (admin accounts) a broker password or the superuser
// flag, and how many accounts have a type and a superuser flag that
// disagree (the service account has both, every other account neither).
// Counts only; the last two should be 0
async function roleStatsAsync(Account, Devices) {
  // A count made without the account queries (a stand-in model) has none
  if (
    typeof Account.find !== 'function' ||
    typeof Account.countDocuments !== 'function' ||
    typeof Devices.exists !== 'function'
  )
    return null;
  const role = require('./admin-role');
  const OAuth = require('../models/oauth');
  const AlexaAuth = require('../models/alexa-auth');
  const or = [{ admin: true }, { type: 'service' }];
  if (config.get().MQTT_USER) or.push({ username: config.get().MQTT_USER });
  const operators = await Account.find({ $or: or })
    .select('_id username admin type superuser password mqttPass')
    .limit(1000)
    .lean();
  let admins = 0;
  let holding = 0;
  for (const a of operators) {
    const adminAccount = a.admin === true && !role.isServiceAccount(a);
    if (role.hasAdminFlag(a)) admins += 1;
    const broker =
      adminAccount &&
      (a.superuser === true ||
        (typeof a.password === 'string' && a.password !== '') ||
        (typeof a.mqttPass === 'string' && a.mqttPass !== ''));
    const held = await Promise.all([
      Devices.exists({ username: a.username }),
      OAuth.GrantCode.exists({ user: a._id }),
      OAuth.AccessToken.exists({ user: a._id }),
      OAuth.RefreshToken.exists({ user: a._id }),
      AlexaAuth.AlexaAuthGrantCode.exists({ user: a._id }),
    ]);
    if (broker || held.some(Boolean)) holding += 1;
  }
  const typeMismatch = await Account.countDocuments({
    $or: [
      { type: 'service', superuser: { $ne: true } },
      { type: { $ne: 'service' }, superuser: true },
    ],
  });
  return { admins, holding, typeMismatch };
}

function createAdminStats({
  models,
  nodeRedClients,
  addInVersions,
  duplicateInstalls,
  now,
  cacheMs,
  store = createCountStore({ id: 'statistics' }),
  gate,
} = {}) {
  const settings = {
    now: now || (() => new Date()),
    cacheMs: cacheMs === undefined ? CACHE_MS : cacheMs,
  };

  /** Counts everything; stops at its next pause when signal is aborted. */
  async function computeAsync({ signal } = {}) {
    const { Account, Devices, UsageDay, RefreshToken, AccessToken } = models();
    const at = settings.now();
    const started = Date.now();
    const reads = createReads({ signal });
    // Every part settles before the count ends, so a failed query never
    // leaves the device scan running past the count (or past shutdown).
    // After a stop the reads still going get a short while to settle
    let parts;
    try {
      parts = await Promise.allSettled([
        accountStatsAsync(Account, at, reads),
        deviceStatsAsync(Devices, { signal, reads }),
        usageStatsAsync(UsageDay, at, reads),
        roleStatsAsync(Account, Devices),
        require('./analytics').collectAsync({ UsageDay, at, reads }),
        RefreshToken && AccessToken
          ? require('./oauth-stats').oauthStatsAsync({ RefreshToken, AccessToken, Account }, at, reads)
          : null,
      ]);
    } finally {
      await reads.settledAsync();
    }
    const failed = parts.find((p) => p.status === 'rejected');
    if (failed) throw failed.reason;
    const [accounts, devices, usage, roles, analytics, oauth] = parts.map((p) => p.value);
    return {
      computedAt: at,
      computeMs: Date.now() - started,
      accounts,
      devices,
      usage,
      roles,
      analytics,
      oauth,
    };
  }

  // Preview mode: counted when the page is opened
  const onRequest = createOnRequestCount({
    name: 'Admin Stats',
    countAsync: ({ signal }) => computeAsync({ signal }),
    clock: () => settings.now(),
    cacheMs: () => settings.cacheMs,
    gate,
  });

  /**
   * Counted when asked (preview mode), kept for cacheMs; refresh counts
   * again. Once stopped with nothing counted: { unavailable: true }.
   */
  async function getAsync({ refresh = false } = {}) {
    const { value, fresh, unavailable } = await onRequest.getAsync({
      refresh,
    });
    if (unavailable) return { unavailable: true };
    return withLive(value, !fresh);
  }

  /**
   * The count of the Refresh analytics task: counts, and keeps the result
   * when live() is still true. Resolves the run's summary, numbers only.
   */
  async function countAndSaveAsync({ signal, live = () => true, runId } = {}) {
    // The broker access is checked again with each run, so the figure on
    // Service analytics is current after a script has changed the ACLs
    // (services/broker-acls.js); a failed check shows as Not checked. It
    // stops with the run.
    await require('./broker-acls').recheckAccessAsync({ signal });
    const value = await computeAsync({ signal });
    if (live()) await store.saveAsync({ at: value.computedAt, value, runId });
    return {
      accounts: value.accounts.total,
      devices: value.devices.total,
      countMs: value.computeMs,
    };
  }

  /** The stored result with the live figures, or null when none is stored. */
  async function storedAsync() {
    const stored = await store.readAsync();
    return stored ? withLive(stored.value, true) : null;
  }

  function withLive(value, fromCache) {
    return Object.assign({}, value, {
      fromCache,
      nodeRed: nodeRedClients ? nodeRedClients.summary() : null,
      // Whether add-in versions are recorded (the flag notice-recording)
      addInRecording: addInVersions ? addInVersions.summary().enabled : null,
      // Two copies of one install replacing each other: counts since start
      duplicates: duplicateInstalls ? duplicateInstalls.summary() : null,
      // Availability whose client ID names another account, dropped
      availabilityOtherAccount: require('./mqtt-inbound').stats.otherAccount,
      // The service's availability message as this process last published
      // it (services/platform-availability.js)
      platformAvailability: require('./platform-availability').record(),
      // Whether start-up wrote the availability ACL (services/broker-acls.js)
      availabilityAcl: require('./broker-acls').availabilityState(),
      // Whether accounts have only the narrow broker access, and the
      // superusers other than the service account (services/broker-acls.js)
      brokerAccess: require('./broker-acls').accessState(),
      brokerSuperusers: require('./broker-acls').superuserCount(),
      // Account emails sent, failed and held back by the limits, and all
      // mail by lane: let through and held back by the hourly ceiling
      // (services/account-mail.js, services/mail-budget.js)
      accountMail: Object.assign({}, require('./account-mail').stats),
      mailLanes: mailLanes(),
    });
  }

  return {
    settings,
    store,
    getAsync,
    countAndSaveAsync,
    storedAsync,
    clearCache: onRequest.clear,
    computeAsync,
    stopAsync: onRequest.stopAsync,
  };
}

const defaultStats = createAdminStats({
  models: () => ({
    Account: require('../models/account'),
    Devices: require('../models/devices'),
    UsageDay: require('../models/usage-day'),
    // The per-account days (activity.js), for the busiest accounts
    accountDays: () => require('mongoose').connection.collection('accountdays'),
    // The OAuth clients' tokens, for OAuth services
    RefreshToken: require('../models/oauth').RefreshToken,
    AccessToken: require('../models/oauth').AccessToken,
  }),
  nodeRedClients: require('./node-red-clients'),
  addInVersions: require('./add-in-versions'),
  duplicateInstalls: require('./duplicate-installs'),
  // One preview count at a time, this one or Unused accounts
  gate: previewGate,
});

module.exports = Object.assign(defaultStats, {
  createAdminStats,
  SOURCES,
  SEEN_BUCKETS,
  DEVICE_THRESHOLDS,
  ACTIVE_WINDOWS,
  CACHE_MS,
  HEALTH_DAYS,
  PROBLEM_OUTCOMES,
  approximatePercentile,
  deviceStatsAsync,
  dayTotals,
  healthOf,
  inTimePercentile,
});
