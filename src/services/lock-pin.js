'use strict';
///////////////////////////////////////////////////////////////////////////
// Lock PIN checks for Google's secondary user verification
// (developers.home.google.com/cloud-to-cloud/enhancements/
// secondary-user-verification): Google asks for the PIN, the service
// checks it. Wrong PINs are limited per lock and per account, counted in
// MongoDB (models/pin-attempt.js) so a restart keeps them. The counter is
// tied to the account, not to an address (OWASP Authentication Cheat
// Sheet, "Login Throttling").
//
// Each attempt reserves a place on the account's row and on the lock's row
// before the PIN is compared, so requests sent at the same time cannot
// pass the limits. A right PIN gives its places back; a wrong one keeps
// them and counts as failed. A row whose failed count reaches its limit
// pauses PIN commands until its window ends. A new PIN gets a new lock
// row (not a new account row): the device's pinGeneration, written in the
// same update as the PIN, is part of the lock row's key, so a PIN read
// before the change is never counted against the new one. When a counter cannot be read or written, the
// command is refused (fail closed).
//
// Each row window has a random generation; a reservation gives back or
// counts only on its own generation, so a new window is never changed by
// an attempt from before it. The windows are fixed, not
// rolling: up to twice a limit can be tried across the end of one window
// and the start of the next, and a right PIN also starts a window. An
// attempt stopped between its reservation and its outcome (a restart)
// holds its place until the window ends.
//
// The checks need the unique index on key (models/pin-attempt.js):
// ensureIndexesAsync() builds it at start-up, and until it is known to be
// there every PIN check is refused (fail closed).
///////////////////////////////////////////////////////////////////////////
const crypto = require('crypto');
const PinAttempt = require('../models/pin-attempt');
const logger = require('../loaders/logger');
const { isPin } = require('./device-rules');
const { isDuplicateKeyError } = require('./account-indexes');

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const PIN_LIMITS = {
  device: { limit: 5, windowMs: 15 * MINUTE_MS },
  account: { limit: 20, windowMs: DAY_MS },
};
// How long a row is kept after its window ends (TTL index)
const KEEP_AFTER_WINDOW_MS = DAY_MS;
// Counter writes wait for the journal, so a restart cannot undo one
const DURABLE = { writeConcern: { w: 1, j: true } };

// A PIN stored before the rule for new PINs (device-rules.js isPin) still
// works, as stored, up to this length
const LEGACY_PIN_MAX = 64;

const OUTCOMES = {
  OK: 'ok',
  PIN_NEEDED: 'pinNeeded',
  WRONG: 'wrong',
  LOCKED: 'locked',
  BUSY: 'busy',
  UNUSABLE: 'unusable',
};
const RESERVED = 'reserved';

let clock = () => new Date();
/** Tests only: the time the counters use (none: the real time). */
function useClock(fn) {
  clock = fn || (() => new Date());
}

// A lock's row is for its current PIN: the device's pinGeneration, written
// in the same update as the PIN (routes/default.js), is part of the key. A
// new PIN starts with no count, and a check of the PIN read before the
// change counts only against that PIN's row. A lock saved before 0.66 has
// no generation
const deviceKey = (accountId, endpointId, pinGeneration) =>
  'd:' +
  String(accountId) +
  ':' +
  String(endpointId) +
  (typeof pinGeneration === 'string' && pinGeneration
    ? ':' + pinGeneration
    : '');
const accountKey = (accountId) => 'a:' + String(accountId);
const later = (date, ms) => new Date(date.getTime() + ms);
// A row window's generation: random, so no two windows share one
const GENERATION_BYTES = 12;
const newGeneration = () =>
  crypto.randomBytes(GENERATION_BYTES).toString('hex');
const windowFields = (now, windowMs) => ({
  generation: newGeneration(),
  windowEnds: later(now, windowMs),
  expiresAt: later(now, windowMs + KEEP_AFTER_WINDOW_MS),
});

// Whether the unique index on key is known to be there, and when a PIN
// check last looked (read only, at most once a minute while it is missing)
let indexReady = false;
let indexCheckedAt = 0;
const INDEX_RECHECK_MS = MINUTE_MS;
async function hasUniqueKeyAsync() {
  try {
    const indexes = await PinAttempt.collection.indexes();
    return indexes.some(
      (i) => i.unique === true && Object.keys(i.key).join() === 'key'
    );
  } catch (e) {
    return false;
  }
}
/**
 * At start-up (not in preview mode): builds the counters' indexes and
 * checks the unique one on key is there; until it is, PIN checks are
 * refused. Resolves whether it is. Never throws.
 */
async function ensureIndexesAsync() {
  try {
    await PinAttempt.init();
  } catch (e) {
    // Checked below
  }
  indexReady = await hasUniqueKeyAsync();
  indexCheckedAt = Date.now();
  if (!indexReady)
    logger.log('error', '[Lock PIN] Unique index missing: PIN checks refused');
  return indexReady;
}
/** Whether PIN checks may run: the unique index is known to be there. */
async function indexReadyAsync() {
  if (indexReady) return true;
  if (Date.now() - indexCheckedAt < INDEX_RECHECK_MS) return false;
  indexCheckedAt = Date.now();
  indexReady = await hasUniqueKeyAsync();
  return indexReady;
}

