# 5. A separate admin role

- Status: accepted
- Date: 2026-12-30

## Context

Until 0.62 the website treated the superuser flag as "admin". The only
superuser is the service account (`MQTT_USER`): the web app's own broker
login. Signing in to the Admin pages therefore meant typing the broker
superuser password into the website, and the same account could add
devices, link Alexa and Google, and hold a working broker login with
unrestricted access. Alerts went to superuser accounts with an address,
which the service account does not have.

## Options

- A. Guards only. Keep the one account, and refuse devices, the device APIs
  and linking for superusers. Small, but the website password stays the
  broker superuser password.
- B. A separate admin flag on a person's own account, which the broker
  never reads. Admin accounts have no broker password. The service account
  keeps the superuser flag for the broker and stops signing in to the
  website once an admin account exists and has signed in.
- C. Admin as a third account type next to user and service. Every check
  for "a person's account" would then list two types, and granting or
  removing the role would change what the account is.

## Decision

B, with an account type for the service account:

- `accounts.admin` (Boolean) is set and removed only by
  `scripts/grant-admin.js`. `isAdmin(user)` is `admin === true` on an
  account that is neither a superuser nor the service account
  (`src/services/admin-role.js`). One helper replaces every superuser check
  in the routes, the header, the rate limiter and the error page.
- `accounts.type` is `'user'` or `'service'`. Start-up sets `'service'` on
  the `MQTT_USER` account every time. The website recognises the service
  account by its type (or its username), the broker by its superuser flag.
- Admin and service accounts have no devices, links or Node-RED: the
  device pages and APIs, account linking (start, finish, code exchange and
  refresh) and the bearer and Basic logins of the device APIs refuse them.
- Admin accounts have an empty broker password. Password resets, password
  changes, verification and enabling an account write none for them, and
  start-up removes a superuser flag or broker password from any admin
  account (after a rollback to a release that writes them).
- Cutover: while no admin account has signed in since the grant, the
  service account still counts as an admin, so nobody is locked out
  between the deploy and the grant. The first sign-in of an admin account
  (or `grant-admin.js --finish-cutover`) ends this, stored in the
  `settings` collection and never undone. From then on the service account
  cannot sign in to the website and its sessions end on their next
  request. Break glass is `grant-admin.js` on another verified account.
- Counting rules that leave out superusers (usage totals, unused accounts,
  statistics) leave out admin and service accounts too. Deletion and data
  requests refuse them. Alerts go to admin accounts.
- Superuser accounts other than the service account are no longer admins.
  The website treats them as ordinary accounts.

## Consequences

- The owner creates an ordinary account with a new address, verifies it
  and runs the grant script (docs/operations/admin-role.md).
- The broker is unchanged: it reads username, password and superuser.
- A rollback to 0.61.x needs `grant-admin.js --legacy-superuser --apply`
  first, because 0.61 treats superuser as admin.
- Service analytics shows the admin and service accounts holding devices,
  links, tokens or a broker password, and accounts whose type and superuser
  flag disagree. Both should be 0.
