///////////////////////////////////////////////////////////////////////////
// Depends
///////////////////////////////////////////////////////////////////////////
var express = require('express');
var router = express.Router();
var bodyParser = require('body-parser');
router.use(bodyParser.urlencoded({ extended: true }));
router.use(bodyParser.json());
var Account = require('../models/account');
var oauthModels = require('../models/oauth');
var passport = require('passport');
// var BasicStrategy = require('passport-http').BasicStrategy;
// var LocalStrategy = require('passport-local').Strategy;
// var PassportOAuthBearer = require('passport-http-bearer');
var oauthServer = require('../services/oauth');
var withCallback = require('../services/with-callback');
var logger = require('../loaders/logger');
const crypto = require('crypto');
const {
  isLocalPath,
  redirectMatchesDomains,
  requireString,
} = require('../services/web-utils');
const { isGoogleApplication } = require('../services/func-services');
// Failed sign-ins on the consent page return to the authorisation request
const AUTH_START_PATH = '/auth/start';
// The platform a client links for: Google (its redirect host), Amazon Alexa
// (an Amazon host), or another client, named by its title
function platformOf(application) {
  if (isGoogleApplication(application)) return 'google';
  const domains = (application && application.domains) || [];
  if (domains.some((d) => /(^|\.)amazon\.(com|co\.jp)$/.test(String(d))))
    return 'alexa';
  return 'other';
}
// Why a sign-in on the consent page failed, in words that say what to do
// (the messages come from passport-local and loaders/passport.js). A wrong
// password, an unknown username and a locked account all get the same
// words, so the page does not tell anyone whether an account exists; not
// verified and disabled are only reported after the right password
const LINKING_SIGN_IN_ERRORS = {
  'User account not verified!': 'linking.signInNotVerified',
  'User account disabled!': 'linking.signInDisabled',
  'Missing credentials': 'linking.signInMissing',
};
function linkingSignInError(info, t) {
  const message = info && info.message;
  const key = Object.hasOwn(LINKING_SIGN_IN_ERRORS, message || '')
    ? LINKING_SIGN_IN_ERRORS[message]
    : 'linking.signInFailed';
  return t(key);
}
// The consent page and its error page run with an enforced Content Security
// Policy: only this site's files, and the header's inline script by nonce
function linkingPolicy(res) {
  const nonce = crypto.randomBytes(16).toString('base64');
  res.locals.cspNonce = nonce;
  res.set(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'nonce-" +
      nonce +
      "'; " +
      "style-src 'self' 'unsafe-inline'; img-src 'self' data:; " +
      "font-src 'self' data:; connect-src 'self'; object-src 'none'; " +
      "base-uri 'self'; frame-ancestors 'none'"
  );
}
// A request that cannot start linking (unknown client, a redirect address
// not registered for it, an unsupported response type)
function invalidRequest(message) {
  const error = new Error(message);
  error.status = 400;
  error.linkingRequest = true;
  return error;
}
///////////////////////////////////////////////////////////////////////////
// Variables
///////////////////////////////////////////////////////////////////////////
//var debug = (process.env.ALEXA_DEBUG || false);
///////////////////////////////////////////////////////////////////////////
// Passport Configuration
///////////////////////////////////////////////////////////////////////////
// passport.use(new LocalStrategy(Account.authenticate()));
// passport.use(new BasicStrategy(Account.authenticate()));
// passport.serializeUser(Account.serializeUser());
// passport.deserializeUser(Account.deserializeUser());
// var accessTokenStrategy = new PassportOAuthBearer(function(token, done) {
// 	oauthModels.AccessToken.findOne({ token: token }).populate('user').populate('grant').exec(function(error, token) {
// 		if (!error && token && !token.grant) {
// 			logger.log('error', "[Core] Auth Missing grant token:" + token);
// 		}
// 		if (!error && token && token.active && token.grant && token.grant.active && token.user) {
// 			logger.log('debug', "[Core] Auth OAuth Token good, token:" + token);
// 			done(null, token.user, { scope: token.scope });
// 		} else if (!error) {
// 			logger.log('error', "[Core] Auth OAuth Token error, token:" + token);
// 			done(null, false);
// 		} else {
// 			logger.log('error', "[Core] Auth OAuth Token error:" + error);
// 			done(error);
// 		}
// 	});
// });
// passport.use(accessTokenStrategy);
///////////////////////////////////////////////////////////////////////////
// Authorization URI
///////////////////////////////////////////////////////////////////////////
router.get(
  '/start',
  oauthServer.authorize(function (applicationID, redirectURI, done) {
    // Only digits make a client ID ("42junk", " 42" or "4.2e1" do not):
    // anything else is refused like an unknown client
    if (typeof applicationID == 'string' && /^[0-9]+$/.test(applicationID)) {
      applicationID = Number(applicationID);
    }
    if (!Number.isSafeInteger(applicationID)) {
      return done(
        invalidRequest(
          'ERROR: No service definition associated with oauth client_id'
        ),
        false
      );
    }
    withCallback(
      oauthModels.Application.findOne({ oauth_id: applicationID }),
      function (error, application) {
        if (application) {
          logger.log(
            'debug',
            '[Oauth2] Starting Auth for application:' + application.title
          );
          var match = false;
          for (var i = 0; i < application.domains.length; i++) {
            logger.log(
              'info',
              '[Oauth2] Checking OAuth redirectURI against defined service domain: ' +
                application.domains[i]
            );
            if (redirectMatchesDomains(redirectURI || '', [application.domains[i]])) {
              match = true;
              logger.log(
                'info',
                '[Oauth2] Found Service definition associated with redirectURI: ' +
                  redirectURI
              );
              break;
            }
          }
          if (match && redirectURI && redirectURI.length > 0) {
            done(null, application, redirectURI);
          } else {
            done(
              invalidRequest(
                'ERROR: Could not find service definition associated with redirectURI'
              ),
              false
            );
          }
        } else if (!error) {
          done(
            invalidRequest(
              'ERROR: No service definition associated with oauth client_id'
            ),
            false
          );
        } else {
          done(error);
        }
      }
    );
    // Oauth Scopes
  }),
  function (req, res) {
    var scopeMap = {
      // ... display strings for all scope variables ...
      access_devices: 'access your devices',
      create_devices: 'create new devices',
    };

    linkingPolicy(res);
    var platform = platformOf(req.oauth2.client);
    res.render('pages/oauth', {
      transaction_id: req.oauth2.transactionID,
      currentURL: encodeURIComponent(req.originalUrl),
      authUrl: req.originalUrl,
      response_type: req.query.response_type,
      errors: req.flash('error'),
      typedUsername: req.flash('linkingUsername')[0] || '',
      scopes: req.oauth2.req.scope,
      application: req.oauth2.client,
      platform: platform,
      // Named as each platform asks: Google, not Google Home or Assistant
      client:
        platform === 'google'
          ? 'Google'
          : platform === 'alexa'
            ? 'Amazon Alexa'
            : req.oauth2.client.title,
      user: req.user,
      linking: true,
      map: scopeMap,
      brand: process.env.BRAND,
      title: req.t('titles.linking') + ' | ' + process.env.BRAND,
    });
  }
);
// A request that cannot start linking: a page that says so and what to do,
// in the linking layout (no site links), never a redirect to the client
router.use('/start', function (err, req, res, next) {
  if (res.headersSent) return next(err);
  var invalid = err.linkingRequest || err.name === 'AuthorizationError';
  if (!invalid) return next(err);
  logger.log('warn', '[Oauth2] Linking request refused: ' + err.message);
  linkingPolicy(res);
  res.status(400).render('pages/linking-error', {
    user: req.user,
    linking: true,
    brand: process.env.BRAND,
    title: req.t('linking.invalidHeading') + ' | ' + process.env.BRAND,
  });
});
///////////////////////////////////////////////////////////////////////////
// Finish
///////////////////////////////////////////////////////////////////////////
router.post(
  '/finish',
  function (req, res, next) {
    // Declining needs no sign-in: the decision answers access_denied
    if (req.body && req.body.cancel) return next();
    // Linking always asks for the password, also with a website session,
    // so a link is never made from an earlier session alone
    if (req.body && typeof req.body.username === 'string') {
      req.body.username = req.body.username.trim();
    }
    passport.authenticate(
      'local',
      {
        session: false,
      },
      function (error, user, info) {
        //console.log("/auth/finish authenticating");
        if (user) {
          logger.log('info', '[Oauth2] Authenticated: ' + user.username);
          req.user = user;
          next();
        } else if (!error) {
          logger.log('warn', '[Oauth2] User not authenticated');
          req.flash('error', linkingSignInError(info, req.t));
          // Keep what was typed, so only the password needs typing again
          if (
            typeof req.body.username === 'string' &&
            req.body.username.length <= 100
          ) {
            req.flash('linkingUsername', req.body.username);
          }
          var authUrl = req.body['auth_url'];
          res.redirect(
            isLocalPath(authUrl, AUTH_START_PATH) ? authUrl : '/login'
          );
        } else {
          logger.log('error', '[Oauth2] Auth error: ' + error);
          next(error);
        }
      }
    )(req, res, next);
  },
  oauthServer.decision(function (req, done) {
    //console.log("decision user: ", req);
    done(null, { scope: req.oauth2.req.scope });
  })
);

