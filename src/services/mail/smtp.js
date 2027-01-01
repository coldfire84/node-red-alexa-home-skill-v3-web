'use strict';
///////////////////////////////////////////////////////////////////////////
// The one SMTP adapter: the only module that uses nodemailer. The mail
// queue's sender (services/mail/sender.js) calls send(); nothing else sends
// email. Amazon SES later is a change of these settings: MAIL_SERVER (the
// SES SMTP endpoint of the region), MAIL_PORT, MAIL_SECURE, MAIL_USER and
// MAIL_PASSWORD (SES SMTP credentials).
//
// send({ to, from, subject, text, html }) resolves { outcome, code }:
//   'sent'         the mail server took it
//   'refused'      a permanent refusal of this recipient (mail-outcome.js)
//   'limit'        a 4xx reply, or a 5xx not about the recipient
//   'unavailable'  no connection, a timeout, the sign-in refused, or the
//                  send deadline passed (the connection is then closed)
// code is the SMTP reply code only, never the server's text, which can
// repeat the address. recipientGone: the recipient refused for good
// (mail-outcome.js recipientGone), which suppresses the address.
///////////////////////////////////////////////////////////////////////////
const nodemailer = require('nodemailer');
const config = require('../../config/settings');
const defaults = require('../../config/mail-defaults');
const logger = require('../../loaders/logger');
const { outcomeOf, recipientGone } = require('../mail-outcome');
const plaintext = require('./plaintext');

const DEFAULT_PORT = 465;

function optionsFrom(env = config.get()) {
  return {
    host: env.MAIL_SERVER,
    port: env.MAIL_PORT || DEFAULT_PORT,
    secure: env.MAIL_SECURE !== false,
    // Plain SMTP (MAIL_SECURE false) must upgrade with STARTTLS before
    // the login or any message, or nothing is sent; only a local test
    // server (MAIL_PLAINTEXT_LOCAL, services/mail/plaintext.js) may be
    // used without TLS
    requireTLS: !plaintext.allowed(env),
    auth: { user: env.MAIL_USER, pass: env.MAIL_PASSWORD },
    // One connection, so the deadline can close it (close() below)
    pool: true,
    maxConnections: 1,
    connectionTimeout: defaults.SMTP_CONNECTION_TIMEOUT_MS,
    greetingTimeout: defaults.SMTP_GREETING_TIMEOUT_MS,
    socketTimeout: defaults.SMTP_SOCKET_TIMEOUT_MS,
  };
}

/** The error's code and SMTP reply code, for the log: never its text. */
function errorKind(error) {
  const parts = [];
  const code = error && error.code;
  if (typeof code === 'string' && /^[A-Z][A-Z0-9_]{1,30}$/.test(code))
    parts.push(code);
  const status = error && error.responseCode;
  if (Number.isInteger(status)) parts.push('SMTP ' + status);
  if (!parts.length)
    parts.push(String((error && error.name) || 'Error').slice(0, 40));
  return parts.join(', ');
}

let transporter = null;
function close() {
  if (transporter) transporter.close();
  transporter = null;
}

/** Sends one message within deadlineMs; never rejects. */
function send(message, { deadlineMs = defaults.MAIL_SEND_DEADLINE_MS } = {}) {
  if (!transporter) transporter = nodemailer.createTransport(optionsFrom());
  const mail = {
    to: message.to,
    from: { name: config.get().BRAND, address: message.from },
    subject: message.subject,
    text: message.text,
    html: message.html,
  };
  return new Promise((resolve) => {
    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => {
      logger.log('warn', '[Mail] Send deadline passed: connection closed');
      close();
      finish({ outcome: 'unavailable' });
    }, deadlineMs);
    transporter.sendMail(mail, (error) => {
      if (!error) return finish({ outcome: 'sent' });
      logger.log('warn', '[Mail] Not sent: ' + errorKind(error));
      finish({
        outcome: outcomeOf(error),
        code: Number.isInteger(error.responseCode)
          ? error.responseCode
          : undefined,
        recipientGone: recipientGone(error),
      });
    });
  });
}

module.exports = { send, close, optionsFrom, errorKind, DEFAULT_PORT };
