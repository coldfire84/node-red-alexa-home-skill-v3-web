///////////////////////////////////////////////////////////////////////////
// Depends
///////////////////////////////////////////////////////////////////////////
const config = require('../config/settings');
var express = require('express');
var adminRole = require('../services/admin-role');
var router = express.Router();
var bodyParser = require('body-parser');
router.use(bodyParser.urlencoded({ extended: true }));
router.use(bodyParser.json());
const crypto = require('crypto');
var sendemail = require('../services/sendemail');
var mailer = new sendemail();
// PREVIEW_MODE=1: the answers say the email was not sent (services/preview.js)
const preview = require('../services/preview');
var Account = require('../models/account');
const UsernameHold = require('../models/username-hold');
var oauthModels = require('../models/oauth');
var alexaGateway = require('../services/alexa-gateway');
var Devices = require('../models/devices');
var Topics = require('../models/topics');
const { userTopics } = require('../services/mqtt-topics');
const csrf = require('../services/csrf');
var LostPassword = require('../models/lostPassword');
var verifyEmail = require('../models/verifyEmail');
var passport = require('passport');
var countries = require('countries-api');
const { countryOptions } = require('../services/countries');
var logger = require('../loaders/logger');
const { translator, supported } = require('../services/i18n');
const {
  COOKIE,
  PENDING_COOKIE,
  readCookie,
  cookieOptions,
  pendingCookieOptions,
  pageLanguage,
} = require('../services/request-language');
const {
  publicAccount,
  isLocalPath,
  isEmailAddress,
  requireString,
  OBJECT_ID,
} = require('../services/web-utils');
const { canonicalEndpointId } = require('../services/endpoint-id');
// The links' tokens, as the app makes them: password reset links uid2(42)
// (models/lostPassword.js), email verification links 16 random bytes in hex
const RESET_TOKEN = /^[A-Za-z0-9_-]{42}$/;
const VERIFY_TOKEN = /^[0-9a-f]{32}$/;
const {
  CASE_INSENSITIVE,
  isDuplicateKeyError,
} = require('../services/account-indexes');
// const defaultLimiter = require('../loaders/limiter').defaultLimiter;
const defaultLimiter = require('../loaders/limiter').defaultLimiter;
const credentialLimiter = require('../loaders/limiter').credentialLimiter;
const restrictiveLimiter = require('../loaders/limiter').restrictiveLimiter;
const removeUserServices =
  require('../services/func-services').removeUserServices;
const {
  deleteAndConfirmAsync,
  protectedReason,
} = require('../services/account-deletion');
const emailChange = require('../services/email-change');
const { addressesOf } = require('../services/address-index');
const privacyNotice = require('../services/privacy-notice');
// The answers and emails of sign-up, lost password and verification resend
const accountMail = require('../services/account-mail');
///////////////////////////////////////////////////////////////////////////
// Functions
///////////////////////////////////////////////////////////////////////////
// Tells Alexa and Google about added, changed and deleted devices
const notify = require('../services/notify');
// The device-list revision, raised after each device write, before the
// answer (services/devices-revision.js)
const devicesRevision = require('../services/devices-revision');
const lastSeen = require('../services/last-seen');
const bridges = require('../services/bridges');
const bridgeView = require('../services/bridge-view');
const activity = require('../services/activity');
const recentCommands = require('../services/recent-commands');
const accountActivity = require('../services/account-activity');
const { MAX_DEVICES, newProblems } = require('../services/device-rules');
// Device state is made by the service, never taken from the form
const { createState, editStages } = require('../services/default-state');
const stateMessages = require('../services/state-messages');
const humidity = require('../services/humidity');
const { publicDevice, keepStoredPin } = require('../services/public-device');
const lockPin = require('../services/lock-pin');
// The messages for a refused device save, one per line, in the request's
// language (English when no translation function is given)
const problemText = (found, t) =>
  found
    .map((p) =>
      t
        ? t(
            'rules.' + p.code,
            Object.assign({ defaultValue: p.message }, messageValues(p.code))
          )
        : p.message
    )
    .join('\n');
// The fields the device rules read, as a filter matching a device only
// while they still have the values read (a compare-and-set write)
const RULE_FIELDS = [
  'friendlyName',
  'description',
  'capabilities',
  'displayCategories',
  'reportState',
  'attributes',
  'cookie',
];
const asRead = (device) =>
  Object.fromEntries(
    RULE_FIELDS.map((field) => [
      field,
      device[field] === undefined ? { $exists: false } : device[field],
    ])
  );
// A stored device's PIN, or undefined
const pinOf = (device) =>
  device && device.attributes ? device.attributes.pin : undefined;
// Notices for devices saved before the checks, and unsafe field names
const {
  problems,
  hasUnsafeFieldNames,
  messageValues,
} = require('../services/device-rules');
///////////////////////////////////////////////////////////////////////////
// Variables
///////////////////////////////////////////////////////////////////////////
var mqtt_user = config.get().MQTT_USER;
// Regular Expressions, used for validating API POST requests
// The password rule, as the hint and the help give it: at least 12
// characters, with upper-case and lower-case letters and a number or
// symbol. A line break is refused (. does not match one). The same rule is
// in pages/change-password.ejs and scripts/reset-admin-password.js.
let passwordRegExp =
  /(?=^.{12,}$)((?=.*\d)|(?=.*\W+))(?=.*[A-Z])(?=.*[a-z]).*$/;
