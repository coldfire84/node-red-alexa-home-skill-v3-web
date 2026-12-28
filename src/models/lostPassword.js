var uid = require('uid2');
var mongoose = require('./mongoose');
var Schema = mongoose.Schema;

var LostPassword = new Schema({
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
  // email-change.js resetWithLinkAsync). Unset (0) on links made before.
  revision: { type: Number },
  createdDate: {
    type: Date,
    expires: 86400,
    default: function () {
      return new Date();
    },
  },
});

module.exports = mongoose.model('LostPassword', LostPassword);
