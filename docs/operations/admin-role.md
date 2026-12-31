# The admin role

The Admin pages are for accounts with the admin role. An admin account is
an account with `admin: true` that a person signs in to. It has no broker
password, no devices and no Alexa or Google links. Its sign-in opens
Admin, Service analytics. Alert emails go to admin accounts only. The
superuser flag stays on the service account (`MQTT_USER`) for the broker
only. Background: docs/decisions/0005-admin-role.md.

Use a separate account for each admin, with an address used for the
service. Do not use an everyday account that holds devices.

## Add or remove an admin

Run these in the web container. `add` and `remove` are dry runs that
change nothing until you add `--apply`. Output is counts only. Only one
change to the admin role runs at a time: a second run at the same moment
refuses, says how old the lock is, and changes nothing. Try it again when
the first has finished.

### If a run was interrupted

A run that is stopped part way can leave its lock behind, and then every
later run refuses. The lock is never taken over by itself, because a
stopped run may still resume. First make sure no other run is still going
(no `admin-role.js` or `grant-admin.js` process in the web container).
Then repeat your command with `--break-lock`. It removes a lock older
than 5 minutes and goes on. It refuses to break a younger lock.

### List

```
node scripts/admin-role.js list
```

This shows how many admin accounts there are, how many can sign in
(verified, not disabled, not being deleted), and how many have a broker
password or the superuser flag. The last should be 0.

### Add

1. Create an ordinary account for the person and verify its address. Do
   not add devices or link it to Alexa or Google.
2. Give it the role:

   ```
   node scripts/admin-role.js add --email <address>
   node scripts/admin-role.js add --email <address> --apply
   ```

   A refusal names the reason (not verified, holds devices, and so on) and
   changes nothing. The account keeps no broker password.
3. Sign in with it. It opens Admin, Service analytics.

### Remove

```
node scripts/admin-role.js remove --email <address>
node scripts/admin-role.js remove --email <address> --apply
```

The account becomes an ordinary account with no broker password. Its owner
can sign in. A password change or reset gives it a broker password again.

If it is the last admin account that can sign in, the script refuses, in
the dry run as well, and changes nothing. Add the role to another account
first. To take the role away and leave no admin account, add
`--allow-no-admin`:

```
node scripts/admin-role.js remove --email <address> --allow-no-admin
node scripts/admin-role.js remove --email <address> --allow-no-admin --apply
```

Nobody can then use the Admin pages until the role is added again.

### Closing an admin account

An admin account cannot be deleted while it has the admin role. My Account
shows no Delete your account box for it, and the server refuses to delete
it. To close it, remove the role first (above). It is then an ordinary
account and can be deleted from My Account, or from Admin, Accounts by
another admin.

### Break glass

If the admin account cannot sign in (lost password, lost mailbox), reset
its password from the sign-in page as usual, or with
`reset-admin-password.js` (below). If that is not possible, create and
verify another ordinary account and add the role to it. Then remove the
role from the old account. The service account never becomes a way back
in.

## Resetting an admin password

The emailed reset link works for an admin account. Without email, on the
server, in the web container:

```
node scripts/reset-admin-password.js --email <address>
node scripts/reset-admin-password.js --email <address> --apply
```

The second line asks for the new password twice, with echo off. Either
way, every admin address gets an email, the account's sessions end, other
admin sessions opened before the reset are signed out on their next
request, and the reset is in the admin audit log.

## The service account's password

Once the cutover has ended, the service account's password is used by the
web app's broker login only. Change it without showing it, on its own day
or in a broker maintenance window:

1. Back up .env (mode 0600).
2. In a one-off container with the web app's .env and network, the
   directory holding .env mounted:

   ```
   node scripts/rotate-service-password.js --env-path <path to .env>
   node scripts/rotate-service-password.js --env-path <path to .env> --apply
   ```

   The first is a test run. The second makes a new random password, sets
   it on the service account (website and broker together), writes .env
   through a temporary file renamed over it, then signs in to the broker
   with it and subscribes to `availability/platform`. If any of that fails
   it puts back the database credential and .env, and exits 1. The output
   says only that the password changed. It never shows the old or new
   password, a hash of either, or any part of them.
