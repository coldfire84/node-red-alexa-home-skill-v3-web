'use strict';
///////////////////////////////////////////////////////////////////////////
// The account emails (verification, password reset and the others below)
// as text and HTML,
// from views/email, in the language of the translator given
// (services/i18n.js translator()).
///////////////////////////////////////////////////////////////////////////
const fs = require('fs');
const path = require('path');
const ejs = require('ejs');
const i18n = require('./i18n');
const { prefixFor } = require('./site-address');

const DIR = path.join(__dirname, '../interfaces/views/email');
const cache = {};
function template(name) {
  if (!cache[name]) cache[name] = fs.readFileSync(path.join(DIR, name + '.ejs'), 'utf-8');
  return cache[name];
}

/**
 * Render an email: kind is 'verifyEmail', 'resetPassword',
 * 'inactiveAccount', 'duplicateInstall', 'emailChanged', 'existingAccount',
 * 'resetHelp' or 'signupLink' (token); values are the template's values (brand, fqdn, username,
 * token or uuid; change for verifyEmail; for inactiveAccount, date and
 * subject; for duplicateInstall, subject; for emailChanged, subject, date,
 * masked and contact; for existingAccount, uuid or null; for resetHelp,
 * contact). Links go to the pages in the email's language.
 */
function render(kind, values, text) {
  const words = text || i18n.translator(i18n.FALLBACK);
  const locals = Object.assign({}, values, {
    t: words.t,
    tHtml: words.tHtml,
    lang: i18n.htmlLang(words.locale),
    // The site's pages in the email's language ("https://host/de")
    site: 'https://' + values.fqdn + prefixFor(words.locale),
  });
  return {
    text: ejs.render(template(kind + 'Text'), locals),
    html: ejs.render(template(kind + 'HTML'), locals),
  };
}

module.exports = { render };
