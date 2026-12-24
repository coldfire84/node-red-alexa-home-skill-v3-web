'use strict';
///////////////////////////////////////////////////////////////////////////
// An account's Alexa inventory: which of its devices Alexa gets, and why
// the others are left out. Discovery (func-alexa.js buildEndpointsAsync),
// change notifications (notify.js), the resend script
// (resend-device-lists.js) and the statistics page (admin-stats.js) all
// use it, so they agree on the same endpoints.
//
// - Devices are taken in endpointId order (lowest first), as discovery
//   reads them.
// - Stored data Amazon's schema would reject is repaired where a safe
//   default exists (device-rules.js alexaDefaults); the stored device is
//   not changed. A device still unsendable after that (no usable name) is
//   left out as invalid, with the problem codes.
// - The first MAX_DEVICES (300, Amazon's limit per customer) devices that
//   can be sent are the inventory; the rest are left out as over the limit.
///////////////////////////////////////////////////////////////////////////
const { MAX_DEVICES, alexaDefaults, unsendable } = require('./device-rules');

// Number order, as MongoDB sorts endpointId; a missing id sorts first
const idOf = (entry) => {
  const id = Number(entry.endpointId);
  return Number.isFinite(id) ? id : -Infinity;
};
const byEndpointId = (a, b) => {
  const x = idOf(a);
  const y = idOf(b);
  return x < y ? -1 : x > y ? 1 : 0;
};

/**
 * One device on its own: { fixes, reasons }. fixes: alexaDefaults(device)
 * (fixes.repaired lists the defaults applied); reasons: the problem codes
 * that still keep it out after the defaults, empty when it can be sent.
 */
function alexaEligibility(device) {
  const fixes = alexaDefaults(device);
  const reasons = unsendable({
    friendlyName: device && device.friendlyName,
    description: fixes.description,
    displayCategories: fixes.displayCategories,
    cookie: fixes.cookie,
  }).map((p) => p.code);
  return { fixes, reasons: [...new Set(reasons)] };
}

/**
 * The selection step on its own, for callers that keep only a summary of
 * each device: entries are { endpointId, reasons, ... } (reasons from
 * alexaEligibility). Returns { sent, invalid, overLimit }, each a list of
 * the entries in endpointId order.
 */
function selectInventory(entries) {
  const sent = [];
  const invalid = [];
  const overLimit = [];
  for (const entry of [...entries].sort(byEndpointId)) {
    if (entry.reasons.length > 0) invalid.push(entry);
    else if (sent.length >= MAX_DEVICES) overLimit.push(entry);
    else sent.push(entry);
  }
  return { sent, invalid, overLimit };
}

/**
 * The inventory of one account, given all of its devices (any order):
 * { sent, invalid, overLimit }, each a list of
 * { device, endpointId, fixes, reasons } in endpointId order.
 */
function alexaInventory(devices) {
  return selectInventory(
    (devices || []).map((device) =>
      Object.assign(
        { device, endpointId: device.endpointId },
        alexaEligibility(device)
      )
    )
  );
}

/**
 * The devices an AddOrUpdateReport carries after changes, given all of the
 * account's devices as they are now, the changed endpointIds and the
 * deleted endpointIds: the changed devices that are in the inventory, plus,
 * when a delete may have made room in a full inventory, the devices that
 * moved into it. A device that moved in is one of the last ones in the
 * inventory: one for each deleted endpointId no higher than the last
 * device sent (a deleted device above it was not in the inventory). Some
 * of those may already have been in it (the deleted device was invalid);
 * sending them again is harmless.
 */
function notifySelection(devices, { changed = [], deleted = [] } = {}) {
  const { sent } = alexaInventory(devices);
  const wanted = new Set([...changed].map(Number));
  const picked = new Set(sent.filter((e) => wanted.has(idOf(e))));
  if (deleted.length > 0 && sent.length >= MAX_DEVICES) {
    const last = idOf(sent[sent.length - 1]);
    const room = [...new Set([...deleted].map(Number))].filter(
      (id) => id <= last
    ).length;
    if (room > 0) sent.slice(-room).forEach((e) => picked.add(e));
  }
  return sent.filter((e) => picked.has(e)).map((e) => e.device);
}

module.exports = {
  alexaEligibility,
  selectInventory,
  alexaInventory,
  notifySelection,
  MAX_DEVICES,
};
