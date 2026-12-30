'use strict';
///////////////////////////////////////////////////////////////////////////
// When each account was last seen, per source
///////////////////////////////////////////////////////////////////////////
// Accounts record the day (UTC midnight, no time, no history) each source
// last used them, so accounts no longer in use can be found later:
//   lastSeen.alexa    an authenticated call from the Alexa skill (discovery,
//                     state, commands, AcceptGrant)
//   lastSeen.google   a Google fulfilment call (SYNC, QUERY, EXECUTE,
//                     DISCONNECT) or a Request Sync after the account owner
//                     changed devices
//   lastSeen.nodeRed  a state or response message from the account's
//                     Node-RED on the broker, its availability "online"
//                     message, or a call to the device or state API with the
//                     account's password (the add-in's editor)
//   lastSeen.portal   a successful sign-in to the website
// Nothing else is stored with it: no IP address, browser or device detail.
//
// Writes are kept to at most one per account, source and day in each
// process: an in-memory set remembers what was written today and is
// cleared when the UTC day changes. As a bound, when it is full the oldest
// entry makes room for the new one, so the rest are still remembered.
// A write is a single updateOne with $max, so it never moves a date
// backwards and repeating it (after a restart, or from another process)
// changes nothing. It is fire-and-forget: nothing is read on the request
// path, nothing waits for it, and a failure is counted and logged, never
// passed to the request.
///////////////////////////////////////////////////////////////////////////
const logger = require('../loaders/logger');
const Account = require('../models/account');
const parseInbound = require('./mqtt-inbound').parse;

const SOURCES = ['alexa', 'google', 'nodeRed', 'portal'];
const options = {
  // Entries kept per day before the set is cleared (one entry per account
  // and source seen today; a clear only means repeated, harmless writes)
  maxEntries: 200000,
  // At most one warning in this time while writes fail
  warnIntervalMs: 60 * 1000,
  now: () => new Date(),
};
const stats = { written: 0, skipped: 0, failed: 0 };

let currentDay = null; // time value of today's UTC midnight
let written = new Set(); // source + '/' + username, written today
let lastWarnAt = 0;

/**
 * Remembers key for today. Returns false when it was already remembered.
 * A new day starts an empty set; a full set forgets its oldest entry (the
 * first in insertion order) rather than all of them, so a busy day does
 * not bring every account's write back at once.
 */
function remember(key) {
  const day = dayOf(options.now()).getTime();
  if (day !== currentDay) {
    currentDay = day;
    written = new Set();
  }
  if (written.has(key)) return false;
  while (written.size >= options.maxEntries) {
    written.delete(written.values().next().value);
  }
  written.add(key);
  return true;
}

/** UTC midnight of date's day. */
function dayOf(date) {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  );
}

function warn(error) {
  stats.failed += 1;
  const time = options.now().getTime();
  if (time - lastWarnAt < options.warnIntervalMs) return;
  lastWarnAt = time;
  logger.log('warn', '[Last Seen] Write failed', {
    failed: stats.failed,
    error: error && error.message,
  });
}

/**
 * Records that source saw account today. account: an account document (or
 * any object with username, and _id when known). Never throws; resolves
 * true when a write was made, false otherwise (for tests).
 */
function touch(account, source) {
  try {
    if (!SOURCES.includes(source)) return Promise.resolve(false);
    const username = account && account.username;
    if (typeof username !== 'string' || username === '') {
      return Promise.resolve(false);
    }
    const day = dayOf(options.now());
    // Marked before the write: a failed write is not retried today
    if (!remember(source + '/' + username)) {
      stats.skipped += 1;
      return Promise.resolve(false);
    }
    const filter =
      account._id !== undefined ? { _id: account._id } : { username };
    return Account.updateOne(filter, { $max: { ['lastSeen.' + source]: day } })
      .exec()
      .then(
        () => {
          stats.written += 1;
          return true;
        },
        (e) => {
          warn(e);
          return false;
        }
      );
  } catch (e) {
    warn(e);
    return Promise.resolve(false);
  }
}

/** Express middleware: records source for the authenticated req.user. */
function seenBy(source) {
  return function lastSeen(req, res, next) {
    touch(req.user, typeof source === 'function' ? source(req) : source);
    next();
  };
}

/** The Alexa skill calls with a bearer token, the Node-RED add-in with its password. */
const alexaOrNodeRed = (req) =>
  /^basic /i.test(req.headers.authorization || '') ? 'nodeRed' : 'alexa';

/**
 * A message from the broker: state/<username>/<endpointId> and
 * response/<username>/<endpointId> come from the account's Node-RED, as
 * does availability/<username>/<client> with status "online" (add-in 0.5 and
 * later). Retained availability messages are skipped: they may be older than
 * today. Messages services/mqtt-inbound.js rejects (wrong topic shape,
 * oversized, not a JSON object, an empty state message) are not activity.
 */
function noteBrokerMessage(topic, payload, packet) {
  try {
    const message = parseInbound(topic, payload, packet);
    if (!message) return Promise.resolve(false);
    if (message.kind === 'availability') {
      const online = message.payload && message.payload.status === 'online';
      if (message.retained || !online) return Promise.resolve(false);
    }
    if (message.kind !== 'availability') firstResponse(message.user);
    return touch({ username: message.user }, 'nodeRed');
  } catch (e) {
    return Promise.resolve(false);
  }
}

/**
 * Records account.firstResponse (the day the account's Node-RED first sent
 * a state or response message) if it is not set yet. Once per account and
 * day in each process, fire and forget, like touch().
 */
function firstResponse(username) {
  try {
    if (typeof username !== 'string' || username === '') {
      return Promise.resolve(false);
    }
    const day = dayOf(options.now());
    const key = 'firstResponse/' + username;
    if (!remember(key)) return Promise.resolve(false);
    return Account.updateOne(
      { username, firstResponse: { $exists: false } },
      { $set: { firstResponse: day } }
    )
      .exec()
      .then(
        (r) => r.modifiedCount === 1,
        (e) => {
          // Let a later message today try again
          written.delete(key);
          warn(e);
          return false;
        }
      );
  } catch (e) {
    return Promise.resolve(false);
  }
}

/** The most recent date in account.lastSeen, or undefined. */
function latestOf(lastSeen) {
  let latest;
  for (const source of SOURCES) {
    const value = lastSeen && lastSeen[source];
    const date = value ? new Date(value) : undefined;
    if (date && !isNaN(date) && (!latest || date > latest)) latest = date;
  }
  return latest;
}

/** Forgets what was written (for tests). */
function reset() {
  currentDay = null;
  written = new Set();
  lastWarnAt = 0;
  stats.written = 0;
  stats.skipped = 0;
  stats.failed = 0;
}

module.exports = {
  firstResponse,
  SOURCES,
  options,
  stats,
  touch,
  seenBy,
  alexaOrNodeRed,
  noteBrokerMessage,
  latestOf,
  dayOf,
  reset,
};
