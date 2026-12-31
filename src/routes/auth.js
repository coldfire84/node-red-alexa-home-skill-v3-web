///////////////////////////////////////////////////////////////////////////
// Depends
///////////////////////////////////////////////////////////////////////////
var express = require('express');
var adminRole = require('../services/admin-role');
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
  redirectAllowed,
  requireString,
  parseClientId,
} = require('../services/web-utils');
const { TokenError } = require('oauth2orize');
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
// not registered for it, an unsupported response type). code: the OAuth
// error, logged with it
function invalidRequest(message, code = 'invalid_request') {
  const error = new Error(message);
  error.status = 400;
  error.code = code;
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
  oauthServer.authorize(function (areq, done) {
    var applicationID = areq.clientID;
    var redirectURI = areq.redirectURI;
    // Only digits make a client ID ("42junk", " 42" or "4.2e1" do not),
    // read as the token endpoint reads it
    var clientId = parseClientId(applicationID);
    if (clientId.error) {
      return done(
        invalidRequest('ERROR: client_id is not a client ID'),
        false
      );
    }
    withCallback(
      oauthModels.Application.findOne({ oauth_id: clientId.id }),
      function (error, application) {
        if (application) {
          logger.log(
            'debug',
            '[Oauth2] Starting Auth for application:' + application.title
          );
          // One of the exact redirect URLs registered for the client. A
          // client with none cannot start linking
          var check = redirectAllowed(application, redirectURI);
          var pkce = check.allowed && oauthServer.pkceProblem(areq);
          if (pkce) {
            done(invalidRequest('ERROR: ' + pkce), false);
          } else if (check.allowed) {
            done(null, application, redirectURI);
          } else if (check.noList) {
            done(
              invalidRequest(
                'ERROR: no redirect URLs are registered for ' +
                  application.title
              ),
              false
            );
          } else {
            done(
              invalidRequest(
                'ERROR: redirect_uri is not registered for this client'
              ),
              false
            );
          }
        } else if (!error) {
          done(
            invalidRequest(
              'ERROR: No service definition associated with oauth client_id',
              'invalid_client'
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
    // Signed in as an admin or service account: no linking
    if (req.user && adminRole.isOperator(req.user))
      return adminRole.refuse(req, res, { linking: true });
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
      // Scope is optional in a linking request (RFC 6749 3.3): none is an
      // empty list, not a page that fails to render
      scopes: req.oauth2.req.scope || [],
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
  logger.log(
    'warn',
    '[Oauth2] Linking request refused (' +
      (err.code || 'invalid_request') +
      '): ' +
      err.message
  );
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
        if (user && adminRole.isOperator(user)) {
          // Admin and service accounts cannot link (services/
          // admin-role.js)
          logger.log('warn', '[Oauth2] Linking refused: an admin or service account');
          req.user = user;
          return adminRole.refuse(req, res, { linking: true });
        } else if (user) {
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
// Client credentials from an HTTP Basic header: { id, secret }, each
// form-urlencoded (RFC 6749 section 2.3.1); { error } for a Basic header
// that cannot be read; null without one
function basicCredentials(header) {
  if (typeof header !== 'string' || !/^Basic(\s|$)/i.test(header)) return null;
  var m = /^Basic +([A-Za-z0-9+/]+={0,2}) *$/i.exec(header);
  if (!m) return { error: 'malformed' };
  var decoded = Buffer.from(m[1], 'base64').toString('utf8');
  var colon = decoded.indexOf(':');
  if (colon < 1) return { error: 'malformed' };
  var formDecode = (s) => decodeURIComponent(s.replace(/\+/g, ' '));
  try {
    return {
      id: formDecode(decoded.slice(0, colon)),
      secret: formDecode(decoded.slice(colon + 1)),
    };
  } catch (e) {
    return { error: 'malformed' };
  }
}

// Token endpoint errors as RFC 6749 section 5.2 and both platforms expect
// them: a refused code or refresh token, an unsupported grant type and an
// unauthorised client are HTTP 400 (oauth2orize sends 403 and 501). Server
// faults stay 5xx, and nothing else becomes invalid_grant, which unlinks
const tokenErrors = oauthServer.errorHandler();
const BAD_REQUEST_ERRORS = new Set([
  'invalid_grant',
  'unsupported_grant_type',
  'unauthorized_client',
]);
// A server fault always answers 500 server_error with a fixed description:
// a database error's code or message (which can hold stored values) is
// logged here by its kind only, never sent
const SERVER_ERROR = {
  status: 500,
  code: 'server_error',
  message: 'The server could not complete the request',
};
function tokenErrorHandler(err, req, res, next) {
  if (err instanceof TokenError && BAD_REQUEST_ERRORS.has(err.code)) {
    err.status = 400;
  }
  var status = err && Number.isInteger(err.status) ? err.status : 500;
  if (status < 400 || status >= 500) {
    logger.log(
      'error',
      '[OAuth Server] Token endpoint fault: ' +
        String((err && err.name) || 'Error').slice(0, 40) +
        (err && err.code !== undefined
          ? ', code ' + String(err.code).slice(0, 20)
          : '')
    );
    return tokenErrors(SERVER_ERROR, req, res, next);
  }
  // RFC 6749 section 5.2: a failed Basic authentication is challenged
  if (err && err.code === 'invalid_client' && req.basicCredentials) {
    res.setHeader('WWW-Authenticate', 'Basic realm="token"');
  }
  return tokenErrors(err, req, res, next);
}
router.post(
  '/exchange',
  function (req, res, next) {
    // Client credentials come from an HTTP Basic header (RFC 6749 section
    // 2.3.1) or from the body, not both: the body may repeat the same
    // client_id, but a secret there too, or another client_id, is a
    // malformed request. A client ID is digits (or a whole number in JSON)
    // and a secret is text (services/web-utils.js parseClientId). A field
    // of another type or shape is a malformed request; no client
    // credentials, an unknown client or a wrong secret fail client
    // authentication (with a Basic challenge when Basic was used)
    var basic = basicCredentials(req.headers.authorization);
    req.basicCredentials = Boolean(basic);
    var clientFailed = () =>
      new TokenError('Client authentication failed', 'invalid_client');
    var clientId;
    var appSecret;
    if (basic) {
      var bodyId = req.body['client_id'];
      var bodySecret = req.body['client_secret'];
      if (basic.error) {
        logger.log('debug', '[Oauth2] Exchange refused, malformed Basic credentials');
        return next(clientFailed());
      }
      clientId = parseClientId(basic.id);
      appSecret = basic.secret;
      var bodyClient = parseClientId(bodyId);
      if (
        (bodySecret !== undefined && bodySecret !== '') ||
        (bodyClient.error !== 'missing' &&
          (bodyClient.error || clientId.error || bodyClient.id !== clientId.id))
      ) {
        logger.log(
          'debug',
          '[Oauth2] Exchange refused, client credentials in the header and the body'
        );
        return next(
          new TokenError(
            'Client credentials must be sent once, in the Authorization header or the body',
            'invalid_request'
          )
        );
      }
      if (clientId.error || !requireString(appSecret)) {
        logger.log('debug', '[Oauth2] Exchange refused, malformed Basic credentials');
        return next(clientFailed());
      }
    } else {
      clientId = parseClientId(req.body['client_id']);
      appSecret = req.body['client_secret'];
      var secretSent = appSecret !== undefined && appSecret !== '';
      if (
        clientId.error === 'malformed' ||
        (secretSent && !requireString(appSecret))
      ) {
        logger.log(
          'debug',
          '[Oauth2] Exchange refused, client_id or client_secret is malformed'
        );
        return next(
          new TokenError('client_id or client_secret is malformed', 'invalid_request')
        );
      }
      if (clientId.error || !secretSent) {
        logger.log('debug', '[Oauth2] Exchange refused, no client credentials');
        return next(clientFailed());
      }
    }
    var appID = clientId.id;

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
          error = clientFailed();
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
  tokenErrorHandler
);

module.exports = router;
