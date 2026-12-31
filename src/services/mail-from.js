'use strict';
const config = require('../config/settings');
///////////////////////////////////////////////////////////////////////////
// The From address of the service's email
///////////////////////////////////////////////////////////////////////////
// MAIL_FROM when it is set, otherwise MAIL_USER (the SMTP login), as
// before MAIL_FROM existed. MAIL_USER stays the login either way
// (services/sendemail.js). The mail server must allow the login to send
// as MAIL_FROM (an alias or a verified sender address); otherwise it
// refuses the email.
///////////////////////////////////////////////////////////////////////////

/** The From address: MAIL_FROM, or MAIL_USER when MAIL_FROM is unset or blank. */
function fromAddress(env = config.get()) {
  const from = typeof env.MAIL_FROM === 'string' ? env.MAIL_FROM.trim() : '';
  return from !== '' ? from : env.MAIL_USER;
}

module.exports = { fromAddress };
