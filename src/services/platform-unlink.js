'use strict';
///////////////////////////////////////////////////////////////////////////
// Account deletion: Alexa and Google are told the account's devices are
// gone, before its tokens are removed
///////////////////////////////////////////////////////////////////////////
// Called by account-deletion.js once the account is marked, while its
// devices and tokens are still there:
//   - Alexa, when Amazon is active for the account: a DeleteReport for
//     every device of the account (alexa-discovery.js splits it into events
//     of at most 300 endpoints). Amazon: "You send a DeleteReport event
//     proactively when a customer removes an endpoint from their account"
//     (Alexa.Discovery,
//     developer.amazon.com/en-US/docs/alexa/device-apis/alexa-discovery.html,
//     read 31 Dec 2026).
//   - Google, when Google is active for the account: Home Graph
//     agentUsers.delete for the account's agent user id (the account id,
//     as SYNC sends it). Google: "Unlinks the given third-party user from
//     your smart home Action. All data related to this user will be
//     deleted." DELETE https://homegraph.googleapis.com/v1/{agentUserId=agentUsers/**},
//     empty body, scope https://www.googleapis.com/auth/homegraph
//     (developers.home.google.com/reference/home-graph/rest/v1/agentUsers/delete,
//     read 31 Dec 2026).
// Best effort: each is tried up to TRIES times, the two at once, and the
// deletion waits at most WAIT_MS for them, then carries on whatever the
// outcome. The outcome is logged as counts, with no username.
///////////////////////////////////////////////////////////////////////////
const logger = require('../loaders/logger');
const { userRef, http } = require('./platform-http');

const TRIES = 3;
const WAIT_MS = 8000;
const RETRY_MS = 1000;

function createPlatformUnlink(options = {}) {
  const settings = Object.assign(
    {
      Account: () => require('../models/account'),
      Devices: () => require('../models/devices'),
      sendAlexaAsync: (account, deleted) =>
        require('./alexa-discovery').sendDiscoveryReportsAsync(account, {
          deleted,
        }),
      deleteGoogleAsync: (account) =>
        require('./homegraph').deleteAgentUserAsync(account),
      googleConfigured: () => require('./homegraph').isConfigured(),
      sleep: (ms) => http.sleep(ms),
      tries: TRIES,
      waitMs: WAIT_MS,
    },
    options
  );
  const stats = {
    alexaSent: 0,
    alexaFailed: 0,
    googleSent: 0,
    googleFailed: 0,
    timedOut: 0,
  };

  async function tryAsync(fn) {
    let last = 'failed';
    for (let i = 1; i <= settings.tries; i += 1) {
      try {
        const result = await fn();
        if (result && result.ok) return { outcome: 'sent', tries: i };
        last = (result && result.outcome) || 'failed';
        // Not linked any more: nothing to delete there
        if (last === 'not-linked' || last === 'not-configured')
          return { outcome: last, tries: i };
      } catch (e) {
        last = 'error';
      }
      if (i < settings.tries) await settings.sleep(RETRY_MS * i);
    }
    return { outcome: last, tries: settings.tries };
  }

  async function alexaAsync(account, services) {
    if (!services.includes('Amazon'))
      return { outcome: 'skipped', endpoints: 0 };
    const ids = await settings
      .Devices()
      .distinct('endpointId', { username: account.username });
    if (ids.length === 0) return { outcome: 'skipped', endpoints: 0 };
    const result = await tryAsync(async () => {
      const sent = await settings.sendAlexaAsync(account, ids);
      return { ok: Boolean(sent && sent.ok) };
    });
    stats[result.outcome === 'sent' ? 'alexaSent' : 'alexaFailed'] += 1;
    return Object.assign({ endpoints: ids.length }, result);
  }

  async function googleAsync(account, services) {
    if (!services.includes('Google') || !settings.googleConfigured())
      return { outcome: 'skipped' };
    const result = await tryAsync(() => settings.deleteGoogleAsync(account));
    stats[
      result.outcome === 'sent' || result.outcome === 'not-linked'
        ? 'googleSent'
        : 'googleFailed'
    ] += 1;
    return result;
  }

  /**
   * Tells Alexa and Google, waiting at most waitMs. Resolves { alexa,
   * google }; never rejects.
   */
  async function tellAsync(account) {
    try {
      const full = await settings
        .Account()
        .findById(account._id)
        .select('_id username activeServices')
        .lean();
      if (!full || typeof full.username !== 'string')
        return { alexa: 'skipped', google: 'skipped' };
      const services = full.activeServices || [];
      const work = Promise.all([
        alexaAsync(full, services).catch(() => ({ outcome: 'error' })),
        googleAsync(full, services).catch(() => ({ outcome: 'error' })),
      ]);
      let timer;
      const late = new Promise((resolve) => {
        timer = setTimeout(() => resolve(null), settings.waitMs);
        if (timer.unref) timer.unref();
      });
      const done = await Promise.race([work, late]);
      clearTimeout(timer);
      if (!done) {
        stats.timedOut += 1;
        logger.log(
          'warn',
          '[Account deletion] Alexa and Google not told in time',
          {
            user: userRef(full),
          }
        );
        return { alexa: 'waiting', google: 'waiting' };
      }
      const [alexa, google] = done;
      logger.log('info', '[Account deletion] Alexa and Google told', {
        user: userRef(full),
        alexa: alexa.outcome,
        alexaEndpoints: alexa.endpoints || 0,
        google: google.outcome,
      });
      return { alexa: alexa.outcome, google: google.outcome };
    } catch (e) {
      logger.log('warn', '[Account deletion] Could not tell Alexa and Google', {
        error: (e && (e.code || e.name)) || 'error',
      });
      return { alexa: 'error', google: 'error' };
    }
  }

  return { tellAsync, stats, settings };
}

module.exports = Object.assign(createPlatformUnlink(), {
  createPlatformUnlink,
  TRIES,
  WAIT_MS,
});
