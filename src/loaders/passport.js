///////////////////////////////////////////////////////////////////////////
// Passport strategies (local, basic, OAuth bearer) and session serialisation
///////////////////////////////////////////////////////////////////////////
var passport = require('passport');
var BasicStrategy = require('passport-http').BasicStrategy;
var LocalStrategy = require('passport-local').Strategy;
var PassportOAuthBearer = require('passport-http-bearer');
var logger = require('./logger');
var Account = require('../models/account');
var oauthModels = require('../models/oauth');
var withCallback = require('../services/with-callback');
var { verifiedBeforeChange } = require('../services/email-change');
var { requireString } = require('../services/web-utils');
var adminRole = require('../services/admin-role');

// A verified account, or one whose changed email address is not verified
// yet (services/email-change.js): it keeps signing in meanwhile
function canSignIn(user) {
  return user.isVerified === true || verifiedBeforeChange(user);
}

// Marked for deletion (services/account-deletion.js)
function beingDeleted(user) {
  return Boolean(user.deleting && user.deleting.at);
}

// Configure Passport Local Strategy, checking that account is enabled, with user feedback on account disabled
const authenticate = Account.authenticate();
passport.use(
  new LocalStrategy((username, password, cb) => {
    // A form or JSON body can hold lists and objects: only non-empty text
    // is looked up (the answer passport-local gives for missing fields)
    if (!requireString(username) || !requireString(password))
      return cb(null, false, { message: 'Missing credentials' });
    authenticate(username, password, (err, user, error) => {
      logger.log(
        'debug',
        '[Auth] Passport Local Strategy, authentication called for user: ' +
          username
      );
      // An error ocurred, do not authenticate
      if (err) {
        return cb(err);
      }
      // Check user is active, if not send customised error
      //if (user && user.active == false ) {return cb(null, false, new Error("User account disabled!"))};

      // An account being deleted (services/account-deletion.js) fails as
      // a wrong password does: nothing tells that it is still there
      if (user && beingDeleted(user))
        return cb(null, false, new Error('Password or username is incorrect'));
      // Check user is active and verified, if not send customised error depending on scenario
      if (user && !user.active)
        return cb(null, false, new Error('User account disabled!'));
      if (user && !canSignIn(user))
        return cb(null, false, new Error('User account not verified!'));
      // The service account signs in to the website only until an admin
      // account has (services/admin-role.js)
      if (user && adminRole.isServiceAccount(user)) {
        return adminRole.serviceSignInAllowedAsync().then((allowed) =>
          allowed
            ? cb(null, user, error)
            : cb(null, false, new Error('User account disabled!'))
        );
      }
      cb(null, user, error);
    });
  })
);

// Create Passport Basic Strategy, checking that account is enabled, with user feedback on account disabled
passport.use(
  new BasicStrategy((username, password, cb) => {
    authenticate(username, password, (err, user, error) => {
      logger.log(
        'debug',
        '[Auth] Passport Basic Strategy, authentication called for user: ' +
          username
      );
      // An error ocurred, do not authenticate
      if (err) {
        return cb(err);
      }
      // Check user is active, if not send customised error
      //if (user && user.active == false ) {return cb(null, false, new Error("User account disabled!"))};

      // An account being deleted (services/account-deletion.js) fails as
      // a wrong password does: nothing tells that it is still there
      if (user && beingDeleted(user))
        return cb(null, false, new Error('Password or username is incorrect'));
      // Check user is active and verified, if not send customised error depending on scenario
      if (user && !user.active)
        return cb(null, false, new Error('User account disabled!'));
      if (user && !canSignIn(user))
        return cb(null, false, new Error('User account not verified!'));
      // Admin and service accounts have no devices or Node-RED
      if (user && adminRole.isOperator(user)) {
        logger.log(
          'warn',
          '[Auth] Device API refused: an admin or service account'
        );
        return cb(null, false);
      }
      cb(null, user, error);
    });
  })
);

// Create OAuth Bearer Strategy, checking that account is enabled
passport.use(
  new PassportOAuthBearer(function (token, done) {
    // A token from a JSON body or a repeated query parameter can be an
    // object or a list: only text is looked up
    if (!requireString(token)) {
      logger.log('warn', '[OAuth] OAuth Token failure, token is not text');
      return done(null, false);
    }
    withCallback(
      oauthModels.AccessToken.findOne({ token: token })
        .populate('user')
        .populate('grant')
        .exec(),
      function (error, token) {
        if (!error && token) {
          // Check token is active, has a grant, grant is active, has use and user is active
          if (
            token.active &&
            token.grant &&
            token.grant.active &&
            token.user &&
            token.user.active &&
            !beingDeleted(token.user) &&
            !adminRole.isOperator(token.user)
          ) {
            logger.log(
              'verbose',
              '[OAuth] OAuth Token success for user: ' +
                token.user.username +
                ', token: ' +
                token._id
            );
            done(null, token.user, { scope: token.scope });
          }
          // Found OAuth token, however token not active
          else if (!token.active) {
            logger.log(
              'warn',
              '[OAuth] OAuth Token failure, token not active: ' + token._id
            );
            done(null, false);
          }
          // Found OAuth token, however token has no grant
          else if (!token.grant) {
            logger.log(
              'warn',
              '[OAuth] OAuth Token failure, missing grant token: ' + token._id
            );
            done(null, false);
          }
          // Found OAuth token, however token grant not active
          else if (!token.grant.active) {
            logger.log(
              'warn',
              '[OAuth] OAuth Token failure, grant token not active: ' +
                token._id
            );
            done(null, false);
          }
          // Found OAuth token, however token user missing (should never get here!)
          else if (!token.user) {
            logger.log(
              'warn',
              '[OAuth] OAuth Token failure, user population failed: ' +
                token._id
            );
            done(null, false);
          }
          // Found OAuth token, however user is not active/ enabled
          else if (token.user && token.user.active == false) {
            logger.log(
              'warn',
              '[OAuth] OAuth Token failure, user: ' +
                token.user.username +
                ', user.active is false'
            );
            done(null, false);
          }
          // Admin and service accounts have no devices or links
          else if (adminRole.isOperator(token.user)) {
            logger.log(
              'warn',
              '[OAuth] OAuth Token failure, an admin or service account: ' +
                token._id
            );
            done(null, false);
          }
          // The account is being deleted (its tokens go early in the
          // deletion; refused until then too)
          else {
            logger.log(
              'warn',
              '[OAuth] OAuth Token failure, account being deleted: ' + token._id
            );
            done(null, false);
          }
        }
        // No OAuth token found
        else if (!token) {
          logger.log(
            'warn',
            '[OAuth] OAuth Token failure, token not found for user!'
          );
          done(null, false);
        }
        // An Error occurred in trying to find OAuth token
        else {
          logger.log(
            'error',
            '[OAuth] OAuth Token lookup failed, error: ' + error
          );
          done(error);
        }
      }
    );
  })
);
passport.serializeUser(Account.serializeUser());
// A session signs in only while its account may: one disabled (active
// false) or being deleted is signed out on its next request, and so is
// the service account's once the admin cutover has ended (services/
// admin-role.js; read again on each of its requests)
const deserialize = Account.deserializeUser();
passport.deserializeUser((username, done) =>
  deserialize(username, (err, user) => {
    if (err) return done(err);
    if (user && (user.active === false || beingDeleted(user)))
      return done(null, false);
    if (user && adminRole.isServiceAccount(user))
      return adminRole
        .serviceSignInAllowedAsync()
        .then((allowed) => done(null, allowed ? user : false));
    return done(null, user);
  })
);

module.exports = passport;
