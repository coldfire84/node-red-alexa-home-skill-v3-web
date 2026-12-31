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
//
// withDeadline(at, fn): every call fn makes through this object, however
// deep, ends by at (a time in ms). A request's timeout is cut to the time
// left (the whole request, body included), a request after it rejects at
// once as one with no answer would, and a sleep ends at it. Account deletion uses it (platform-unlink.js) so
// nothing it starts is still talking to Amazon or Google after its wait.
///////////////////////////////////////////////////////////////////////////
const { AsyncLocalStorage } = require('async_hooks');
const axios = require('axios');
const crypto = require('crypto');
// PREVIEW_MODE=1: no calls go out (services/preview.js)
const preview = require('./preview');

const DEFAULT_TIMEOUT_MS = 10000;
const deadlines = new AsyncLocalStorage();

/** Runs fn with a deadline for its calls (see above); resolves what fn does. */
const withDeadline = (at, fn) => deadlines.run(at, fn);
// The time left before the deadline, Infinity with none
function timeLeft() {
  const at = deadlines.getStore();
  return at === undefined ? Infinity : at - Date.now();
}
// The timeout for a request: the one asked for, cut to the time left.
// Rejects as a request with no answer when no time is left
function timeoutFor(asked) {
  const left = timeLeft();
  if (left <= 0) {
    const e = new Error('Deadline passed');
    e.code = 'ECONNABORTED';
    throw e;
  }
  return Math.max(1, Math.floor(Math.min(asked || DEFAULT_TIMEOUT_MS, left)));
}
// The request's whole time (axios's timeout does not cover a slow body):
// aborted when its timeout is over
function limits(asked) {
  const timeout = timeoutFor(asked);
  return { timeout, signal: AbortSignal.timeout(timeout) };
}

const http = {
  async post(url, data, options = {}) {
    // Preview mode: rejects as a call with no answer would
    if (preview.enabled()) preview.refuseOutbound(url);
    const response = await axios({
      method: 'post',
      url,
      data,
      headers: options.headers || {},
      ...limits(options.timeout),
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
      ...limits(options.timeout),
      validateStatus: () => true,
    });
    return { status: response.status, data: response.data };
  },
  sleep(ms) {
    const wait = Math.max(0, Math.min(ms, timeLeft()));
    return new Promise((resolve) => setTimeout(resolve, wait).unref());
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

module.exports = { http, userRef, withDeadline, timeLeft };
