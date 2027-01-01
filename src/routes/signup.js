'use strict';
///////////////////////////////////////////////////////////////////////////
// Email-first sign-up (services/signup.js): the page that asks for an
// email address, the check-your-email page, and the pages a link opens to
// finish creating the account. While the flag email-first-sign-up is off
// (config/features.js), GET and POST /new-user go on to the form of
// earlier releases (routes/default.js); the finish pages stay served, so
// links already sent still work.
///////////////////////////////////////////////////////////////////////////
const express = require('express');
const config = require('../config/settings');
const features = require('../config/features');
const logger = require('../loaders/logger');
const Account = require('../models/account');
const countries = require('countries-api');
const { countryOptions } = require('../services/countries');
const {
  defaultLimiter,
  credentialLimiter,
  restrictiveLimiter,
} = require('../loaders/limiter');
const { isEmailAddress } = require('../services/web-utils');
const { readCookie } = require('../services/request-language');
const { CASE_INSENSITIVE } = require('../services/account-indexes');
const accountMail = require('../services/account-mail');
const accountSetup = require('../services/account-setup');
const passwordPolicy = require('../services/password-policy');
const usernameRule = require('../services/username-rule');
const preview = require('../services/preview');
const signup = require('../services/signup');

const router = express.Router();

// A field people do not see: a form with it filled in is answered as any
// other, and nothing is done for it
const HONEYPOT = 'contact_time';
// The old sign-up form's fields: a page loaded before email-first sign-up
const OLD_FIELDS = ['username', 'password', 'country'];
const PASSWORD_VALUES = {
  min: passwordPolicy.PASSWORD_MIN_CHARS,
  max: passwordPolicy.PASSWORD_MAX_CHARS,
};
// Names the service needs for itself: its own MQTT account, and the level
// of the platform's availability topic (services/mqtt-topics.js)
const reservedNames = () => [
  String(config.get().MQTT_USER || '').toLowerCase(),
  'platform',
];

const brand = () => config.get().BRAND;
const page = (req, key) => req.t(key) + ' | ' + brand();
const isDuplicateKeyError = (e) => Boolean(e && e.code === 11000);

// Pages with a link's code, or an address: not kept by caches, and the
// code is not sent on to other sites. same-origin, not no-referrer: with
// no-referrer browsers send "Origin: null" with the page's forms, which
// the same-origin check (services/web-utils.js) refuses
function noStore(res) {
  res.set('Cache-Control', 'no-store');
  res.set('Referrer-Policy', 'same-origin');
}

function renderStart(req, res, status, { email = '', problem } = {}) {
  res.status(status).render('pages/signup', {
    user: req.user,
    newuser: true,
    email,
    problem,
    honeypot: HONEYPOT,
    brand: brand(),
    title: page(req, 'titles.register'),
    fqdn: config.get().WEB_HOSTNAME,
  });
}

function renderExpired(req, res, status = 400) {
  noStore(res);
  res.status(status).render('pages/signup-expired', {
    user: req.user,
    brand: brand(),
    title: page(req, 'signup.expired.heading'),
  });
}

function renderFinish(
  req,
  res,
  status,
  pending,
  token,
  { values = {}, problems = [] } = {}
) {
  noStore(res);
  res.status(status).render('pages/signup-finish', {
    user: req.user,
    email: pending.email,
    token,
    values,
    problems,
    countries: countryOptions(req.language.locale),
    brand: brand(),
    title: page(req, 'signup.finish.heading'),
  });
}

///////////////////////////////////////////////////////////////////////////
// Screen 1: the email address
///////////////////////////////////////////////////////////////////////////
router.get('/new-user', defaultLimiter, (req, res, next) => {
  if (!features.emailFirstSignUp()) return next();
  renderStart(req, res, 200);
});

///////////////////////////////////////////////////////////////////////////
// One answer for every address, no sooner than the floor
// (services/account-mail.js). Only the address's format is checked before:
// it depends on nothing but what was typed.
///////////////////////////////////////////////////////////////////////////
router.post('/new-user', restrictiveLimiter, async (req, res, next) => {
  if (!features.emailFirstSignUp()) return next();
  const started = Date.now();
  const body = req.body || {};
  const old = OLD_FIELDS.some((field) => body[field] !== undefined);
  const email = body.email;
  if (typeof email !== 'string' || !isEmailAddress(email)) {
    await accountMail.floorAsync(started);
    if (old)
      return res.status(400).type('text/plain').send(req.t('api.emailFormat'));
    return renderStart(req, res, 400, {
      email: typeof email === 'string' ? email : '',
      problem: 'api.signUpEmailFormat',
    });
  }
  try {
    const filled = typeof body[HONEYPOT] === 'string' && body[HONEYPOT] !== '';
    if (!filled) await signup.requestAsync(email, req.language.locale);
  } catch (e) {
    logger.log('error', '[Sign-up] Not recorded: ' + (e && e.name));
    await accountMail.floorAsync(started);
    if (old)
      return res
        .status(500)
        .type('text/plain')
        .send(req.t('api.mailNotQueued'));
    return renderStart(req, res, 500, { email, problem: 'api.mailNotQueued' });
  }
  await accountMail.floorAsync(started);
  // A page from before email-first sign-up expects this text
  if (old)
    return res
      .status(201)
      .type('text/plain')
      .send(req.t('api.signUpSent', { email }) + preview.mailNote(req));
  noStore(res);
  res.status(202).render('pages/signup-sent', {
    user: req.user,
    email,
    honeypot: HONEYPOT,
    brand: brand(),
    title: page(req, 'signup.sent.heading'),
  });
});

