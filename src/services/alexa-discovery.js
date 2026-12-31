'use strict';
///////////////////////////////////////////////////////////////////////////
// Proactive discovery events (Alexa.Discovery AddOrUpdateReport and
// DeleteReport), sent when a customer adds, changes or deletes devices.
// The endpoints are built by the same code as the discovery response
// (func-alexa.js buildEndpointsAsync). An event holds at most 300 endpoints
// and its payload at most 256 KB ("Alexa.Discovery": "Maximum payload size
// for AddOrUpdateReport event – 256 kilobytes (KB)"); larger sets are split.
///////////////////////////////////////////////////////////////////////////
// Random (version 4) UUIDs from Node.js itself
const { randomUUID: uuidv4 } = require('crypto');
const gateway = require('./alexa-gateway');
const { buildEndpointsAsync } = require('./func-alexa');

const MAX_ENDPOINTS = 300;
// 256 KB read as 256,000 bytes (the smaller reading), less 4 KB for the
// header and the scope with its token: the budget for the endpoints array
const MAX_EVENT_BYTES = 256 * 1000;
const MAX_ENDPOINTS_BYTES = MAX_EVENT_BYTES - 4096;

function discoveryEvent(name, endpoints) {
  return (token) => ({
    event: {
      header: {
        namespace: 'Alexa.Discovery',
        name,
        payloadVersion: '3',
        messageId: uuidv4(),
      },
      payload: {
        endpoints,
        scope: { type: 'BearerToken', token },
      },
    },
  });
}

/**
 * Split endpoints into lists within Amazon's count and size limits. The
 * size counted is the serialised array, brackets and commas included.
 */
function batches(endpoints) {
  const out = [];
  let current = [];
  let size = 2; // []
  for (const endpoint of endpoints) {
    const bytes = Buffer.byteLength(JSON.stringify(endpoint));
    const separator = current.length > 0 ? 1 : 0;
    if (
      current.length > 0 &&
      (current.length >= MAX_ENDPOINTS ||
        size + separator + bytes > MAX_ENDPOINTS_BYTES)
    ) {
      out.push(current);
      current = [];
      size = 2;
    }
    size += (current.length > 0 ? 1 : 0) + bytes;
    current.push(endpoint);
  }
  if (current.length > 0) out.push(current);
  return out;
}

/**
 * Tell Alexa about deleted endpoints (endpointIds) and added or changed
 * devices (device documents). Deletes go first. Resolves { ok, results };
 * it stops at the first event Alexa does not accept. readOnly: never
 * refresh, write or delete tokens (the resend script; see
 * alexa-gateway.js sendEventAsync).
 */
async function sendDiscoveryReportsAsync(
  user,
  { devices = [], deleted = [], readOnly = false, cancelled }
) {
  const results = [];
  const events = [];
  for (const ids of batches(
    deleted.map((id) => ({ endpointId: String(id) }))
  )) {
    events.push(['DeleteReport', ids]);
  }
  for (const endpoints of batches(
    await buildEndpointsAsync(devices, { user })
  )) {
    events.push(['AddOrUpdateReport', endpoints]);
  }
  for (const [name, endpoints] of events) {
    // cancelled(): the account is being deleted (notify.js); nothing more
    // goes to Amazon
    if (cancelled && cancelled())
      return {
        ok: false,
        results: results.concat({
          kind: name,
          ok: false,
          outcome: 'cancelled',
        }),
      };
    const result = await gateway.sendEventAsync(
      user,
      discoveryEvent(name, endpoints),
      { kind: name, readOnly, cancelled }
    );
    results.push(
      Object.assign({ kind: name, endpoints: endpoints.length }, result)
    );
    if (!result.ok) return { ok: false, results };
  }
  return { ok: true, results };
}

module.exports = {
  sendDiscoveryReportsAsync,
  batches,
  discoveryEvent,
  MAX_ENDPOINTS,
  MAX_EVENT_BYTES,
};