///////////////////////////////////////////////////////////////////////////
// Access Token URI
///////////////////////////////////////////////////////////////////////////
router.post(
  '/exchange',
  function (req, res, next) {
    var appID = req.body['client_id'];
    var appSecret = req.body['client_secret'];
    // A client ID is digits (or a whole number in JSON) and a secret is
    // text; anything else is answered like an unknown client
    var idOk =
      Number.isSafeInteger(appID) || Boolean(requireString(appID, /^[0-9]+$/));
    if (!idOk || !requireString(appSecret)) {
      logger.log(
        'debug',
        '[Oauth2] Exchange refused, client_id or client_secret is not text'
      );
      return next(
        new Error('ERROR: Could not find service definition for this client')
      );
    }

    withCallback(
      oauthModels.Application.findOne({
        oauth_id: appID,
        oauth_secret: appSecret,
      }),
      function (error, application) {
        if (application) {
          req.appl = application;
          logger.log(
            'debug',
            '[Oauth2] Exchange application: ' + application.title
          );
          next();
        } else if (!error) {
          error = new Error(
            'ERROR: Could not find service definition associated with applicationID: ' +
              appID
          );
          logger.log(
            'debug',
            '[Oauth2] Could not find service definition associated with applicationID: ' +
              appID
          );
          next(error);
        } else {
          logger.log('debug', '[Oauth2] Error:' + error);
          next(error);
        }
      }
    );
  },
  oauthServer.token(),
  oauthServer.errorHandler()
);

module.exports = router;
