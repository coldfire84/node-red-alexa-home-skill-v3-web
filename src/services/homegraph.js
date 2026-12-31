'use strict';
///////////////////////////////////////////////////////////////////////////
// Google Home Graph: the service-account access token (shared by Report
// State and Request Sync) and Request Sync.
//
// - Token: from the service-account key in ghomejwt.json in the app's folder
//   (next to package.json, wherever the process is started from), cached until five
//   minutes before it expires, one request at a time.
// - agentUsers.delete when an account is deleted (deleteAgentUserAsync).
// - Request Sync: authorised with that token, as Google's reference
//   requires (no API key). Synchronous (async: false): with async: true
//   Google queues the request and "the caller will not receive any error
//   responses" (requestSync reference), so an unlinked account would go
//   unnoticed. A 404 means the account is not linked with Google: Google is
//   marked inactive for that account only, and only if the account's Google
//   link generation (Account.googleLink, advanced in the write that
//   activates Google) is still the one read before the request was sent,
//   in the same write, so a late 404 from before a relink does not undo it. Synchronous mode allows one
//   request in flight per agentUserId (a second gets 429); callers
//   (notify.js) keep one per account. 429, 5xx and no answer are retried
//   later, with backoff; a 401 gets a new token and one more try.
///////////////////////////////////////////////////////////////////////////
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const querystring = require('querystring');
const logger = require('../loaders/logger');
const Account = require('../models/account');
const { removeGoogleIfSameLinkAsync } = require('./func-services');
const { http, userRef } = require('./platform-http');

// In the app's folder, not the working directory, so a script started
// elsewhere (scripts/archive/resend-device-lists.js) finds it too
const KEY_FILE = path.join(__dirname, '..', '..', 'ghomejwt.json');
const TOKEN_URL = 'https://accounts.google.com/o/oauth2/token';
const SCOPE = 'https://www.googleapis.com/auth/homegraph';
const REQUEST_SYNC_URL =
  'https://homegraph.googleapis.com/v1/devices:requestSync';
// agentUsers.delete: DELETE /v1/{agentUserId=agentUsers/**}, empty body
const AGENT_USERS_URL = 'https://homegraph.googleapis.com/v1/agentUsers/';
// Refresh the token this long before it expires
const EXPIRY_MARGIN_MS = 5 * 60 * 1000;

const options = {
  // Tries after a 429, 5xx or no answer, and the first delay (doubled each time)
  maxRetries: 3,
  retryDelayMs: 5000,
  timeoutMs: 10000,
};

const stats = {
  requestSyncs: 0,
  requestSyncFailures: 0,
  retries: 0,
  unlinked: 0,
  tokenRequests: 0,
  tokenFailures: 0,
};

let keys; // undefined: not read yet; null: no usable key file
let cached; // { token, expiresAt }
let pending;

function readKeys() {
  if (keys !== undefined) return keys;
  try {
    const parsed = JSON.parse(fs.readFileSync(KEY_FILE, 'utf8'));
    keys = parsed.client_email && parsed.private_key ? parsed : null;
  } catch (e) {
    keys = null;
  }
  if (!keys) {
    logger.log(
      'warn',
      '[Home Graph] No service-account key (ghomejwt.json in the app folder): Report State and Request Sync are off'
    );
  }
  return keys;
}

/** Whether the service-account key is available. */
const isConfigured = () => Boolean(readKeys());

/** For tests: use these keys (null: none) and forget the cached token. */
function setServiceAccount(value) {
  keys = value;
  cached = undefined;
}

