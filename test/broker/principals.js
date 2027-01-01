'use strict';
// The accounts the matrix connects as. Test names and passwords only.
// Ordinary names follow the sign-up rule (5 to 15 lower-case letters,
// digits and hyphens, no hyphen at either end or two in a row).
//   service   the service account (MQTT_USER), a superuser
//   admin     an account with the broker's superuser flag other than the
//             service account (a legacy superuser; from 0.62 the website's
//             admin role is a separate flag, services/admin-role.js): rows
//             record what it can do
//   alice     an ordinary account
//   bobby     a second account, the other account in every row
//   alice2    a username that alice is a prefix of
//   alicex    alice-x: a username with a hyphen, alice's name with a
//             hyphenated suffix
//   platform  an account named like the service's availability level
//   coldcheck1  an account first used by the cache check, so nothing is
//             cached for it
//   phrase    an account whose password has spaces and characters
//             outside ASCII, as the new-password rule allows
//   carolyn   an account with its own ACL list (accounts.acls), which
//             go-auth reads as written: %u and %c are not replaced there
//   slash, plus, hash: usernames with "/", "+" and "#". Sign-up refuses
//             them (test/guards/05-username-topic-level.test.js); the
//             account model can hold them. They are created after the
//             migrations, and run.js checks the notification migration
//             then refuses to run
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
  { id: 'bobby', username: 'bobby', password: 'Bobby-Test-Password-1' },
  { id: 'alice2', username: 'alice2', password: 'Alice2-Test-Password-1' },
  { id: 'alicex', username: 'alice-x', password: 'Alicex-Test-Password-1' },
  {
    id: 'platform',
    username: 'platform',
    password: 'Platform-Test-Password-1',
  },
  {
    id: 'carolyn',
    username: 'carolyn',
    password: 'Carolyn-Test-Password-1',
    acls: [
      { topic: 'extra/%u/x', acc: 3 },
      { topic: 'extra/%c/y', acc: 3 },
    ],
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
  {
    id: 'phrase',
    username: 'passphrase',
    password: 'correct horse stäple ünïcode 密码 🐎 ok',
  },
  // Seeded, but never used before the cache check (run.js)
  { id: 'cold', username: 'coldcheck1', password: 'Cold-Test-Password-1' },
  // Identities for connect rows only, never created
  {
    id: 'phrase-ascii',
    username: 'passphrase',
    password: 'correct horse staple unicode ?? ? ok',
    none: true,
  },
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
// An ordinary account that admin-role.js (run.js) makes an admin with
// scripts/grant-admin.js: not in the matrix
const GRANT_CANDIDATE = {
  id: 'granted',
  username: 'ownernew',
  password: 'Owner-Test-Password-1',
};
// The accounts the self-check runs: those with ordinary access
const ORDINARY = ['alice', 'bobby', 'alice2', 'alicex', 'platform', 'carolyn'];
module.exports = { PRINCIPALS, SERVICE_USER, ORDINARY, byId, GRANT_CANDIDATE };
