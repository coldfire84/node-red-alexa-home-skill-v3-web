'use strict';
///////////////////////////////////////////////////////////////////////////
// Google Home Graph: the service-account access token (shared by Report
// State and Request Sync) and Request Sync.
//
// - Token: from the service-account key in ghomejwt.json, cached until five
//   minutes before it expires, one request at a time.
// - Request Sync: authorised with that token, as Google's reference
//   requires (no API key). Synchronous (async: false): with async: true
//   Google queues the request and "the caller will not receive any error
//   responses" (requestSync reference), so an unlinked account would go
//   unnoticed. A 404 means the account is not linked with Google: Google is
//   marked inactive for that account only, unless Google was issued a token
//   or grant for the account by our OAuth server since the request started
//   (a relink, or a refresh: the link is in use), so a late 404 from before
//   a relink does not undo it. Synchronous mode allows one
//   request in flight per agentUserId (a second gets 429); callers
//   (notify.js) keep one per account. 429, 5xx and no answer are retried
//   later, with backoff; a 401 gets a new token and one more try.
///////////////////////////////////////////////////////////////////////////
const fs = require('fs');
const jwt = require('jsonwebtoken');
const querystring = require('querystring');
const logger = require('../loaders/logger');
const Account = require('../models/account');
const OAuth = require('../models/oauth');
const { Types } = require('../models/mongoose');
const { http, userRef } = require('./platform-http');

const KEY_FILE = 'ghomejwt.json';
const TOKEN_URL = 'https://accounts.google.com/o/oauth2/token';
const SCOPE = 'https://www.googleapis.com/auth/homegraph';
const REQUEST_SYNC_URL =
  'https://homegraph.googleapis.com/v1/devices:requestSync';
// The OAuth application Google links with (as in routes/ghome.js)
const GOOGLE_REDIRECT_DOMAIN = 'oauth-redirect.googleusercontent.com';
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
      '[Home Graph] No service-account key (' +
        KEY_FILE +
        '): Report State and Request Sync are off'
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
 * Whether our OAuth server issued Google an access token or grant for the
 * account at or after startedMs (document ids carry their creation second).
 * Without a Google application, tokens for any application count.
 */
async function linkedSinceAsync(id, startedMs) {
  const since = {
    $gte: Types.ObjectId.createFromTime(Math.floor(startedMs / 1000)),
  };
  const filter = { user: id, _id: since };
  const app = await OAuth.Application.findOne(
    { domains: GOOGLE_REDIRECT_DOMAIN },
    { _id: 1 }
  );
  if (app) filter.application = app._id;
  return Boolean(
    (await OAuth.AccessToken.exists(filter)) ||
      (await OAuth.GrantCode.exists(filter))
  );
}

/**
 * Ask Google to send a SYNC for the account. Resolves { ok, outcome,
 * status }; it never rejects for an answer from Google.
 */
async function requestSyncAsync(user) {
  const ref = userRef(user);
  // Real time: compared with database ids, not with the (test) clock
  const startedMs = Date.now();
  let token = await getTokenAsync();
  if (!token) return { ok: false, outcome: 'not-configured' };
  let renewed = false;
  let retries = 0;
  for (;;) {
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
      if (await linkedSinceAsync(user._id, startedMs)) {
        stats.requestSyncFailures += 1;
        logger.log(
          'info',
          '[Home Graph] Not linked, but linked again since: Google kept active',
          { user: ref }
        );
        return { ok: false, outcome: 'relinked', status };
      }
      await Account.updateOne(
        { _id: user._id },
        { $pull: { activeServices: 'Google' } }
      );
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

module.exports = {
  options,
  stats,
  isConfigured,
  setServiceAccount,
  getTokenAsync,
  requestSyncAsync,
};
