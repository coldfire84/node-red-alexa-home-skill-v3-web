'use strict';
///////////////////////////////////////////////////////////////////////////
// Clients: what each Node-RED install of an account last reported in its
// presence message (add-in 0.5 and later), collection "clients". One
// document per account and install ID, written only by services/clients.js.
// The version and device list are what the install says about itself.
// Removed with the account (services/account-deletion.js), and by MongoDB
// 90 days after the install went offline (expireAt, a TTL index).
///////////////////////////////////////////////////////////////////////////
const mongoose = require('./mongoose');

const Client = new mongoose.Schema(
  {
    // The account's username (from the topic)
    user: { type: String, required: true },
    // The account's _id: the record belongs to this account, so a later
    // account with the same username does not inherit it
    accountId: { type: mongoose.Schema.Types.ObjectId, required: true },
    // A lower-case UUID the install keeps across restarts and upgrades (the
    // last level of its presence topic)
    installId: { type: String, required: true },
    // The kind of client: "node-red" for the add-in
    type: String,
    version: String,
    // The presence format number of the last readable message
    schema: Number,
    // online: its presence message; offline: the empty message of its clean
    // close or MQTT Last Will, or no presence message again within a while
    // of the web app reconnecting to the broker
    reportedStatus: { type: String, enum: ['online', 'offline'] },
    // valid: devices is the install's whole list; omitted: it sent no list
    // (over the format's limits); invalid: its last message could not be read
    inventoryStatus: { type: String, enum: ['valid', 'omitted', 'invalid'] },
    // Endpoint IDs with a deployed command node, as last reported; kept
    // while offline
    devices: [String],
    // When the last message was handled, and whether it came live or as a
    // retained message replayed when the web app connected to the broker
    observedAt: Date,
    observedFrom: { type: String, enum: ['live', 'retained'] },
    // The last live (not replayed) online message
    lastLiveAt: Date,
    // When status, type, version or device list last changed
    lastChangeAt: Date,
    // When it went offline; unset while online
    offlineAt: Date,
    // offlineAt + 90 days while offline, unset while online
    expireAt: Date,
  },
  { collection: 'clients', versionKey: false }
);

Client.index({ accountId: 1, installId: 1 }, { unique: true });
Client.index({ reportedStatus: 1, observedAt: 1 });
Client.index({ expireAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('Client', Client);
