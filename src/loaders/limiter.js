///////////////////////////////////////////////////////////////////////////
// Depends
///////////////////////////////////////////////////////////////////////////
const mqttClient = require('../loaders/mqtt').mqttClient;
const logger = require('../loaders/logger');
const client = require('../loaders/redis-limiter');
const Devices = require('../models/devices');
const { messageTopic } = require('../services/mqtt-topics');
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const { userRef } = require('../services/platform-http');
const { tooManyRequests } = require('../services/too-many-requests');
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
    tooManyRequests(req, res, next, options);
  },
});
///////////////////////////////////////////////////////////////////////////
// Assistant routes: Google's fulfilment (POST /api/ghome/action) and the
// Alexa skill's AcceptGrant (POST /api/v1/authorization) come from Google's
// and Amazon's servers, each sending for many customers. A limit by address
// would be shared by every customer that server sends for, so these routes
// are limited per account, after authentication. Before authentication, a
// limit by address counts only requests that failed it, so a flood of bad
// or missing credentials is still stopped while the servers' authenticated
// requests never count there.
const HOUR_MS = 60 * 60 * 1000;
const ASSISTANT_LIMITS = {
  // Failed authentications from one address in an hour: the old default
  // limit's figure, which counted every request; now only answered failed
  // authentications count (the account limits apply after authentication)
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
  const id = req.user ? req.user._id : undefined;
  if (id !== undefined && id !== null) return 'account:' + String(id);
  // Not reached after passport.authenticate, which answers 401 first and
  // whose strategies return accounts with an id
  return 'address:' + ipKeyGenerator(req.ip || '');
}
// After authentication: per account. It also marks the request as
// authenticated by this route's strategies (not by a browser session the
// request may also carry), so the address limit never counts it.
function accountLimiter(name, limit) {
  const limiter = rateLimit({
    windowMs: HOUR_MS,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: accountKey,
    handler: function (req, res, next, options) {
      // Once per account and window, not for every refusal
      if (req.rateLimit && req.rateLimit.used === limit + 1) {
        logger.log('warn', '[Rate Limiter] ' + name + ' limit reached', {
          path: req.path,
          user: userRef(req.user),
        });
      }
      res.status(options.statusCode).send(options.message);
    },
  });
  return function assistantAccountLimiter(req, res, next) {
    res.locals.assistantAuthenticated = true;
    return limiter(req, res, next);
  };
}
// Before authentication: refuses an address once it has had too many
// failed authentications in the window. Only requests that ended with the
// 401 of a failed authentication count, when their answer has been sent,
// so requests still in progress, requests that authenticated (whatever
// their answer) and requests ended early by the caller never count. Once an
// address is over the limit, every request from it is refused until the
// window ends, as the old limit (100 requests of any kind an hour) did.
function failedAuthLimiter(limit, windowMs) {
  const failures = new Map(); // address key -> { count, resetAt, logged }
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of failures)
      if (entry.resetAt <= now) failures.delete(key);
  }, windowMs);
  if (sweep.unref) sweep.unref();
  return function assistantAddressLimiter(req, res, next) {
    const key = ipKeyGenerator(req.ip || '');
    const now = Date.now();
    const entry = failures.get(key);
    if (entry && entry.resetAt > now && entry.count >= limit) {
      if (!entry.logged) {
        entry.logged = true;
        logger.log(
          'warn',
          '[Rate Limiter] Failed authentication limit reached for path: ' +
            req.path +
            ', IP address: ' +
            req.ip
        );
      }
      res.set('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)));
      return res.status(429).send('Too many requests, please try again later.');
    }
    res.on('finish', () => {
      if (res.statusCode !== 401 || res.locals.assistantAuthenticated) return;
      const at = Date.now();
      let current = failures.get(key);
      if (!current || current.resetAt <= at) {
        current = { count: 0, resetAt: at + windowMs, logged: false };
        failures.set(key, current);
      }
      current.count += 1;
    });
    return next();
  };
}
module.exports.assistantAddressLimiter = failedAuthLimiter(
  ASSISTANT_LIMITS.failedAuthPerAddress,
  HOUR_MS
);
// After authentication: per account
module.exports.googleAccountLimiter = accountLimiter(
  'Google per-account',
  ASSISTANT_LIMITS.googlePerAccount
);
module.exports.alexaGrantAccountLimiter = accountLimiter(
  'Alexa AcceptGrant per-account',
  ASSISTANT_LIMITS.alexaGrantPerAccount
);
// For tests: a failed-authentication limiter with its own limit and window
module.exports.failedAuthLimiter = failedAuthLimiter;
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
    tooManyRequests(req, res, next, options);
  },
});
// GetState Limiter, after authentication: 250 an hour for each device of
// an account. Keyed by the account and the device, so one account's
// requests never use up another's.
const GETSTATE_LIMIT = 250;
function stateKey(req) {
  const id = req.user ? req.user._id : undefined;
  return 'account:' + String(id) + ':device:' + String(req.params['dev_id']);
}
module.exports.GETSTATE_LIMIT = GETSTATE_LIMIT;
module.exports.getStateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  limit: GETSTATE_LIMIT, // per account and device
  standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
  legacyHeaders: false, // Disable the `X-RateLimit-*` headers
  keyGenerator: stateKey,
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
              'API Rate limiter triggered. You will be unable to view state in Alexa App for up to 1 hour. Please refrain from leaving Alexa App open/ polling for extended periods, see https://' + process.env.WEB_HOSTNAME + '/help/troubleshoot/limits for more information.';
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
          'API Rate limiter triggered. You will be unable to view state in Alexa App for up to 1 hour. Please refrain from leaving Alexa App open/ polling for extended periods, see https://' + process.env.WEB_HOSTNAME + '/help/troubleshoot/limits for more information.';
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
  const topic = messageTopic(username, endpointId); // Prepare MQTT topic for client-side notifiations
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
