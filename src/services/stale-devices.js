'use strict';
///////////////////////////////////////////////////////////////////////////
// Stale devices: Alexa or Google still has a device the account no longer
// has, and tells the platform once
///////////////////////////////////////////////////////////////////////////
// A device deleted while a DeleteReport or Request Sync was lost (a
// restart, a refused send) stays in the Alexa or Google Home app, and a
// command to it fails every time. When a command or state query names a
// device the account does not have:
//   - Alexa: the web answers 404, which the skill turns into
//     NO_SUCH_ENDPOINT, "The endpoint doesn't exist, or no longer exists",
//     the case where "Alexa doesn't receive a DeleteReport event" and
//     "might then still send directives" (Alexa.ErrorResponse,
//     developer.amazon.com/en-US/docs/alexa/device-apis/alexa-errorresponse.html,
//     read 31 Dec 2026). A DeleteReport for that endpoint is queued:
//     "You send a DeleteReport event proactively when a customer removes
//     an endpoint from their account" (Alexa.Discovery,
//     developer.amazon.com/en-US/docs/alexa/device-apis/alexa-discovery.html,
//     read 31 Dec 2026). Sent through notify.js, only when Amazon is
//     active for the account.
//   - Google: the device's result is deviceNotFound, and one Request Sync
//     is queued: "Ensure that your backend always keeps Home Graph in sync.
//     Call requestSync whenever devices are added or removed" (Errors and
//     exceptions, developers.home.google.com/cloud-to-cloud/intents/errors-exceptions,
//     read 31 Dec 2026). Only when Google is active for the account.
// Rate limits, per account: at most MAX_IDS endpoints in a DeleteReport an
// hour, an endpoint once in that hour, and one Request Sync an hour. At
// most MAX_ACCOUNTS accounts are remembered, the oldest dropped first.
// The command is counted as unknownDevice, on the user's side.
///////////////////////////////////////////////////////////////////////////
const { canonicalEndpointId } = require('./endpoint-id');

const WINDOW_MS = 60 * 60 * 1000;
const MAX_IDS = 20;
const MAX_ACCOUNTS = 100000;

function createStaleDevices(options = {}) {
  const settings = Object.assign(
    {
      now: () => Date.now(),
      notify: () => require('./notify'),
      maxAccounts: MAX_ACCOUNTS,
    },
    options
  );
  const stats = {
    alexaQueued: 0,
    alexaLimited: 0,
    googleQueued: 0,
    googleLimited: 0,
  };
  // account id -> { since, ids: Set, google: when the last Request Sync was queued }
  const accounts = new Map();

  function entryFor(user) {
    if (!user || user._id === undefined || user._id === null) return null;
    const key = String(user._id);
    const time = settings.now();
    let entry = accounts.get(key);
    if (entry) accounts.delete(key);
    if (!entry || time - entry.since >= WINDOW_MS) {
      entry = { since: time, ids: new Set(), google: entry ? entry.google : 0 };
    }
    while (accounts.size >= settings.maxAccounts)
      accounts.delete(accounts.keys().next().value);
    // Most recent last, so the oldest goes first
    accounts.set(key, entry);
    return entry;
  }

  /** Alexa named endpointId, which the account does not have. Never throws. */
  function alexa(user, endpointId) {
    try {
      const id = canonicalEndpointId(endpointId);
      if (id === null) return false;
      const entry = entryFor(user);
      if (!entry) return false;
      if (entry.ids.has(String(id)) || entry.ids.size >= MAX_IDS) {
        stats.alexaLimited += 1;
        return false;
      }
      entry.ids.add(String(id));
      settings.notify().staleAlexa(user, [id]);
      stats.alexaQueued += 1;
      return true;
    } catch (e) {
      return false;
    }
  }

  /** Google named a device the account does not have. Never throws. */
  function google(user) {
    try {
      const entry = entryFor(user);
      if (!entry) return false;
      const time = settings.now();
      if (entry.google && time - entry.google < WINDOW_MS) {
        stats.googleLimited += 1;
        return false;
      }
      entry.google = time;
      settings.notify().resyncGoogle(user);
      stats.googleQueued += 1;
      return true;
    } catch (e) {
      return false;
    }
  }

  /** The account is being deleted. */
  const forget = (accountId) => accounts.delete(String(accountId));

  const summary = () => Object.assign({ accounts: accounts.size }, stats);

  return { alexa, google, forget, summary, stats };
}

module.exports = Object.assign(createStaleDevices(), {
  createStaleDevices,
  WINDOW_MS,
  MAX_IDS,
});
