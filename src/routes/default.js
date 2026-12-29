///////////////////////////////////////////////////////////////////////////
// Depends
///////////////////////////////////////////////////////////////////////////
var express = require('express');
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
const { deleteAccountAsync } = require('../services/account-deletion');
const emailChange = require('../services/email-change');
const { addressesOf } = require('../services/address-index');
const privacyNotice = require('../services/privacy-notice');
///////////////////////////////////////////////////////////////////////////
// Functions
///////////////////////////////////////////////////////////////////////////
// Tells Alexa and Google about added, changed and deleted devices
const notify = require('../services/notify');
// The device-list revision, raised after each device write, before the
// answer (services/devices-revision.js)
const devicesRevision = require('../services/devices-revision');
const lastSeen = require('../services/last-seen');
const { MAX_DEVICES, newProblems } = require('../services/device-rules');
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
// Notices for devices saved before the checks, and unsafe field names
const {
  problems,
  hasUnsafeFieldNames,
  messageValues,
} = require('../services/device-rules');
///////////////////////////////////////////////////////////////////////////
// Variables
///////////////////////////////////////////////////////////////////////////
//var debug = (process.env.ALEXA_DEBUG || false);
var mqtt_user = process.env.MQTT_USER;
// Regular Expressions, used for validating API POST requests
let passwordRegExp =
  /(?=^.{12,}$)((?=.*\d)|(?=.*\W+))(?![.\n])(?=.*[A-Z])(?=.*[a-z]).*$/;
