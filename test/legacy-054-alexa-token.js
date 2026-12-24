'use strict';
// The Login with Amazon token lookup of web 0.54 (requestAccessTokenAsync
// in src/services/func-alexa.js at the last 0.54 release), copied verbatim
// between the markers below, so tests can check that what 0.55 stores stays
// readable by 0.54 (a rollback). Only its surroundings are supplied here:
// the models, a fake axios, a quiet logger and the client credentials.
const querystring = require('querystring');

module.exports = function legacyTokenLookup({ AlexaAuth, axios }) {
  const logger = { log() {} };
  const enableAlexaAuthorization = true;
  const client_id = 'amzn1.application-oa2-client.test';
  const client_secret = 'test-client-secret-value';
  function getSafe(fn) {
    try {
      return fn();
    } catch (e) {
      return undefined;
    }
  }
  // ---- 0.54 code, verbatim ----
const requestAccessTokenAsync = async (user) => {
  try {
    if (enableAlexaAuthorization == true) {
      // Create time comparator which is now, plus 5 seconds (to allow for request processing)
      var now = new Date().getTime() + 1000 * 5;
      // Get user Grant Code
      var grant = await AlexaAuth.AlexaAuthGrantCode.findOne({ user: user });
      // Get user Refresh Token
      var refresh = await AlexaAuth.AlexaAuthRefreshToken.findOne({
        user: user,
      });
      // Check for valid Access Token
      var access = await AlexaAuth.AlexaAuthAccessToken.findOne({
        user: user,
        expires: { $gt: now },
      });
      // Validate responses, confirm what user has that is valid
      var hasGrantCode = getSafe(() => grant.code);
      var hasRefreshToken = getSafe(() => refresh.token);
      var hasAccessToken = getSafe(() => access.token);
      // Return existing, valid Access Token
      if (
        hasGrantCode != undefined &&
        hasRefreshToken != undefined &&
        hasAccessToken != undefined
      ) {
        logger.log(
          'verbose',
          '[AlexaAuth] Returned existing Access Token for user: ' +
            user.username
        );
        logger.log(
          'debug',
          '[AlexaAuth] Existing Access Token for user: ' +
            user.username +
            ', token: ' +
            JSON.stringify(access)
        );
        return access;
      }
      // Use existing Grant Code and Refresh Token to request new Access Token
      else if (
        hasGrantCode != undefined &&
        hasRefreshToken != undefined &&
        hasAccessToken == undefined
      ) {
        // Build POST data
        var formData = {
          grant_type: 'refresh_token',
          refresh_token: refresh.token,
          client_id: client_id,
          client_secret: client_secret,
        };
        // Use Amazon Auth service to request Access Token and await response
        logger.log(
          'debug',
          '[AlexaAuth] Requesting new Access Token for user : ' + user.username
        );
        var response = await axios({
          method: 'post',
          url: 'https://api.amazon.com/auth/o2/token',
          data: querystring.stringify(formData),
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
          },
        });
        // Successful POST
        logger.log(
          'debug',
          '[AlexaAuth] Refresh Token status code: ' + response.status
        );
        // Build require variables
        //var jsonBody = JSON.parse(response.data);
        logger.log(
          'debug',
          '[AlexaAuth] Refresh Token response:' + JSON.stringify(response.data)
        );
        var today = new Date();
        var expires = today.getTime() + response.data.expires_in * 1000;
        // Create new Access Token
        var accessToken = new AlexaAuth.AlexaAuthAccessToken({
          token: response.data.access_token,
          user: user,
          grant: grant,
          expires: expires,
        });
        // Save Access Token
        await accessToken.save();
        // Return Access Token
        logger.log(
          'verbose',
          '[AlexaAuth] Successfully requested Access Token for user: ' +
            user.username
        );
        return accessToken;
      }
      // Use existing Grant Code to request new Refresh Token and Access Token
      else if (
        hasGrantCode != undefined &&
        hasRefreshToken == undefined &&
        hasAccessToken == undefined
      ) {
        // Build POST data
        var formData = {
          grant_type: 'authorization_code',
          code: grant.code,
          client_id: client_id,
          client_secret: client_secret,
        };
        // Use Amazon Auth service to request Refresh Token and Access Token
        logger.log(
          'debug',
          '[AlexaAuth] Requesting new Refresh Token and Access Token for user : ' +
            user.username
        );
        var response = await axios({
          method: 'post',
          url: 'https://api.amazon.com/auth/o2/token',
          data: querystring.stringify(formData),
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
          },
        });
        // Successful POST
        logger.log(
          'verbose',
          '[AlexaAuth] Grant Code status code: ' + response.status
        );
        // Build require variables
        logger.log(
          'verbose',
          '[AlexaAuth] Grant Code only response:' +
            JSON.stringify(response.data)
        );
        var today = new Date();
        var expires = today.getTime() + response.data.expires_in * 1000;
        // Create new Refresh Token
        var refreshToken = new AlexaAuth.AlexaAuthRefreshToken({
          token: response.data.refresh_token,
          user: user,
        });
        // Create new Access Token
        var accessToken = new AlexaAuth.AlexaAuthAccessToken({
          token: response.data.access_token,
          user: user,
          grant: grant,
          expires: expires,
        });
        // Save Refresh Token
        await refreshToken.save();
        // Save Access Token
        await accessToken.save();
        // Return Access Token
        logger.log(
          'verbose',
          '[AlexaAuth] Successfully requested Refresh Token and Access Token for user: ' +
            user.username
        );
        return accessToken;
      }
      // User needs to un-link/ re-link Amazon account, no grant code
      else if (hasGrantCode == undefined) {
        logger.log(
          'error',
          '[AlexaAuth] No Alexa Grant Code for user: ' + user.username
        );
        return undefined;
      }
    } else {
      logger.log('warn', '[AlexaAuth] enableAlexaAuthorization is DISABLED');
      return undefined;
    }
  } catch (e) {
    logger.log(
      'error',
      '[AlexaAuth] Error requesting Access Token for user: ' +
        user.username +
        ', error: ' +
        e.stack
    );
    if (e.response && e.response.data)
      logger.log(
        'error',
        '[AlexaAuth] Error response: ' + JSON.stringify(e.response.data)
      );
    return undefined;
  }
};
  // ---- end of 0.54 code ----
  return requestAccessTokenAsync;
};
