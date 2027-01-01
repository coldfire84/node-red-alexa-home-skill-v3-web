'use strict';
const config = require('../config/settings');
///////////////////////////////////////////////////////////////////////////
// Notifications: telling the admins that something needs them. The
// scheduled tasks are its first user (task.failed); later features define
// their own event types.
//
// - An event type declares its facts: name ([a-z0-9.-], up to 40
//   characters), text (from code, such as a task's title), number (finite)
//   or date, or one of a fixed list. A fact not in the shape, or of the wrong kind, is dropped and
//   logged (tests make it throw), so no account data, address or id can
//   reach an alert.
// - One document per type and key (models/notification.js) holds the
//   current streak: first and latest occurrence and how many. resolve ends
//   the streak; the next notify starts a new one.
// - Channels: email to every superuser account with an address (one email
//   each), and the Admin pages, which show every unresolved notification
//   that has not been dismissed (not a delivery). Each notify also writes
//   one log line.
// - A channel delivers at most once per repeatAfterMs per key, across
//   streaks and processes: a delivery is claimed with one findOneAndUpdate
//   on sent.<channel>, and only the process that wins the claim sends. A
//   failed delivery puts the claim back, so the next occurrence tries
//   again, except at a sending limit: then the claim stays, and nothing
//   more is tried against the provider for repeatAfterMs.
// - notify and resolve never throw to the caller (other than for a fact
//   that breaks its type's shape under the tests); in preview mode they
//   only log.
///////////////////////////////////////////////////////////////////////////
const logger = require('../loaders/logger');
const preview = require('./preview');

const SEVERITIES = ['info', 'warning', 'critical'];
const NAME = /^[a-z0-9.-]{1,40}$/;
const MAX_TEXT = 200;
const DAY_MS = 24 * 60 * 60 * 1000;

class FactError extends Error {}

const rank = (severity) => SEVERITIES.indexOf(severity);

/**
 * True when value is a fact of kind: 'name', 'text', 'number', 'date', or
 * a Set or array of the allowed values (code-owned texts).
 */
function factOk(kind, value) {
  if (kind instanceof Set) return typeof value === 'string' && kind.has(value);
  if (Array.isArray(kind))
    return typeof value === 'string' && kind.includes(value);
  if (kind === 'name') return typeof value === 'string' && NAME.test(value);
  if (kind === 'text')
    return typeof value === 'string' && value.length <= MAX_TEXT;
  if (kind === 'number') return typeof value === 'number' && isFinite(value);
  if (kind === 'date') return value instanceof Date && !isNaN(value);
  return false;
}

/**
 * The facts that fit shape, and the names of those dropped. Under strict
 * a dropped fact throws a FactError instead.
 */
function cleanFacts(shape, facts, { strict = false } = {}) {
  const kept = {};
  const dropped = [];
  for (const [name, value] of Object.entries(facts || {})) {
    if (Object.hasOwn(shape, name) && factOk(shape[name], value))
      kept[name] = value;
    else dropped.push(NAME.test(name) ? name : 'unnamed');
  }
  if (dropped.length && strict)
    throw new FactError('facts not allowed: ' + dropped.join(', '));
  return { facts: kept, dropped };
}

/** A date as the Admin pages and emails write it: 24 Nov 2027. */
const dayText = (d) =>
  new Date(d).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
/** A time as 03:00 UTC. */
const timeText = (d) => new Date(d).toISOString().slice(11, 16) + ' UTC';

/**
 * The email channel: one email to each admin account with an address,
 * read when sending, through the mail queue (no address is logged).
 * Unavailable without the mail settings.
 */
