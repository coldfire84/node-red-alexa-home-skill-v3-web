# The admin role (0.62)

From 0.62 the Admin pages are for accounts with the admin role, set by
`scripts/grant-admin.js`. The superuser flag stays on the service account
(`MQTT_USER`) for the broker only. Background: docs/decisions/0005-admin-role.md.

The admin account is a new account created for this at the release. It is
not the owner's everyday account and it holds no devices. Alert emails go
to admin accounts only.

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

## Before the release

1. Do not change the password or the email address of the account you will
   make the admin while 0.61 is live: 0.61 writes a broker password on
   every password change.
2. Create a new account for the admin, with an address used for the
   service. Do not use your everyday account, the one with your devices.
   Verify the address. Do not add devices or link it to Alexa or Google.
3. Take the usual backup of the database.

## Release steps, in order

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

## Break glass

If the admin account cannot sign in (lost password, lost mailbox): reset its
password from the sign-in page as usual (an admin account keeps no broker
password after a reset). If that is not possible, create and verify another
ordinary account and run step 3 for it. The cutover is never undone, so the
service account does not become a way back in.

Grant the role to the new account before you take it from the old one.
`--rollback` refuses to take the role from the last admin account that can
sign in (verified, not disabled, not being deleted), so the Admin pages are
not left without an admin by mistake. If you mean to leave no admin account,
add `--allow-no-admin` (see below).

## Taking the role away

```
node scripts/grant-admin.js --email <address> --rollback
node scripts/grant-admin.js --email <address> --rollback --apply
```

The account becomes an ordinary account with no broker password. Its owner
can sign in; a password change or reset gives it a broker password again.

If it is the last admin account that can sign in, the script refuses, in the
dry run as well, and changes nothing. Grant the role to another account
first. To take the role away and leave no admin account, add
`--allow-no-admin`:

```
node scripts/grant-admin.js --email <address> --rollback --allow-no-admin
node scripts/grant-admin.js --email <address> --rollback --allow-no-admin --apply
```

Nobody can then use the Admin pages until the role is granted again (step 3).

## Closing an admin account

My Account does not offer Delete account to an admin account, and the
server refuses to delete one. It says so on the page. To close an admin
account, take the role away first (above). It is then an ordinary account
and can be deleted from My Account, or from Admin, Accounts by another
admin.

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

## Rollback to 0.61.x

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
