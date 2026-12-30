'use strict';
// The accounts the matrix connects as. Test names and passwords only.
//   service   the service account (MQTT_USER), a superuser
//   admin     an account with the website's admin flag, which is the
//             broker's superuser flag: rows record what it can do
//   alice     an ordinary account
//   bob       a second account
//   ali       a username that is a prefix of alice
//   platform  an account named like the service's availability level
//   slash, plus, hash: usernames with "/", "+" and "#". Sign-up refuses
//             them (5 to 15 lower case letters and digits), and
//             scripts/add-notification-topic.js refuses to run while one
//             exists; the account model itself can hold them, so the
//             rows record what the broker does with them. They are
//             created after the notification migration has run
const SERVICE_USER = 'service-account';
const PRINCIPALS = [
  {
    id: 'service',
    username: SERVICE_USER,
    password: 'Service-Test-Password-1',
    service: true,
    superuser: true,
  },
  {
    id: 'admin',
    username: 'siteadmin',
    password: 'Admin-Test-Password-1',
    superuser: true,
  },
  { id: 'alice', username: 'alice', password: 'Alice-Test-Password-1' },
  { id: 'bob', username: 'bob', password: 'Bob-Test-Password-1' },
  { id: 'ali', username: 'ali', password: 'Ali-Test-Password-1' },
  {
    id: 'platform',
    username: 'platform',
    password: 'Platform-Test-Password-1',
  },
  {
    id: 'slash',
    username: 'alice/x',
    password: 'Slash-Test-Password-1',
    awkward: true,
  },
  {
    id: 'plus',
    username: 'mal+ory',
    password: 'Plus-Test-Password-1',
    awkward: true,
  },
  {
    id: 'hash',
    username: 'h#sh',
    password: 'Hash-Test-Password-1',
    awkward: true,
  },
  // Identities for connect rows only, never created
  {
    id: 'alice-upper',
    username: 'Alice',
    password: 'Alice-Test-Password-1',
    none: true,
  },
  {
    id: 'alice-wrong',
    username: 'alice',
    password: 'Not-Alice-Password-1',
    none: true,
  },
];
const byId = Object.fromEntries(PRINCIPALS.map((p) => [p.id, p]));
module.exports = { PRINCIPALS, SERVICE_USER, byId };