function emailChannel({
  accountModel = () => require('../models/account'),
  mailerClass = () => require('./mail').mailerClass('admin-alert'),
} = {}) {
  return {
    name: 'email',
    minSeverity: 'warning',
    available: () => Boolean(config.get().MAIL_SERVER && config.get().MAIL_USER),
    async deliverAsync(notice) {
      const admins = await accountModel()
        .find({
          // Admin accounts (services/admin-role.js): not a superuser and
          // not the service account
          admin: true,
          superuser: { $ne: true },
          type: { $ne: 'service' },
          username: { $ne: config.get().MQTT_USER },
          email: { $type: 'string', $ne: '' },
        })
        .select('email')
        .lean();
      const Mailer = mailerClass();
      const mailer = new Mailer();
      let sent = 0;
      for (const admin of admins) {
        const outcome = await new Promise((resolve) => {
          try {
            mailer.send(
              admin.email,
              require('./mail-from').fromAddress(),
              notice.subject,
              notice.text,
              undefined,
              (result, info) =>
                resolve(
                  result === true ? 'sent' : (info && info.outcome) || 'failed'
                ),
              { hideAddress: true }
            );
          } catch (e) {
            resolve('failed');
          }
        });
        if (outcome === 'sent') {
          sent += 1;
          continue;
        }
        // A failure stops here: the other admins are not tried against the
        // same provider now. At a sending limit the delivery is not tried
        // again before repeatAfterMs either
        if (sent === 0 && outcome === 'limit') return 'hold';
        break;
      }
      return sent > 0;
    },
  };
}

/**
 * A notification service. model: () => the Notification model; clock:
 * the time; strict: a fact outside its type's shape throws (tests).
 */
