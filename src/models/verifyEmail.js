var mongoose = require('./mongoose');
var Schema = mongoose.Schema;

const verifyEmail = new Schema({
  user: { type: Schema.Types.ObjectId, required: true, ref: 'Account' },
  // The SHA-256 of the link's code (services/link-tokens.js). Links sent
  // before 0.66 hold the code itself
  token: { type: String, required: true },
  // The address the link was sent to; the link is refused once the
  // account has another address. Unset on links sent before this field.
  email: { type: String },
  // The account's emailRevision when the link was made
  // (services/email-change.js). Unset (0) on links made before it.
  revision: { type: Number },
  createdAt: { type: Date, required: true, default: Date.now, expires: 43200 },
});

module.exports = mongoose.model('VerifyEmail', verifyEmail);
