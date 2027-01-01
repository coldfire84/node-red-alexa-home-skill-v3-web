var uid = require('uid2');
var mongoose = require('./mongoose');
var Schema = mongoose.Schema;

var LostPassword = new Schema({
  // The SHA-256 of the link's code (services/link-tokens.js). Links sent
  // before 0.66 hold the code itself, made by this default
  uuid: {
    type: String,
    unique: true,
    required: true,
    default: function () {
      return uid(42);
    },
  },
  user: { type: Schema.Types.ObjectId, ref: 'Account' },
  // The account's emailRevision when the link was made: the link resets
  // the password only while the account still has it (services/
  // email-change.js resetWithLinkAsync). Unset on links made before 0.58:
  // they work only while no change is pending and the revision is 0.
  revision: { type: Number },
  // The account's passwordRevision when the link was made: the link resets
  // the password only while the account still has it, so once any reset
  // or change has been written every older link is dead. Unset on links
  // made before 0.62: they are refused.
  passwordRevision: { type: Number },
  createdDate: {
    type: Date,
    expires: 86400,
    default: function () {
      return new Date();
    },
  },
});

module.exports = mongoose.model('LostPassword', LostPassword);
