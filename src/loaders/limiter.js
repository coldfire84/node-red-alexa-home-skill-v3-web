///////////////////////////////////////////////////////////////////////////
// Depends
///////////////////////////////////////////////////////////////////////////
const config = require('../config/settings');
const nodeRedAlerts = require('../loaders/mqtt').alerts;
const logger = require('../loaders/logger');
const Devices = require('../models/devices');
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const { userRef } = require('../services/platform-http');
const { tooManyRequests } = require('../services/too-many-requests');
///////////////////////////////////////////////////////////////////////////
// The service's admin, signed in: a browser session that passport has
// already restored from the server's session store (a forged or expired
// cookie restores none), whose account, read from the database on this
// request, is an admin (services/admin-role.js). The Admin pages poll
// status routes while they are open, so the admin's pages are not limited
// at all.
function signedInAdmin(req) {
  return (
    typeof req.isAuthenticated === 'function' &&
    req.isAuthenticated() === true &&
    Boolean(req.user) &&
    require('../services/admin-role').isAdmin(req.user)
  );
}
// Routes that check a password or send mail keep the limit for everyone
const LIMIT_EVERYONE = Symbol('limit everyone');
// Default Limiter, used on majority of routers ex. OAuth2-related and Command API.
// A signed-in admin's requests are skipped: express-rate-limit then calls
// next() before it computes a key or adds to the count, so the address's
// count holds only other requests, and switching accounts on one address
// starts from that count.
const defaultLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  limit: 100, // 100 requests
  standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
  legacyHeaders: false, // Disable the `X-RateLimit-*` headers
  skip: (req) => req[LIMIT_EVERYONE] !== true && signedInAdmin(req),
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
module.exports.defaultLimiter = defaultLimiter;
// The same limit and count, with no admin exception: sign-in, password
// change and reset, and the e-mail verification routes
module.exports.credentialLimiter = function credentialLimiter(req, res, next) {
  req[LIMIT_EVERYONE] = true;
  return defaultLimiter(req, res, next);
};
module.exports.signedInAdmin = signedInAdmin;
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
// Email address changes, for each account (POST /account/:user_id): each
// one sends two emails. By the account changed, as well as the address
// limit (restrictiveLimiter).
const EMAIL_CHANGE_LIMITS = { perAccount: 3, windowMs: 24 * HOUR_MS };
module.exports.EMAIL_CHANGE_LIMITS = EMAIL_CHANGE_LIMITS;
module.exports.emailChangeAccountLimiter = rateLimit({
  windowMs: EMAIL_CHANGE_LIMITS.windowMs,
  limit: EMAIL_CHANGE_LIMITS.perAccount,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => 'account:' + String(req.params.user_id),
  handler: function (req, res, next, options) {
    logger.log('warn', '[Rate Limiter] Email change limit reached', {
      user: String(req.params.user_id),
    });
    tooManyRequests(req, res, next, options);
  },
});
// GetState Limiter, after authentication: 250 an hour for each device of
// an account. Keyed by the account and the device, so one account's
// requests never use up another's.
const GETSTATE_LIMIT = 250;
// The endpoint id as the device lookup reads it (services/endpoint-id.js)
const { endpointIdOf } = require('../services/endpoint-id');
function stateKey(req) {
  const id = req.user ? req.user._id : undefined;
  const endpointId = endpointIdOf(req.params['dev_id']);
  return (
    'account:' +
    String(id) +
    ':device:' +
    (endpointId === null ? 'invalid' : String(endpointId))
  );
}
module.exports.endpointIdOf = endpointIdOf;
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
// Handler for GetState: refused with 429. Once per account and device in
// each window, not for every refusal, a log line and an alert to the
// account's Node-RED for that device.
function handleGetStateLimitReached(req, res, next, options) {
  if (req.rateLimit && req.rateLimit.used === GETSTATE_LIMIT + 1) {
    const endpointId = endpointIdOf(req.params.dev_id);
    logger.log('warn', '[Rate Limiter] GetState limit reached', {
      user: userRef(req.user),
      endpointId: endpointId === null ? 'invalid' : String(endpointId),
    });
    if (endpointId !== null)
      alertStateLimitReached(req.user.username, endpointId);
  }
  res.status(options.statusCode).send(options.message);
}
// In the background: never rejects
async function alertStateLimitReached(username, endpointId) {
  try {
    const device = await Devices.findOne(
      { username, endpointId },
      { friendlyName: 1 }
    ).lean();
    if (!device) return;
    nodeRedAlerts(
      username,
      endpointId,
      '[' +
        device.friendlyName +
        '] ' +
        'API Rate limiter triggered. You will be unable to view state in Alexa App for up to 1 hour. Please refrain from leaving Alexa App open/ polling for extended periods, see https://' +
        config.get().WEB_HOSTNAME +
        '/help/troubleshoot/limits for more information.'
    );
  } catch (e) {
    logger.log('warn', '[Rate Limiter] GetState alert not sent', {
      error: e.name,
    });
  }
}
