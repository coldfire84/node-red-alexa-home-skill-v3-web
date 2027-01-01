'use strict';
// One email in the mail queue (services/mail). Bodies are never stored: the
// sender renders each email when it sends it, from the kind's prepare().
// to and params are removed when the message reaches a final state; the
// record is deleted MAIL_RECORD_KEEP_MS after that (purgeAt).
const mongoose = require('./mongoose');
const Schema = mongoose.Schema;

const STATES = [
  'queued',
  'sending',
  'sent',
  'failed',
  'cancelled',
  'suppressed',
  'expired',
];
const FINAL = STATES.filter((s) => s !== 'queued' && s !== 'sending');

const MailMessage = new Schema(
  {
    kind: { type: String, required: true },
    lane: { type: String, required: true },
    state: { type: String, required: true, enum: STATES, default: 'queued' },
    // The logical key (kind, reference and revision) while the message is
    // queued or being sent; removed at finish, so the next one can use it
    live: { type: String },
    to: { type: String },
    account: { type: Schema.Types.ObjectId },
    signup: { type: Schema.Types.ObjectId },
    generation: { type: Number },
    // Non-secret values in the kind's declared shape: never an address or
    // a token
    params: { type: Schema.Types.Mixed },
    locale: { type: String },
    // The per-address reservation (services/mail/admission.js: an HMAC
    // of the address and the day), given back when nothing was sent
    admission: { type: Schema.Types.Mixed },
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, required: true },
    nextAttemptAt: { type: Date, required: true },
    // Past this it is expired, not sent
    expiresAt: { type: Date, required: true },
    claim: { type: String },
    claimedUntil: { type: Date },
    // sent, retry, refused, failed, limit, unavailable, interrupted
    outcome: { type: String },
    // The SMTP reply code only, never the server's text
    code: { type: Number },
    createdAt: { type: Date, required: true },
    finishedAt: { type: Date },
    purgeAt: { type: Date, expires: 0 },
  },
  { collection: 'mailmessages', versionKey: false }
);
MailMessage.index({ state: 1, lane: 1, nextAttemptAt: 1 });
MailMessage.index({ account: 1 });
MailMessage.index({ live: 1 }, { unique: true, sparse: true });
MailMessage.index({ state: 1, finishedAt: 1 });

module.exports = mongoose.model('MailMessage', MailMessage);
module.exports.STATES = STATES;
module.exports.FINAL = FINAL;