let usernameRegExp = /^[a-z0-9]{5,15}$/;
///////////////////////////////////////////////////////////////////////////
// Home
///////////////////////////////////////////////////////////////////////////
router.get('/', defaultLimiter, async (req, res) => {
  // sendPageView(req.path, 'Home', req.ip, req.headers['user-agent']);
  // outputSessionID(req, "/");
  res.render('pages/index', {
    user: req.user,
    home: true,
    brand: process.env.BRAND,
    title: req.t('titles.home') + ' | ' + process.env.BRAND,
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
    thumb: '/' + c.file.replace(/^src\/interfaces\//, '').replace(/\*$/, '640.webp'),
  })
);
router.get('/about', defaultLimiter, async (req, res) => {
  res.render('pages/about', {
    user: req.user,
    about: true,
    credits: imageCredits,
    brand: process.env.BRAND,
    title: req.t('titles.about') + ' | ' + process.env.BRAND,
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
    brand: process.env.BRAND,
    title: req.t('titles.credits') + ' | ' + process.env.BRAND,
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
    brand: process.env.BRAND,
    title: req.t('titles.privacy') + ' | ' + process.env.BRAND,
    fqdn: process.env.WEB_HOSTNAME,
  });
});
// Dismiss on the notice about a change to the Privacy Policy (header.ejs,
// a form, so it works without JavaScript): it stays hidden in this browser
// until the effective date changes. Then back to the page it was on.
router.post('/privacy/notice', defaultLimiter, (req, res) => {
  const target = req.body && req.body.next;
  const back = isLocalPath(target) ? target : req.href('/');
  if (req.isAuthenticated() && csrf.valid(req)) privacyNotice.markSeen(req, res);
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
    brand: process.env.BRAND,
    title: req.t('titles.tos') + ' | ' + process.env.BRAND,
    fqdn: process.env.WEB_HOSTNAME,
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
    brand: process.env.BRAND,
    title: req.t('titles.login') + ' | ' + process.env.BRAND,
    fqdn: process.env.WEB_HOSTNAME,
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
  const key = Object.hasOwn(SIGN_IN_ERRORS, message) ? SIGN_IN_ERRORS[message] : undefined;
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
  if (pending) res.clearCookie(PENDING_COOKIE, pendingCookieOptions(production));
  if (save && save !== saved) {
    try {
      await Account.updateOne({ _id: req.user._id }, { $set: { language: save } }).exec();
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
    brand: process.env.BRAND,
    title: req.t('titles.logout') + ' | ' + process.env.BRAND,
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
    if (isLocalPath(req.query.next)) {
      res.redirect(req.query.next);
    } else {
      if (req.user.username != mqtt_user) {
        res.redirect(req.href('/devices'));
      } else {
        res.redirect('/admin/users');
      }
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
    brand: process.env.BRAND,
    title: req.t('titles.register') + ' | ' + process.env.BRAND,
    fqdn: process.env.WEB_HOSTNAME,
  });
});
///////////////////////////////////////////////////////////////////////////
// Register/ Newuser (Post) restrictiveLimiter
///////////////////////////////////////////////////////////////////////////
router.post('/new-user', restrictiveLimiter, async (req, res) => {
  try {
    var body = JSON.parse(JSON.stringify(req.body));
    if (
      body.hasOwnProperty('username') &&
      body.hasOwnProperty('email') &&
      body.hasOwnProperty('country') &&
      body.hasOwnProperty('password')
    ) {
      // Check password meets complexity requirements (for programmatic consumers)
      if (passwordRegExp.test(req.body.password) == false)
        return res
          .status(400)
          .type('text/plain').send(req.t('api.passwordComplexity'));
      // Check email address format (for programmatic consumers)
      if (!isEmailAddress(req.body.email))
        return res.status(400).type('text/plain').send(req.t('api.emailFormat'));
      // Check username format (for programmatic consumers)
      if (usernameRegExp.test(req.body.username) == false)
        return res.status(400).type('text/plain').send(req.t('api.usernameFormat'));
      // Get country from user supplied entry
      var userCountry = await countries.findByCountryCode(
        req.body.country.toUpperCase()
      );
      // Check for any account that match given email address, ignoring case
      // (also an address an account is changing from, which stays theirs)
      var users = await Account.findOne({
        $or: [
          { email: req.body.email },
          { 'emailChange.previous': req.body.email },
        ],
      }).collation(CASE_INSENSITIVE);
      // If no matching users and we have country information proceed to create account
      if (!users && userCountry.statusCode == 200) {
        // Lookup region from userCountry, used to route Alexa state reports
        var region = userCountry.data[0].region;
        // Force new usernames to be lowercase, will also prevent duplicate usernames with case variances
        var username = req.body.username.toLowerCase();
        // Usernames are unique ignoring case (existing accounts may differ only by case)
        if (await usernameTaken(username)) return usernameExists(req, res);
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
          if (await emailTaken(req.body.email)) return emailExists(req, res);
          return usernameExists(req, res);
        }
        //Generate Mail Verification Token
        var mailToken = new verifyEmail({
          user: account,
          email: account.email,
          token: crypto.randomBytes(16).toString('hex'),
        });
        // Save Mail Verification Token
        await mailToken.save();
        // Generate Verification Email
        // In the language of the page the account was registered from
        var mailText = translator(req.language.locale);
        var body = mailer.buildVerifyEmail(
          mailToken.token,
          account.username,
          process.env.WEB_HOSTNAME,
          mailText
        );
        // Send  Verification Email
        mailer.send(
          req.body.email,
          process.env.MAIL_USER,
          mailText.t('email.verify.subject', { brand: process.env.BRAND }),
          body.text,
          body.html,
          function (returnValue) {
            // Success, 201 Created
            if (returnValue == true) {
              // ssendEventUid(req.path, "Security", "Create Account", req.ip, req.body.username, req.headers['user-agent']);
              res
                .status(201)
                .type('text/plain')
                .send(req.t('api.verificationSent', { email: req.body.email }) + preview.mailNote(req));
            }
            // Failed, 500 Internal Service Error
            else {
              res.status(500).type('text/plain').send(req.t('api.verificationFailed'));
            }
          }
        );
      } else {
        // User exists with this email address, 409 Conflict
        if (users) return emailExists(req, res);
        // Error occurred with userCountry, 500 Internal Service Error
        else {
          logger.log(
            'error',
            '[New User] Creation failed, country status code: ' +
              userCountry.statusCode
          );
          return res.status(500).type('text/plain').send(req.t('api.creationFailed'));
        }
      }
    } else {
      // Missing critical body elements, 400 Bad Request
      return res.status(400).type('text/plain').send(req.t('api.requiredFields'));
    }
  } catch (e) {
    // General failure, 500 Internal Service Error
    logger.log('error', '[New User] Cannot create new user, error: ' + e.stack);
    return res.status(500).type('text/plain').send(req.t('api.creationFailed'));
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
  if (!(await passesLimiter(limiters.restrictiveLimiter, req, res))) return false;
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
    const told = await emailChange.sendNotice(account, previous, newAddress, at, options);
    if (!told)
      return res.status(503).type('text/plain').send(req.t('api.emailChangeNotSent'));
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
      '[Update User] Email change refused by a unique account index: ' + account._id
    );
    return res.status(400).type('text/plain').send(req.t('api.emailUnusable'));
  }
  // Changed by another request meanwhile
  if (!saved)
    return res.status(409).type('text/plain').send(req.t('api.accountUpdateFailed'));
  // When this email fails, the account page shows the address as not
  // verified, with the link to send a new one
  await emailChange.sendVerification(saved, options);
  return res.status(201).send(publicAccount(saved));
}
// An account with this username or email address exists, ignoring case
async function usernameTaken(username) {
  return Account.exists({ username: username }).collation(CASE_INSENSITIVE);
}
async function emailTaken(email) {
  return Account.exists({
    $or: [{ email: email }, { 'emailChange.previous': email }],
  }).collation(CASE_INSENSITIVE);
}
function emailExists(req, res) {
  logger.log(
    'error',
    '[New User] Cannot create new user, user with email address already exists!'
  );
  return res.status(409).type('text/plain').send(req.t('api.emailExists'));
}
// Same reply as an existing username has always had (Passport's
// UserExistsError, handled as a general failure)
function usernameExists(req, res) {
  logger.log(
    'error',
    '[New User] Cannot create new user, user with username already exists!'
  );
  return res.status(500).type('text/plain').send(req.t('api.creationFailed'));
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
      brand: process.env.BRAND,
      title: req.t('titles.verify') + ' | ' + process.env.BRAND,
      message: message,
    });
  } else {
    res.render('pages/verify', {
      token: req.params.token,
      user: req.user,
      brand: process.env.BRAND,
      title: req.t('titles.verify') + ' | ' + process.env.BRAND,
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
      if (!given) return res.status(400).type('text/plain').send(req.t('api.tokenNotFound'));
      // The link is used up only once the account is verified, so a
      // failure on the way (the database, say) can be tried again with it.
      // Of two requests with it at the same moment, only one verifies
      // (the update below matches an unverified account only).
      var token = await verifyEmail
        .findOne({ token: given })
        .populate('user')
        .exec();
      if (!token)
        return res.status(400).type('text/plain').send(req.t('api.tokenNotFound'));
      const usedUp = () => verifyEmail.deleteOne({ _id: token._id });
      // Links past their lifetime may still be stored until MongoDB
      // removes them
      if (emailChange.isExpired(token)) {
        await usedUp();
        return res.status(400).type('text/plain').send(req.t('api.tokenNotFound'));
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
          .type('text/plain').send(req.t('api.tokenAccountNotFound'));
      } else if (account.isVerified) {
        await usedUp();
        return res.status(400).type('text/plain').send(req.t('api.alreadyVerified'));
      }
      // Only for the address and revision the link was made for
      var verifiable = emailChange.redeemFilter(account, token);
      if (!verifiable) {
        await usedUp();
        return res.status(400).type('text/plain').send(req.t('api.tokenNotFound'));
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
        // Create MQTT password based upon returned salt and hash
        var mqttPass = 'PBKDF2$sha256$901$' + account.salt + '$' + account.hash;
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
        return res.status(400).type('text/plain').send(req.t('api.tokenNotFound'));
      // First verification: the revision goes to its Node-RED at once,
      // replacing any message left for the name before (notify.js)
      if (aclUser) notify.verified(account);
      // The account is verified: removing the link is best effort. Should it
      // fail, the link cannot verify again and expires with its lifetime
      try {
        await usedUp();
      } catch (e) {
        logger.log('warn', '[Verify] Could not remove a used link: ' + e.message);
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
      return res
        .status(202)
        .type('text/plain').send(req.t('api.verified'));
    } else {
      // Token not supplied, send 400 status
      if (!req.body.token) {
        return res.status(400).type('text/plain').send(req.t('api.fillInToken'));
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
    brand: process.env.BRAND,
    title: req.t('titles.verifyResend') + ' | ' + process.env.BRAND,
  });
});
///////////////////////////////////////////////////////////////////////////
// Verify Resend POST
///////////////////////////////////////////////////////////////////////////
router.post('/verify-resend', credentialLimiter, async (req, res) => {
  try {
    if (req.body.email) {
      // Find related user
      var account = isEmailAddress(req.body.email)
        ? await Account.findOne({ email: req.body.email })
        : null;
      // Check account is not already verified
      if (!account) {
        return res
          .status(400)
          .type('text/plain').send(req.t('api.accountNotFoundEmail'));
      }
      if (
        !account.isVerified ||
        (account.isVerified && account.isVerified == false)
      ) {
        // generate new Verification Token, for the account's address
        var mailToken = new verifyEmail({
          user: account,
          email: account.email,
          revision: emailChange.revisionOf(account),
          token: crypto.randomBytes(16).toString('hex'),
        });
        // Save the verification token
        await mailToken.save();
        // Generate Verification Email
        // In the account's language, else the page's
        var mailText = translator(account.language || req.language.locale);
        var body = mailer.buildVerifyEmail(
          mailToken.token,
          account.username,
          process.env.WEB_HOSTNAME,
          mailText
        );
        // Send Verification Email
        mailer.send(
          account.email,
          process.env.MAIL_USER,
          mailText.t('email.verify.subject', { brand: process.env.BRAND }),
          body.text,
          body.html,
          function (returnValue) {
            if (returnValue == true) {
              // ssendEventUid(req.path, "Security", "Send re-verification email", req.ip, account.username, req.headers['user-agent']);
              logger.log('info', '[Verify Resend] Verification email sent', {
                account: String(account._id),
              });
              return res
                .status(202)
                .type('text/plain')
                .send(req.t('api.verificationResent', { email: account.email }) + preview.mailNote(req));
            } else {
              logger.log('error', '[Verify Resend] Verification email not sent', {
                account: String(account._id),
              });
              return res.status(500).type('text/plain').send(req.t('api.verificationFailed'));
            }
          }
        );
      }
      // Account already verified
      else if (account && account.isVerified && account.isVerified == true) {
        return res.status(400).type('text/plain').send(req.t('api.alreadyVerified'));
      }
    }
    // Missing req.body.email
    else {
      logger.log('verbose', '[Verify Resend] Missing email address!');
      return res.status(400).type('text/plain').send(req.t('api.missingEmail'));
    }
  } catch (e) {
    // General error, send 500 status
    logger.log(
      'error',
      '[Verify Resend] Save user email verification token failed, error: ' +
        e.stack
    );
    return res
      .status(500)
      .type('text/plain').send(req.t('api.verificationTokenFailed'));
  }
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
        brand: process.env.BRAND,
        title: req.t('titles.changePassword') + ' | ' + process.env.BRAND,
        message: message,
      });
    } else {
      res.render('pages/change-password', {
        token: req.params.token,
        user: req.user,
        brand: process.env.BRAND,
        title: req.t('titles.changePassword') + ' | ' + process.env.BRAND,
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
        return res.status(400).type('text/plain').send(req.t('api.enterCurrentPassword'));
      var currentPassword = await checkPassword(
        req.user.username,
        req.body.currentPassword
      );
      if (currentPassword.tooSoon)
        return res
          .status(429)
          .type('text/plain').send(req.t('api.tooManyAttempts'));
      if (!currentPassword.valid)
        return res.status(400).type('text/plain').send(req.t('api.currentPasswordIncorrect'));
      // Check password meets complexity requirements (for programmatic consumers)
      if (passwordRegExp.test(req.body.password) == false)
        return res
          .status(400)
          .type('text/plain').send(req.t('api.passwordComplexity'));
      var result = await changePassword(req.user._id, req.body.password);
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
            .type('text/plain').send(req.t('api.tokenUnknown'));
        var lostPassword = await LostPassword.findOne({ uuid: token })
          .populate('user')
          .exec();
        if (lostPassword && lostPassword.user) {
          // Check password meets complexity requirements (for programmatic consumers)
          if (passwordRegExp.test(req.body.password) == false)
            return res
              .status(400)
              .type('text/plain').send(req.t('api.passwordComplexity'));
          // Remove one-time use token: of two requests with it, one goes on
          var claimed = await LostPassword.findOneAndDelete({
            _id: lostPassword._id,
          });
          if (!claimed)
            return res
              .status(400)
              .type('text/plain').send(req.t('api.tokenUnknown'));
          // Reset user password, only while the account has the
          // emailRevision the link was made with; a pending change of
          // address is cancelled with it (services/email-change.js)
          var result = await resetWithLink(claimed, req.body.password);
          logger.log(
            'verbose',
            '[Change Password] Password reset outcome: ' + result
          );
          if (result === 'stale') {
            return res
              .status(400)
              .type('text/plain').send(req.t('api.tokenUnknown'));
          }
          if (result === 'reset') {
            // ssendEventUid(req.path, "Security", "Successfully Changed Password", req.ip, lostPassword.user.username, req.headers['user-agent']);
            return res.status(202).type('text/plain').send(req.t('api.passwordChanged'));
          } else {
            // ssendEventUid(req.path, "Security", "Failed to Changed Password", req.ip, lostPassword.user.username, req.headers['user-agent']);
            return res.status(500).type('text/plain').send(req.t('api.passwordError'));
          }
        } else {
          return res
            .status(400)
            .type('text/plain').send(req.t('api.tokenUnknown'));
        }
      } else {
        return res.status(400).type('text/plain').send(req.t('api.fillInToken'));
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
    brand: process.env.BRAND,
    title: req.t('titles.lostPassword') + ' | ' + process.env.BRAND,
  });
});
///////////////////////////////////////////////////////////////////////////
// lost-password (Post) restrictiveLimiter
///////////////////////////////////////////////////////////////////////////
router.post('/lost-password', credentialLimiter, async (req, res) => {
  try {
    var email = req.body.email;
    // The account's own address can reset the password (opening the link
    // shows the address is theirs), unless it is a changed address not yet
    // verified: then only the last verified one can (services/
    // email-change.js). A service account resets only from a verified one.
    var users = isEmailAddress(email)
      ? await Account.find({
          $or: [
            {
              email: email,
              'emailChange.previous': { $exists: false },
              $or: [{ isVerified: true }, { superuser: { $ne: true } }],
            },
            { 'emailChange.previous': email },
          ],
        }).limit(2)
      : [];
    var user = users[0];
    if (!user)
      return res
        .status(400)
        .type('text/plain').send(req.t('api.userNotFoundEmail'));
    // One account's address is another's last verified address (a rare
    // race between two changes): send nothing, and point to support
    if (users.length > 1) {
      logger.log('warn', '[Lost Password] Address matches two accounts', {
        accounts: users.map((u) => String(u._id)),
      });
      return res
        .status(409)
        .type('text/plain')
        .send(req.t('api.resetFailed') + ' ' + emailChange.supportEmail());
    }
    // Bound to the account's emailRevision: once a new address is verified
    // the link resets nothing (a change only started leaves it working)
    var lostPassword = new LostPassword({
      user: user,
      revision: emailChange.revisionOf(user),
    });
    await lostPassword.save();
    // In the account's language, else the page's
    var mailText = translator(user.language || req.language.locale);
    var body = mailer.buildLostPasswordBody(
      lostPassword.uuid,
      user.username,
      process.env.WEB_HOSTNAME,
      mailText
    );
    mailer.send(
      req.body.email,
      process.env.MAIL_USER,
      mailText.t('email.reset.subject', { brand: process.env.BRAND }),
      body.text,
      body.html,
      function (returnValue) {
        // Success, 202 Accepted
        if (returnValue == true) {
          res
            .status(202)
            .type('text/plain').send(req.t('api.resetSent', { email: req.body.email }) + preview.mailNote(req));
        }
        // Failed, 500 Internal Service Error
        else {
          res.status(500).type('text/plain').send(req.t('api.resetFailed'));
        }
      }
    );
  } catch (e) {
    // General error, send 500 status
    logger.log(
      'error',
      '[Lost Password] Error generating lost password token/ email, error: ' +
        e.stack
    );
    res.status(500).type('text/plain').send(req.t('api.resetError'));
  }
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
      res.render('pages/account', {
        user: publicAccount(user),
        acc: true,
        brand: process.env.BRAND,
        title: req.t('titles.account') + ' | ' + process.env.BRAND,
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
      // Render Device page
      res.render('pages/devices', {
        user: req.user,
        devices: devices,
        reviews: reviews,
        count: countDevs,
        grants: countUserGrants[0].countGrants,
        isVerified: verified,
        fqdn: process.env.WEB_HOSTNAME,
        devs: true,
        brand: process.env.BRAND,
        title: req.t('titles.devices') + ' | ' + process.env.BRAND,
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
  async (req, res) => {
    try {
      // Get PUT data
      var user = req.user.username;
      // A dotted or $ field name would store something other than what the
      // rules below check
      if (hasUnsafeFieldNames(req.body)) {
        return res.status(400).type('text/plain').send(req.t('api.unsafeFields'));
      }
      var device = Object.assign({}, req.body);
      // Server-assigned fields
      delete device._id;
      delete device.endpointId;
      delete device.__v;
      // Set username on device to match req.user.username
      device.username = user;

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
        return res
          .status(500)
          .type('text/plain').send(req.t('api.uniqueNames'));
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
          .type('text/plain').send(req.t('api.maxDevices', { max: MAX_DEVICES }));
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
        return res
          .status(500)
          .type('text/plain').send(req.t('api.lockPin'));
      }

      // Create new device; the revision is raised before and after the
      // write (services/devices-revision.js)
      var dev = new Devices(device);
      await devicesRevision.beginAsync({ _id: req.user._id });
      await dev.save();
      // The count above and this insert are separate steps, so requests
      // made at the same time can all pass it. Each one counts again after
      // its insert and removes its own device if the account is over the
      // limit: the last insert's count sees every device kept, so no more
      // than MAX_DEVICES stay. Requests that overlap may all be refused.
      if ((await Devices.countDocuments({ username: user })) > MAX_DEVICES) {
        await Devices.deleteOne({ _id: dev._id });
        // A list read meanwhile may have had it: Node-RED fetches again
        notify.revised(req.user);
        await devicesRevision.endAsync({ _id: req.user._id });
        return res
          .status(400)
          .type('text/plain').send(req.t('api.maxDevices', { max: MAX_DEVICES }));
      }
      // Alexa and Google hear of the committed device even if the raise
      // fails (the route then answers an error)
      try {
        await devicesRevision.endAsync({ _id: req.user._id });
      } finally {
        notify.changed(req.user, dev.endpointId);
      }
      // Success, send 201 status
      res.status(201).send(dev);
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
      // Users may only update their own account, superusers any account
      var isOwnAccount = String(req.user._id) === String(req.params.user_id);
      if (req.user.superuser === true || isOwnAccount) {
        if (typeof user.email !== 'string')
          return res.status(400).type('text/plain').send(req.t('api.emailFormat'));
        if (typeof user.country !== 'string')
          return res.status(400).type('text/plain').send(req.t('api.selectCountry'));
        const userCountry = await countries.findByCountryCode(
          user.country.toUpperCase()
        );
        if (userCountry.statusCode != 200)
          return res.status(400).type('text/plain').send(req.t('api.selectCountry'));
        var region = userCountry.data[0].region;
        // Only an id that can name an account is looked up
        var account = requireString(req.params.user_id, OBJECT_ID)
          ? await Account.findOne({ _id: req.params.user_id })
          : null;
        if (!account) return res.status(404).type('text/plain').send(req.t('api.accountNotFound'));
        // Email addresses identify accounts (login, password reset). Only a
        // changed address is checked, so legacy addresses can still be saved.
        if (account.email !== user.email) {
          if (!isEmailAddress(user.email))
            return res.status(400).type('text/plain').send(req.t('api.emailFormat'));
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
            $or: [{ email: user.email }, { 'emailChange.previous': user.email }],
            _id: { $ne: account._id },
          }).collation(CASE_INSENSITIVE);
          if (emailInUse)
            return res.status(400).type('text/plain').send(req.t('api.emailUnusable'));
        }
        if (req.user.superuser === true) {
          logger.log(
            'info',
            '[Update User] Superuser updated user account: ' +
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
  async (req, res) => {
    try {
      var userId = req.params.user_id;
      // Find user based on req.params.user_id (only an id that can name
      // an account is looked up)
      var userAccount = requireString(userId, OBJECT_ID)
        ? await Account.findOne({ _id: userId })
        : null;
      if (!userAccount) return res.status(404).send();
      // Check requesting user matches req.params.user_id, or that user is SU
      if (
        userAccount.username == req.user.username ||
        req.user.superuser === true
      ) {
        var username = userAccount.username;
        // Delete all account data, the stored Login with Amazon tokens too
        // (the same steps as the unused-account job)
        await deleteAccountAsync(userAccount);
        // Success send 200 status
        res.status(202).type('text/plain').send(req.t('api.accountDeleted'));
        if (req.user.superuser === true) {
          logger.log(
            'info',
            '[Delete User] Superuser deleted user account: ' + username
          );
        } else {
          logger.log(
            'info',
            '[Delete User] Self-service account deletion, user account: ' +
              username
          );
        }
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
      // Check requesting user matches req.params.user_id, or that user is SU
      if (
        userAccount.username == req.user.username ||
        req.user.superuser === true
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
        if (req.user.superuser === true) {
          logger.log(
            'info',
            '[Delete Tokens] Superuser deleted OAuth tokens for account: ' +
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
            state: device.state,
          })
        ) {
          return res.status(400).type('text/plain').send(req.t('api.unsafeFields'));
        }
        // Alexa's and Google's rules; an edit may not add a problem the
        // device did not already have (device-rules.js newProblems)
        var previous = data.toJSON();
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
        // Update elements based upon user submission
        data.friendlyName = device.friendlyName;
        data.description = device.description;
        data.capabilities = device.capabilities;
        data.displayCategories = device.displayCategories;
        data.reportState = device.reportState;
        data.attributes = device.attributes;
        data.state = device.state;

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
          return res
            .status(500)
            .type('text/plain').send(req.t('api.lockPin'));
        }

        // Save updated device, with the revision raised before and after
        await devicesRevision.beginAsync({ _id: req.user._id });
        await data.save();
        try {
          await devicesRevision.endAsync({ _id: req.user._id });
        } finally {
          notify.changed(req.user, data.endpointId);
        }
        // Return 201 status
        res.status(201).send(data);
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
      // Route for non-SU user, allow user to delete their own devices
      if (req.user.superuser !== true) {
        // Delete device, using req.user.username and _id; the deleted
        // document gives the endpointId to remove from Alexa. The revision
        // is raised before and after the delete
        var removed = null;
        if (await Devices.exists({ _id: id, username: user })) {
          await devicesRevision.beginAsync({ _id: req.user._id });
          removed = await Devices.findOneAndDelete({
            _id: id,
            username: user,
          });
          if (removed) {
            try {
              await devicesRevision.endAsync({ _id: req.user._id });
            } finally {
              notify.deleted(req.user, removed.endpointId);
            }
          }
        }
        res.status(202).send();
      }
      // User is SU, can delete any device
      else if (req.user.superuser === true) {
        // Delete device, using _id only, SU limited. The owner's revision,
        // never the administrator's, raised before and after the delete
        var removedByAdmin = null;
        var target = await Devices.findOne({ _id: id }, { username: 1 }).lean();
        // A device whose owner account is gone has no revision to raise
        var owned =
          target &&
          typeof target.username === 'string' &&
          (await Account.exists({ username: target.username }));
        if (target && !owned) {
          // No owner to raise it for
          removedByAdmin = await Devices.findOneAndDelete({
            _id: id,
            username: target.username,
          });
        } else if (target) {
          await devicesRevision.beginAsync({ username: target.username });
          removedByAdmin = await Devices.findOneAndDelete({
            _id: id,
            username: target.username,
          });
        }
        // Tell the platforms on behalf of the device's owner, even if the
        // raise fails. The owner is looked up in the background, retried
        // if the database fails (notify.js); a device with no owner
        // account has no one to tell.
        if (removedByAdmin) {
          try {
            if (owned)
              await devicesRevision.endAsync({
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
        return res.status(400).type('text/plain').send(req.t('api.unsafeFields'));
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
          .type('text/plain').send(req.t('api.duplicateInRequest'));
      }
      var written = [];
      // A failed raise answers 500, as in the other device routes
      var raiseFailed = false;
      var raised = (promise) =>
        promise.catch((e) => {
          raiseFailed = true;
          throw e;
        });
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
            .type('text/plain').send(req.t('api.uniqueNames'));
        }
        // Raised before the first write and after the last
        // (services/devices-revision.js)
        await raised(devicesRevision.beginAsync({ _id: req.user._id }));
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
            if (written.length > 0) {
              try {
                await raised(devicesRevision.endAsync({ _id: req.user._id }));
              } finally {
                notify.changed(req.user, written);
              }
            }
            return res
              .status(409)
              .type('text/plain').send(req.t('api.changedDuringUpdate'));
          }
          written.push(current.endpointId);
        }
      } catch (e) {
        logger.log(
          'warn',
          '[Devices API] Unable to update devices, error: ' + e.message
        );
        if (written.length > 0) {
          await devicesRevision.bumpAsync({ _id: req.user._id });
          notify.changed(req.user, written);
        }
        return res.status(raiseFailed ? 500 : 400).send();
      }
      try {
        await devicesRevision.endAsync({ _id: req.user._id });
      } catch (e) {
        logger.log('error', '[Devices API] Device-list revision not raised', {
          error: e.name,
        });
        notify.changed(req.user, endpointIds);
        return res.status(500).send();
      }
      res.status(202).send();
      notify.changed(req.user, endpointIds);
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
      logger.log('verbose', '[Change Password] Changed password for: ' + accountId);
    return written;
  } catch (e) {
    logger.log(
      'error',
      '[Change Password] Unable to change password for user, error: ' + e
    );
    return false;
  }
};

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