/** Whether a device asks Google for a PIN. */
const requiresPin = (device) =>
  Boolean(device && device.attributes) &&
  device.attributes.require2FA == true &&
  device.attributes.type2FA == 'pin';
/** Whether a stored PIN can be checked at all. */
const isUsableStored = (pin) =>
  typeof pin === 'string' && pin.length > 0 && pin.length <= LEGACY_PIN_MAX;
/** Whether a supplied PIN has the form the stored one allows. */
const isWellFormed = (supplied, stored) =>
  isPin(stored)
    ? isPin(supplied)
    : typeof supplied === 'string' &&
      supplied.length > 0 &&
      supplied.length <= LEGACY_PIN_MAX;

// SHA-256 of the string's UTF-16 code units: lossless for any string, and
// the same length for every PIN
const digest = (text) =>
  crypto.createHash('sha256').update(Buffer.from(text, 'utf16le')).digest();
/** Whether two strings are equal, compared in constant time. */
const matches = (supplied, stored) =>
  crypto.timingSafeEqual(digest(supplied), digest(stored));

// One insert attempt of a reservation: a row in a live window below its
// limit gets one more; no such row, a new one. The unique key turns the
// insert into E11000 when the row exists but is full or its window ended.
async function reserveOnceAsync(key, { limit, windowMs }, now) {
  const row = await PinAttempt.findOneAndUpdate(
    { key, windowEnds: { $gt: now }, reserved: { $lt: limit } },
    {
      $inc: { reserved: 1, failed: 0 },
      $setOnInsert: windowFields(now, windowMs),
    },
    Object.assign(
      { upsert: true, returnDocument: 'after', lean: true },
      DURABLE
    )
  );
  return {
    state: RESERVED,
    key,
    generation: row.generation,
    windowEnds: row.windowEnds,
  };
}

// After E11000: why the row refused, read once
async function afterRefusalAsync(key, limits, now) {
  const row = await PinAttempt.findOne({ key }).lean();
  if (row && row.windowEnds > now) {
    if (row.failed >= limits.limit)
      return { state: OUTCOMES.LOCKED, windowEnds: row.windowEnds };
    if (row.reserved >= limits.limit) return { state: OUTCOMES.BUSY };
  }
  if (row && row.windowEnds <= now) {
    // Its window ended: a new one, unless another request started it
    const fields = windowFields(now, limits.windowMs);
    const reset = await PinAttempt.updateOne(
      { key, generation: row.generation },
      { $set: Object.assign({ reserved: 1, failed: 0 }, fields) },
      DURABLE
    );
    return reset.matchedCount === 1
      ? {
          state: RESERVED,
          key,
          generation: fields.generation,
          windowEnds: fields.windowEnds,
        }
      : { state: OUTCOMES.BUSY };
  }
  // Below the limit, or gone: another request inserted it first
  try {
    return await reserveOnceAsync(key, limits, now);
  } catch (e) {
    return { state: OUTCOMES.BUSY };
  }
}

/**
 * Reserves one attempt on a row: { state: 'reserved', key, windowEnds },
 * { state: 'locked', windowEnds } or { state: 'busy' } (the limit is held
 * by attempts in flight, or the counter could not be read or written).
 */
async function reserveAsync(key, limits) {
  const now = clock();
  try {
    try {
      return await reserveOnceAsync(key, limits, now);
    } catch (e) {
      if (!isDuplicateKeyError(e)) throw e;
    }
    return await afterRefusalAsync(key, limits, now);
  } catch (e) {
    logger.log('warn', '[Lock PIN] Counter not available: ' + e.message);
    return { state: OUTCOMES.BUSY };
  }
}

/** Gives back a reservation (a right PIN); nothing once its window ended. */
async function refundAsync({ key, generation }) {
  try {
    await PinAttempt.updateOne(
      { key, generation, reserved: { $gt: 0 } },
      { $inc: { reserved: -1 } },
      DURABLE
    );
  } catch (e) {
    logger.log('warn', '[Lock PIN] Attempt not given back: ' + e.message);
  }
}

/** Counts a wrong PIN: the row's failed count, or undefined. */
async function recordFailureAsync({ key, generation }) {
  try {
    const row = await PinAttempt.findOneAndUpdate(
      { key, generation },
      { $inc: { failed: 1 } },
      Object.assign({ returnDocument: 'after', lean: true }, DURABLE)
    );
    return row ? row.failed : undefined;
  } catch (e) {
    logger.log('warn', '[Lock PIN] Wrong PIN not counted: ' + e.message);
    return undefined;
  }
}

// No PIN sent: a paused lock or account says so, rather than asking for one
async function withoutPinAsync(accountId, endpointId, pinGeneration) {
  try {
    const paused = await lockoutsAsync(accountId, [
      { endpointId, pinGeneration },
    ]);
    if (paused.account || paused.devices.has(endpointId))
      return OUTCOMES.LOCKED;
  } catch (e) {
    return OUTCOMES.BUSY;
  }
  return OUTCOMES.PIN_NEEDED;
}

