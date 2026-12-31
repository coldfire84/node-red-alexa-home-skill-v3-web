///////////////////////////////////////////////////////////////////////////
// Depends
///////////////////////////////////////////////////////////////////////////
var Account = require('../models/account');
var logger = require('../loaders/logger');
var Acls = require('../models/acls');
var Topics = require('../models/topics');
const { userTopics } = require('./mqtt-topics');
// An account verified before its address changed (services/email-change.js)
const { verifiedBeforeChange } = require('./email-change');
///////////////////////////////////////////////////////////////////////////
// Exports
///////////////////////////////////////////////////////////////////////////
// Add supplied string as new array item to user.activeServices
const updateUserServices = async (username, applicationName) => {
  try {
    await Account.updateOne(
      { username: username },
      { $addToSet: { activeServices: applicationName } }
    );
    logger.log(
      'verbose',
      '[Services] Added service: ' +
        applicationName +
        ' to activeServices for user:' +
        username
    );
  } catch (e) {
    logger.log(
      'error',
      '[Services] Unable to add service to activeServices, error:' + e.stack
    );
  }
};
// Remove supplied string as new array item to user.activeServices
const removeUserServices = async (username, applicationName) => {
  try {
    await Account.updateOne(
      { username: username },
      { $pull: { activeServices: applicationName } }
    );
    logger.log(
      'verbose',
      '[Services] Removed service: ' +
        applicationName +
        ' from activeServices for user:' +
        username
    );
  } catch (e) {
    logger.log(
      'error',
      '[Services] Unable to remove service from activeServices, error:' +
        e.stack
    );
  }
};
// The OAuth application Google links with (its redirect domain)
const GOOGLE_REDIRECT_DOMAIN = 'oauth-redirect.googleusercontent.com';
const isGoogleApplication = (application) =>
  Boolean(
    application &&
    Array.isArray(application.domains) &&
    application.domains.includes(GOOGLE_REDIRECT_DOMAIN)
  );
// Activate Google for the account (filter: { _id } or { username }) and,
// in the same write, start a new link generation (Account.googleLink): a
// Home Graph 404 for a request sent before then no longer removes it
const activateGoogleAsync = (filter) =>
  Account.updateOne(filter, {
    $addToSet: { activeServices: 'Google' },
    $inc: { googleLink: 1 },
  });
/**
 * Google told us the account is not linked (a Home Graph 404): remove
 * Google, in one write, only if the account's link generation is still
 * googleLink, read before the request was sent (undefined: none yet). A
 * link since then keeps it. filter: { _id } or { username }. Resolves
 * whether Google was removed (false also when it was not listed).
 */
const removeGoogleIfSameLinkAsync = async (filter, googleLink) => {
  const result = await Account.updateOne(
    Object.assign({}, filter, {
      googleLink: googleLink === undefined ? null : googleLink,
      activeServices: 'Google',
    }),
    { $pull: { activeServices: 'Google' } }
  );
  return result.modifiedCount === 1;
};
// Create a pattern ACL for the mosquitto-go-auth plugin: one document per
// pattern and access value (acc: 1 read, 2 write, 3 read and write, 4
// subscribe; services/mqtt-topics.js), found by both, so a pattern can have
// a document for each value it needs. Without acc: 3, as before.
const createACL = async (pattern, acc = 3) => {
  try {
    var acl = await Acls.findOne({ topic: pattern.toString(), acc: acc });
    if (!acl) {
      var topic = new Acls({ topic: pattern.toString(), acc: acc });
      await topic.save();
      logger.log(
        'debug',
        '[Topics] Created command pattern-based MQTT topic: ' +
          JSON.stringify(topic)
      );
      return topic;
    } else {
      logger.log(
        'debug',
        '[Topics] Skipped create MQTT topic, already exists: ' + pattern
      );
      return acl;
    }
  } catch (e) {
    logger.log(
      'error',
      '[Topics] Unable to save command pattern-based MQTT topic, error: ' +
        e.stack
    );
    return undefined;
  }
};
// The service account as created here: no address, and no change pending
const blankAddress = (account) =>
  !verifiedBeforeChange(account) &&
  (typeof account.email !== 'string' || account.email.trim() === '');
// Create/ modify the MQTT superuser account
const setupServiceAccount = async (username, password) => {
  try {
    // Check Super User account exists
    var account = await Account.findOne({ username: username });
    // Its type, at every start (services/admin-role.js): the website
    // recognises the service account by it, the broker by superuser
    if (account && account.type !== 'service') {
      await Account.updateOne(
        { _id: account._id },
        { $set: { type: 'service' } }
      );
      account.type = 'service';
    }
    // Super User Account does not exist, create it
    if (!account) {
      logger.log(
        'info',
        '[App] Superuser MQTT account not found, creating account: ' + username
      );
      account = await Account.register(
        new Account({
          username: username,
          email: '',
          // No address: none held (services/address-index.js)
          addresses: [],
          password: '',
          mqttPass: '',
          superuser: true,
          type: 'service',
          active: true,
          isVerified: true,
        }),
        password
      );
      // Generate MQTT topics/ ACL for Super User Account
      var topics = new Topics({ topics: userTopics(account.username) });
      // Save topics/ ACL
      await topics.save();
      // Detect if account salt not returned by Account.register() helper function, if not use findByUsername to return/ this functionality is due to be removed form passport-local-mongoose
      if (
        !account.hash ||
        !account.salt ||
        account.hash == undefined ||
        account.salt == undefined
      )
        account = await Account.findByUsername(username, true);
      // Generate Super User MQTT password PBKDF2 hash
      var mqttPass = 'PBKDF2$sha256$901$' + account.salt + '$' + account.hash;
      // Update Super User account
      await Account.updateOne(
        { username: account.username },
        { $set: { password: mqttPass, mqttPass: mqttPass, topics: topics._id } }
      );
      logger.log('info', '[App] Created MQTT superuser account!');
      return true;
    }
    // Super User set active. Enabling the account is kept apart from
    // email verification: only a blank address (as the account is created
    // here) is marked verified. An address given to it since, with a change
    // pending (services/email-change.js) or changed from blank, stays
    // unverified, so password reset never goes to it
    else if (
      account &&
      (!account.active || (!account.isVerified && blankAddress(account)))
    ) {
      // Update Super User account
      logger.log(
        'info',
        '[App] Superuser MQTT found but needs updating, modifying account: ' +
          username
      );
      var set = { active: true };
      if (blankAddress(account)) set.isVerified = true;
      await Account.updateOne({ _id: account._id }, { $set: set });
      logger.log('info', '[App] Updated superuser MQTT account!');
      return true;
    }
    // Super User account found and configured correctly
    else {
      logger.log(
        'info',
        '[App] Superuser MQTT account, ' +
          username +
          ' already exists/ is configured correctly!'
      );
      return true;
    }
  } catch (e) {
    logger.log(
      'error',
      '[App] Superuser MQTT account, ' +
        username +
        ' configuration/ creation failed, error: ' +
        e.stack
    );
    return false;
  }
};

module.exports = {
  updateUserServices,
  removeUserServices,
  GOOGLE_REDIRECT_DOMAIN,
  isGoogleApplication,
  activateGoogleAsync,
  removeGoogleIfSameLinkAsync,
  createACL,
  setupServiceAccount,
};
