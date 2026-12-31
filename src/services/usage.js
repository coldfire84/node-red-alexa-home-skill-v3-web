'use strict';
///////////////////////////////////////////////////////////////////////////
// Anonymous daily usage totals
///////////////////////////////////////////////////////////////////////////
// Counts what the service does, per UTC day, for the admin statistics page.
// Counts only: nothing here is linked to an account or a device, and no
// names, ids or values are stored. Command names are counted only when
// they are on the lists of directives and commands the service supports
// (ALEXA_DIRECTIVES, GOOGLE_COMMANDS); any other name counts as "other".
// Commands from superusers, admin and service accounts and from disabled
// accounts are not counted.
// A retry of the same Alexa messageId or Google requestId (and device)
// within DEDUPE_MS counts once.
//
// Counts are kept in memory and written once a minute (and on shutdown) as
// one $inc upsert per day into the usagedays collection, one document per
// UTC day, _id "YYYY-MM-DD". $inc adds up, so several web processes
// writing the same day give the sum of their counts. A crash loses at
// most the last minute. While MongoDB cannot be written, counts are kept
// for at most MAX_PENDING_DAYS days (older days are dropped). A TTL index
// on "day" (created at start-up)
// removes documents RETENTION_DAYS after their day.
//
// Stored fields, and the OpenTelemetry metric each maps to (METRICS):
//   commands.<platform>.<command>.<outcome>  smarthome.commands
//       counter {platform, command, outcome}
//   latency.<platform>.<bucket>              smarthome.command.ack.duration
//       histogram (ms) {platform}; buckets lt250 ... lt2000, over2000,
//       timeout (no answer within 2 s). The time is from publishing the
//       command to the web app receiving Node-RED's answer, as the web
//       app sees it: not end to end (the Lambda or Google's hop is not
//       included).
//
// Deadlines (DEADLINE_MS): an Alexa command is answered through the
// Lambda, which stops waiting after 1.5 s (ALEXA_COMMAND_DEADLINE_MS), so
// an acknowledgement at or after that counts as "late", not success: the
// person was already told the device is not responding. (At 1.5 s exactly
// it is in the 1.5 to 2 s bucket, the first one past the deadline.)
// Google commands keep the web app's own 2 s limit.
//   discovery.<platform>.calls               smarthome.discovery.requests
//   discovery.<platform>.devices|leftOut     smarthome.discovery.devices
//       counter {platform, result: sent | left_out}
//   notifications.<platform>.<outcome>       smarthome.device_changes.notifications
//   stateReports.received                    smarthome.state_reports
const mongoose = require('mongoose');
const logger = require('../loaders/logger');

const PLATFORMS = ['alexa', 'google'];
/** How a command ended. */
const OUTCOMES = [
  'success', // Node-RED acknowledged it
  'nodeRedError', // Node-RED answered that it failed
  'timeout', // no answer in time
  'late', // answered after the platform stopped waiting (Alexa: 1.5 s)
  'bridgeOffline', // answered at once: the account's Node-RED is offline
  'deviceOffline', // answered at once: no online install has the device
  'notAnswering', // answered at once: the account's Node-RED is not answering
  'invalidValue', // refused before sending: outside the device's limits
  'challenge', // Google asked for a PIN or a confirmation first
  'failed', // refused or failed in the service itself
];
/** Acknowledgement time buckets: upper bound in ms and field name. */
const LATENCY_BUCKETS = [
  [250, 'lt250'],
  [500, 'lt500'],
  [1000, 'lt1000'],
  [1500, 'lt1500'],
  [2000, 'lt2000'],
];
const LATENCY_FIELDS = LATENCY_BUCKETS.map((b) => b[1]).concat([
  'over2000', // answered, but after 2 s
  'timeout',
]);
const NOTIFICATION_OUTCOMES = ['sent', 'failed', 'skipped'];
const RETENTION_DAYS = 400;
const TTL_INDEX = 'usagedays_day_ttl';
/** A whole number of ms from the environment, or the fallback. */
function msFromEnv(value, fallback) {
  const ms = Number(value);
  return value !== undefined &&
    String(value).trim() !== '' &&
    Number.isInteger(ms) &&
    ms > 0
    ? ms
    : fallback;
}
/** How long each platform waits for an answer (see the comment above). */
const DEADLINE_MS = {
  alexa: msFromEnv(process.env.ALEXA_COMMAND_DEADLINE_MS, 1500),
  google: 2000,
};
// Retries of one request (same messageId or requestId) count once. When
// more requests than DEDUPE_MAX arrive within DEDUPE_MS, the oldest are
// forgotten first.
const DEDUPE_MS = 10 * 60 * 1000;
const DEDUPE_MAX = 50000;
// Days of counts kept in memory while MongoDB cannot be written
const MAX_PENDING_DAYS = 31;