function createNotifications({
  model = () => require('../models/notification'),
  clock = () => new Date(),
  strict = config.get().NODE_ENV === 'test',
  log = logger,
} = {}) {
  const types = new Map();
  let channels = [];

  /**
   * Declares an event type: severity, facts (name -> kind), subject(facts),
   * text(facts, streak) for email, summary(facts, streak) for the Admin
   * pages, link (a path on this site, or link(facts) giving one),
   * repeatAfterMs (per channel and key).
   */
  function defineType(type, definition) {
    if (!NAME.test(type)) throw new Error('bad notification type');
    if (rank(definition.severity) < 0) throw new Error('bad severity');
    types.set(
      type,
      Object.assign({ repeatAfterMs: DAY_MS, link: '/admin' }, definition)
    );
  }

  /** Adds (or replaces) a channel: { name, minSeverity, available, deliverAsync }. */
  function addChannel(channel) {
    channels = channels.filter((c) => c.name !== channel.name).concat(channel);
  }
  function removeChannel(name) {
    channels = channels.filter((c) => c.name !== name);
  }

  const idOf = (type, key) => type + ':' + key;

  function streakOf(doc) {
    return { count: doc.count || 1, firstAt: doc.firstAt, lastAt: doc.lastAt };
  }

  async function deliverAsync(channel, definition, doc, now) {
    const Notification = model();
    const field = 'sent.' + channel.name;
    const since = new Date(now.getTime() - definition.repeatAfterMs);
    const before = await Notification.findOneAndUpdate(
      {
        _id: doc._id,
        $or: [{ [field]: null }, { [field]: { $lte: since } }],
      },
      { $set: { [field]: now } }
    ).lean();
    // Sent recently, here or by another process
    if (!before) return false;
    const streak = streakOf(doc);
    // true: delivered; 'hold': failed at a sending limit; else failed
    let ok = false;
    try {
      ok = await channel.deliverAsync({
        type: doc.type,
        key: doc.key,
        severity: doc.severity,
        subject: definition.subject(doc.facts, streak),
        text: definition.text(doc.facts, streak),
      });
    } catch (e) {
      ok = false;
    }
    if (ok === true) return true;
    // Failed at a sending limit: the claim stays, so no retry soon
    if (ok === 'hold') {
      log.log('warn', '[Notifications] Delivery held back (sending limit)', {
        type: doc.type,
        key: doc.key,
        channel: channel.name,
      });
      return false;
    }
    const previous = before.sent && before.sent[channel.name];
    await Notification.updateOne(
      { _id: doc._id, [field]: now },
      previous ? { $set: { [field]: previous } } : { $unset: { [field]: 1 } }
    );
    log.log('warn', '[Notifications] Delivery failed', {
      type: doc.type,
      key: doc.key,
      channel: channel.name,
    });
    return false;
  }

  async function recordAsync(id, type, key, definition, facts, now) {
    const Notification = model();
    const set = { lastAt: now, facts, severity: definition.severity };
    const unset = { dismissedAt: 1, dismissedBy: 1 };
    const more = await Notification.updateOne(
      { _id: id, resolvedAt: null, count: { $gte: 1 } },
      { $inc: { count: 1 }, $set: set, $unset: unset }
    );
    if (more.matchedCount === 1) return;
    // A new streak: only while there is none (an occurrence at the same
    // moment in another process has either started it, so this insert
    // is refused as a duplicate, or will add to this one)
    try {
      await Notification.updateOne(
        {
          _id: id,
          $or: [
            { count: null },
            { count: { $lt: 1 } },
            { resolvedAt: { $ne: null } },
          ],
        },
        {
          $set: Object.assign({ type, key, firstAt: now, count: 1 }, set),
          $unset: Object.assign({ resolvedAt: 1 }, unset),
        },
        { upsert: true }
      );
    } catch (e) {
      // Started meanwhile by another occurrence: add to it
      if (!(e && e.code === 11000)) throw e;
      await Notification.updateOne(
        { _id: id },
        { $inc: { count: 1 }, $set: set, $unset: unset }
      );
    }
  }

  /**
   * Records an occurrence of type for key, then delivers it on each
   * available channel at or above the type's severity, unless that channel
   * delivered for this key within repeatAfterMs. deliver: false records it
   * (the Admin pages show it) without sending anything.
   */
  async function notify({ type, key, facts, deliver = true }) {
    const definition = types.get(type);
    if (!definition || !NAME.test(String(key))) {
      if (strict) throw new FactError('unknown notification');
      log.log('warn', '[Notifications] Unknown type or key');
      return;
    }
    const cleaned = cleanFacts(definition.facts, facts, { strict });
    try {
      if (cleaned.dropped.length)
        log.log('warn', '[Notifications] Facts dropped', {
          type,
          dropped: cleaned.dropped,
        });
      log.log(
        definition.severity === 'critical' ? 'error' : 'warn',
        '[Notifications] ' + type,
        { key, facts: cleaned.facts }
      );
      if (preview.enabled()) return;
      const now = clock();
      const id = idOf(type, key);
      await recordAsync(id, type, key, definition, cleaned.facts, now);
      const doc = await model().findById(id).lean();
      for (const channel of deliver ? channels : []) {
        if (rank(definition.severity) < rank(channel.minSeverity)) continue;
        if (!channel.available()) continue;
        await deliverAsync(channel, definition, doc, now);
      }
    } catch (e) {
      log.log('warn', '[Notifications] Could not record or send', {
        type,
        key,
        error: e && e.name,
      });
    }
  }

  /** Ends the streak of type for key (an Admin page no longer shows it). */
  async function resolve({ type, key }) {
    try {
      if (preview.enabled()) return;
      await model().updateOne(
        { _id: idOf(type, key), resolvedAt: null },
        { $set: { resolvedAt: clock() } }
      );
    } catch (e) {
      log.log('warn', '[Notifications] Could not resolve', {
        type,
        key,
        error: e && e.name,
      });
    }
  }

  /** Unresolved notifications not dismissed, newest first, for the Admin pages. */
  async function activeAsync() {
    const docs = await model()
      .find({ resolvedAt: null, dismissedAt: null, count: { $gte: 1 } })
      .sort({ lastAt: -1 })
      .limit(20)
      .lean();
    return docs.map((doc) => {
      const definition = types.get(doc.type);
      return {
        id: doc._id,
        severity: doc.severity,
        count: doc.count,
        summary: definition
          ? definition.summary(doc.facts, streakOf(doc))
          : 'Alert of an unknown type (' + doc.type + ').',
        link: !definition
          ? '/admin'
          : typeof definition.link === 'function'
            ? definition.link(doc.facts || {})
            : definition.link,
        linkText: definition ? definition.linkText : 'View',
      };
    });
  }

  /** Hides one notification until it happens again. Resolves false when there is none. */
  async function dismissAsync(id, by) {
    const result = await model().updateOne(
      { _id: String(id) },
      { $set: { dismissedAt: clock(), dismissedBy: String(by) } }
    );
    return result.matchedCount === 1;
  }

  return {
    defineType,
    addChannel,
    removeChannel,
    notify,
    resolve,
    activeAsync,
    dismissAsync,
    types,
  };
}

module.exports = Object.assign(createNotifications(), {
  createNotifications,
  emailChannel,
  cleanFacts,
  factOk,
  FactError,
  dayText,
  timeText,
});