///////////////////////////////////////////////////////////////////////////
// Screen 3: the link. GET changes nothing in the database
///////////////////////////////////////////////////////////////////////////
router.get('/new-user/finish/:token', defaultLimiter, async (req, res) => {
  try {
    const pending = await signup.findAsync(req.params.token);
    if (!pending) return renderExpired(req, res);
    res.cookie(signup.FINISH_COOKIE, signup.cookieValue(pending.hash), {
      httpOnly: true,
      secure: req.app.get('env') === 'production',
      sameSite: 'strict',
      path: req.href(signup.FINISH_PATH),
    });
    return renderFinish(req, res, 200, pending, req.params.token);
  } catch (e) {
    logger.log('error', '[Sign-up] Finish page failed: ' + (e && e.name));
    return renderExpired(req, res, 500);
  }
});

// The form's problems, in its order, as { field, key, values }
async function problemsOf(values) {
  const problems = [];
  const usernameKey = usernameRule.problemOf(values.username);
  if (usernameKey) problems.push({ field: 'username', key: usernameKey });
  else if (
    reservedNames().includes(values.username) ||
    (await Account.exists({ username: values.username }).collation(
      CASE_INSENSITIVE
    ))
  )
    problems.push({ field: 'username', key: 'api.usernameExists' });
  const passwordKey = await passwordPolicy.problemAsync(values.password);
  if (passwordKey)
    problems.push({
      field: 'password',
      key: passwordKey,
      values: PASSWORD_VALUES,
    });
  let country;
  try {
    country = await countries.findByCountryCode(values.country.toUpperCase());
  } catch (e) {
    country = { statusCode: 'error' };
  }
  if (country && country.statusCode == 404)
    problems.push({ field: 'country', key: 'api.selectCountry' });
  else if (!country || country.statusCode != 200)
    throw new Error('country lookup failed');
  return {
    problems,
    region: problems.length ? undefined : country.data[0].region,
  };
}

///////////////////////////////////////////////////////////////////////////
// Creating the account, from the form on Screen 3
///////////////////////////////////////////////////////////////////////////
router.post('/new-user/finish', credentialLimiter, async (req, res, next) => {
  const body = req.body || {};
  const token = body.token;
  let pending;
  try {
    pending = typeof token === 'string' ? await signup.findAsync(token) : null;
    // The form from the page this browser was shown, not from another site
    if (
      !pending ||
      !signup.cookieMatches(
        readCookie(req.headers.cookie, signup.FINISH_COOKIE),
        pending.hash
      )
    )
      return renderExpired(req, res);
    const text = (field) =>
      typeof body[field] === 'string' ? body[field] : '';
    const values = {
      username: text('username').toLowerCase(),
      password: text('password'),
      country: text('country'),
    };
    const { problems, region } = await problemsOf(values);
    if (problems.length) {
      await signup.refuseAsync(pending);
      return renderFinish(req, res, 400, pending, token, {
        values: { username: values.username, country: values.country },
        problems,
      });
    }
    if (!(await signup.consumeAsync(pending))) return renderExpired(req, res);
    let account;
    try {
      account = await accountSetup.createVerifiedAsync({
        username: values.username,
        email: pending.email,
        country: values.country.toUpperCase(),
        region,
        language: pending.language,
        password: values.password,
      });
    } catch (e) {
      const release = () => signup.releaseAsync(pending).catch(() => {});
      if (!isDuplicateKeyError(e)) {
        await release();
        throw e;
      }
      // Another account was given the username or the address meanwhile
      if (
        await Account.exists({ username: values.username }).collation(
          CASE_INSENSITIVE
        )
      ) {
        await release();
        return renderFinish(req, res, 409, pending, token, {
          values: { country: values.country },
          problems: [{ field: 'username', key: 'api.usernameExists' }],
        });
      }
      await signup.removeAsync(pending);
      return renderFinish(req, res, 409, pending, token, {
        problems: [{ key: 'signup.finish.addressTaken' }],
      });
    }
    await accountSetup.attachTopicsAsync(account);
    await signup.removeAsync(pending).catch(() => {});
    require('../services/notify').verified(account);
    logger.log('info', '[Sign-up] Account created', {
      account: String(account._id),
    });
    res.clearCookie(signup.FINISH_COOKIE, {
      path: req.href(signup.FINISH_PATH),
    });
    // Signed in: passport starts a new session; it is saved before the
    // redirect, always to My Devices
    return req.login(account, (err) => {
      if (err) return next(err);
      require('../services/last-seen').touch(account, 'portal');
      req.flash('accountReady', '1');
      req.session.save((saveErr) => {
        if (saveErr) return next(saveErr);
        noStore(res);
        res.redirect(303, req.href('/devices'));
      });
    });
  } catch (e) {
    logger.log('error', '[Sign-up] Finish failed: ' + (e && e.name));
    return renderExpired(req, res, 500);
  }
});

module.exports = router;
