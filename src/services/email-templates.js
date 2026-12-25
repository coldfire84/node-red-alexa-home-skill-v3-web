'use strict';
///////////////////////////////////////////////////////////////////////////
// The account emails (verification, password reset) as text and HTML,
// from views/email, in the language of the translator given
// (services/i18n.js translator()).
///////////////////////////////////////////////////////////////////////////
const fs = require('fs');
const path = require('path');
const ejs = require('ejs');
const i18n = require('./i18n');

const DIR = path.join(__dirname, '../interfaces/views/email');
const cache = {};
function template(name) {
  if (!cache[name]) cache[name] = fs.readFileSync(path.join(DIR, name + '.ejs'), 'utf-8');
  return cache[name];
}

/**
 * Render an email: kind is 'verifyEmail' or 'resetPassword'; values are
 * the template's values (brand, fqdn, username, token or uuid).
 */
function render(kind, values, text) {
  const words = text || i18n.translator(i18n.FALLBACK);
  const locals = Object.assign({}, values, {
    t: words.t,
    tHtml: words.tHtml,
    lang: words.locale === i18n.PSEUDO ? i18n.FALLBACK : words.locale,
  });
  return {
    text: ejs.render(template(kind + 'Text'), locals),
    html: ejs.render(template(kind + 'HTML'), locals),
  };
}

module.exports = { render };