3. `docker compose up -d red`. The running web app keeps its broker
   connection until it restarts. The old password stops working at the
   broker when its auth cache entry expires, or at once after a broker
   restart.

Changing MQTT_PASSWORD in .env by hand does not work: start-up sets the
service account's password only when it creates the account.

## Logs

- `[Admin role] The service account no longer signs in to the website`:
  once, at the first admin sign-in (or the script).
- `[Admin role] Admin accounts given back an empty broker password and no
  superuser flag: <n>`: at start-up, when an admin account had either
  (after a rollback).
- `[Admin role] Cutover state not read, service account refused`: the
  database could not be read at a service-account sign-in; the sign-in is
  refused.
- `[Auth] Device API refused: an admin or service account`: an admin or
  service account tried the device APIs.

## History: the 0.62 cutover

This is how the role was first set up, at the 0.62 release. It is kept for
reference. `scripts/grant-admin.js` holds the one-off modes used here
(`--status`, `--finish-cutover`, `--prepare-rollback` and
`--legacy-superuser`). Its `--email` and `--email --rollback` still work
and do the same as `admin-role.js add` and `remove`.

What changes:

- An admin account is an account with `admin: true` that a person signs in
  to. It has no broker password, no devices and no Alexa or Google links. Its sign-in
  opens Admin, Service analytics.
- The service account cannot sign in to the website once the cutover has
  ended (below). It keeps its broker login.
- Admin and service accounts are refused on My Devices, the device APIs
  (bearer and Basic) and account linking, and are left out of usage
  counts, unused-account mail and deletion.
- Other superuser accounts, if any, are no longer admins.

### Before the release

1. Do not change the password or the email address of the account you will
   make the admin while 0.61 is live: 0.61 writes a broker password on
   every password change.
2. Create a new account for the admin, with an address used for the
   service. Do not use your everyday account, the one with your devices.
   Verify the address. Do not add devices or link it to Alexa or Google.
3. Take the usual backup of the database.

### Release steps, in order

1. Deploy 0.62. Start-up sets the service account's type and removes any
   superuser flag or broker password from admin accounts (none yet). Until
   an admin signs in (the cutover), the service account can still sign in
   to Admin as before, so nobody is locked out.
2. In the web container, check the state (counts only):

   ```
   node scripts/grant-admin.js --status
   ```

3. Grant the role, first as a dry run, then for real:

   ```
   node scripts/grant-admin.js --email <address>
   node scripts/grant-admin.js --email <address> --apply
   ```

   A refusal names the reason (not verified, holds devices, and so on) and
   changes nothing. The apply also ends the service account's website
   sessions.
4. Sign in with the new admin account. It opens Admin, Service analytics. Open
   every Admin page once. This first
   sign-in ends the cutover: the service account cannot sign in to the
   website from now on. (Or run `--finish-cutover --apply`.)
5. Check Admin, Service analytics, Checks, Accounts and devices in detail, after a Refresh analytics run: "Admin accounts" is 1, and
   "Admin or service accounts with devices, links, tokens or a broker
   password" and "Accounts whose type and superuser flag disagree" are 0. Check that a service-account sign-in now says the account is
   disabled, and that Node-RED and Alexa still work (the broker is
   unchanged).

### Rollback to 0.61.x

0.61 checks neither an admin session's password revision nor a reset
link's. Right before switching back, end those:

```
node scripts/grant-admin.js --prepare-rollback
node scripts/grant-admin.js --prepare-rollback --apply
```

0.61 treats superuser as admin and does not know the admin flag. Then:

```
node scripts/grant-admin.js --email <address> --legacy-superuser
node scripts/grant-admin.js --email <address> --legacy-superuser --apply
```

This sets superuser on the admin account and keeps its broker password
empty, so the broker still refuses it, and 0.61 shows it the Admin pages.
Then switch back to 0.61.x as usual. While 0.61 is live, do not change that
account's password or address (0.61 would write a broker password for a
superuser). On the next 0.62 start-up the flag is removed again.

The service account can sign in to the website again under 0.61 with the
password in .env (rotated or not).
