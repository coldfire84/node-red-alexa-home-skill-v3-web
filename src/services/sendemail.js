const config = require('../config/settings');
var nodemailer = require('nodemailer');
var logger = require('../loaders/logger');
var outcomeOf = require('./mail-outcome').outcomeOf;
// PREVIEW_MODE=1: no email is sent, only counted (services/preview.js)
var preview = require('./preview');
// The hourly ceiling on all mail, in two lanes (services/mail-budget.js)
var mailBudget = require('./mail-budget');

// MAIL_USER is the SMTP login; the From address callers pass is MAIL_FROM,
// or MAIL_USER when MAIL_FROM is unset (services/mail-from.js)
var smtpOptions = {
  host: config.get().MAIL_SERVER,
  port: 465,
  secure: true,
  auth: {
    user: config.get().MAIL_USER,
    pass: config.get().MAIL_PASSWORD,
  },
};

// The email templates (views/email), read once; each is rendered with the
// translation functions of the email's language (services/i18n.js)
var templates = require('./email-templates');

// Created on the first email (never in preview mode)
var transporter;

var Mailer = function () {};

/**
 * What kind of error a send failed with, for the log: the error's code
 * (EAUTH, ECONNECTION, EENVELOPE, ...) and SMTP response code, or its
 * class, never its message or the server's response text.
 */
function errorKind(error) {
  var parts = [];
  var code = error && error.code;
  if (typeof code === 'string' && /^[A-Z][A-Z0-9_]{1,30}$/.test(code))
    parts.push(code);
  var status = error && error.responseCode;
  if (Number.isInteger(status)) parts.push('SMTP ' + status);
  if (!parts.length)
    parts.push(String((error && error.name) || 'Error').slice(0, 40));
  return parts.join(', ');
}

// options.hideAddress: kept for callers; no email address is logged any more
// options.lane: 'account' (the default: mail a person asked for) or
// 'operational' (mail the service sends on its own, such as the
// unused-account job), which may use only its share of the hourly ceiling
// (services/mail-budget.js)
// callback(ok, info): info, on failure, is { outcome } (outcomeOf)
Mailer.prototype.send = function send(
  to,
  from,
  subject,
  text,
  html,
  callback,
  options
) {
  // Email addresses are never written to the logs (privacy notice), nor
  // the mail server's error text or response, which can repeat them
  var message = {
    to: to,
    from: {
      name: config.get().BRAND,
      address: from,
    },
    subject: subject,
    text: text,
    html: html,
  };

  if (preview.enabled()) {
    preview.counts.emailNotSent += 1;
    logger.log('info', '[Send Email] Preview mode: email not sent', {
      notSent: preview.counts.emailNotSent,
    });
    return callback(true);
  }
  // Over the hour's ceiling: nothing is sent, and a paced job stops
  var lane = (options && options.lane) || 'account';
  if (!mailBudget.shared().take(Date.now(), { lane: lane })) {
    logger.log(
      'warn',
      '[Send Email] Hourly mail limit reached, email not sent, lane: ' +
        lane +
        ', subject: ' +
        message.subject
    );
    return callback(false, { outcome: 'limit' });
  }
  if (!transporter) transporter = nodemailer.createTransport(smtpOptions);
  transporter.sendMail(message, function (error, info) {
    if (error) {
      logger.log(
        'error',
        '[Send Email] Error sending email, subject: ' +
          message.subject +
          ', error: ' +
          errorKind(error)
      );
      callback(false, { outcome: outcomeOf(error) });
    } else {
      logger.log(
        'info',
        '[Send Email] Sent email, subject: ' + message.subject
      );
      callback(true);
    }
  });
};

/**
 * The password reset email, as { text, html }, in the language of text (a
 * translator from services/i18n.js; English when not given).
 */
Mailer.prototype.buildLostPasswordBody = function buildLostBody(
  uuid,
  userid,
  fqdn,
  text
) {
  return templates.render(
    'resetPassword',
    { uuid: uuid, username: userid, fqdn: fqdn, brand: config.get().BRAND },
    text
  );
};

/**
 * The verification email, as { text, html }, in the language of text (a
 * translator from services/i18n.js; English when not given). options.change:
 * for a changed address instead of a new account.
 */
Mailer.prototype.buildVerifyEmail = function buildVerifyEmail(
  token,
  userid,
  fqdn,
  text,
  options
) {
  return templates.render(
    'verifyEmail',
    {
      token: token,
      username: userid,
      fqdn: fqdn,
      brand: config.get().BRAND,
      change: Boolean(options && options.change),
    },
    text
  );
};

Mailer.errorKind = errorKind;
Mailer.outcomeOf = outcomeOf;

module.exports = Mailer;
