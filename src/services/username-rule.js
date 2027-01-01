'use strict';
// The rule for new usernames: 5 to 15 lower-case letters, numbers and
// hyphens, no two hyphens in a row, starting and ending with a letter or
// number. A username is a topic level (services/mqtt-topics.js).
const USERNAME_PATTERN = /^(?=.{5,15}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Which part of the rule username breaks, as the message key for it, or
 * null when it keeps to the rule.
 */
function problemOf(username) {
  if (USERNAME_PATTERN.test(username)) return null;
  if (username.length === 0) return 'api.usernameMissing';
  if (username.length < 5 || username.length > 15) return 'api.usernameLength';
  if (/[^a-z0-9-]/.test(username)) return 'api.usernameCharacters';
  return 'api.usernameHyphens';
}

module.exports = { USERNAME_PATTERN, problemOf };
