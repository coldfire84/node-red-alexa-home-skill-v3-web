///////////////////////////////////////////////////////////////////////////
// Depends
///////////////////////////////////////////////////////////////////////////
const mqttClient = require('../loaders/mqtt').mqttClient;
const logger = require('../loaders/logger');
const client = require('../loaders/redis-limiter');
const Devices = require('../models/devices');
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const { userRef } = require('../services/platform-http');
///////////////////////////////////////////////////////////////////////////
// Default Limiter, used on majority of routers ex. OAuth2-related and Command API
module.exports.defaultLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  limit: 100, // 100 requests
  standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
  legacyHeaders: false, // Disable the `X-RateLimit-*` headers
  handler: function (req, res, next, options) {
    logger.log(
      'warn',
      '[Rate Limiter] Default rate-limit exceeded for path: ' +
        req.path +
        ', IP address: ' +
        req.ip
    );
    res.status(options.statusCode).send(options.message);
  },
});
///////////////////////////////////////////////////////////////////////////
// Assistant routes: Google's fulfilment (POST /api/ghome/action) and the
// Alexa skill's AcceptGrant (POST /api/v1/authorization) come from Google's
// and Amazon's servers, each sending for many customers. A limit by address
// would be shared by every customer that server sends for, so these routes
// are limited per account, after bearer authentication. Before
// authentication, a limit by address counts only requests that fail it, so
// a flood of bad or missing tokens is still stopped while the servers'
// authenticated requests never count there.
const HOUR_MS = 60 * 60 * 1000;
const ASSISTANT_LIMITS = {
  // Failed authentications from one address in an hour: the old default
  // limit, which counted every request, so no caller is refused sooner
  // than before
  failedAuthPerAddress: 100,
  // Google requests for one account in an hour. Google publishes no rate
  // for fulfilment; a QUERY covers all the devices asked about, opening the
  // Google Home app sends one, and a command sends an EXECUTE (sometimes a
  // QUERY too). Google counts every refusal against the integration's
  // Query/Execute success rate (target 99.5%), so the limit sits well above
  // what one household asks: an average of one request every 3.6 s for a
  // whole hour, against the 100 an hour that every customer of one Google
  // server used to share. The Alexa state route allows 250 an hour for each
  // device.
  googlePerAccount: 1000,
  // AcceptGrant for one account in an hour: it is sent once each time the
  // customer links the skill
  alexaGrantPerAccount: 20,
};
// The limit key once the request is authenticated: the account
function accountKey(req) {
  if (req.user && req.user._id !== undefined)
    return 'account:' + String(req.user._id);
  // Not reached after passport.authenticate (it answers 401 first)
  return 'address:' + ipKeyGenerator(req.ip || '');
}
function accountLimiter(name, limit) {
  return rateLimit({
    windowMs: HOUR_MS,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: accountKey,
    handler: function (req, res, next, options) {
      logger.log('warn', '[Rate Limiter] ' + name + ' limit reached', {
        path: req.path,
        user: userRef(req.user),
      });
      res.status(options.statusCode).send(options.message);
    },
  });
}
// Before authentication: counts a request only if it did not authenticate
// (a request still in progress counts until it ends)
module.exports.assistantAddressLimiter = rateLimit({
  windowMs: HOUR_MS,
  limit: ASSISTANT_LIMITS.failedAuthPerAddress,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  requestWasSuccessful: (req) => Boolean(req.user),
  handler: function (req, res, next, options) {
    logger.log(
      'warn',
      '[Rate Limiter] Failed authentication limit reached for path: ' +
        req.path +
        ', IP address: ' +
        req.ip
    );
    res.status(options.statusCode).send(options.message);
  },
});
// After authentication: per account
module.exports.googleAccountLimiter = accountLimiter(
  'Google per-account',
  ASSISTANT_LIMITS.googlePerAccount
);
module.exports.alexaGrantAccountLimiter = accountLimiter(
  'Alexa AcceptGrant per-account',
  ASSISTANT_LIMITS.alexaGrantPerAccount
);
module.exports.ASSISTANT_LIMITS = ASSISTANT_LIMITS;
// Restrictive Limiter, used to prevent abuse on NewUser, Login, 10 reqs/ hr
module.exports.restrictiveLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  limit: 10, // 10 requests
  standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
  legacyHeaders: false, // Disable the `X-RateLimit-*` headers
  handler: function (req, res, next, options) {
    logger.log(
      'warn',
      '[Rate Limiter] Restrictive rate-limit exceeded for path: ' +
        req.path +
        ',  IP address:' +
        req.ip
    );
    res.status(options.statusCode).send(options.message);
  },
});
// GetState Limiter, uses specific param, 100 reqs/ hr
module.exports.getStateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  limit: 250, // 10 requests
  standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
  legacyHeaders: false, // Disable the `X-RateLimit-*` headers
  keyGenerator: (req, res) => req.params['dev_id'],
  handler: (req, res, next, options) =>
    handleGetStateLimitReached(req, res, next, options),
});
// Handler for GetState
function handleGetStateLimitReached(req, res, next, options) {
  logger.log(
    'warn',
    '[Rate Limiter] GetState rate-limit exceeded for IP address: ' + req.ip
  );
  // MQTT message code, will provide client-side notification in Node-RED console
  var endpointId = req.params.dev_id || 0;
  if (endpointId != 0) {
    // New Redis hash-based lookup
    var strAlert;
    client.hGetAll(endpointId, function (err, object) {
      // No endpointId:username match in Redis, query MongoDB
      if (!err && object == undefined) {
        var pDevice = Devices.findOne({ endpointId: endpointId });
        Promise.all([pDevice]).then(([device]) => {
          var username = getSafe(() => device.username);
          if (username != undefined) {
            strAlert =
              '[' +
              device.friendlyName +
              '] ' +
              'API Rate limiter triggered. You will be unable to view state in Alexa App for up to 1 hour. Please refrain from leaving Alexa App open/ polling for extended periods, see wiki for more information.';
            // Add endpointId : username | friendlyName hash to Redis as its likely we'll get repeat hits!
            client.hSet(
              endpointId,
              'username',
              device.username,
              'deviceFriendlyName',
              device.friendlyName
            );
            notifyUser('warn', username, endpointId, strAlert);
          } else {
            logger.log(
              'warn',
              '[Rate Limiter] GetState rate-limit unable to lookup username'
            );
          }
        });
      }
      // Matched endpointId hash in Redis, saved MongoDB query
      else if (!err) {
        strAlert =
          '[' +
          object.deviceFriendlyName +
          '] ' +
          'API Rate limiter triggered. You will be unable to view state in Alexa App for up to 1 hour. Please refrain from leaving Alexa App open/ polling for extended periods, see wiki for more information.';
        notifyUser('warn', object.username, endpointId, strAlert);
      }
      // An error occurred on Redis client.get
      else {
        logger.log(
          'warn',
          '[Rate Limiter] Redis get failed with error: ' + err
        );
      }
    });
  } else {
    logger.log(
      'verbose',
      '[Rate Limiter] GetState rate-limit unable to lookup dev_id param'
    );
  }
  res.status(options.statusCode).send(options.message);
}

// Post MQTT message that users' Node-RED instance will display in GUI as warning
function notifyUser(severity, username, endpointId, message) {
  const topic = 'message/' + username + '/' + endpointId; // Prepare MQTT topic for client-side notifiations
  const alert = {
    severity,
    message,
  };
  try {
    mqttClient.publish(topic, JSON.stringify(alert));
    logger.log(
      'warn',
      '[Limiter] Published MQTT alert for user: ' +
        username +
        ' endpointId: ' +
        endpointId +
        ' message: ' +
        message
    );
  } catch (err) {
    logger.log('warn', '[Limiter] Failed to publish MQTT alert, error: ' + err);
  }
}
// Nested attribute/ element tester
function getSafe(fn) {
  try {
    return fn();
  } catch (e) {
    return undefined;
  }
}
