'use strict';
///////////////////////////////////////////////////////////////////////////
// TRUST_PROXY: which proxies the app trusts (server/create-app.js), and
// the start-up check of the setting (config/startup.js)
///////////////////////////////////////////////////////////////////////////
const express = require('express');

// Proxies trusted by default in production: one, the reverse proxy on the
// same host (nginx in the documented set-up)
const DEFAULT_TRUSTED_HOPS = 1;
// More proxy hops than any real set-up has; a larger count trusts nearly
// every address in X-Forwarded-For
const MAX_TRUSTED_HOPS = 10;

/**
 * Express's "trust proxy" setting from TRUST_PROXY: which proxies may set
 * X-Forwarded-For (and X-Forwarded-Proto), and so req.ip, which the rate
 * limiters count by, and req.secure, which secure cookies need. TRUST_PROXY
 * is a number of proxy hops in front of the app, or a comma-separated list
 * of proxy addresses and subnets (CIDR) or Express's names loopback,
 * linklocal and uniquelocal. Unset: one hop in production, none otherwise.
 * "true" (trust every proxy) is refused: any client could then choose the
 * address the rate limiters count by; so are more than MAX_TRUSTED_HOPS
 * hops and an empty list. Returns { value, problem }, where problem says
 * why TRUST_PROXY was not used, if it was not.
 */
function trustProxySetting(text, production) {
  const fallback = production ? DEFAULT_TRUSTED_HOPS : false;
  const value = typeof text === 'string' ? text.trim() : '';
  if (value === '') return { value: fallback };
  if (/^\d+$/.test(value)) {
    const hops = Number(value);
    if (hops <= MAX_TRUSTED_HOPS) return { value: hops };
    return {
      value: fallback,
      problem:
        'TRUST_PROXY is more than ' +
        MAX_TRUSTED_HOPS +
        ' proxies in front of the app',
    };
  }
  if (value.toLowerCase() === 'false') return { value: false };
  if (value.toLowerCase() === 'true') {
    return {
      value: fallback,
      problem:
        'TRUST_PROXY=true would let any client set its own address; use a number of proxies or their addresses',
    };
  }
  const list = value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (list.length === 0) {
    return { value: fallback, problem: 'TRUST_PROXY lists no proxies' };
  }
  try {
    // Express checks each address and subnet when the setting is made
    express().set('trust proxy', list);
  } catch (e) {
    return {
      value: fallback,
      problem: 'TRUST_PROXY is not a number or a list of addresses',
    };
  }
  return { value: list };
}

module.exports = { trustProxySetting, DEFAULT_TRUSTED_HOPS, MAX_TRUSTED_HOPS };