// Both reservations, account first: { account, device } or { state } when
// one was refused (the other given back)
async function reserveBothAsync(accountId, endpointId, pinGeneration) {
  const account = await reserveAsync(accountKey(accountId), PIN_LIMITS.account);
  if (account.state !== RESERVED) return { state: account.state };
  const device = await reserveAsync(
    deviceKey(accountId, endpointId, pinGeneration),
    PIN_LIMITS.device
  );
  if (device.state !== RESERVED) {
    await refundAsync(account);
    return { state: device.state };
  }
  return { account, device };
}

// A wrong PIN counted on both rows: WRONG, or LOCKED once a row is full
async function wrongPinAsync({ account, device }, endpointId) {
  const [accountFailed, deviceFailed] = await Promise.all([
    recordFailureAsync(account),
    recordFailureAsync(device),
  ]);
  const accountFull = accountFailed >= PIN_LIMITS.account.limit;
  const deviceFull = deviceFailed >= PIN_LIMITS.device.limit;
  if (!accountFull && !deviceFull) return OUTCOMES.WRONG;
  logger.log(
    'warn',
    '[Lock PIN] Paused after too many wrong PINs: ' +
      (accountFull ? 'account' : 'device') +
      ', endpointId: ' +
      endpointId
  );
  return OUTCOMES.LOCKED;
}

/** The PIN in a challenge, or undefined. */
const pinOf = (challenge) =>
  challenge !== null && typeof challenge === 'object'
    ? challenge.pin
    : undefined;

/**
 * Checks the PIN Google sent for a command on a lock. stored and
 * pinGeneration: the device's PIN and its generation, read together;
 * challenge: the execution's challenge. Returns one of OUTCOMES.
 */
async function checkAsync({
  accountId,
  endpointId,
  stored,
  pinGeneration,
  challenge,
}) {
  const supplied = pinOf(challenge);
  if (!isUsableStored(stored)) return OUTCOMES.UNUSABLE;
  if (!(await indexReadyAsync())) return OUTCOMES.BUSY;
  if (supplied === undefined)
    return withoutPinAsync(accountId, endpointId, pinGeneration);
  const held = await reserveBothAsync(accountId, endpointId, pinGeneration);
  if (held.state) return held.state;
  if (isWellFormed(supplied, stored) && matches(supplied, stored)) {
    await Promise.all([refundAsync(held.account), refundAsync(held.device)]);
    return OUTCOMES.OK;
  }
  return wrongPinAsync(held, endpointId);
}

/** A new PIN's generation (routes/default.js writes it with the PIN). */
const newPinGeneration = () => newGeneration();

/**
 * The account's paused rows: { account: Date or undefined, devices: Map of
 * endpointId to Date }, each the end of the pause. devices: [{ endpointId,
 * pinGeneration }], each paused only for its current PIN.
 */
async function lockoutsAsync(accountId, devices) {
  const now = clock();
  const byKey = new Map(
    devices.map((d) => [
      deviceKey(accountId, d.endpointId, d.pinGeneration),
      d.endpointId,
    ])
  );
  const rows = await PinAttempt.find({
    key: { $in: [accountKey(accountId), ...byKey.keys()] },
    windowEnds: { $gt: now },
  }).lean();
  const result = { account: undefined, devices: new Map() };
  for (const row of rows) {
    if (row.key === accountKey(accountId)) {
      if (row.failed >= PIN_LIMITS.account.limit)
        result.account = row.windowEnds;
    } else if (row.failed >= PIN_LIMITS.device.limit) {
      result.devices.set(byKey.get(row.key), row.windowEnds);
    }
  }
  return result;
}

/**
 * What My Devices says about the account's PIN devices: { account: the end
 * of an account pause or undefined, paused: [{ name, until }], unusable:
 * [name] (a stored PIN that cannot be checked) }.
 */
async function noticesAsync(accountId, devices) {
  const locks = devices.filter(requiresPin);
  const lockouts = await lockoutsAsync(accountId, locks);
  return {
    account: lockouts.account,
    paused: locks
      .filter((d) => lockouts.devices.has(d.endpointId))
      .map((d) => ({
        name: d.friendlyName,
        until: lockouts.devices.get(d.endpointId),
      })),
    unusable: locks
      .filter((d) => !isUsableStored(d.attributes.pin))
      .map((d) => d.friendlyName),
  };
}

/** The account's rows, for deleting or counting them with the account. */
const rowsOf = (accountId) => ({
  $or: [
    { key: accountKey(accountId) },
    { key: { $regex: '^d:' + String(accountId) + ':' } },
  ],
});

module.exports = {
  PIN_LIMITS,
  OUTCOMES,
  useClock,
  ensureIndexesAsync,
  deviceKey,
  accountKey,
  requiresPin,
  isUsableStored,
  matches,
  reserveAsync,
  refundAsync,
  recordFailureAsync,
  checkAsync,
  newPinGeneration,
  lockoutsAsync,
  noticesAsync,
  rowsOf,
};
