'use strict';
///////////////////////////////////////////////////////////////////////////
// The breached-password check every new password goes through
// (services/password-policy.js). One interface:
//
//   checkPassword(password) -> Promise<'breached' | 'ok' | 'unavailable'>
//
// The implementation is chosen here and nowhere else, so it can be
// replaced (a local copy of the list, another service) without touching
// the routes. Nothing about a password is stored or logged.
///////////////////////////////////////////////////////////////////////////
const pwnedPasswords = require('./pwned-passwords');

const checker = pwnedPasswords.create();

module.exports = {
  checkPassword: (password) => checker.checkPassword(password),
  name: checker.name,
};
