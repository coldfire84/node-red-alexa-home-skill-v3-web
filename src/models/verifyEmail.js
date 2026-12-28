var mongoose = require('./mongoose');
var Schema = mongoose.Schema;

const verifyEmail = new Schema({
  user: { type: Schema.Types.ObjectId, required: true, ref: 'Account' },
  token: { type: String, required: true },
  // The address the link was sent to; the link is refused once the
  // account has another address. Unset on links sent before this field.
  email: { type: String },
  createdAt: { type: Date, required: true, default: Date.now, expires: 43200 },
});

module.exports = mongoose.model('VerifyEmail', verifyEmail);
