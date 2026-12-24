'use strict';
///////////////////////////////////////////////////////////////////////////
// Proactive discovery events (Alexa.Discovery AddOrUpdateReport and
// DeleteReport), sent when a customer adds, changes or deletes devices.
// The endpoints are built by the same code as the discovery response
// (func-alexa.js buildEndpointsAsync). An event holds at most 300 endpoints
// and 256 KB (Amazon's limits); larger sets are split.
///////////////////////////////////////////////////////////////////////////
const { v4: uuidv4 } = require('uuid');
const gateway = require('./alexa-gateway');
const { buildEndpointsAsync } = require('./func-alexa');

const MAX_ENDPOINTS = 300;
// Below Amazon's 256 KB, leaving room for the header and the token
const MAX_PAYLOAD_BYTES = 250 * 1024;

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

/** Split endpoints into lists within Amazon's count and size limits. */
function batches(endpoints) {
  const out = [];
  let current = [];
  let size = 0;
  for (const endpoint of endpoints) {
    const bytes = Buffer.byteLength(JSON.stringify(endpoint));
    if (
      current.length > 0 &&
      (current.length >= MAX_ENDPOINTS || size + bytes > MAX_PAYLOAD_BYTES)
    ) {
      out.push(current);
      current = [];
      size = 0;
    }
    current.push(endpoint);
    size += bytes;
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
  { devices = [], deleted = [], readOnly = false }
) {
  const results = [];
  const events = [];
  for (const ids of batches(
    deleted.map((id) => ({ endpointId: String(id) }))
  )) {
    events.push(['DeleteReport', ids]);
  }
  for (const endpoints of batches(await buildEndpointsAsync(devices))) {
    events.push(['AddOrUpdateReport', endpoints]);
  }
  for (const [name, endpoints] of events) {
    const result = await gateway.sendEventAsync(
      user,
      discoveryEvent(name, endpoints),
      { kind: name, readOnly }
    );
    results.push(
      Object.assign({ kind: name, endpoints: endpoints.length }, result)
    );
    if (!result.ok) return { ok: false, results };
  }
  return { ok: true, results };
}

module.exports = { sendDiscoveryReportsAsync, batches, MAX_ENDPOINTS };
