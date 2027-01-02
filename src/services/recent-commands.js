'use strict';
const config = require('../config/settings');
///////////////////////////////////////////////////////////////////////////
// Last commands: the last 20 commands of each account, in memory only
///////////////////////////////////////////////////////////////////////////
// For account history in My Account and the account's data export: when,
// which device (its endpoint id; the name is looked up within the account
// when the list is read), the counted command name, the platform, the
// outcome and the time in ms (when it was timed). Never written to
// MongoDB, and empty after a restart.
//
// Bounds: 20 entries per account; at most 5,000 accounts, the least
// recently used dropped first (about 64 bytes an entry, so about 6 MB at
// most). A ring with no command for 24 hours is dropped by a sweep every
// 10 minutes, and ignored when read even before the sweep.
//
// Only while RECORD_TRAFFIC=1 (the privacy notice describes it); without
// it nothing is recorded. forget() drops an account (account deletion,
// services/personal-data.js).
///////////////////////////////////////////////////////////////////////////
const PER_ACCOUNT = 20;
const MAX_ACCOUNTS = 5000;
const IDLE_MS = 24 * 60 * 60 * 1000;
const SWEEP_MS = 10 * 60 * 1000;
const FENCE_MS = 60 * 60 * 1000;

// The flag notice-recording (config/features.js); never in preview mode.
// enabled(): whether any account may be recorded now (timers and shared
// work only); enabled(account or username): whether this account's data
// is recorded, asked at capture and again before each write (an
// early-access account's at once; config/features.js)
const enabledFromEnv = (...who) =>
  require('../config/features').accountOrAnyone(require('../config/features').recording, who);

/** An id (text or ObjectId) or an account: { who (the account or undefined), accountId }. */
function accountOf(account) {
  const who =
    account && typeof account === 'object' && !account._bsontype
      ? account
      : undefined;
  if (!who) return { who, accountId: account };
  return { who, accountId: who.id !== undefined ? who.id : who._id };
}

/** An endpoint id as recorded: text of at most 64 characters, or null. */
const endpointIdText = (endpointId) =>
  endpointId === undefined || endpointId === null
    ? null
    : String(endpointId).slice(0, 64);

function createRecentCommands(options = {}) {
  const settings = Object.assign(
    {
      enabled: (...who) => enabledFromEnv(...who),
      now: () => Date.now(),
      perAccount: PER_ACCOUNT,
      maxAccounts: MAX_ACCOUNTS,
      idleMs: IDLE_MS,
      sweepMs: SWEEP_MS,
    },
    options
  );
  // account id -> { last, entries }, least recently used first
  const rings = new Map();
  // Accounts being deleted: nothing recorded for them for an hour
  const fences = new Map();
  let timer = null;

  /**
   * One command of account (the account, { id, username }; an id alone
   * is never taken for a test account): { platform,
   * endpointId, name, outcome }. Returns the entry (the caller may add ms
   * once timed), or null when not recorded. Never throws.
   */
  // Whether the account's records are fenced off at at (a fence that has
  // ended is removed)
  function fenced(key, at) {
    const until = fences.get(key);
    if (until === undefined) return false;
    if (until > at) return true;
    fences.delete(key);
    return false;
  }

  // The account's ring, moved to the newest place; a new one when it has
  // none or was idle past its expiry (as after the sweep)
  function ringFor(key, at) {
    let ring = rings.get(key);
    if (ring) rings.delete(key);
    if (ring && at - ring.last > settings.idleMs) ring = null;
    if (!ring) {
      ring = { last: at, entries: [] };
      while (rings.size >= settings.maxAccounts)
        rings.delete(rings.keys().next().value);
    }
    ring.last = at;
    rings.set(key, ring);
    return ring;
  }

  function add(account, { platform, endpointId, name, outcome }) {
    try {
      const { who, accountId } = accountOf(account);
      if (!accountId || !settings.enabled(who)) return null;
      const key = String(accountId);
      const at = settings.now();
      if (fenced(key, at)) return null;
      const ring = ringFor(key, at);
      const entry = {
        at,
        endpointId: endpointIdText(endpointId),
        name: String(name || 'other').slice(0, 80),
        platform,
        outcome,
        ms: null,
      };
      ring.entries.push(entry);
      while (ring.entries.length > settings.perAccount) ring.entries.shift();
      return entry;
    } catch (e) {
      return null;
    }
  }

  /** The account's entries, newest first ([] when none or idle). */
  function read(accountId) {
    const ring = rings.get(String(accountId));
    if (!ring) return [];
    if (settings.now() - ring.last > settings.idleMs) {
      rings.delete(String(accountId));
      return [];
    }
    return ring.entries
      .slice()
      .reverse()
      .map((e) => Object.assign({}, e));
  }

  /** Drops rings idle for longer than idleMs. */
  function sweep() {
    const time = settings.now();
    for (const [key, ring] of rings)
      if (time - ring.last > settings.idleMs) rings.delete(key);
    for (const [key, until] of fences) if (until <= time) fences.delete(key);
  }

  function forget(accountId) {
    if (accountId === undefined || accountId === null) return;
    rings.delete(String(accountId));
    if (settings.enabled())
      fences.set(String(accountId), settings.now() + FENCE_MS);
  }

  function start() {
    if (timer) return;
    timer = setInterval(sweep, settings.sweepMs);
    if (timer.unref) timer.unref();
  }
  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  return {
    settings,
    add,
    read,
    sweep,
    forget,
    start,
    stop,
    size: () => rings.size,
    entries: () => {
      let n = 0;
      for (const ring of rings.values()) n += ring.entries.length;
      return n;
    },
  };
}

module.exports = Object.assign(createRecentCommands(), {
  createRecentCommands,
  enabledFromEnv,
  PER_ACCOUNT,
  MAX_ACCOUNTS,
  IDLE_MS,
  SWEEP_MS,
});
