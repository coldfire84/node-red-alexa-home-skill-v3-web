var crypto = require('crypto');
var uid = require('uid2');
var oauth2orize = require('oauth2orize');
var OAuth = require('../models/oauth');
var withCallback = require('./with-callback');
var { isGoogleApplication, activateGoogleAsync } = require('./func-services');
var logger = require('../loaders/logger'); // Moved to own module
var { requireString } = require('./web-utils');
var Account = require('../models/account');

// An account that may still link and hold tokens: not disabled, not
// being deleted (services/account-deletion.js), and neither an admin nor
// the service account
async function accountUsableAsync(id) {
  if (!id) return false;
  return Boolean(
    await Account.exists(
      Object.assign(
        {
          _id: id,
          active: { $ne: false },
          'deleting.at': null,
        },
        // Admin and service accounts cannot link (services/admin-role.js)
        require('./admin-role').notOperatorFilter()
      )
    )
  );
}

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
// Scope in a token response: one space-separated string (RFC 6749
// section 3.3), left out when the grant has none
function scopeOf(scope) {
  var list = Array.isArray(scope) ? scope.filter(Boolean) : [];
  return list.length ? { scope: list.join(' ') } : {};
}
const idOf = (x) => String(x && x._id !== undefined ? x._id : x);

// An authorisation code lasts 10 minutes and works once
const CODE_LIFETIME_MS = 10 * 60 * 1000;
// PKCE (RFC 7636), S256 only: the challenge is the base64url SHA-256 of
// the verifier (43 characters), and a verifier is 43 to 128 characters
const PKCE_CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
const PKCE_VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;

// The PKCE parameters of an authorisation request, kept with the request
// (and so with the transaction until the decision)
server.grant('*', function pkceParameters(req) {
  var query = req.query || {};
  return {
    codeChallenge: query.code_challenge,
    codeChallengeMethod: query.code_challenge_method,
  };
});

/**
 * Why the PKCE parameters of an authorisation request cannot be used, or
 * null (none sent, or an S256 challenge). Checked at the start, so a
 * request that could never be exchanged is refused before the sign-in.
 */
function pkceProblem(areq) {
  var challenge = areq.codeChallenge;
  var method = areq.codeChallengeMethod;
  if (challenge === undefined && method === undefined) return null;
  if (challenge === undefined)
    return 'code_challenge_method without code_challenge';
  if (method !== 'S256')
    return 'only the S256 code_challenge_method is supported';
  if (typeof challenge !== 'string' || !PKCE_CHALLENGE.test(challenge)) {
    return 'code_challenge is malformed';
  }
  return null;
}

// Whether the verifier sent with a code matches the code's challenge; a
// code issued without one takes no verifier (a downgrade is refused)
function pkceVerified(grant, verifier) {
  var sent = verifier !== undefined && verifier !== '';
  if (!grant.codeChallenge) return !sent;
  if (typeof verifier !== 'string' || !PKCE_VERIFIER.test(verifier))
    return false;
  var digest = Buffer.from(
    crypto.createHash('sha256').update(verifier, 'ascii').digest('base64url')
  );
  var expected = Buffer.from(String(grant.codeChallenge));
  return (
    digest.length === expected.length &&
    crypto.timingSafeEqual(digest, expected)
  );
}

// A new code on the grant for this authorisation, with what the exchange
// checks it against
function codeFields(redirectURI, areq) {
  return {
    code: uid(24),
    codeExpires: new Date(Date.now() + CODE_LIFETIME_MS),
    codeRedirectUri: redirectURI,
    codeChallenge: areq.codeChallenge || null,
    codeChallengeMethod: areq.codeChallenge ? 'S256' : null,
    codeUsedAt: null,
  };
}