// 5 to 15 lower-case letters, numbers and hyphens, starting and ending
// with a letter or number, with no two hyphens in a row. Checked here only
// (the sign-up page shows what this route answers). A username is one MQTT
// topic level (services/mqtt-topics.js), and a hyphen keeps it one.
let usernameRegExp = /^(?=.{5,15}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
///////////////////////////////////////////////////////////////////////////
// Home
///////////////////////////////////////////////////////////////////////////
router.get('/', defaultLimiter, async (req, res) => {
  // sendPageView(req.path, 'Home', req.ip, req.headers['user-agent']);
  // outputSessionID(req, "/");
  res.render('pages/index', {
    user: req.user,
    home: true,
    brand: config.get().BRAND,
    title: req.t('titles.home') + ' | ' + config.get().BRAND,
  });
});
///////////////////////////////////////////////////////////////////////////
// Docs
///////////////////////////////////////////////////////////////////////////
// The old in-site documentation address: the help
router.get('/docs', defaultLimiter, async (req, res) => {
  res.redirect(301, req.href('/help'));
});
///////////////////////////////////////////////////////////////////////////
// About
///////////////////////////////////////////////////////////////////////////
// The photographers of the site's photos (content/image-credits.json)
const imageCredits = require('../content/image-credits.json').images.map((c) =>
  Object.assign({}, c, {
    thumb:
      '/' + c.file.replace(/^src\/interfaces\//, '').replace(/\*$/, '640.webp'),
  })
);
router.get('/about', defaultLimiter, async (req, res) => {
  res.render('pages/about', {
    user: req.user,
    about: true,
    credits: imageCredits,
    brand: config.get().BRAND,
    title: req.t('titles.about') + ' | ' + config.get().BRAND,
  });
});
///////////////////////////////////////////////////////////////////////////
// Photo credits
///////////////////////////////////////////////////////////////////////////
router.get('/credits', defaultLimiter, async (req, res) => {
  res.render('pages/credits', {
    user: req.user,
    // Only the photos the site shows; the others are kept for later
    credits: imageCredits.filter((c) => c.shown !== false),
    brand: config.get().BRAND,
    title: req.t('titles.credits') + ' | ' + config.get().BRAND,
  });
});
///////////////////////////////////////////////////////////////////////////
// Privacy
///////////////////////////////////////////////////////////////////////////
router.get('/privacy', defaultLimiter, async (req, res) => {
  // ?lang=en: the English version, which prevails over the translations
  pageLanguage(req, res);
  // The notice about its change is not shown on the policy itself. It is
  // hidden for good only by its Dismiss form (POST /privacy/notice), which
  // checks the CSRF token: a GET from another site must not set the cookie
  res.locals.privacyNotice = false;
  // sendPageView(req.path, 'Privacy', req.ip, req.headers['user-agent']);
  //outputSessionID(req, "/privacy");
  res.render('pages/privacy', {
    user: req.user,
    privacy: true,
    brand: config.get().BRAND,
    title: req.t('titles.privacy') + ' | ' + config.get().BRAND,
    fqdn: config.get().WEB_HOSTNAME,
  });
});
// Dismiss on the notice about a change to the Privacy Policy (header.ejs,
// a form, so it works without JavaScript): it stays hidden in this browser
// until the effective date changes. Then back to the page it was on.
router.post('/privacy/notice', defaultLimiter, (req, res) => {
  const target = req.body && req.body.next;
  const back = isLocalPath(target) ? target : req.href('/');
  if (req.isAuthenticated() && csrf.valid(req))
    privacyNotice.markSeen(req, res);
  res.redirect(303, back);
});
///////////////////////////////////////////////////////////////////////////
// TOS
///////////////////////////////////////////////////////////////////////////
router.get('/tos', defaultLimiter, async (req, res) => {
  pageLanguage(req, res);
  // sendPageView(req.path, 'Terms of Service', req.ip, req.headers['user-agent']);
  //outputSessionID(req, "/tos");
  res.render('pages/tos', {
    user: req.user,
    tos: true,
    brand: config.get().BRAND,
    title: req.t('titles.tos') + ' | ' + config.get().BRAND,
    fqdn: config.get().WEB_HOSTNAME,
  });
});
///////////////////////////////////////////////////////////////////////////
// Login (Get)
///////////////////////////////////////////////////////////////////////////
router.get('/login', defaultLimiter, async (req, res) => {
  // sendPageView(req.path, 'Login', req.ip, req.headers['user-agent']);
  //outputSessionID(req, "/login");
  res.render('pages/login', {
    user: req.user,
    login: true,
    brand: config.get().BRAND,
    title: req.t('titles.login') + ' | ' + config.get().BRAND,
    fqdn: config.get().WEB_HOSTNAME,
    message: req.flash('error').map((m) => signInError(m, req.t)),
  });
});
// Sign-in failures from Passport and passport-local-mongoose, in the page's
// language; any other message is shown as it is
const SIGN_IN_ERRORS = {
  'Password or username is incorrect': 'incorrect',
  'Account locked due to too many failed login attempts': 'locked',
  'Account is currently locked. Try again later': 'tooSoon',
  'No username was given': 'noUsername',
  'No password was given': 'noPassword',
  'Missing credentials': 'missing',
  'User account disabled!': 'disabled',
  'User account not verified!': 'notVerified',
  'Authentication not possible. No salt value stored': 'notPossible',
};
// The ones that say what to do next share their words with the linking
// page (linking.*), so both sign-in forms explain a failure the same way
const SIGN_IN_ADVICE = {
  incorrect: 'linking.signInFailed',
  notVerified: 'linking.signInNotVerified',
  disabled: 'linking.signInDisabled',
  locked: 'linking.signInLocked',
  tooSoon: 'linking.signInLocked',
  noUsername: 'linking.signInMissing',
  noPassword: 'linking.signInMissing',
  missing: 'linking.signInMissing',
};
function signInError(message, t) {
  const key = Object.hasOwn(SIGN_IN_ERRORS, message)
    ? SIGN_IN_ERRORS[message]
    : undefined;
  if (key && SIGN_IN_ADVICE[key]) return t(SIGN_IN_ADVICE[key]);
  return key ? t('signInErrors.' + key) : message;
}
// After signing in: a language chosen in the menus while signed out (in
// this browser session) is saved on the account; otherwise the account's
// language is brought to this browser; an account with none takes the
// language this browser had chosen
async function syncLanguage(req, res) {
  const production = req.app.get('env') === 'production';
  const saved = supported(req.user.language);
  const pending = supported(readCookie(req.headers.cookie, PENDING_COOKIE));
  const chosen = req.language && req.language.chosen;
  const save = pending || (!saved && chosen);
  if (pending)
    res.clearCookie(PENDING_COOKIE, pendingCookieOptions(production));
  if (save && save !== saved) {
    try {
      await Account.updateOne(
        { _id: req.user._id },
        { $set: { language: save } }
      ).exec();
    } catch (e) {
      logger.log('warn', '[Login] Could not save the language: ' + e.name);
    }
  } else if (saved && saved !== chosen) {
    res.cookie(COOKIE, saved, cookieOptions(production));
  }
}
///////////////////////////////////////////////////////////////////////////
// Logout
///////////////////////////////////////////////////////////////////////////
// Sign-out is a POST with the session's CSRF token (services/csrf.js), sent
// by the header's Sign out button and the linking page's "Use a different
// account". "next" returns to the same linking request (/auth/start...);
// anything else goes to the home page.
const signOutTarget = (req, next) =>
  isLocalPath(next, '/auth/start') ? next : req.href('/');
function signOutPage(req, res, back) {
  res.render('pages/logout', {
    user: req.user,
    brand: config.get().BRAND,
    title: req.t('titles.logout') + ' | ' + config.get().BRAND,
    next: isLocalPath(back, '/auth/start') ? back : '',
  });
}
// Old links and bookmarks: a page with the Sign out button. It does not
// sign out by itself. Signed out already: on to where the link pointed.
router.get('/logout', defaultLimiter, function (req, res) {
  if (!req.isAuthenticated()) {
    return res.redirect(signOutTarget(req, req.query.next));
  }
  signOutPage(req, res, req.query.next);
});
router.post('/logout', defaultLimiter, function (req, res, next) {
  // No body at all is possible (a POST with no form): no next
  const target = req.body ? req.body.next : undefined;
  if (!req.isAuthenticated()) return res.redirect(signOutTarget(req, target));
  // Without the token (a form from another site, or an old page): the
  // page with the button, so the account owner can still sign out
  if (!csrf.valid(req)) {
    res.status(403);
    return signOutPage(req, res, target);
  }
  req.logout(function (err) {
    if (err) return next(err);
    res.redirect(signOutTarget(req, target));
  });
});

///////////////////////////////////////////////////////////////////////////
// Login (Post) - credentialLimiter: limited for everyone
///////////////////////////////////////////////////////////////////////////
router.post(
  '/login',
  credentialLimiter,
  // Back to the sign-in page in the language it was in
  (req, res, next) =>
    passport.authenticate('local', {
      failureRedirect: req.href('/login'),
      failureFlash: true,
      session: true,
    })(req, res, next),
  async function (req, res) {
    // sendPageViewUid(req.path, 'Login', req.ip, req.user.username, req.headers['user-agent']);
    lastSeen.touch(req.user, 'portal');
    await syncLanguage(req, res);
    // An admin account's sign-in ends the admin cutover (services/
    // admin-role.js)
    await adminRole.afterSignInAsync(req.user);
    // An admin session holds the password revision it signed in with:
    // every Admin request compares it (server/create-app.js), so a session
    // from before a password reset cannot keep admin access
    if (adminRole.hasAdminFlag(req.user))
      req.session.passwordRevision = emailChange.passwordRevisionOf(req.user);
    if (isLocalPath(req.query.next)) {
      res.redirect(req.query.next);
    } else if (adminRole.isAdmin(req.user)) {
      res.redirect('/admin/analytics');
    } else if (adminRole.isOperator(req.user)) {
      res.redirect(req.href('/my-account'));
    } else {
      res.redirect(req.href('/devices'));
    }
  }
);
///////////////////////////////////////////////////////////////////////////
// Register/ Newuser (Get)
///////////////////////////////////////////////////////////////////////////
router.get('/new-user', defaultLimiter, async (req, res) => {
  // sendPageView(req.path, 'New User', req.ip, req.headers['user-agent']);
  //outputSessionID(req, "/new-user");
  res.render('pages/register', {
    user: req.user,
    newuser: true,
    countries: countryOptions(req.language.locale),
    brand: config.get().BRAND,
    title: req.t('titles.register') + ' | ' + config.get().BRAND,
    fqdn: config.get().WEB_HOSTNAME,
  });
});
///////////////////////////////////////////////////////////////////////////
// Register/ Newuser (Post) restrictiveLimiter
///////////////////////////////////////////////////////////////////////////
router.post('/new-user', restrictiveLimiter, async (req, res) => {
  // One answer for every address, whether it has an account or not, never
  // sooner than the floor (services/account-mail.js). Every check that
  // does not depend on the address comes before it is looked up, so no
  // answer depends on it.
  const started = Date.now();
  // The sign-up page asks for JSON (Accept: application/json): every
  // problem, each with the field it is about when there is one
  // ({ errors: [{ field, message }] }), so the page can list them and show
  // each under its field. Other clients get the first problem as text, in
  // the words they had before (legacy). No problem depends on whether the
  // address has an account.
  const wantsJson =
    req.accepts(['text/plain', 'application/json']) === 'application/json';
  const problems = (status, list, job) =>
    accountMail.answerAsync(
      res,
      started,
      status,
      wantsJson
        ? {
            errors: list.map((p) =>
              Object.assign(p.field ? { field: p.field } : {}, {
                message: req.t(p.key, p.values),
              })
            ),
          }
        : req.t(list[0].legacy || list[0].key, list[0].values),
      job
    );
  const answer = (status, key, values, job) =>
    problems(status, [{ key, values }], job);
  const sent = (job) =>
    accountMail.answerAsync(
      res,
      started,
      201,
      req.t('api.signUpSent', { email: req.body.email }) +
        preview.mailNote(req),
      job
    );
  try {
    // Each field is text: a list or an object (JSON, or form fields such
    // as country[]) is refused here, before the address is looked up, so
    // a later step cannot fail on it for a new address only. From the
    // page, a field left out is an empty one.
    var body = req.body || {};
    const value = (field) =>
      body[field] === undefined && wantsJson ? '' : body[field];
    if (
      !['username', 'email', 'country', 'password'].every(
        (field) => typeof value(field) === 'string'
      )
    )
      return answer(400, 'api.requiredFields');
    // The format of each field first, then the country, which is looked up
    const found = {};
    const usernameKey = usernameProblem(value('username'));
    if (usernameKey)
      found.username = {
        field: 'username',
        key: usernameKey,
        legacy: 'api.usernameFormat',
      };
    if (!isEmailAddress(value('email')))
      found.email = {
        field: 'email',
        key: value('email') ? 'api.signUpEmailFormat' : 'api.missingEmail',
        legacy: 'api.emailFormat',
      };
    if (passwordRegExp.test(value('password')) == false)
      found.password = {
        field: 'password',
        key: value('password') ? 'api.passwordComplexity' : 'api.passwordMissing',
        legacy: 'api.passwordComplexity',
      };
    // Get country from user supplied entry
    var userCountry;
    try {
      userCountry = await countries.findByCountryCode(
        value('country').toUpperCase()
      );
    } catch (e) {
      userCountry = { statusCode: 'error ' + (e && e.message) };
    }
    // No country with that code (or none chosen)
    if (userCountry && userCountry.statusCode == 404)
      found.country = { field: 'country', key: 'api.selectCountry' };
    else if (!userCountry || userCountry.statusCode != 200) {
      logger.log(
        'error',
        '[New User] Creation failed, country status code: ' +
          (userCountry && userCountry.statusCode)
      );
      // Problems with the fields are answered first, as for any other
      // request with them
      if (Object.keys(found).length === 0)
        return answer(500, 'api.creationFailed');
    }
    // The page gets every problem in the form's order (username, email
    // address, country, password); other clients get the first one in the
    // order they had before (password, email address, username, country)
    const order = wantsJson
      ? ['username', 'email', 'country', 'password']
      : ['password', 'email', 'username', 'country'];
    const list = order
      .filter((field) => found[field])
      .map((field) => found[field]);
    if (list.length) return problems(400, list);
    // Force new usernames to be lowercase, will also prevent duplicate usernames with case variances
    var username = req.body.username.toLowerCase();
    // Usernames are unique ignoring case (existing accounts may differ only by case)
    if (await usernameTaken(username)) return usernameExists(problems);
    // Any account with this email address, ignoring case (also an address
    // an account is changing from, which stays theirs): the same answer,
    // and that address is told it already has an account
    var existing = await Account.findOne({
      $or: [
        { email: req.body.email },
        { 'emailChange.previous': req.body.email },
      ],
    }).collation(CASE_INSENSITIVE);
    const locale = req.language.locale;
    const told = (account) => () =>
      accountMail.existingAccountAsync(account, req.body.email, locale);
    // The username is held as a new account would take it, so trying it
    // again does not tell whether this address had an account
    if (existing) {
      await UsernameHold.holdAsync(username);
      return sent(told(existing));
    }
    // Lookup region from userCountry, used to route Alexa state reports
    var region = userCountry.data[0].region;
    // Generate random, temporary MQTT password
    var mqttPass = crypto.randomBytes(16).toString('hex');
    // Register new user, Passport will verify username is unique, MQTT password set to random in case of later failures
    try {
      var account = await Account.register(
        new Account({
          username: username,
          email: req.body.email,
          country: req.body.country.toUpperCase(),
          region: region,
          password: mqttPass,
          mqttPass: mqttPass,
          active: true,
          // The language picked in the language menu, if one was
          language: req.language.chosen,
          // Held by this account (unique across accounts, with the
          // addresses of changes: services/email-change.js)
          addresses: addressesOf(req.body.email),
        }),
        req.body.password
      );
    } catch (e) {
      // passport-local-mongoose also refuses a username or email it finds
      // in use (UserExistsError)
      if (!isDuplicateKeyError(e) && !(e && e.name === 'UserExistsError'))
        throw e;
      // A simultaneous registration was saved first and the unique
      // indexes refused this one: answer as the checks above now would
      logger.log(
        'warn',
        '[New User] Registration refused by a unique account index'
      );
      var winner = await Account.findOne({
        $or: [
          { email: req.body.email },
          { 'emailChange.previous': req.body.email },
        ],
      }).collation(CASE_INSENSITIVE);
      if (winner) {
        await UsernameHold.holdAsync(username);
        return sent(told(winner));
      }
      return usernameExists(problems);
    }
    // The verification email, after the answer
    return sent(() => accountMail.verificationAsync(account, locale));
  } catch (e) {
    // General failure, 500 Internal Service Error
    logger.log('error', '[New User] Cannot create new user, error: ' + e.stack);
    return answer(500, 'api.creationFailed');
  }
});
// Runs a rate limiter inside a route: true to go on, false when the limiter
// has answered the request (too many requests)
function passesLimiter(limiter, req, res) {
  return new Promise((resolve, reject) => {
    res.once('finish', () => resolve(false));
    limiter(req, res, (err) => (err ? reject(err) : resolve(true)));
  });
}
// Before a change of email address is looked at further: the limit by
// address, the current password (not asked of a superuser changing
// another account), then the limit by account. The password comes before
// the check that the address is free, so that check cannot be used
// without it, and before the account's daily changes are counted, so a
// wrong password does not use one up. True to go on; false when the
// request has been answered.
async function mayChangeAddress(req, res, account) {
  // Read when used, so a test can replace them
  const limiters = require('../loaders/limiter');
  // The limit of the other route that sends a verification email to a new
  // address (POST /new-user), by address
  if (!(await passesLimiter(limiters.restrictiveLimiter, req, res)))
    return false;
  if (String(req.user._id) === String(account._id)) {
    const given = req.body.currentPassword;
    let refusal;
    if (typeof given !== 'string' || given.length == 0) {
      refusal = [400, 'api.enterCurrentPassword'];
    } else {
      const current = await checkPassword(account.username, given);
      if (current.tooSoon) refusal = [429, 'api.tooManyAttempts'];
      else if (!current.valid) refusal = [400, 'api.currentPasswordIncorrect'];
    }
    if (refusal) {
      res.status(refusal[0]).type('text/plain').send(req.t(refusal[1]));
      return false;
    }
  }
  // By account
  return passesLimiter(limiters.emailChangeAccountLimiter, req, res);
}
// Changes the account's email address (services/email-change.js), once
// mayChangeAddress has let the request through: the email to the last
// verified address, then the change and the link to the new address.
// set: other fields to save with it.
async function changeAddress(req, res, account, newAddress, set) {
  const options = { mailer, locale: req.language.locale };
  const at = new Date();
  // First, so the owner of the last verified address always hears of it.
  // Changing back to it sends the link there instead.
  const previous = emailChange.lastVerifiedAddress(account);
  if (previous && previous !== newAddress) {
    const told = await emailChange.sendNotice(
      account,
      previous,
      newAddress,
      at,
      options
    );
    if (!told)
      return res
        .status(503)
        .type('text/plain')
        .send(req.t('api.emailChangeNotSent'));
  }
  let saved;
  try {
    saved = await emailChange.saveChange(account, newAddress, at, set);
  } catch (e) {
    // A unique index refused the address (another account was given it
    // at the same moment)
    if (!isDuplicateKeyError(e)) throw e;
    logger.log(
      'warn',
      '[Update User] Email change refused by a unique account index: ' +
        account._id
    );
    return res.status(400).type('text/plain').send(req.t('api.emailUnusable'));
  }
  // Changed by another request meanwhile
  if (!saved)
    return res
      .status(409)
      .type('text/plain')
      .send(req.t('api.accountUpdateFailed'));
  // When this email fails, the account page shows the address as not
  // verified, with the link to send a new one
  await emailChange.sendVerification(saved, options);
  return res.status(201).send(publicAccount(saved));
}
// Which part of the username rule a username breaks, as the message key
// for it, or null when it keeps to the rule
function usernameProblem(username) {
  if (usernameRegExp.test(username)) return null;
  if (username.length === 0) return 'api.usernameMissing';
  if (username.length < 5 || username.length > 15) return 'api.usernameLength';
  if (/[^a-z0-9-]/.test(username)) return 'api.usernameCharacters';
  return 'api.usernameHyphens';
}
// An account has this username, ignoring case, or a sign-up with an
// address that has an account holds it (models/username-hold.js). A hold
// is read here only, so it never affects an account that exists
async function usernameTaken(username) {
  if (await Account.exists({ username: username }).collation(CASE_INSENSITIVE))
    return true;
  return Boolean(await UsernameHold.exists({ username: username }));
}
// A taken username is reported, so the person can choose another (usernames
// are not addresses): 409, before the address is looked up
function usernameExists(problems) {
  logger.log(
    'info',
    '[New User] Cannot create new user, user with username already exists'
  );
  return problems(409, [{ field: 'username', key: 'api.usernameExists' }]);
}
///////////////////////////////////////////////////////////////////////////
// Verify GET
///////////////////////////////////////////////////////////////////////////
router.get(['/verify', '/verify/:token'], defaultLimiter, async (req, res) => {
  // sendPageView(req.path, 'Verify', req.ip, req.headers['user-agent']);
  let message = undefined;
  if (!req.params.token) {
    message = req.t('verify.noToken');
    res.render('pages/verify', {
      token: undefined,
      user: req.user,
      brand: config.get().BRAND,
      title: req.t('titles.verify') + ' | ' + config.get().BRAND,
      message: message,
    });
  } else {
    res.render('pages/verify', {
      token: req.params.token,
      user: req.user,
      brand: config.get().BRAND,
      title: req.t('titles.verify') + ' | ' + config.get().BRAND,
      message: message,
    });
  }
});
///////////////////////////////////////////////////////////////////////////
// Verify Status
///////////////////////////////////////////////////////////////////////////
router.post('/verify', credentialLimiter, async (req, res) => {
  try {
    if (req.body.token) {
      // Only a token of the shape the app makes is looked up
      var given = requireString(req.body.token, VERIFY_TOKEN);
      if (!given)
        return res
          .status(400)
          .type('text/plain')
          .send(req.t('api.tokenNotFound'));
      // The link is used up only once the account is verified, so a
      // failure on the way (the database, say) can be tried again with it.
      // Of two requests with it at the same moment, only one verifies
      // (the update below matches an unverified account only).
      var token = await verifyEmail
        .findOne({ token: given })
        .populate('user')
        .exec();
      if (!token)
        return res
          .status(400)
          .type('text/plain')
          .send(req.t('api.tokenNotFound'));
      const usedUp = () => verifyEmail.deleteOne({ _id: token._id });
      // Links past their lifetime may still be stored until MongoDB
      // removes them
      if (emailChange.isExpired(token)) {
        await usedUp();
        return res
          .status(400)
          .type('text/plain')
          .send(req.t('api.tokenNotFound'));
      }
      // Find related user, returning hash/ salt
      var account = token.user
        ? await Account.findByUsername(token.user.username, true)
        : null;
      // Check account is not already verified (no need to proceed if it is)
      if (!account) {
        await usedUp();
        return res
          .status(400)
          .type('text/plain')
          .send(req.t('api.tokenAccountNotFound'));
      } else if (account.isVerified) {
        await usedUp();
        return res
          .status(400)
          .type('text/plain')
          .send(req.t('api.alreadyVerified'));
      }
      // Only for the address and revision the link was made for
      var verifiable = emailChange.redeemFilter(account, token);
      if (!verifiable) {
        await usedUp();
        return res
          .status(400)
          .type('text/plain')
          .send(req.t('api.tokenNotFound'));
      }
      var promoted;
      var aclUser;
      if (emailChange.verifiedBeforeChange(account)) {
        // A changed address of an account verified before: the address is
        // promoted, and nothing else. Its MQTT password and topics stay as
        // they are (services/email-change.js)
        promoted = await emailChange.promoteAsync(verifiable);
      } else {
        // First verification (sign-up): the account's MQTT topics and
        // password are set up here, and only here
        // Check for existing ACL
        aclUser = await Topics.findOne({
          topics: userTopics(account.username),
        });
        // If does not exist, create user-specific ACL
        if (!aclUser) {
          aclUser = new Topics({ topics: userTopics(account.username) });
          // Save new user-specific MQTT topics
          await aclUser.save();
        }
        // Create MQTT password based upon returned salt and hash; an admin
        // account gets none (services/admin-role.js)
        var mqttPass =
          account.admin === true
            ? ''
            : 'PBKDF2$sha256$901$' + account.salt + '$' + account.hash;
        // Update the user account with MQTT password and MQTT topics, set
        // isVerified to true, while it still has the link's address, no
        // address change of a verified account, and the password the MQTT
        // password was made from
        var result = await Account.updateOne(
          Object.assign({}, verifiable, {
            'emailChange.previous': { $exists: false },
            hash: account.hash,
          }),
          {
            $set: {
              password: mqttPass,
              mqttPass: mqttPass,
              topics: aclUser._id,
              isVerified: true,
            },
            // Its device-list revision starts at 0 (services/
            // devices-revision.js), so it is published again after a
            // broker restart
            $max: { devicesRevision: 0 },
          }
        );
        promoted = result.matchedCount === 1;
      }
      // The account changed after the link was made (or meanwhile): the
      // link is kept while it can still match the account
      if (!promoted)
        return res
          .status(400)
          .type('text/plain')
          .send(req.t('api.tokenNotFound'));
      // First verification: the revision goes to its Node-RED at once,
      // replacing any message left for the name before (notify.js)
      if (aclUser) notify.verified(account);
      // The account is verified: removing the link is best effort. Should it
      // fail, the link cannot verify again and expires with its lifetime
      try {
        await usedUp();
      } catch (e) {
        logger.log(
          'warn',
          '[Verify] Could not remove a used link: ' + e.message
        );
      }
      // Log success
      logger.log(
        'verbose',
        '[Verify] Update user account: ' +
          account.username +
          ' isVerified success'
      );
      if (aclUser)
        logger.log(
          'verbose',
          '[Verify] Update user account: ' +
            account.username +
            ' topics: ' +
            JSON.stringify(aclUser)
        );
      // Send 200 response
      return res.status(202).type('text/plain').send(req.t('api.verified'));
    } else {
      // Token not supplied, send 400 status
      if (!req.body.token) {
        return res
          .status(400)
          .type('text/plain')
          .send(req.t('api.fillInToken'));
      }
    }
  } catch (e) {
    // General error, send 500 status
    logger.log('error', '[Verify] Update user account error: ' + e.stack);
    return res.status(500).type('text/plain').send(req.t('api.updateFailed'));
  }
});

///////////////////////////////////////////////////////////////////////////
// Verify Resend GET
///////////////////////////////////////////////////////////////////////////
router.get('/verify-resend', defaultLimiter, async (req, res) => {
  // sendPageView(req.path, 'Verify Resend', req.ip, req.headers['user-agent']);
  res.render('pages/verify-resend', {
    user: req.user,
    brand: config.get().BRAND,
    title: req.t('titles.verifyResend') + ' | ' + config.get().BRAND,
  });
});
///////////////////////////////////////////////////////////////////////////
// Verify Resend POST
///////////////////////////////////////////////////////////////////////////
router.post('/verify-resend', credentialLimiter, async (req, res) => {
  // One answer whether the address has an account or not, and whether it
  // is verified; the lookup and the email come after it
  // (services/account-mail.js)
  const started = Date.now();
  const email = req.body.email;
  if (!email) {
    logger.log('verbose', '[Verify Resend] Missing email address!');
    return accountMail.answerAsync(
      res,
      started,
      400,
      req.t('api.missingEmail')
    );
  }
  if (!isEmailAddress(email))
    return accountMail.answerAsync(res, started, 400, req.t('api.emailFormat'));
  const locale = req.language.locale;
  return accountMail.answerAsync(
    res,
    started,
    202,
    req.t('api.verifyMaybeSent', { email: email }) + preview.mailNote(req),
    async () => {
      var account = await Account.findOne({ email: email });
      // Only an account that still needs verifying, in its language
      if (!account || account.isVerified === true) return;
      await accountMail.verificationAsync(account, account.language || locale);
    }
  );
});

///////////////////////////////////////////////////////////////////////////
// change-password/:token (Get)
///////////////////////////////////////////////////////////////////////////
router.get(
  ['/change-password', '/change-password/:token'],
  restrictiveLimiter,
  async (req, res) => {
    // sendPageView(req.path, 'Change Password with Token', req.ip, req.headers['user-agent']);
    let message = undefined;
    if (!req.params.token && !req.user) {
      message = req.t('verify.noToken');
      res.render('pages/change-password', {
        token: undefined,
        user: req.user,
        brand: config.get().BRAND,
        title: req.t('titles.changePassword') + ' | ' + config.get().BRAND,
        message: message,
      });
    } else {
      res.render('pages/change-password', {
        token: req.params.token,
        user: req.user,
        brand: config.get().BRAND,
        title: req.t('titles.changePassword') + ' | ' + config.get().BRAND,
        message: message,
      });
    }
  }
);
///////////////////////////////////////////////////////////////////////////
// change-password (Post) restrictiveLimiter
///////////////////////////////////////////////////////////////////////////
router.post('/change-password', credentialLimiter, async (req, res) => {
  // Authenticated user, accessing via "My Account" page, no token required
  if (req.isAuthenticated()) {
    try {
      logger.log(
        'verbose',
        '[Change Password] Logged in user request to change password for user account: ' +
          req.user.username
      );
      // Confirm the user knows the current password
      if (
        typeof req.body.currentPassword !== 'string' ||
        req.body.currentPassword.length == 0
      )
        return res
          .status(400)
          .type('text/plain')
          .send(req.t('api.enterCurrentPassword'));
      var currentPassword = await checkPassword(
        req.user.username,
        req.body.currentPassword
      );
      if (currentPassword.tooSoon)
        return res
          .status(429)
          .type('text/plain')
          .send(req.t('api.tooManyAttempts'));
      if (!currentPassword.valid)
        return res
          .status(400)
          .type('text/plain')
          .send(req.t('api.currentPasswordIncorrect'));
      // Check password meets complexity requirements (for programmatic consumers)
      if (passwordRegExp.test(req.body.password) == false)
        return res
          .status(400)
          .type('text/plain')
          .send(req.t('api.passwordComplexity'));
      var result = await changePassword(req.user._id, req.body.password);
      // This admin session keeps its access with the new revision; the
      // account's other admin sessions end on their next Admin request
      if (result == true && adminRole.hasAdminFlag(req.user)) {
        var changedAccount = await Account.findById(req.user._id)
          .select('passwordRevision')
          .lean();
        req.session.passwordRevision =
          emailChange.passwordRevisionOf(changedAccount);
      }
      //  Success, send 202 status
      if (result == true) {
        // ssendEventUid(req.path, "Security", "Successfully Changed Password", req.ip, req.user.username, req.headers['user-agent']);
        res.status(202).type('text/plain').send(req.t('api.passwordChanged'));
      }
      //  Failure, send status 500, Internal Service Error
      else {
        // ssendEventUid(req.path, "Security", "Failed to Changed Password", req.ip, req.user.username, req.headers['user-agent']);
        res.status(500).type('text/plain').send(req.t('api.passwordProblem'));
      }
    } catch (e) {
      // General error, send 500 status
      logger.log(
        'error',
        "[Change Password] Error setting authenticated user's password, error: " +
          e.stack
      );
      res.status(500).type('text/plain').send(req.t('api.passwordError'));
    }
  }
  // Un-authenticated user, accessing via /change-password page, token required
  else {
    try {
      logger.log(
        'verbose',
        '[Change Password] Anonymous user request to change password for user account'
      );
      //logger.log('verbose' , "[Change Password] Anonymous user request, body: " + JSON.stringify(req.body));
      if (req.body.token) {
        // Validate a token exists to change password, if it does, and it matches log user in and reset password
        // Only a token of the shape the app makes is looked up
        var token = requireString(req.body.token, RESET_TOKEN);
        if (!token)
          return res
            .status(400)
            .type('text/plain')
            .send(req.t('api.tokenUnknown'));
        var lostPassword = await LostPassword.findOne({ uuid: token })
          .populate('user')
          .exec();
        if (lostPassword && lostPassword.user) {
          // Check password meets complexity requirements (for programmatic consumers)
          if (passwordRegExp.test(req.body.password) == false)
            return res
              .status(400)
              .type('text/plain')
              .send(req.t('api.passwordComplexity'));
          // Remove one-time use token: of two requests with it, one goes on
          var claimed = await LostPassword.findOneAndDelete({
            _id: lostPassword._id,
          });
          if (!claimed)
            return res
              .status(400)
              .type('text/plain')
              .send(req.t('api.tokenUnknown'));
          // Reset user password, only while the account has the
          // emailRevision the link was made with; a pending change of
          // address is cancelled with it (services/email-change.js)
          // An admin account goes through the admin reset, which audits
          // it and alerts every admin (services/admin-alerts.js) after
          // the answer, so the timing does not show the account kind
          var adminReset =
            adminRole.hasAdminFlag(lostPassword.user) &&
            (await resetAdminWithLink(claimed, lostPassword.user, req.body.password));
          var result = adminReset
            ? adminReset.outcome === 'reset'
              ? 'reset'
              : adminReset.outcome === 'failed'
                ? 'failed'
                : 'stale'
            : await resetWithLink(claimed, req.body.password);
          if (adminReset && adminReset.auditId && adminReset.outcome === 'reset')
            res.once('finish', () =>
              require('../services/admin-alerts')
                .deliverAsync(adminReset.auditId)
                .catch(() => {})
            );
          logger.log(
            'verbose',
            '[Change Password] Password reset outcome: ' + result
          );
          if (result === 'stale') {
            return res
              .status(400)
              .type('text/plain')
              .send(req.t('api.tokenUnknown'));
          }
          if (result === 'reset') {
            // ssendEventUid(req.path, "Security", "Successfully Changed Password", req.ip, lostPassword.user.username, req.headers['user-agent']);
            return res
              .status(202)
              .type('text/plain')
              .send(req.t('api.passwordChanged'));
          } else {
            // ssendEventUid(req.path, "Security", "Failed to Changed Password", req.ip, lostPassword.user.username, req.headers['user-agent']);
            return res
              .status(500)
              .type('text/plain')
              .send(req.t('api.passwordError'));
          }
        } else {
          return res
            .status(400)
            .type('text/plain')
            .send(req.t('api.tokenUnknown'));
        }
      } else {
        return res
          .status(400)
          .type('text/plain')
          .send(req.t('api.fillInToken'));
      }
    } catch (e) {
      // General error, send 500 status
      logger.log(
        'error',
        "[Change Password] Error setting unauthenticated user's password, error: " +
          e.stack
      );
      //// ssendEventUid(req.path, "Security", "Failed to Changed Password", req.ip, req.user.username, req.headers['user-agent']);
      res.status(500).type('text/plain').send(req.t('api.passwordError'));
    }
  }
});

///////////////////////////////////////////////////////////////////////////
// lost-password (Get)
///////////////////////////////////////////////////////////////////////////
router.get('/lost-password', defaultLimiter, async (req, res) => {
  if (req.user) {
    // sendPageViewUid(req.path, 'Lost Password', req.ip, req.user.username, req.headers['user-agent']);
  } else {
    // sendPageView(req.path, 'Lost Password', req.ip, req.headers['user-agent']);
  }
  //outputSessionID(req, "/lost-password");
  // From the linking page: a way back to the same linking request, in the
  // linking layout
  var linkingNext = isLocalPath(req.query.next, '/auth/start')
    ? req.query.next
    : null;
  res.render('pages/lost-password', {
    user: req.user,
    linking: Boolean(linkingNext),
    linkingNext: linkingNext,
    brand: config.get().BRAND,
    title: req.t('titles.lostPassword') + ' | ' + config.get().BRAND,
  });
});
///////////////////////////////////////////////////////////////////////////
// lost-password (Post) restrictiveLimiter
///////////////////////////////////////////////////////////////////////////
router.post('/lost-password', credentialLimiter, async (req, res) => {
  // One answer whether the address has an account or not; the lookup and
  // the email come after it (services/account-mail.js)
  const started = Date.now();
  var email = req.body.email;
  if (!isEmailAddress(email))
    return accountMail.answerAsync(res, started, 400, req.t('api.emailFormat'));
  const locale = req.language.locale;
  return accountMail.answerAsync(
    res,
    started,
    202,
    req.t('api.resetMaybeSent', { email: email }) + preview.mailNote(req),
    async () => {
      // The account's own address can reset the password (opening the
      // link shows the address is theirs), unless it is a changed address
      // not yet verified: then only the last verified one can (services/
      // email-change.js). A superuser resets only from a verified one,
      // and the service account never (its password is changed with
      // scripts/rotate-service-password.js)
      var users = await Account.find({
        type: { $ne: 'service' },
        username: { $ne: config.get().MQTT_USER },
        $or: [
          {
            email: email,
            'emailChange.previous': { $exists: false },
            $or: [{ isVerified: true }, { superuser: { $ne: true } }],
          },
          { 'emailChange.previous': email },
        ],
      }).limit(2);
      if (users.length === 0) return;
      // One account's address is another's last verified address (a rare
      // race between two changes): no link, a note with the support
      // contact
      if (users.length > 1) {
        logger.log('warn', '[Lost Password] Address matches two accounts', {
          accounts: users.map((u) => String(u._id)),
        });
        return accountMail.resetHelpAsync(email, locale);
      }
      // Bound to the account's emailRevision: once a new address is
      // verified the link resets nothing (a change only started leaves it
      // working)
      return accountMail.resetAsync(users[0], email, locale);
    }
  );
});
///////////////////////////////////////////////////////////////////////////
// My-Account
///////////////////////////////////////////////////////////////////////////
router.get(
  '/my-account',
  defaultLimiter,
  ensureAuthenticated,
  async (req, res) => {
    try {
      // sendPageViewUid(req.path, 'My Account', req.ip, req.user.username, req.headers['user-agent']);
      //outputSessionID(req, "/my-account");
      var user = await Account.findOne({ username: req.user.username });
      // Account history (services/account-activity.js), for ordinary
      // accounts while it is recorded
      var history = null;
      if (activity.settings.enabled() && !adminRole.isOperator(user)) {
        try {
          var [days, names] = await Promise.all([
            activity.readAsync(user._id),
            Devices.find({ username: user.username })
              .select('endpointId friendlyName')
              .lean(),
          ]);
          history = {
            figures: accountActivity.figuresOf(days),
            recent: accountActivity.lastCommands(
              recentCommands.read(user._id),
              names
            ),
            lifetime: user.lifetime || null,
          };
        } catch (e) {
          // The rest of the page still shows
          logger.log('warn', '[Account] Could not read account history');
        }
      }
      res.render('pages/account', {
        user: publicAccount(user),
        // Admin and service accounts cannot be deleted here
        // (services/account-deletion.js): no Delete account button
        deleteProtected: protectedReason(user),
        history,
        partsSvg: accountActivity.partsSvg,
        slowestPart: accountActivity.slowestPart,
        acc: true,
        countries: countryOptions(req.language.locale),
        brand: config.get().BRAND,
        title: req.t('titles.account') + ' | ' + config.get().BRAND,
      });
    } catch (e) {
      // General error, send 500 status
      logger.log(
        'error',
        '[My Account] Error rendering My Account, error: ' + e.stack
      );
      res.status(500).type('text/plain').send(req.t('api.renderFailed'));
    }
  }
);
///////////////////////////////////////////////////////////////////////////
// Devices (Get)
///////////////////////////////////////////////////////////////////////////
router.get(
  '/devices',
  defaultLimiter,
  ensureAuthenticated,
  // Admin and service accounts have no devices (services/admin-role.js)
  adminRole.noOperators(),
  async (req, res) => {
    try {
      // sendPageViewUid(req.path, 'My Devices', req.ip, req.user.username, req.headers['user-agent']);
      var user = req.user.username;
      // Find user devices
      var devices = await Devices.find({ username: user }).sort({
        friendlyName: 1,
      });
      // Get Count of Devices
      var countDevs = await Devices.countDocuments({ username: user });
      // Get Count of Grant Codes (to show if account is linked or not)
      var countUserGrants = await Account.aggregate([
        {
          $match: {
            username: user,
          },
        },
        {
          $lookup: {
            from: 'grantcodes',
            let: { user_id: '$_id' },
            pipeline: [
              {
                $match: {
                  $expr: { $eq: ['$$user_id', '$user'] },
                },
              },
              { $count: 'count' },
            ],
            as: 'grantCount',
          },
        },
        {
          $addFields: {
            countGrants: { $sum: '$grantCount.count' },
          },
        },
      ]);
      // Capture verification status
      var verified = undefined;
      if (!req.user.isVerified || req.user.isVerified == false) {
        verified = false;
      } else {
        verified = true;
      }
      // Devices saved before the save checks that still have problems
      // (device-rules.js): the list marks each with a "Needs review" chip
      // naming the fields; the Edit form lists the problems themselves
      var reviews = {};
      devices.forEach((device) => {
        var found = problems(device.toJSON());
        if (found.length > 0) {
          reviews[device._id] = {
            count: found.length,
            // Field names, translated in the page
            fields: [...new Set(found.map((p) => p.field))],
          };
        }
      });
      // Locks paused after wrong PINs, and PINs that cannot be checked
      // (services/lock-pin.js); none shown when the counters cannot be read
      var pinNotices;
      try {
        pinNotices = await lockPin.noticesAsync(req.user._id, devices);
      } catch (e) {
        logger.log('warn', '[Devices] Could not read PIN attempts');
      }
      // The account's Node-RED bridges (services/bridge-view.js); the
      // last-seen line when bridges are not recorded or cannot be read
      var bridgesOn = bridges.settings.enabled();
      var records = [];
      if (bridgesOn) {
        try {
          records = await bridges.forAccountAsync(req.user);
        } catch (e) {
          bridgesOn = false;
          logger.log('warn', '[Devices] Could not read bridge records');
        }
      }
      // Render Device page
      res.render('pages/devices', {
        user: req.user,
        // Never the lock PIN (services/public-device.js)
        devices: devices.map(publicDevice),
        pinNotices: pinNotices,
        bridgeView: bridgeView.viewOf({
          records,
          enabled: bridgesOn,
          lastSeen: req.user.lastSeen && req.user.lastSeen.nodeRed,
        }),
        timelineSvg: bridgeView.timelineSvg,
        // Only a valid stored humidity is shown (services/humidity.js)
        isHumidity: humidity.isHumidity,
        reviews: reviews,
        count: countDevs,
        grants: countUserGrants[0].countGrants,
        isVerified: verified,
        fqdn: config.get().WEB_HOSTNAME,
        devs: true,
        brand: config.get().BRAND,
        title: req.t('titles.devices') + ' | ' + config.get().BRAND,
      });
    } catch (e) {
      // General error, send 500 status
      logger.log(
        'error',
        '[Devices] Error rendering user Devices, error: ' + e.stack
      );
      res.status(500).type('text/plain').send(req.t('api.renderFailed'));
    }
  }
);
///////////////////////////////////////////////////////////////////////////
// Devices (Put)
///////////////////////////////////////////////////////////////////////////
router.put(
  '/devices',
  defaultLimiter,
  ensureAuthenticated,
  adminRole.noOperators({ kind: 'text' }),
  async (req, res) => {
    try {
      // Get PUT data
      var user = req.user.username;
      // A dotted or $ field name would store something other than what the
      // rules below check
      if (hasUnsafeFieldNames(req.body)) {
        return res
          .status(400)
          .type('text/plain')
          .send(req.t('api.unsafeFields'));
      }
      var device = Object.assign({}, req.body);
      // Server-assigned fields
      delete device._id;
      delete device.endpointId;
      delete device.__v;
      // Set username on device to match req.user.username
      device.username = user;
      keepStoredPin(device.attributes);

      // A name is text: a list would be read as any of its names
      if (typeof device.friendlyName !== 'string') {
        return res.status(400).send(problemText(newProblems(device), req.t));
      }
      // Check for duplicate device name
      var checkDevice = await Devices.findOne({
        username: user,
        friendlyName: device.friendlyName,
      });
      if (checkDevice) {
        logger.log(
          'warn',
          '[Create Device] User tried to create a device with duplicate friendly name'
        );
        // A request that clashes with a stored device: a conflict, not a
        // server fault
        return res
          .status(409)
          .type('text/plain')
          .send(req.t('api.uniqueNames'));
      }
      // Alexa's and Google's rules (device-rules.js), and Amazon's limit
      // of 300 devices per account
      var found = newProblems(device);
      if (found.length > 0) {
        return res.status(400).send(problemText(found, req.t));
      }
      if ((await Devices.countDocuments({ username: user })) >= MAX_DEVICES) {
        return res
          .status(400)
          .type('text/plain')
          .send(req.t('api.maxDevices', { max: MAX_DEVICES }));
      }
      // Require 2FA PIN on Google Home-enabled user Smart Lock
      if (
        req.user.activeServices.indexOf('Google') > -1 &&
        device.displayCategories == 'SMARTLOCK' &&
        (!device.attributes.require2FA ||
          !device.attributes.pin ||
          !device.attributes.type2FA)
      ) {
        logger.log(
          'warn',
          '[Create Device] Google Home user tried to create new Smart Lock device without a PIN'
        );
        return res.status(400).type('text/plain').send(req.t('api.lockPin'));
      }

      // The starting state is the service's; any state sent is ignored
      // (services/default-state.js)
      device.state = createState(device, new Date().toISOString());
      // Create new device; the revision is raised after the write
      // (services/devices-revision.js)
      var dev = new Devices(device);
      await dev.save();
      // The count above and this insert are separate steps, so requests
      // made at the same time can all pass it. Each one counts again after
      // its insert and removes its own device if the account is over the
      // limit: the last insert's count sees every device kept, so no more
      // than MAX_DEVICES stay. Requests that overlap may all be refused.
      let total;
      try {
        total = await Devices.countDocuments({ username: user });
      } catch (e) {
        // The device is committed: raise and tell as for any create, then
        // answer the error
        try {
          await devicesRevision.raiseAsync({ _id: req.user._id });
        } finally {
          notify.changed(req.user, dev.endpointId);
        }
        throw e;
      }
      if (total > MAX_DEVICES) {
        // A list read meanwhile may have had it: raise, then tell Node-RED
        // (or, if the device could not be removed, everyone) once the raise
        // has been tried, so the publish reads the raised revision
        let removed = false;
        try {
          await Devices.deleteOne({ _id: dev._id });
          removed = true;
        } finally {
          try {
            await devicesRevision.raiseAsync({ _id: req.user._id });
          } finally {
            if (removed) notify.revised(req.user);
            else notify.changed(req.user, dev.endpointId);
          }
        }
        return res
          .status(400)
          .type('text/plain')
          .send(req.t('api.maxDevices', { max: MAX_DEVICES }));
      }
      // Alexa and Google hear of the committed device even if the raise
      // fails (the route then answers an error)
      try {
        await devicesRevision.raiseAsync({ _id: req.user._id });
      } finally {
        notify.changed(req.user, dev.endpointId);
      }
      // Success, send 201 status
      res.status(201).send(publicDevice(dev));
      logger.log('debug', '[Devices] New device created: ' + dev.endpointId);
    } catch (e) {
      // General error, send 500 status
      logger.log(
        'error',
        '[Create Device] Error creating new device, error: ' + e.stack
      );
      res.status(500).type('text/plain').send(req.t('api.createFailed'));
    }
  }
);
///////////////////////////////////////////////////////////////////////////
// account/:user_id (Put)
///////////////////////////////////////////////////////////////////////////
router.post(
  '/account/:user_id',
  defaultLimiter,
  ensureAuthenticated,
  async (req, res) => {
    try {
      // Get POST data
      var user = req.body;
      // Users may only update their own account, admins any account
      var isOwnAccount = String(req.user._id) === String(req.params.user_id);
      if (adminRole.isAdmin(req.user) || isOwnAccount) {
        if (typeof user.email !== 'string')
          return res
            .status(400)
            .type('text/plain')
            .send(req.t('api.emailFormat'));
        if (typeof user.country !== 'string')
          return res
            .status(400)
            .type('text/plain')
            .send(req.t('api.selectCountry'));
        const userCountry = await countries.findByCountryCode(
          user.country.toUpperCase()
        );
        if (userCountry.statusCode != 200)
          return res
            .status(400)
            .type('text/plain')
            .send(req.t('api.selectCountry'));
        var region = userCountry.data[0].region;
        // Only an id that can name an account is looked up
        var account = requireString(req.params.user_id, OBJECT_ID)
          ? await Account.findOne({ _id: req.params.user_id })
          : null;
        if (!account)
          return res
            .status(404)
            .type('text/plain')
            .send(req.t('api.accountNotFound'));
        // An admin cannot change the service account or a superuser: a new
        // address there would let a password reset set a broker superuser
        // password (services/admin-role.js)
        if (
          !isOwnAccount &&
          (adminRole.isServiceAccount(account) || account.superuser === true)
        ) {
          logger.log(
            'warn',
            '[Account] Change refused: the service account or a superuser, by another account'
          );
          return res.status(403).type('text/plain').send('Forbidden');
        }
        // Email addresses identify accounts (login, password reset). Only a
        // changed address is checked, so legacy addresses can still be saved.
        if (account.email !== user.email) {
          if (!isEmailAddress(user.email))
            return res
              .status(400)
              .type('text/plain')
              .send(req.t('api.emailFormat'));
          // Live releases before 0.58 would read a pending change as an
          // unverified account and refuse its sign-in
          if (preview.enabled())
            return res.status(409).type('text/plain').send(preview.UNAVAILABLE);
          // The limits and the current password first (mayChangeAddress)
          if (!(await mayChangeAddress(req, res, account))) return;
          // Ignoring case, so another account's address can't be reused by
          // changing its case; changing the case of your own still works
          // An address another account is changing from stays theirs
          var emailInUse = await Account.exists({
            $or: [
              { email: user.email },
              { 'emailChange.previous': user.email },
            ],
            _id: { $ne: account._id },
          }).collation(CASE_INSENSITIVE);
          if (emailInUse)
            return res
              .status(400)
              .type('text/plain')
              .send(req.t('api.emailUnusable'));
        }
        if (adminRole.isAdmin(req.user)) {
          logger.log(
            'info',
            '[Update User] Admin updated user account: ' +
              req.params.user_id
          );
        } else {
          logger.log(
            'info',
            '[Update User] Self-service user account update: ' +
              req.params.user_id
          );
        }
        // A new address is unverified until its owner opens the link sent
        // to it (services/email-change.js)
        if (!emailChange.sameAddress(account.email, user.email)) {
          return changeAddress(req, res, account, user.email, {
            country: user.country.toUpperCase(),
            region: region,
          });
        }
        account.country = user.country.toUpperCase();
        account.region = region;
        await account.save();
        res.status(201).send(publicAccount(account));
      } else {
        // Access denied, send 401 status
        res.status(401).send();
      }
    } catch (e) {
      logger.log(
        'warn',
        '[Update User] Error on updating account, error: ' + e.stack
      );
      res.status(500).type('text/plain').send(req.t('api.accountUpdateFailed'));
    }
  }
);
///////////////////////////////////////////////////////////////////////////
// Account (Delete)
///////////////////////////////////////////////////////////////////////////
router.delete(
  '/account/:user_id',
  defaultLimiter,
  ensureAuthenticated,
  // Only from this site's own pages (My Account, Admin, Accounts): the
  // session's token in the X-CSRF-Token header. Nothing is changed without it
  function (req, res, next) {
    if (typeof req.get(csrf.HEADER) !== 'string' || !csrf.valid(req))
      return res.status(403).type('text/plain').send(req.t('api.pageExpired'));
    next();
  },
  async (req, res) => {
    try {
      var userId = req.params.user_id;
      // Find user based on req.params.user_id (only an id that can name
      // an account is looked up)
      var userAccount = requireString(userId, OBJECT_ID)
        ? await Account.findOne({ _id: userId })
        : null;
      if (!userAccount) return res.status(404).send();
      // Check requesting user matches req.params.user_id, or is an admin
      if (
        userAccount.username == req.user.username ||
        adminRole.isAdmin(req.user)
      ) {
        // Admin and service accounts are never deleted, whoever asks
        if (protectedReason(userAccount))
          return res
            .status(403)
            .type('text/plain')
            .send('Admin and service accounts cannot be deleted.');
        // Delete all account data: the same deletion as the unused-account
        // task and Admin, Data requests (services/account-deletion.js)
        // Then an email to confirm it, after the answer
        const { deleted } = await deleteAndConfirmAsync(userAccount, {
          confirm: 'later',
        });
        if (!deleted) return res.status(404).send();
        // Success send 200 status
        res.status(202).type('text/plain').send(req.t('api.accountDeleted'));
        // No username: a deleted account's name stays out of the logs
        logger.log(
          'info',
          adminRole.isAdmin(req.user)
            ? '[Delete User] Admin deleted an account'
            : '[Delete User] Self-service account deletion'
        );
      } else {
        // Access denied, send 401 status
        res.status(401).send('Unauthorized');
      }
    } catch (e) {
      // General error, send 500 status
      logger.log(
        'warn',
        '[Delete User] Error on deleting account, error: ' + e.stack
      );
      res.status(500).send();
    }
  }
);
///////////////////////////////////////////////////////////////////////////
// Tokens (Delete)
///////////////////////////////////////////////////////////////////////////
router.delete(
  '/tokens/:user_id',
  defaultLimiter,
  ensureAuthenticated,
  async (req, res) => {
    try {
      var userId = req.params.user_id;
      // Find user based on req.params.user_id (only an id that can name
      // an account is looked up)
      var userAccount = requireString(userId, OBJECT_ID)
        ? await Account.findOne({ _id: userId })
        : null;
      if (!userAccount) return res.status(404).send();
      // Check requesting user matches req.params.user_id, or is an admin
      if (
        userAccount.username == req.user.username ||
        adminRole.isAdmin(req.user)
      ) {
        var username = userAccount.username;
        // Delete Service Oauth Token data
        // Of the account loaded, by its own id (not the text from the path)
        await oauthModels.GrantCode.deleteMany({ user: userAccount._id });
        await oauthModels.AccessToken.deleteMany({ user: userAccount._id });
        await oauthModels.RefreshToken.deleteMany({ user: userAccount._id });
        // Delete Alexa Auth Token Data
        await alexaGateway.unlinkAsync(userAccount._id);
        // Remove active services
        removeUserServices(userAccount.username, 'Amazon');
        removeUserServices(userAccount.username, 'Google');
        // Success send 200 status
        res.status(202).json({ message: 'deleted OAuth tokens' });
        if (adminRole.isAdmin(req.user)) {
          logger.log(
            'info',
            '[Delete Tokens] Admin deleted OAuth tokens for account: ' +
              username
          );
        } else {
          logger.log(
            'info',
            '[Delete Tokens] Self-service OAuth token deletion for account: ' +
              username
          );
        }
      } else {
        // Access denied, send 401 status
        res.status(401).send();
      }
    } catch (e) {
      // General error, send 500 status
      logger.log(
        'warn',
        '[Delete Tokens] Error on deleting tokens, error: ' + e.stack
      );
      res.status(500).send();
    }
  }
);
///////////////////////////////////////////////////////////////////////////
// Device (Post)
///////////////////////////////////////////////////////////////////////////
router.post(
  '/device/:dev_id',
  defaultLimiter,
  ensureAuthenticated,
  adminRole.noOperators({ kind: 'text' }),
  async (req, res) => {
    try {
      // Read data from POST
      var device = req.body;
      if (req.user.username === device.username) {
        // Find related device in MongoDB (an ObjectId as text only), of
        // the signed-in account
        var data = requireString(device._id, OBJECT_ID)
          ? await Devices.findOne({
              _id: device._id,
              username: req.user.username,
            })
          : null;
        if (!data) return res.status(404).send();
        // A dotted or $ field name in what is written would store something
        // other than what the rules below check
        if (
          hasUnsafeFieldNames({
            capabilities: device.capabilities,
            displayCategories: device.displayCategories,
            attributes: device.attributes,
          })
        ) {
          return res
            .status(400)
            .type('text/plain')
            .send(req.t('api.unsafeFields'));
        }
        // The name and description are text, as on create: this update
        // writes them as given, without the schema's casts
        if (
          typeof device.friendlyName !== 'string' ||
          typeof device.description !== 'string'
        ) {
          return res.status(400).send(problemText(newProblems(device), req.t));
        }
        // Alexa's and Google's rules; an edit may not add a problem the
        // device did not already have (device-rules.js newProblems)
        var previous = data.toJSON();
        // An empty PIN keeps the stored one (the page never has it)
        keepStoredPin(device.attributes, previous.attributes);
        var found = newProblems(
          Object.assign({}, previous, {
            friendlyName: device.friendlyName,
            description: device.description,
            capabilities: device.capabilities,
            displayCategories: device.displayCategories,
            reportState: device.reportState,
            attributes: device.attributes,
          }),
          previous
        );
        if (found.length > 0) {
          return res.status(400).send(problemText(found, req.t));
        }
        // Require 2FA PIN on Google Home-enabled user Smart Lock
        if (
          req.user.activeServices.indexOf('Google') > -1 &&
          device.displayCategories == 'SMARTLOCK' &&
          (!device.attributes.require2FA ||
            !device.attributes.pin ||
            !device.attributes.type2FA)
        ) {
          logger.log(
            'warn',
            '[Create Device] Google Home user tried to create new Smart Lock device without a PIN'
          );
          return res.status(400).type('text/plain').send(req.t('api.lockPin'));
        }

        // One write on the device as it is at that moment: the form's fields,
        // and the stored state with the defaults of newly ticked interfaces
        // and without the values of unticked ones (services/
        // default-state.js), so a reading stored meanwhile is kept. Any
        // state sent is ignored
        var fields = {
          friendlyName: device.friendlyName,
          description: device.description,
          capabilities: device.capabilities,
          displayCategories: device.displayCategories,
          reportState: device.reportState,
          attributes: device.attributes,
        };
        var written = await Devices.updateOne(
          { _id: data._id, username: req.user.username },
          editStages(previous, fields, new Date().toISOString()).concat(
            fieldStages(fields)
          ),
          { updatePipeline: true }
        );
        // Deleted since it was read: nothing was saved, nothing to tell
        if (written.matchedCount === 0) return res.status(404).send();
        // As after any save of a device (models/devices.js)
        stateMessages.forgetAccount(req.user.username);
        var saved = await Devices.findById(data._id);
        // A new PIN clears that lock's wrong-PIN count, not the account's
        if (pinOf(saved) !== pinOf(previous)) {
          try {
            await lockPin.resetDeviceAsync(req.user._id, data.endpointId);
          } catch (e) {
            logger.log('warn', '[Update Device] PIN attempts not cleared');
          }
        }
        try {
          await devicesRevision.raiseAsync({ _id: req.user._id });
        } finally {
          notify.changed(req.user, data.endpointId);
        }
        // Return 201 status
        res.status(201).send(publicDevice(saved));
        logger.log(
          'debug',
          '[Update Device] Updated device: ' + data.endpointId
        );
      } else {
        // Access denied, send 401 status
        res.status(401).send();
      }
    } catch (e) {
      // General error, send 500 status
      logger.log(
        'warn',
        '[Update Device] Error on updating device, error: ' + e.stack
      );
      res.status(500).send();
    }
  }
);
///////////////////////////////////////////////////////////////////////////
// Device (Delete)
///////////////////////////////////////////////////////////////////////////
router.delete(
  '/device/:dev_id',
  defaultLimiter,
  ensureAuthenticated,
  async (req, res) => {
    try {
      var user = req.user.username;
      var id = req.params.dev_id;
      // Only an id that can name a device is looked up
      if (!requireString(id, OBJECT_ID)) return res.status(404).send();
      // An admin or service account that is not an admin now has no
      // devices of its own
      if (!adminRole.isAdmin(req.user) && adminRole.isOperator(req.user))
        return adminRole.refuse(req, res, { kind: 'text' });
      // Route for non-admin user, allow user to delete their own devices
      if (!adminRole.isAdmin(req.user)) {
        // Delete device, using req.user.username and _id; the deleted
        // document gives the endpointId to remove from Alexa. The revision
        // is raised after the delete
        var removed = await Devices.findOneAndDelete({
          _id: id,
          username: user,
        });
        if (removed) {
          try {
            await devicesRevision.raiseAsync({ _id: req.user._id });
          } finally {
            notify.deleted(req.user, removed.endpointId);
          }
        }
        res.status(202).send();
      }
      // An admin can delete any device
      else {
        // Delete device, using _id only, admins only. The owner's revision,
        // never the administrator's, raised after the delete
        var removedByAdmin = await Devices.findOneAndDelete({ _id: id });
        // Tell the platforms on behalf of the device's owner, even if the
        // raise fails. The owner is looked up in the background, retried
        // if the database fails (notify.js); a device with no owner
        // account has no one to tell, and no revision to raise.
        if (removedByAdmin) {
          try {
            if (
              typeof removedByAdmin.username === 'string' &&
              (await Account.exists({ username: removedByAdmin.username }))
            )
              await devicesRevision.raiseAsync({
                username: removedByAdmin.username,
              });
          } finally {
            notify.deletedForOwner(
              removedByAdmin.username,
              removedByAdmin.endpointId
            );
          }
        }
        res.status(202).send();
      }
    } catch (e) {
      // General error, send 500 status
      logger.log(
        'warn',
        '[Delete Device] Error on deleting device, error: ' + e.stack
      );
      res.status(500).send();
    }
  }
);
///////////////////////////////////////////////////////////////////////////
// Devices API (Post)
///////////////////////////////////////////////////////////////////////////
router.post(
  '/api/v1/devices',
  defaultLimiter,
  passport.authenticate('bearer', { session: false }),
  async (req, res) => {
    var devices = req.body;
    if (typeof devices == 'object' && Array.isArray(devices)) {
      // Updates existing devices only, each identified by a numeric endpointId
      // the caller owns. New devices are created through the web UI. Field
      // names that MongoDB would read as an update operator ($unset) or a
      // path (attributes.temperatureScale) are refused: the update would
      // store something other than what the rules check.
      if (hasUnsafeFieldNames(devices)) {
        return res
          .status(400)
          .type('text/plain')
          .send(req.t('api.unsafeFields'));
      }
      // Each endpointId is checked as sent (decimal text or a whole
      // number, services/endpoint-id.js) before it is read as a number
      var valid = devices.every(
        (d) =>
          d !== null &&
          typeof d == 'object' &&
          !Array.isArray(d) &&
          canonicalEndpointId(d.endpointId) !== null
      );
      if (!valid) return res.status(400).send();
      var endpointIds = devices.map((d) => canonicalEndpointId(d.endpointId));
      // One update per device: two updates for the same device would each
      // be checked against the stored device, not against the result
      if (new Set(endpointIds).size !== endpointIds.length) {
        return res
          .status(400)
          .type('text/plain')
          .send(req.t('api.duplicateInRequest'));
      }
      var written = [];
      var failed = false;
      var conflict = false;
      try {
        var stored = await Devices.find({
          username: req.user.username,
          endpointId: { $in: endpointIds },
        }).lean();
        if (stored.length !== endpointIds.length) {
          return res.status(400).send();
        }
        // Every device's final state (the stored device with the update
        // applied) is checked before any is written. A problem the stored
        // device already had is allowed only while its field is unchanged
        // (device-rules.js newProblems).
        var updates = [];
        var finalNames = new Map(
          (
            await Devices.find(
              { username: req.user.username },
              { endpointId: 1, friendlyName: 1 }
            ).lean()
          ).map((d) => [d.endpointId, d.friendlyName])
        );
        for (var i = 0; i < devices.length; i++) {
          var endpointId = endpointIds[i];
          var update = Object.assign({}, devices[i], {
            username: req.user.username,
            endpointId: endpointId,
          });
          delete update._id;
          delete update.__v;
          var current = stored.find((d) => d.endpointId === endpointId);
          var next = Object.assign({}, current, update);
          var found = newProblems(next, current);
          if (found.length > 0) {
            return res.status(400).send(problemText(found, req.t));
          }
          finalNames.set(endpointId, next.friendlyName);
          updates.push({ update: update, current: current });
        }
        // A new name may not be one another of the account's devices has
        // after this request (as when a device is created)
        var names = [...finalNames.values()];
        var duplicateName = updates.some(
          ({ update, current }) =>
            update.friendlyName !== undefined &&
            update.friendlyName !== current.friendlyName &&
            names.filter((n) => n === update.friendlyName).length > 1
        );
        if (duplicateName) {
          return res
            .status(400)
            .type('text/plain')
            .send(req.t('api.uniqueNames'));
        }
        // Each write applies only if the fields the check read are still as
        // read (another request may have changed the device meanwhile).
        // MongoDB here has no multi-document transactions, so a conflict
        // part-way leaves the devices before it written.
        for (const { update, current } of updates) {
          var result = await Devices.updateOne(
            Object.assign(
              { _id: current._id, username: req.user.username },
              asRead(current)
            ),
            update
          );
          if (result.matchedCount !== 1) {
            logger.log(
              'warn',
              '[Devices API] Device changed during an update: ' +
                current.endpointId
            );
            conflict = true;
            break;
          }
          written.push(current.endpointId);
        }
      } catch (e) {
        logger.log(
          'warn',
          '[Devices API] Unable to update devices, error: ' + e.message
        );
        failed = true;
      }
      // Whatever was written: the revision raised once after the last write
      // (services/devices-revision.js), and Alexa and Google told even if
      // the raise fails, which answers 500 as in the other device routes
      var raiseFailed = false;
      if (written.length > 0) {
        try {
          await devicesRevision.raiseAsync({ _id: req.user._id });
        } catch (e) {
          logger.log('error', '[Devices API] Device-list revision not raised', {
            error: e.name,
          });
          raiseFailed = true;
        }
        notify.changed(req.user, written);
      }
      if (raiseFailed) return res.status(500).send();
      if (failed) return res.status(400).send();
      if (conflict) {
        return res
          .status(409)
          .type('text/plain')
          .send(req.t('api.changedDuringUpdate'));
      }
      res.status(202).send();
    } else {
      res.status(500).send();
    }
  }
);
///////////////////////////////////////////////////////////////////////////
// Set State API (Not in Use)
///////////////////////////////////////////////////////////////////////////
// router.post('/setstate/:dev_id',
// 	passport.authenticate(['bearer', 'basic'], { session: false }),
// 	async (req, res) => {
// 		// do nothing, disused for now, may use along side command API
// 	}
// );
///////////////////////////////////////////////////////////////////////////
// Functions
///////////////////////////////////////////////////////////////////////////
function ensureAuthenticated(req, res, next) {
  if (req.isAuthenticated()) {
    return next();
  } else if (req.method === 'GET' || req.method === 'HEAD') {
    res.redirect(req.href('/login'));
  } else {
    // A form sent after the session ended (the pages send these with
    // scripts): a short answer the page can show, not the sign-in page
    res.status(401).type('text/plain').send(req.t('api.sessionEnded'));
  }
}

// Check a user's current password. Failed attempts are throttled by
// passport-local-mongoose (limitAttempts); tooSoon reports a throttled check.
const checkPassword = (username, password) =>
  new Promise((resolve) => {
    Account.authenticate()(username, password, (err, user, info) => {
      if (err) {
        logger.log(
          'error',
          '[Change Password] Unable to check current password, error: ' + err
        );
        return resolve({ valid: false, tooSoon: false });
      }
      resolve({
        valid: Boolean(user),
        tooSoon: Boolean(info && info.name === 'AttemptTooSoonError'),
      });
    });
  });

// A signed-in user's new password (services/email-change.js); true when
// written. Never rejects.
const changePassword = async (accountId, password) => {
  try {
    var written = await emailChange.changePasswordAsync(accountId, password);
    if (written)
      logger.log(
        'verbose',
        '[Change Password] Changed password for: ' + accountId
      );
    return written;
  } catch (e) {
    logger.log(
      'error',
      '[Change Password] Unable to change password for user, error: ' + e
    );
    return false;
  }
};

// An admin account's password reset with a link (services/email-change.js
// resetAdminPasswordAsync): { outcome, auditId }. Never rejects.
const resetAdminWithLink = async (link, account, password) => {
  try {
    return await emailChange.resetAdminPasswordAsync(account._id, password, {
      how: 'reset-link',
      link,
      alertLater: true,
    });
  } catch (e) {
    logger.log('error', '[Change Password] Unable to reset an admin password', {
      error: e && e.name,
    });
    return { outcome: 'failed' };
  }
};

// The update pipeline stage that writes a device form's fields as given:
// each value is a literal, so text starting with $ is stored, not read as
// a field path; a field the form left out is removed, as a save of the
// document did
function fieldStages(fields) {
  const set = {};
  const unset = [];
  for (const [name, value] of Object.entries(fields)) {
    if (value === undefined) unset.push(name);
    else set[name] = { $literal: value };
  }
  return [{ $set: set }].concat(unset.length ? [{ $unset: unset }] : []);
}

// A password reset with a link: 'reset', 'stale' (the link no longer
// matches the account) or 'failed'. Never rejects.
const resetWithLink = async (link, password) => {
  try {
    return await emailChange.resetWithLinkAsync(link, password);
  } catch (e) {
    logger.log(
      'error',
      '[Change Password] Unable to reset password for user, error: ' + e
    );
    return 'failed';
  }
};

module.exports = router;
