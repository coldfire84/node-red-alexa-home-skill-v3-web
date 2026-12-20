var mongoose = require('mongoose');
var Schema = mongoose.Schema;
var passportLocalMongoose = require('passport-local-mongoose');

var Account = new Schema({
  username: String,
  password: String,
  email: String,
  country: String,
  region: String,
  mqttPass: { type: String, default: '' },
  superuser: { type: Boolean, default: false },
  topics: { type: Number },
  created: {
    type: Date,
    // Set on new accounts only. Mongoose also applies defaults to documents
    // read without the field and would save them, so an old account would
    // otherwise get today's date the next time it logs in or is saved.
    default: function () {
      return this.isNew ? new Date() : undefined;
    },
  },
  activeServices: [],
  active: { type: Boolean, default: true },
  isVerified: { type: Boolean, default: false },
});

var options = {
  usernameUnique: true,
  saltlen: 12,
  keylen: 24,
  iterations: 901,
  encoding: 'base64',
  limitAttempts: true,
  usernameQueryFields: ['email'],
};

Account.plugin(passportLocalMongoose, options);

module.exports = mongoose.model('Account', Account);