/** OpenTelemetry names for the stored totals (see the comment above). */
const METRICS = {
  commands: {
    name: 'smarthome.commands',
    instrument: 'counter',
    attributes: ['platform', 'command', 'outcome'],
  },
  latency: {
    name: 'smarthome.command.ack.duration',
    instrument: 'histogram',
    unit: 'ms',
    attributes: ['platform'],
    boundaries: [250, 500, 1000, 1500, 2000],
  },
  discoveryCalls: {
    name: 'smarthome.discovery.requests',
    instrument: 'counter',
    attributes: ['platform'],
  },
  discoveryDevices: {
    name: 'smarthome.discovery.devices',
    instrument: 'counter',
    attributes: ['platform', 'result'],
  },
  notifications: {
    name: 'smarthome.device_changes.notifications',
    instrument: 'counter',
    attributes: ['platform', 'outcome'],
  },
  stateReports: { name: 'smarthome.state_reports', instrument: 'counter' },
};
const OTHER = 'other';

// The Alexa directives the service handles (routes/alexa.js /command2,
// services/func-alexa.js), by interface, from Amazon's interface
// references (developer.amazon.com/en-US/docs/alexa/device-apis/
// alexa-<interface>.html). Only the interfaces discovery declares.
const ALEXA_DIRECTIVES = {
  BrightnessController: ['SetBrightness', 'AdjustBrightness'],
  ChannelController: ['ChangeChannel', 'SkipChannels'],
  ColorController: ['SetColor'],
  ColorTemperatureController: [
    'SetColorTemperature',
    'IncreaseColorTemperature',
    'DecreaseColorTemperature',
  ],
  InputController: ['SelectInput'],
  LockController: ['Lock', 'Unlock'],
  PercentageController: ['SetPercentage', 'AdjustPercentage'],
  PlaybackController: [
    'Play',
    'Pause',
    'Stop',
    'StartOver',
    'Previous',
    'Next',
    'Rewind',
    'FastForward',
  ],
  PowerController: ['TurnOn', 'TurnOff'],
  RangeController: ['SetRangeValue', 'AdjustRangeValue'],
  SceneController: ['Activate', 'Deactivate'],
  Speaker: ['SetVolume', 'AdjustVolume', 'SetMute'],
  StepSpeaker: ['AdjustVolume', 'SetMute'],
  ThermostatController: [
    'SetTargetTemperature',
    'AdjustTargetTemperature',
    'SetThermostatMode',
    'ResumeSchedule',
  ],
};
// The Google commands of the traits SYNC declares (services/func-ghome.js
// gHomeReplaceCapability), from Google's trait references
// (developers.home.google.com/cloud-to-cloud/traits/<trait>), without the
// "action.devices.commands." prefix. MediaState has no commands.
const GOOGLE_COMMANDS = [
  'OnOff', // OnOff
  'BrightnessAbsolute', // Brightness
  'BrightnessRelative',
  'ColorAbsolute', // ColorSetting
  'selectChannel', // Channel
  'relativeChannel',
  'returnChannel',
  'LockUnlock', // LockUnlock
  'SetInput', // InputSelector
  'NextInput',
  'PreviousInput',
  'ActivateScene', // Scene
  'setVolume', // Volume
  'volumeRelative',
  'mute',
  'ThermostatTemperatureSetpoint', // TemperatureSetting
  'ThermostatTemperatureSetRange',
  'ThermostatSetMode',
  'TemperatureRelative',
  'OpenClose', // OpenClose
  'OpenCloseRelative',
  'SetFanSpeed', // FanSpeed
  'SetFanSpeedRelativeSpeed',
  'Reverse',
];
/** The names counted per platform; anything else counts as "other". */
const KNOWN_NAMES = {
  alexa: new Set(
    [].concat(
      ...Object.entries(ALEXA_DIRECTIVES).map(([iface, names]) =>
        names.map((name) => iface + ':' + name)
      )
    )
  ),
  google: new Set(GOOGLE_COMMANDS),
};
/** The name to count: the name when it is known for the platform, or "other". */
const knownName = (platform, name) =>
  KNOWN_NAMES[platform] && KNOWN_NAMES[platform].has(name) ? name : OTHER;
const DAY_MS = 24 * 60 * 60 * 1000;

const dayOf = (date) => date.toISOString().slice(0, 10);

const NAME_PART = /^[A-Za-z][A-Za-z0-9]{0,39}$/;
/**
 * The name counted for an Alexa directive: its interface without "Alexa."
 * and its name, joined by ":" (field names cannot contain dots), for
 * example "PowerController:TurnOn". "other" for a directive not in
 * ALEXA_DIRECTIVES.
 */