async function fetchToken() {
  const key = readKeys();
  if (!key) return undefined;
  const now = Math.floor(http.now() / 1000);
  const assertion = jwt.sign(
    {
      iss: key.client_email,
      scope: SCOPE,
      aud: TOKEN_URL,
      iat: now,
      exp: now + 3600,
    },
    key.private_key,
    { algorithm: 'RS256' }
  );
  stats.tokenRequests += 1;
  let response;
  try {
    response = await http.post(
      TOKEN_URL,
      querystring.stringify({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
      {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        timeout: options.timeoutMs,
      }
    );
  } catch (e) {
    response = { status: 0 };
  }
  if (
    response.status !== 200 ||
    !response.data ||
    !response.data.access_token
  ) {
    stats.tokenFailures += 1;
    logger.log('error', '[Home Graph] Token request failed', {
      status: response.status,
    });
    return undefined;
  }
  cached = {
    token: response.data.access_token,
    expiresAt: http.now() + Number(response.data.expires_in || 3600) * 1000,
  };
  return cached.token;
}

/** The Home Graph access token, or undefined if none can be had. */
async function getTokenAsync({ force = false } = {}) {
  if (!force && cached && cached.expiresAt - EXPIRY_MARGIN_MS > http.now()) {
    return cached.token;
  }
  if (!pending) pending = fetchToken().finally(() => (pending = undefined));
  return pending;
}

/**
 * Ask Google to send a SYNC for the account. Resolves { ok, outcome,
 * status }; it never rejects for an answer from Google.
 */
// Counted in the anonymous daily totals (usage.js gsync.*): every call
// made, and the calls Google did not accept
async function requestSyncAsync(user, { cancelled } = {}) {
  const result = await requestSyncOnceAsync(user, cancelled);
  if (result && result.outcome !== 'not-configured' && result.outcome !== 'cancelled') {
    try {
      require('./usage').requestSync(result.ok === true);
    } catch (e) {
      // Counting never fails the call
    }
  }
  return result;
}

// cancelled(): the account is being deleted (notify.js); checked right
// before each request
async function requestSyncOnceAsync(user, cancelled) {
  const ref = userRef(user);
  let token = await getTokenAsync();
  if (!token) return { ok: false, outcome: 'not-configured' };
  // The account's link generation before anything is sent: a 404 removes
  // Google only while it is unchanged
  const linked = await Account.findById(user._id, { googleLink: 1 });
  const googleLink = linked ? linked.googleLink : undefined;
  let renewed = false;
  let retries = 0;
  for (;;) {
    if (cancelled && cancelled()) return { ok: false, outcome: 'cancelled' };
    let response;
    try {
      response = await http.post(
        REQUEST_SYNC_URL,
        { agentUserId: String(user._id), async: false },
        {
          headers: {
            Authorization: 'Bearer ' + token,
            'Content-Type': 'application/json',
          },
          timeout: options.timeoutMs,
        }
      );
    } catch (e) {
      response = { status: 0 };
    }
    const status = response.status;
    if (status === 200) {
      stats.requestSyncs += 1;
      logger.log('verbose', '[Home Graph] Request Sync accepted', {
        user: ref,
      });
      return { ok: true, outcome: 'accepted', status };
    }
    if (status === 401 && !renewed) {
      renewed = true;
      token = await getTokenAsync({ force: true });
      if (!token) break;
      continue;
    }
    if (status === 404) {
      // The account is not linked with Google (any more), unless it was
      // linked again while the request was under way
      if (!(await removeGoogleIfSameLinkAsync({ _id: user._id }, googleLink))) {
        stats.requestSyncFailures += 1;
        logger.log(
          'info',
          '[Home Graph] Not linked, but linked again since: Google kept active',
          { user: ref }
        );
        return { ok: false, outcome: 'relinked', status };
      }
      stats.unlinked += 1;
      stats.requestSyncFailures += 1;
      logger.log('warn', '[Home Graph] Not linked: Google marked inactive', {
        user: ref,
      });
      return { ok: false, outcome: 'unlinked', status };
    }
    if (
      (status === 0 || status === 429 || status >= 500) &&
      retries < options.maxRetries
    ) {
      retries += 1;
      stats.retries += 1;
      await http.sleep(options.retryDelayMs * 2 ** (retries - 1));
      continue;
    }
    stats.requestSyncFailures += 1;
    // 400 is a mistake on our side; 403 means Google could not refresh its
    // token for this account at our OAuth server
    logger.log(
      status === 400 ? 'error' : 'warn',
      '[Home Graph] Request Sync failed',
      {
        user: ref,
        status,
      }
    );
    return { ok: false, outcome: 'failed', status };
  }
  stats.requestSyncFailures += 1;
  return { ok: false, outcome: 'no-token' };
}

/**
 * The account is being deleted: Home Graph agentUsers.delete for its agent
 * user id (the account id), which unlinks it and deletes what Google holds
 * for it (services/platform-unlink.js). One call, a new token on a 401.
 * Resolves { ok, outcome, status }: outcome 'deleted', 'not-linked' (404),
 * 'not-configured', 'retry' (429, 5xx or no answer) or 'failed'.
 */
async function deleteAgentUserAsync(user) {
  let token = await getTokenAsync();
  if (!token) return { ok: false, outcome: 'not-configured' };
  const url =
    AGENT_USERS_URL +
    encodeURIComponent(String(user._id)) +
    '?requestId=' +
    require('crypto').randomUUID();
  for (let renewed = false; ; renewed = true) {
    let response;
    try {
      response = await http.delete(url, {
        headers: { Authorization: 'Bearer ' + token },
        timeout: options.timeoutMs,
      });
    } catch (e) {
      response = { status: 0 };
    }
    const status = response.status;
    if (status === 200) return { ok: true, outcome: 'deleted', status };
    if (status === 401 && !renewed) {
      token = await getTokenAsync({ force: true });
      if (!token) return { ok: false, outcome: 'not-configured', status };
      continue;
    }
    if (status === 404) return { ok: false, outcome: 'not-linked', status };
    const outcome = status === 0 || status === 429 || status >= 500 ? 'retry' : 'failed';
    logger.log('warn', '[Home Graph] Agent user not deleted', {
      user: userRef(user),
      status,
    });
    return { ok: false, outcome, status };
  }
}

module.exports = {
  deleteAgentUserAsync,
  options,
  stats,
  isConfigured,
  setServiceAccount,
  getTokenAsync,
  requestSyncAsync,
};
