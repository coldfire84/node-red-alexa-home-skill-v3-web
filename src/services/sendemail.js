var nodemailer = require('nodemailer');
var logger = require('../loaders/logger');
// PREVIEW_MODE=1: no email is sent, only counted (services/preview.js)
var preview = require('./preview');

var smtpOptions = {
  host: process.env.MAIL_SERVER,
  port: 465,
  secure: true,
  auth: {
    user: process.env.MAIL_USER,
    pass: process.env.MAIL_PASSWORD,
  },
};

// The email templates (views/email), read once; each is rendered with the
// translation functions of the email's language (services/i18n.js)
var templates = require('./email-templates');

// Created on the first email (never in preview mode)
var transporter;

var Mailer = function () {};

// options.hideAddress: kept for callers; no email address is logged any more
// job, whose output is counts only)
Mailer.prototype.send = function send(
  to,
  from,
  subject,
  text,
  html,
  callback,
  options
) {
  // Email addresses are never written to the logs (privacy notice)
  var where = '';
  var message = {
    to: to,
    from: {
      name: process.env.BRAND,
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
  if (!transporter) transporter = nodemailer.createTransport(smtpOptions);
  transporter.sendMail(message, function (error, info) {
    if (error) {
      logger.log(
        'error',
        '[Send Email] Error sending email, subject: ' +
          message.subject +
          where +
          ', error: ' +
          error
      );
      callback(false);
    } else {
      logger.log(
        'info',
        '[Send Email] Sent email, subject: ' +
          message.subject +
          where +
          ', response: ' +
          info.response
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
    { uuid: uuid, username: userid, fqdn: fqdn, brand: process.env.BRAND },
    text
  );
};

/**
 * The verification email, as { text, html }, in the language of text (a
 * translator from services/i18n.js; English when not given).
 */
Mailer.prototype.buildVerifyEmail = function buildVerifyEmail(
  token,
  userid,
  fqdn,
  text
) {
  return templates.render(
    'verifyEmail',
    { token: token, username: userid, fqdn: fqdn, brand: process.env.BRAND },
    text
  );
};

module.exports = Mailer;
