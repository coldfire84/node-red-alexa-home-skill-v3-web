var uid = require('uid2');
var mongoose = require('./mongoose');
var Schema = mongoose.Schema;
var AutoIncrement = require('./sequence');

var ApplicationSchema = new Schema({
  title: { type: String, required: true },
  oauth_id: { type: Number, unique: true },
  oauth_secret: {
    type: String,
    unique: true,
    default: function () {
      return uid(42);
    },
  },
  domains: [{ type: String }],
  // The exact redirect URLs linking may use (Admin, Services). While the
  // list is empty, a redirect is matched by its host in domains, https only
  redirect_uris: [{ type: String }],
});

var GrantCodeSchema = new Schema({
  code: {
    type: String,
    unique: true,
    default: function () {
      return uid(24);
    },
  },
  user: { type: Schema.Types.ObjectId, ref: 'Account' },
  application: { type: Schema.Types.ObjectId, ref: 'Application' },
  scope: [{ type: String }],
  active: { type: Boolean, default: true },
  // The current authorisation code (code above): replaced on every
  // authorisation, usable once until codeExpires, for the redirect URL and
  // PKCE challenge it was issued with. Grants made before these fields
  // existed have no codeExpires, so their codes cannot be exchanged
  codeExpires: { type: Date },
  codeUsedAt: { type: Date, default: null },
  codeRedirectUri: { type: String },
  codeChallenge: { type: String },
  codeChallengeMethod: { type: String },
});

var AccessTokenSchema = new Schema({
  token: {
    type: String,
    unique: true,
    default: function () {
      return uid(124);
    },
  },
  user: { type: Schema.Types.ObjectId, ref: 'Account' },
  application: { type: Schema.Types.ObjectId, ref: 'Application' },
  grant: { type: Schema.Types.ObjectId, ref: 'GrantCode' },
  scope: [{ type: String }],
  expires: {
    type: Date,
    default: function () {
      var today = new Date();
      var length = 30; // Length (in minutes) of our access token
      // var length = 60 * 24 * 90; // Length (in minutes) of our access token
      return new Date(today.getTime() + length * 60000);
    },
  },
  active: {
    type: Boolean,
    get: function (value) {
      if (this.expires < new Date() || !value) {
        return false;
      } else {
        return value;
      }
    },
    default: true,
  },
});

var RefreshTokenSchema = new Schema({
  token: {
    type: String,
    unique: true,
    default: function () {
      return uid(124);
    },
  },
  user: { type: Schema.Types.ObjectId, ref: 'Account' },
  application: { type: Schema.Types.ObjectId, ref: 'Application' },
});

ApplicationSchema.plugin(AutoIncrement, { inc_field: 'oauth_id' });
// An account's grant codes and tokens are found and deleted by user (token
// removal in My Account and the admin pages, account deletion), so each
// collection has an index on it rather than reading every document
GrantCodeSchema.index({ user: 1 });
AccessTokenSchema.index({ user: 1 });
RefreshTokenSchema.index({ user: 1 });

var Application = mongoose.model('Application', ApplicationSchema);
var GrantCode = mongoose.model('GrantCode', GrantCodeSchema);
var AccessToken = mongoose.model('AccessToken', AccessTokenSchema);
var RefreshToken = mongoose.model('RefreshToken', RefreshTokenSchema);

module.exports = {
  Application: Application,
  GrantCode: GrantCode,
  AccessToken: AccessToken,
  RefreshToken: RefreshToken,
};