server.grant(
  oauth2orize.grant.code(
    {
      scopeSeparator: [' ', ','],
    },
    function (application, redirectURI, user, ares, areq, done) {
      var key = idOf(application) + '/' + idOf(user);
      withCallback(
        inGrantTurn(key, async function () {
          if (!(await accountUsableAsync(idOf(user))))
            throw new oauth2orize.AuthorizationError(
              'The account cannot be linked',
              'access_denied'
            );
          var fields = codeFields(redirectURI, areq || {});
          var existing = await OAuth.GrantCode.findOne({
            application: application,
            user: user,
          });
          if (existing) {
            // The grant stays (refreshes and issued tokens point to it);
            // only its code is replaced, so an earlier code stops working
            await OAuth.GrantCode.updateOne(
              { _id: existing._id },
              { $set: fields }
            );
            return fields.code;
          }
          // A new grant (a first link, or a link again after the grant was
          // removed): tokens left from an earlier grant for this account
          // and application are removed first, so they are never handed
          // out or refreshed under the new grant and its scope
          var grant = new OAuth.GrantCode(
            Object.assign(
              {
                application: application,
                user: user,
                scope: ares.scope,
              },
              fields
            )
          );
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

// Whether a code exchange with a different redirect_uri is refused (the
// default) or only logged (OAUTH_REDIRECT_CHECK=log, read on each exchange)
function redirectCheckEnforced() {
  return process.env.OAUTH_REDIRECT_CHECK !== 'log';
}

// The grant whose code this is, claimed (codeUsedAt set), or null when the
// code is not usable or a check fails; a failed check leaves it unused
async function claimCodeAsync(application, code, redirectURI, body) {
  var usable = {
    code: code,
    application: application._id,
    active: true,
    codeUsedAt: null,
    codeExpires: { $gt: new Date() },
  };
  var grant = await OAuth.GrantCode.findOne(usable);
  if (!grant) return null;
  if (!(await accountUsableAsync(grant.user))) return null;
  if (!pkceVerified(grant, body && body.code_verifier)) {
    logger.log(
      'info',
      '[OAuth Server] Code refused, PKCE code_verifier does not match, client: ' +
        application.title
    );
    return null;
  }
  // The redirect_uri must be the one the code was issued for, and is
  // required (RFC 6749 4.1.3): a difference is refused (invalid_grant) and
  // leaves the code unused. OAUTH_REDIRECT_CHECK=log only logs it
  if (redirectURI !== grant.codeRedirectUri) {
    var enforced = redirectCheckEnforced();
    logger.log(
      'warn',
      '[OAuth Server] Code exchange redirect_uri differs from the authorisation request (' +
        (enforced ? 'refused' : 'log only, answered') +
        '), client: ' +
        application.title
    );
    if (enforced) return null;
  }
  var now = new Date();
  usable.codeExpires = { $gt: now };
  return OAuth.GrantCode.findOneAndUpdate(
    Object.assign({ _id: grant._id }, usable),
    { $set: { codeUsedAt: now } },
    { returnDocument: 'after' }
  );
}

server.exchange(
  oauth2orize.exchange.code(
    {
      userProperty: 'appl',
    },
    function (application, code, redirectURI, body, done) {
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
      // The code is checked first (PKCE, the redirect URL), then claimed in
      // one step: only an unused, unexpired code of this client's active
      // grant, so it works once, also when two requests bring it at the
      // same time. A code shown by another client, or a failed check, does
      // not use it up
      withCallback(
        claimCodeAsync(application, code, redirectURI, body),
        function (error, grant) {
          if (grant) {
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
                        done(
                          null,
                          token.token,
                          refreshToken.token,
                          Object.assign(
                            { token_type: 'Bearer', expires_in: expires },
                            scopeOf(token.scope)
                          )
                        );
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
                              : Object.assign(
                                  { token_type: 'Bearer', expires_in: expires },
                                  scopeOf(token.scope)
                                )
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
                                : Object.assign(
                                    {
                                      token_type: 'Bearer',
                                      expires_in: expires,
                                    },
                                    scopeOf(token.scope)
                                  )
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
      // Only for an account that is not disabled or being deleted
      withCallback(
        (async function () {
          var found = await OAuth.RefreshToken.findOne({ token: token });
          return found && (await accountUsableAsync(found.user)) ? found : null;
        })(),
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
                      done(
                        null,
                        newToken.token,
                        refresh.token,
                        Object.assign(
                          { token_type: 'Bearer', expires_in: expires },
                          scopeOf(newToken.scope)
                        )
                      );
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

server.pkceProblem = pkceProblem;

module.exports = server;