function alexaName(header) {
  const namespace = header && header.namespace;
  const name = header && header.name;
  if (typeof namespace !== 'string' || !NAME_PART.test(name || '')) {
    return OTHER;
  }
  const parts = namespace.split('.');
  if (parts[0] !== 'Alexa' || parts.length > 2) return OTHER;
  const iface = parts[1] || 'Alexa';
  return NAME_PART.test(iface) ? knownName('alexa', iface + ':' + name) : OTHER;
}

/**
 * The name counted for a Google command: "OnOff" for
 * action.devices.commands.OnOff; "other" for one not in GOOGLE_COMMANDS.
 */
function googleName(command) {
  const match = /^action\.devices\.commands\.([A-Za-z][A-Za-z0-9]{0,39})$/.exec(
    typeof command === 'string' ? command : ''
  );
  return match ? knownName('google', match[1]) : OTHER;
}

/** How a counted name reads on the page: PowerController.TurnOn. */
const displayName = (name) => String(name).replace(/:/g, '.');

function latencyField(ms) {
  for (const [limit, field] of LATENCY_BUCKETS) if (ms < limit) return field;
  return 'over2000';
}

/**
 * A usage counter. options.collection: a function returning the MongoDB
 * collection to write to; options.now: the clock.
 */
function createUsage(options = {}) {
  const settings = {
    flushIntervalMs: 60 * 1000,
    dedupeMax: DEDUPE_MAX,
    maxPendingDays: MAX_PENDING_DAYS,
    deadlines: DEADLINE_MS,
    now: () => new Date(),
    collection: () => mongoose.connection.collection('usagedays'),
  };
  Object.assign(settings, options);
  // day -> Map of field path -> count, not yet written
  let pending = new Map();
  let timer = null;
  // The flush writing now, and the one waiting to run after it
  let writing = null;
  let queued = null;
  // request key -> time (ms) until which a repeat is not counted, oldest
  // first (each key is added at the end)
  const recent = new Map();

  // False for a key already counted within DEDUPE_MS
  function firstTime(key) {
    if (!key) return true;
    const time = settings.now().getTime();
    // Forget expired keys, from the oldest end
    for (const [k, until] of recent) {
      if (until > time) break;
      recent.delete(k);
    }
    if (recent.has(key)) return false;
    // Full: forget the oldest
    for (const k of recent.keys()) {
      if (recent.size < settings.dedupeMax) break;
      recent.delete(k);
    }
    recent.set(key, time + DEDUPE_MS);
    return true;
  }

  function add(path, n = 1) {
    if (!(n > 0)) return;
    const day = dayOf(settings.now());
    let counts = pending.get(day);
    if (!counts) {
      counts = new Map();
      pending.set(day, counts);
    }
    counts.set(path, (counts.get(path) || 0) + n);
  }

  /**
   * Count one command. latencyMs: time to the answer from Node-RED, when
   * there was one. key: the request's id (Alexa messageId, Google
   * requestId and device), so a retry counts once.
   */
  function command(platform, name, outcome, latencyMs, key) {
    if (!PLATFORMS.includes(platform) || !OUTCOMES.includes(outcome)) return;
    if (!firstTime(key && platform + ':' + key)) return;
    // Only known names become part of a field path
    const counted = knownName(platform, name);
    add('commands.' + platform + '.' + counted + '.' + outcome);
    if (outcome === 'timeout') add('latency.' + platform + '.timeout');
    else if (typeof latencyMs === 'number' && latencyMs >= 0) {
      add('latency.' + platform + '.' + latencyField(latencyMs));
    }
  }

  /**
   * Count a command waiting for Node-RED (an ongoingCommands entry with a
   * usage field, from forUser().tracker) once, when it ends.
   */
  function settle(waiting, outcome) {
    const usage = waiting && waiting.usage;
    if (!usage || usage.counted) return;
    usage.counted = true;
    const answered = outcome === 'success' || outcome === 'nodeRedError';
    const latencyMs =
      answered && typeof waiting.timestamp === 'number'
        ? settings.now().getTime() - waiting.timestamp
        : undefined;
    // After the platform stopped waiting, the person heard a failure
    const deadline = settings.deadlines[usage.platform];
    const late =
      latencyMs !== undefined &&
      deadline !== undefined &&
      latencyMs >= deadline;
    command(
      usage.platform,
      usage.name,
      late ? 'late' : outcome,
      latencyMs,
      usage.key
    );
  }

  /** Whether an account's activity is counted: not a superuser, admin or service account, not disabled. */
  function countable(user) {
    return (
      Boolean(user) &&
      user.superuser !== true &&
      user.admin !== true &&
      user.type !== 'service' &&
      user.active !== false
    );
  }

  /** Counting for a request by user; does nothing for accounts not counted. */
  function forUser(user) {
    const counted = countable(user);
    return {
      command: (platform, name, outcome, key) =>
        counted && command(platform, name, outcome, undefined, key),
      discovery: (platform, counts, key) =>
        counted && discovery(platform, counts, key),
      /** The usage field of an ongoingCommands entry. */
      tracker: (platform, name, key) =>
        counted ? { platform, name, key } : undefined,
    };
  }

  /** A discovery (Alexa) or SYNC (Google) answered with devices, leaving out leftOut. */
  function discovery(platform, { devices = 0, leftOut = 0 } = {}, key) {
    if (!PLATFORMS.includes(platform)) return;
    if (!firstTime(key && 'discovery:' + platform + ':' + key)) return;
    add('discovery.' + platform + '.calls');
    add('discovery.' + platform + '.devices', devices);
    add('discovery.' + platform + '.leftOut', leftOut);
  }

  /** A device change notification to Alexa or Google and how it went. */
  function notification(platform, outcome) {
    if (!PLATFORMS.includes(platform)) return;
    if (!NOTIFICATION_OUTCOMES.includes(outcome)) outcome = 'failed';
    add('notifications.' + platform + '.' + outcome);
  }

  /** A state report from an account's Node-RED (not the service account). */
  function stateReport(username) {
    if (username && username === process.env.MQTT_USER) return;
    add('stateReports.received');
  }

  async function writeAsync() {
    const batch = pending;
    pending = new Map();
    for (const [day, counts] of batch) {
      const inc = {};
      for (const [path, n] of counts) inc[path] = n;
      try {
        await settings
          .collection()
          .updateOne(
            { _id: day },
            { $inc: inc, $setOnInsert: { day: new Date(day + 'T00:00:00Z') } },
            { upsert: true }
          );
      } catch (e) {
        // Kept for the next flush
        for (const [path, n] of counts) {
          let again = pending.get(day);
          if (!again) {
            again = new Map();
            pending.set(day, again);
          }
          again.set(path, (again.get(path) || 0) + n);
        }
        logger.log('warn', '[Usage] Could not write daily totals', {
          error: e.message,
        });
      }
    }
    dropOldDays();
  }

  // Keeps at most maxPendingDays days waiting to be written (oldest dropped)
  function dropOldDays() {
    if (pending.size <= settings.maxPendingDays) return;
    const days = [...pending.keys()].sort();
    const dropped = days.slice(0, days.length - settings.maxPendingDays);
    for (const day of dropped) pending.delete(day);
    logger.log(
      'warn',
      '[Usage] Dropped daily totals that could not be written',
      {
        days: dropped.length,
      }
    );
  }

  /** Create the TTL index that removes days after RETENTION_DAYS. */
  async function ensureIndexAsync() {
    try {
      await settings.collection().createIndex(
        { day: 1 },
        {
          name: TTL_INDEX,
          expireAfterSeconds: (RETENTION_DAYS * DAY_MS) / 1000,
        }
      );
      return true;
    } catch (e) {
      logger.log('warn', '[Usage] Could not create the retention index', {
        error: e.message,
      });
      return false;
    }
  }

  /**
   * Write the pending counts. One flush runs at a time; a flush asked for
   * while one runs waits for it, and at most one waits (it writes
   * everything pending when it starts).
   */
  function flushAsync() {
    if (!writing) {
      writing = writeAsync()
        .catch(() => {})
        .finally(() => {
          writing = null;
        });
      return writing;
    }
    if (!queued) {
      queued = writing.then(() => {
        queued = null;
        return flushAsync();
      });
    }
    return queued;
  }

  function start() {
    if (timer) return;
    timer = setInterval(() => {
      if (pending.size > 0) flushAsync();
    }, settings.flushIntervalMs);
    if (timer.unref) timer.unref();
  }

  /** Stop the timer and write what is pending (on shutdown). */
  async function stopAsync() {
    if (timer) clearInterval(timer);
    timer = null;
    await flushAsync();
  }

  /** The counts not yet written, as { day: { path: n } } (for tests). */
  function pendingCounts() {
    const out = {};
    for (const [day, counts] of pending) out[day] = Object.fromEntries(counts);
    return out;
  }

  return {
    settings,
    command,
    settle,
    countable,
    forUser,
    discovery,
    ensureIndexAsync,
    notification,
    stateReport,
    flushAsync,
    start,
    stopAsync,
    pendingCounts,
  };
}

module.exports = Object.assign(createUsage(), {
  createUsage,
  alexaName,
  googleName,
  displayName,
  dayOf,
  PLATFORMS,
  OUTCOMES,
  LATENCY_FIELDS,
  NOTIFICATION_OUTCOMES,
  RETENTION_DAYS,
  TTL_INDEX,
  DEDUPE_MS,
  ALEXA_DIRECTIVES,
  GOOGLE_COMMANDS,
  MAX_PENDING_DAYS,
  METRICS,
  DEADLINE_MS,
  msFromEnv,
});
