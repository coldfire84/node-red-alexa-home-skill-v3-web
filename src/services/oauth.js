var oauth2orize = require('oauth2orize');
var OAuth = require('../models/oauth');
var withCallback = require('./with-callback');
var { isGoogleApplication, activateGoogleAsync } = require('./func-services');
var logger = require('../loaders/logger'); // Moved to own module
var { requireString } = require('./web-utils');

var server = oauth2orize.createServer();

// One grant step at a time per account and application (in this process:
// one web process serves the site, see services/alexa-gateway.js), so two
// authorizations at once never both find no grant, and the second never
// removes the tokens the first link was just given
const grantTurns = new Map();
function inGrantTurn(key, fn) {
  const run = (grantTurns.get(key) || Promise.resolve()).then(fn, fn);
  const settled = run.then(
    () => undefined,
    () => undefined
  );
  grantTurns.set(key, settled);
  settled.then(() => {
    if (grantTurns.get(key) === settled) grantTurns.delete(key);
  });
  return run;
}
const idOf = (x) => String(x && x._id !== undefined ? x._id : x);

server.grant(
  oauth2orize.grant.code(
    {
      scopeSeparator: [' ', ','],
    },
    function (application, redirectURI, user, ares, done) {
      var key = idOf(application) + '/' + idOf(user);
      withCallback(
        inGrantTurn(key, async function () {
          var existing = await OAuth.GrantCode.findOne({
            application: application,
            user: user,
          });
          if (existing) return existing.code; // Existing grant in-place
          // A new grant (a first link, or a link again after the grant was
          // removed): tokens left from an earlier grant for this account
          // and application are removed first, so they are never handed
          // out or refreshed under the new grant and its scope
          var grant = new OAuth.GrantCode({
            application: application,
            user: user,
            scope: ares.scope,
          });
          var earlier = { application: application, user: user };
          await OAuth.RefreshToken.deleteMany(earlier);
          await OAuth.AccessToken.deleteMany(earlier);
          await grant.save();
          return grant.code;
        }),
        function (error, code) {
          done(error || null, error ? null : code);
        }
      );
    }
  )
);

server.exchange(
  oauth2orize.exchange.code(
    {
      userProperty: 'appl',
    },
    function (application, code, redirectURI, done) {
      // Google linking (again): once the exchange has succeeded, Google is
      // activated with a new link generation in one write, before the
      // tokens are handed out, so a Home Graph 404 for a request sent
      // before then is not taken as this link's
      var linkedUser;
      if (isGoogleApplication(application)) {
        var answer = done;
        done = function (error, accessToken) {
          var args = arguments;
          if (error || !accessToken) return answer.apply(null, args);
          withCallback(
            activateGoogleAsync({ _id: linkedUser }),
            function (activateError) {
              if (activateError) return answer(activateError);
              answer.apply(null, args);
            }
          );
        };
      }
      // Codes are text; anything else matches no grant
      if (!requireString(code)) return done(null, false);
      withCallback(
        OAuth.GrantCode.findOne({ code: code }),
        function (error, grant) {
          if (grant && grant.active && grant.application == application.id) {
            linkedUser = grant.user;
            var now = new Date().getTime();
            withCallback(
              OAuth.AccessToken.findOne({
                application: application,
                user: grant.user,
                expires: { $gt: now },
              }),
              function (error, token) {
                if (token) {
                  logger.log(
                    'debug',
                    '[OAuth Server] Found valid AccessToken for user: ' +
                      grant.user
                  );
                  withCallback(
                    OAuth.RefreshToken.findOne({
                      application: application,
                      user: grant.user,
                    }),
                    function (error, refreshToken) {
                      if (refreshToken) {
                        logger.log(
                          'debug',
                          '[OAuth Server] Found valid RefreshToken for user: ' +
                            grant.user
                        );
                        var expires = Math.round(
                          (token.expires - new Date().getTime()) / 1000
                        );
                        done(null, token.token, refreshToken.token, {
                          token_type: 'Bearer',
                          expires_in: expires,
                        });
                        logger.log(
                          'debug',
                          '[OAuth Server] AccessToken sent expires_in: ' +
                            expires
                        );
                      } else {
                        // Shouldn't get here unless there is an error as there
                        // should be a refresh token if there is an access token
                        logger.log(
                          'debug',
                          '[OAuth Server] Error, could not find valid RefreshToken for user: ' +
                            grant.user
                        );
                        done(error);
                      }
                    }
                  );
                } else if (!error) {
                  logger.log(
                    'debug',
                    '[OAuth Server] Valid AccessToken not found for user: ' +
                      grant.user
                  );
                  var token = new OAuth.AccessToken({
                    application: grant.application,
                    user: grant.user,
                    grant: grant,
                    scope: grant.scope,
                  });
                  withCallback(token.save(), function (error) {
                    if (error) {
                      logger.log(
                        'error',
                        '[OAuth Server] Error saving AccessToken for user: ' +
                          grant.user +
                          ', error: ' +
                          error
                      );
                      return done(error);
                    }
                    var expires = Math.round(
                      (token.expires - new Date().getTime()) / 1000
                    );
                    //delete old refreshToken or reuse?
                    withCallback(
                      OAuth.RefreshToken.findOne({
                        application: application,
                        user: grant.user,
                      }),
                      function (error, refreshToken) {
                        if (refreshToken) {
                          logger.log(
                            'debug',
                            '[OAuth Server] Created AccessToken for user: ' +
                              grant.user +
                              ', expires_in:' +
                              expires
                          );
                          logger.log(
                            'debug',
                            '[OAuth Server] AccessToken:' + token._id
                          );
                          done(
                            error,
                            error ? null : token.token,
                            refreshToken.token,
                            error
                              ? null
                              : {
                                  token_type: 'Bearer',
                                  expires_in: expires,
                                  scope: token.scope,
                                }
                          );
                        } else if (!error) {
                          var refreshToken = new OAuth.RefreshToken({
                            user: grant.user,
                            application: grant.application,
                          });
                          logger.log(
                            'debug',
                            '[OAuth Server] Created RefreshToken for user: ' +
                              grant.user
                          );
                          logger.log(
                            'debug',
                            '[OAuth Server] refreshToken:' + refreshToken._id
                          );
                          withCallback(refreshToken.save(), function (error) {
                            logger.log(
                              'debug',
                              '[OAuth Server] Created AccessToken for user: ' +
                                grant.user +
                                ', expires_in:' +
                                expires
                            );
                            logger.log(
                              'debug',
                              '[OAuth Server] AccessToken:' + token._id
                            );
                            done(
                              error,
                              error ? null : token.token,
                              refreshToken.token,
                              error
                                ? null
                                : {
                                    token_type: 'Bearer',
                                    expires_in: expires,
                                    scope: token.scope,
                                  }
                            );
                          });
                        } else {
                          done(error);
                        }
                      }
                    );
                  });
                } else {
                  done(error);
                }
              }
            );
          } else {
            done(error, false);
          }
        }
      );
    }
  )
);

