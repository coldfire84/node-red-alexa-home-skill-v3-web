var mongoose = require('./mongoose');
var Schema = mongoose.Schema;

var GrantCodeSchema = new Schema({
  code: { type: String, unique: true },
  user: { type: Schema.Types.ObjectId, ref: 'Account' },
  active: { type: Boolean, default: true },
  // Alexa region of the customer (NA, EU or FE), as the Lambda reported it
  // with AcceptGrant. Unset: derived from the account (alexa-region.js).
  region: String,
  // The relink whose staged tokens are the account's (see "Relink" in
  // services/alexa-gateway.js). Unset for links made before 0.55 and first
  // links.
  link: Schema.Types.ObjectId,
});

var AccessTokenSchema = new Schema({
  token: { type: String, unique: true },
  user: { type: Schema.Types.ObjectId, ref: 'Account' },
  grant: { type: Schema.Types.ObjectId, ref: 'AlexaAuthGrantCode' },
  expires: {
    type: Date,
    default: function () {
      var today = new Date();
      var length = 60; // Length (in minutes) of our access token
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
  // A relink's access token, not in use until the grant names its link;
  // created: the relink created this document (removed if it is undone)
  staged: {
    token: String,
    expires: Date,
    link: Schema.Types.ObjectId,
    created: Boolean,
  },
});

var RefreshTokenSchema = new Schema({
  token: { type: String, unique: true },
  user: { type: Schema.Types.ObjectId, ref: 'Account' },
  // A relink's refresh token, not in use until the grant names its link;
  // created: the relink created this document (removed if it is undone)
  staged: { token: String, link: Schema.Types.ObjectId, created: Boolean },
});

var AlexaAuthGrantCode = mongoose.model('AlexaAuthGrantCode', GrantCodeSchema);
var AlexaAuthAccessToken = mongoose.model(
  'AlexaAuthAccessToken',
  AccessTokenSchema
);
var AlexaAuthRefreshToken = mongoose.model(
  'AlexaAuthRefreshToken',
  RefreshTokenSchema
);

module.exports = {
  AlexaAuthGrantCode: AlexaAuthGrantCode,
  AlexaAuthAccessToken: AlexaAuthAccessToken,
  AlexaAuthRefreshToken: AlexaAuthRefreshToken,
};
