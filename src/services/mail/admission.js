'use strict';
///////////////////////////////////////////////////////////////////////////
// Per-address limits, checked before an email is queued (services/mail):
// at most one email of a kind to an address every MAIL_KIND_GAP_MS, and
// MAIL_PER_ADDRESS_PER_DAY of all kinds a UTC day, of which sign-up emails
// may use at most SIGNUP_PER_ADDRESS_PER_DAY, so verification and reset
// mail always has room. One atomic update per address and day
// (models/mail-admission.js): two requests at the same moment can never
// both pass a limit. The address is kept only as its key (keyOf).
///////////////////////////////////////////////////////////////////////////
const crypto = require('crypto');
const config = require('../../config/settings');
const defaults = require('../../config/mail-defaults');
const MailAdmission = require('../../models/mail-admission');

const SIGNUP_KINDS = new Set(['signup-link']);

// The HMAC key: MAIL_LIMIT_SECRET or COOKIE_SECRET; without either, one
// made for this process (the limits then start again after a restart)
let secret;
function secretOf() {
  if (!secret)
    secret =
      config.get().MAIL_LIMIT_SECRET ||
      config.get().COOKIE_SECRET ||
      crypto.randomBytes(32).toString('hex');
  return secret;
}

/** The key an address is limited and suppressed by: never the address. */
function keyOf(address) {
  return crypto
    .createHmac('sha256', secretOf())
    .update(String(address).trim().toLowerCase())
    .digest('hex');
}

const dayOf = (now) => now.toISOString().slice(0, 10);
const { isDuplicateKeyError: isDuplicate } = require('../account-indexes');

/**
 * Admits one email of kind to address at now: resolves the reservation
 * ({ id, kind, at, signup }) to give back with releaseAsync, or null when
 * a limit is reached (nothing is counted).
 */
async function admitAsync(address, kind, now = new Date(), d = defaults) {
  const id = keyOf(address) + '|' + dayOf(now);
  const signup = SIGNUP_KINDS.has(kind);
  const filter = {
    _id: id,
    count: { $lt: d.MAIL_PER_ADDRESS_PER_DAY },
    ['last.' + kind]: {
      $not: { $gt: new Date(now.getTime() - d.MAIL_KIND_GAP_MS) },
    },
  };
  if (signup) filter.signups = { $lt: d.SIGNUP_PER_ADDRESS_PER_DAY };
  try {
    await MailAdmission.findOneAndUpdate(
      filter,
      {
        $inc: { count: 1, signups: signup ? 1 : 0 },
        $set: { ['last.' + kind]: now },
        $setOnInsert: { at: now },
      },
      { upsert: true }
    );
    return { id, kind, at: now, signup };
  } catch (e) {
    // The day's document is there and the filter did not match it
    if (isDuplicate(e)) return null;
    throw e;
  }
}

/** Gives a place back: the email certainly did not go. */
async function releaseAsync(reservation) {
  if (!reservation || !reservation.id) return;
  await MailAdmission.updateOne(
    { _id: reservation.id, ['last.' + reservation.kind]: reservation.at },
    {
      $inc: { count: -1, signups: reservation.signup ? -1 : 0 },
      $unset: { ['last.' + reservation.kind]: 1 },
    }
  );
}

module.exports = { admitAsync, releaseAsync, keyOf, SIGNUP_KINDS };