server.exchange(
  oauth2orize.exchange.refreshToken(
    {
      userProperty: 'appl',
    },
    function (application, token, scope, done) {
      // Refresh tokens are text; anything else matches none
      if (!requireString(token)) return done(null, false);
      withCallback(
        OAuth.RefreshToken.findOne({ token: token }),
        function (error, refresh) {
          if (refresh && refresh.application == application.id) {
            // The grant of the refresh token's own account for this
            // application (the grant step keeps one per account and
            // application), and only while it is active: another account's
            // grant never decides this refresh or its scope
            withCallback(
              OAuth.GrantCode.findOne({
                application: application.id,
                user: refresh.user,
                active: true,
              }),
              function (error, grant) {
                if (
                  grant &&
                  grant.active &&
                  grant.application == application.id &&
                  String(grant.user) === String(refresh.user)
                ) {
                  // A requested scope may narrow the original one, never
                  // widen it (RFC 6749 section 6); none requested keeps it
                  var granted = grant.scope || [];
                  var requested = Array.isArray(scope) && scope.length;
                  if (requested && !scope.every((s) => granted.includes(s))) {
                    return done(
                      new oauth2orize.TokenError(
                        'Requested scope exceeds the original grant',
                        'invalid_scope'
                      )
                    );
                  }
                  var newToken = new OAuth.AccessToken({
                    application: refresh.application,
                    user: refresh.user,
                    grant: grant,
                    scope: requested ? scope : granted,
                  });
                  withCallback(newToken.save(), function (error) {
                    var expires = Math.round(
                      (newToken.expires - new Date().getTime()) / 1000
                    );
                    if (!error) {
                      logger.log(
                        'debug',
                        '[OAuth Server] Created AccessToken for user: ' +
                          refresh.user +
                          ', expires_in:' +
                          expires
                      );
                      logger.log(
                        'debug',
                        '[OAuth Server] AccessToken:' + newToken._id
                      );
                      logger.log('debug', '[OAuth Server] AccessToken saved');
                      done(null, newToken.token, refresh.token, {
                        token_type: 'Bearer',
                        expires_in: expires,
                        scope: newToken.scope,
                      });
                    } else {
                      logger.log(
                        'debug',
                        '[OAuth Server] Error saving token, error:' + error
                      );
                      done(error, false);
                    }
                  });
                } else {
                  // A failed lookup or a missing grant refuses the refresh;
                  // nothing below may read a grant that is not there
                  if (error) {
                    logger.log(
                      'error',
                      '[OAuth Server] Find GrantCode error:' + error
                    );
                    return done(error, false);
                  }
                  if (!grant) {
                    logger.log(
                      'debug',
                      '[OAuth Server] Error, GrantCode not found'
                    );
                  } else if (!grant.active) {
                    logger.log(
                      'debug',
                      '[OAuth Server] Error, grant not active'
                    );
                  } else if (grant.application != application.id) {
                    logger.log(
                      'debug',
                      '[OAuth Server] Error, grant.application: ' +
                        grant.application +
                        ' does not match application.id:' +
                        application.id
                    );
                  }
                  done(null, false);
                }
              }
            );
          } else {
            if (!refresh && application != null) {
              logger.log(
                'debug',
                '[OAuth Server] Error, refresh token not found for application:' +
                  application.title
              );
            } else if (!application) {
              logger.log(
                'error',
                '[OAuth Server] Error, unable to find refresh token, application is null'
              );
            }

            if (error) {
              logger.log(
                'error',
                '[OAuth Server] Find RefreshToken error:' + error
              );
            }
            done(error, false);
          }
        }
      );
    }
  )
);

server.serializeClient(function (application, done) {
  done(null, application.id);
});

server.deserializeClient(function (id, done) {
  withCallback(OAuth.Application.findById(id), function (error, application) {
    done(error, error ? null : application);
  });
});

module.exports = server;
