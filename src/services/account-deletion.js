'use strict';
///////////////////////////////////////////////////////////////////////////
// Deleting an account: what a person deleting their own account in My
// Account removes (routes/default.js, DELETE /account/:user_id), and what
// the unused-account job removes (services/inactive-accounts.js), so both
// remove exactly the same data, in the same order:
//   - the Login with Amazon grant and tokens (the Alexa event gateway);
//   - the account itself (with its MQTT password and lastSeen dates);
//   - this site's OAuth grant codes, access and refresh tokens (the Alexa
//     and Google Home links);
//   - the account's devices, with their state;
//   - the account's MQTT topics document.
///////////////////////////////////////////////////////////////////////////
const Account = require('../models/account');
const oauthModels = require('../models/oauth');
const Devices = require('../models/devices');
const Topics = require('../models/topics');
const alexaGateway = require('./alexa-gateway');

/** Deletes account (an account document) and everything listed above. */
async function deleteAccountAsync(account) {
  const userId = account._id;
  await alexaGateway.unlinkAsync(account._id);
  await Account.deleteOne({ _id: userId });
  await oauthModels.GrantCode.deleteMany({ user: userId });
  await oauthModels.AccessToken.deleteMany({ user: userId });
  await oauthModels.RefreshToken.deleteMany({ user: userId });
  await Devices.deleteMany({ username: account.username });
  await Topics.deleteOne({ _id: account.topics });
}

module.exports = { deleteAccountAsync };
