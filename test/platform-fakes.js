'use strict';
// Fakes for the outbound HTTP calls to Amazon and Google
// (src/services/platform-http.js). Each test installs them, says how each
// URL answers, and restores the real functions afterwards.
const path = require('path');

module.exports = function platformFakes(SRC) {
  const { http } = require(path.join(SRC, 'services', 'platform-http'));
  const real = { post: http.post, delete: http.delete, sleep: http.sleep };
  const env = {};
  const calls = [];
  const sleeps = [];
  let routes = [];

  /**
   * Answer requests whose URL starts with prefix. reply is an answer
   * ({ status, data }), a function (call) => answer, or a list of either,
   * used in turn (the last one repeats). An answer of { reject: 'ETIMEDOUT' }
   * rejects, as axios does when there is no answer.
   */
  function on(prefix, reply) {
    const queue = Array.isArray(reply) ? reply.slice() : [reply];
    routes.unshift({ prefix, next: () => (queue.length > 1 ? queue.shift() : queue[0]) });
  }

  function install({ alexaCredentials = true } = {}) {
    calls.length = 0;
    sleeps.length = 0;
    // A throttling pause one test set (alexa-gateway.js) ends with it
    const { throttle } = require(path.join(SRC, 'services', 'alexa-gateway'));
    if (throttle) throttle.until = 0;
    routes = [];
    for (const name of ['ALEXA_CLIENTID', 'ALEXA_CLIENTSECRET']) env[name] = process.env[name];
    if (alexaCredentials) {
      process.env.ALEXA_CLIENTID = 'amzn1.application-oa2-client.test';
      process.env.ALEXA_CLIENTSECRET = 'test-client-secret-value';
    }
    http.post = async (url, data, options = {}) => {
      const call = { url, data, options };
      calls.push(call);
      const route = routes.find((r) => url.startsWith(r.prefix));
      if (!route) throw Object.assign(new Error('no fake for ' + url), { code: 'ENOTFOUND' });
      let answer = route.next();
      if (typeof answer === 'function') answer = await answer(call);
      if (answer && answer.reject) throw Object.assign(new Error(answer.reject), { code: answer.reject });
      return answer;
    };
    http.delete = async (url, options = {}) => http.post(url, undefined, Object.assign({ method: 'delete' }, options));
    http.sleep = async (ms) => {
      sleeps.push(ms);
    };
  }

  function restore() {
    http.post = real.post;
    http.delete = real.delete;
    http.sleep = real.sleep;
    for (const [name, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }

  const LWA = 'https://api.amazon.com/auth/o2/token';
  const GATEWAY = {
    NA: 'https://api.amazonalexa.com/v3/events',
    EU: 'https://api.eu.amazonalexa.com/v3/events',
    FE: 'https://api.fe.amazonalexa.com/v3/events',
  };
  let issued = 0;
  /** A Login with Amazon token answer with new, unique tokens. */
  function lwaTokens() {
    issued += 1;
    return {
      status: 200,
      data: {
        access_token: 'Atza|fake-access-' + issued + '-' + Date.now(),
        refresh_token: 'Atzr|fake-refresh-' + issued + '-' + Date.now(),
        token_type: 'bearer',
        expires_in: 3600,
      },
    };
  }
  const gatewayError = (status, code) => ({
    status,
    data: { header: { namespace: 'System', name: 'Exception' }, payload: { code, description: 'test' } },
  });
  const lwaForm = (call) => Object.fromEntries(new URLSearchParams(call.data));

  /**
   * A held answer, for interleaving: use reply as an answer function;
   * arrived resolves with the call once the request is made, and the
   * request is answered with whatever release(answer) is given.
   */
  function held() {
    let arrive;
    let answer;
    const arrived = new Promise((resolve) => (arrive = resolve));
    const released = new Promise((resolve) => (answer = resolve));
    return {
      reply: (call) => {
        arrive(call);
        return released;
      },
      arrived,
      release: (value) => answer(value),
    };
  }

  return { http, calls, sleeps, on, install, restore, LWA, GATEWAY, lwaTokens, gatewayError, lwaForm, held };
};
