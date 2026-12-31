'use strict';
///////////////////////////////////////////////////////////////////////////
// Outbound HTTP to Amazon and Google (Login with Amazon, the Alexa event
// gateway, Google OAuth and Home Graph).
//
// post() and delete() resolve { status, data } for every HTTP answer, whatever the
// status, so callers can follow each platform's error table. It rejects
// only when there was no answer (network error or timeout).
//
// The functions live on one exported object so tests can replace them with
// fakes; production code always calls them through this object.
///////////////////////////////////////////////////////////////////////////
const axios = require('axios');
const crypto = require('crypto');
// PREVIEW_MODE=1: no calls go out (services/preview.js)
const preview = require('./preview');

const DEFAULT_TIMEOUT_MS = 10000;

const http = {
  async post(url, data, options = {}) {
    // Preview mode: rejects as a call with no answer would
    if (preview.enabled()) preview.refuseOutbound(url);
    const response = await axios({
      method: 'post',
      url,
      data,
      headers: options.headers || {},
      timeout: options.timeout || DEFAULT_TIMEOUT_MS,
      validateStatus: () => true,
    });
    return { status: response.status, data: response.data };
  },
  async delete(url, options = {}) {
    // Preview mode: rejects as a call with no answer would
    if (preview.enabled()) preview.refuseOutbound(url);
    const response = await axios({
      method: 'delete',
      url,
      headers: options.headers || {},
      timeout: options.timeout || DEFAULT_TIMEOUT_MS,
      validateStatus: () => true,
    });
    return { status: response.status, data: response.data };
  },
  sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms).unref());
  },
  now() {
    return Date.now();
  },
};

// A short, stable reference to an account for log lines, so logs carry no
// user names: the first 12 hex characters of a SHA-256 of the account id.
function userRef(userOrId) {
  const id = userOrId && userOrId._id !== undefined ? userOrId._id : userOrId;
  return (
    'u-' +
    crypto.createHash('sha256').update(String(id)).digest('hex').slice(0, 12)
  );
}

module.exports = { http, userRef };
