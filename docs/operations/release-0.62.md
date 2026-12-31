# Release 0.62

What 0.62 changes for users and for the operator, the settings it adds, and
the steps to deploy it and to roll it back. Placeholders: `<compose-dir>` is
the folder with the Compose file, `<image>` the name the web image is built
under. The web container is `red`, as on the other operations pages.

## What changes

### For users

- **My Devices** lists each Node-RED bridge (each Node-RED install with
  add-in 0.5 or later): online, offline or status unknown, since when, its
  add-in version and how many devices it has. An offline bridge shows what
  to check, and a note when its add-in version is no longer supported or
  has a known problem. Shown from 5 January 2027; until then the panel
  shows when Node-RED was last seen, as before.
- **My Account** has an Activity section: commands and state updates in the
  last 30 days, the typical answer time and where the time goes, and the
  last commands in plain words ("Turn on", "Set brightness"). Shown from
  5 January 2027.
- **Privacy Policy** revision 3 describes the bridge records and account
  history, and takes effect on 5 January 2027, the same date as revision
  2. The notice at the top of each page shows again to every signed-in
  user, also those who closed it, and now says that from that date the
  service keeps a record of their Node-RED bridges and 30 days of their
  account's activity, and shows them both.
- **Deleting an account** now tells Alexa (a DeleteReport for each device)
  and Google Home (the account is removed from Home Graph), so the devices
  leave the person's Alexa and Google Home apps. What the web app has
  queued for the account is dropped first, and a send already under way
  is waited for, so the DeleteReport comes last; if it is still going when
  a try must start, neither call is made in the wait. A Google Home delete
  not done in the wait is tried again hourly once the account is gone. A
  deletion run by the script in its own process does not drop the web
  app's queue.
- Devices deleted here that Alexa still lists are sent to Alexa again as
  deleted.
- Account linking is refused when the redirect URL does not exactly match
  one listed for the Alexa or Google client, and when the code exchange
  gives a different redirect URL from the one the code was issued for.
- Messages that were vague or long are rewritten in all 15 languages, and
  the "Not responding" help article gives its checks as steps. Bridge
  stays an English word in every language.
- With early answers on (the flag `fast-answers`), Alexa and Google Home get an
  answer at once when Node-RED or the device cannot answer, instead of
  waiting for the timeout.

### For the operator

- **Admin role.** The Admin pages are for a separate admin account, set
  with `scripts/grant-admin.js`. The service account (`MQTT_USER`) keeps
  its broker login and stops signing in to the website. See
  [The admin role](admin-role.md).
- **Admin pages.** The menu is grouped. Admin opens on Service analytics,
  which replaces Statistics (`/admin/stats` redirects to it): service
  health, each platform, the runtime, traffic and the bridges. Accounts and
  Devices have views, search, sorting and, on Accounts, an open row per
  account with its last 30 days and its bridges. The search form sends the
  term in the form body, so an email address searched there stays out of
  URLs and proxy logs; a search typed in the address bar stays in the URL.
  Every change from a signed-in session, on any page, needs the session's
  CSRF token as well as the same-site origin check (the exemptions are
  listed in `src/services/csrf.js`); after the release, reload any page
  left open from before. OAuth services shows the
  linked accounts per client. The scheduled tasks are renamed (Refresh
  analytics, Find unused accounts, Delete unused accounts) and the Unused
  accounts page is now the Delete unused accounts task page.
- **Metrics endpoint** on `127.0.0.1:9464`, inside the container only.
  See [Service metrics](metrics.md).
- **Settings and feature flags.** Every environment variable is checked at
  start: a problem stops the start and names the variable, never its
  value. Features that wait for the Privacy Policy are feature flags in
  `src/config/flags.json` and turn on by themselves at 00:00 UTC on 5
  January 2027. Admin, Settings shows the settings, the flags and any
  variable no longer read. `scripts/check-config.js` runs the same checks
  before a release. See [Settings](settings.md).
- **Admin password reset.** `scripts/reset-admin-password.js` resets an
  admin's password on the server, for when the emailed link cannot be
  used. Either way, every admin address gets an email, the admin's other
  sessions end, and the reset is in the admin audit log.
- **Cookie secret.** No change is needed for 0.62. In production a
  `COOKIE_SECRET` under 24 characters stops the start, and 24 to 31 logs a
  warning recommending rotation. Rotation is optional and signs nobody
  out: see "Rotating the cookie secret" in [Settings](settings.md).
- **`MAIL_FROM`** sets the From address of the service's email.
- **Broker housekeeping**: a quieter broker log, the retired `presence/`
  topic entries removed, and Docker logs kept for less than 30 days. See
  [Housekeeping in 0.62](housekeeping-0.62.md).
- **Scripts**: `grant-admin.js`, `rotate-service-password.js`,
  `remove-presence-topic.js`, `check-config.js` and
  `reset-admin-password.js`.

### Settings

Each is described in [Settings](settings.md). 0.62 needs no change to
`.env`: no new variable is required, and the cookie secret stays as it
is.

| Setting | At the release | Later |
| --- | --- | --- |
| Flag `notice-recording` | Off | On by itself at 00:00 UTC on 5 January 2027: bridge records, account history, add-in version group. |
| Flag `unused-account-emails` | Off | On by itself on 5 January 2027. The task still has to be switched on in Admin. |
| Flag `duplicate-bridge-emails` | Off | On by itself on 5 January 2027. |
| Flag `fast-answers` | `log` | `silent` after a week of counts, then `on` (see "Early answers" in [Settings](settings.md)). |
| `MAIL_FROM` | Unset | Optional. |
| `COOKIE_SECRET_PREVIOUS` | Unset | Only during a rotation of the cookie secret. |
| `FLAG_OVERRIDES` | Unset | Only to turn a flag off in an emergency, or to move `fast-answers` on. |

These are no longer read. Remove them from `.env` after the release (keep
a copy for a rollback): `RECORD_ADDIN_VERSIONS`, `RECORD_BRIDGES`,
`RECORD_TRAFFIC`, `EMAIL_DUPLICATE_INSTALLS`, `NODE_RED_NOTIFICATIONS`,
`FAST_ANSWERS`, `FAST_ANSWERS_SILENT`, `OAUTH_REDIRECT_CHECK`,
`ADD_IN_LATEST`, `METRICS_HOST`, `PREVIEW_VERSION`,
`INACTIVE_TRACKING_START`, `MAIL_ACCOUNT_RESERVE` and the `VCAP_` names.
While one is set, the app logs a warning naming it.

## Before the release

1. **The Privacy Policy effective date stays 5 January 2027.** `EFFECTIVE`
   in `src/services/privacy-notice.js` is `2027-01-05` and `REVISION` is
   `3`. The new revision changes the notice's cookie value, so the notice
   shows again to everyone who closed it, and to accounts created since the
   first notice. The three release flags stay off until that date, and the
   app refuses to start if one would be on earlier. The notice is shown
   until 30 days after that date, to 4 February 2027.
2. **Redirect URLs.** Count the refused or mismatched linking redirects in
   the production log, read-only, as "Before the release" in
   [Account linking](account-linking-0.60.md) describes. Both counts must
   be 0, because 0.62 always refuses a different redirect URL. If one is
   not 0, find the client and redirect URL and fix the client's list on
   Admin, OAuth services first.
3. Create the admin account as [The admin role](admin-role.md), "Before the
   release", describes: a new account with a service address, verified, with
   no devices and no links. Do not use your everyday account.
4. Take a backup with `scripts/backup/backup.sh`. Check that the run ends
   with exit code 0 and that `SHA256SUMS` lists both encrypted files.
5. Note the tag of the image that runs now (0.61.1). You need it to roll
   back.
6. Run `npm test` and `npm run test:broker` on the release commit, then
   build the image from it, tagged `v0.62.0`:
   `podman build -t <image>:0.62.0 .`.
7. Check that no secret is in the image: this lists nothing.

   ```
   podman run --rm --entrypoint sh <image>:0.62.0 -c 'ls -a /usr/src/app | grep -E "^\.env|ghomejwt"'
   ```

8. Check the server's `.env` against the new image, without starting it:

   ```
   docker compose run --rm --no-deps red node scripts/check-config.js
   ```

   with `red` pointing at the new image, or without changing the Compose
   file:

   ```
   docker run --rm -v "$PWD/.env:/usr/src/app/.env:ro" <image>:0.62.0 node scripts/check-config.js
   ```

   Exit 0 or 3 is fine:
   3 lists the variables no longer read and what 0.62 does instead; check
   each line matches the table above. Exit 1 lists what would stop the
   start; fix it before going on. A warning about the cookie secret's
   length needs no action for the release.
9. Rehearse on the local test stack: start the 0.62 image with a copy of the
   production settings (with test credentials) and a restored backup, run
   step 8 there, sign in as the admin and open every Admin page.

## Release

1. Switch the web to the 0.62 image and restart it:
   `docker compose up -d red` in `<compose-dir>`. No `.env` change is
   needed.
2. Grant the admin role and sign in with the admin account, as steps 2 to 4
   of "Release steps" in [The admin role](admin-role.md) describe. The first
   sign-in ends the cutover: from then on the service account cannot sign in
   to the website.
3. Do the broker and host housekeeping in one quiet window, as
   [Housekeeping in 0.62](housekeeping-0.62.md) describes.

## Checks after the release

1. The web log shows the broker subscriptions `state/#`, `response/#` and
   `availability/+/+` as granted, and one warning per variable no longer
   read, and no other start-up warning.
2. Signed in as the admin, open every Admin page once. Service analytics
   opens first. Admin, Settings shows the three release flags off with
   "on from 5 Jan 2027", `fast-answers` at `log`, and no override. Run
   Refresh analytics from Scheduled tasks, wait a minute and reload:
   Checks, Accounts and devices in detail, shows "Admin accounts" as 1.
3. Sign in with a test account. My Devices and My Account open, and the
   Privacy Policy notice shows. A command to one Alexa and one Google test
   device works.
4. In the web container, `wget -qO- http://127.0.0.1:9464/metrics | head`
   answers. From outside the container the port does not answer.
5. Link a test account to Alexa again. Linking works, and the web log shows
   no refused redirect URL.
6. After an hour, the web log has a `[Fast answers] Counts since start`
   line.
7. Remove the variables no longer read from `.env` and restart; the
   warnings are gone.

## On 5 January 2027

Nothing to change. After 00:00 UTC, check: Admin, Settings shows the three
release flags on; My Devices lists the test account's bridges; after the
next hour My Account shows Activity for the test account, and Service
analytics shows the stored bridge records. Switch the Delete unused
accounts task on in Admin when ready ([Unused accounts](inactive-accounts.md)).

To stop one of them, set `FLAG_OVERRIDES=<flag>=off` and restart.

## After a week of early answers in log mode

Read the counts as "Early answers" in [Settings](settings.md) describes.
Set `FLAG_OVERRIDES=fast-answers=silent`, and `on` once the bridge
records are on and the Lambda change is live. Restart after each change.

## Resetting an admin password

The emailed link works for an admin account as for any other. Without
email, run in the web container:

```
node scripts/reset-admin-password.js --email <address>
node scripts/reset-admin-password.js --email <address> --apply
```

The first line only checks the account. The second asks for the new
password twice, with echo off. Both ways, every admin address gets an
email, the account's sessions end and the reset is in the admin audit
log. If an email could not be sent, the web app tries again every 10
minutes, up to 3 times, then shows a notification in Admin.

## Rollback to 0.61.1

1. Right before the switch, end admin sessions and reset links that 0.61.1
   would not check:

   ```
   node scripts/grant-admin.js --prepare-rollback
   node scripts/grant-admin.js --prepare-rollback --apply
   ```

   People in the middle of a password reset ask for a new link; admins
   sign in again.
2. Give the admin account the old superuser flag, so 0.61 shows it the Admin
   pages ("Rollback to 0.61.x" in [The admin role](admin-role.md)):

   ```
   node scripts/grant-admin.js --email <address> --legacy-superuser
   node scripts/grant-admin.js --email <address> --legacy-superuser --apply
   ```

3. Put back the variables 0.61.1 reads, from the copy of `.env`. Before 5
   January 2027 leave `RECORD_BRIDGES`, `RECORD_TRAFFIC`,
   `RECORD_ADDIN_VERSIONS` and `EMAIL_DUPLICATE_INSTALLS` unset; from
   that date set them to `1` to keep what 0.62 did. Set `FAST_ANSWERS=log`
   and `FAST_ANSWERS_SILENT=log` (or the modes in use), and
   `ADD_IN_LATEST=0.5.0`.
4. Switch the web back to the 0.61.1 image and restart it:
   `docker compose up -d red` in `<compose-dir>`. 0.61.1 ignores the
   new settings. The cookie secret is unchanged, so nobody is signed out.
   If the cookie secret was rotated, 0.61.1 does not read
   `COOKIE_SECRET_PREVIOUS`: sessions from before the rotation end.
5. The `bridges` and `accountdays` collections stay. 0.61 does not read
   them. Bridge records expire within 90 days and account history within 30
   days. While rolled back, a copy or deletion request needs them by hand:
   see [Bridges](bridges.md) for `bridges`, and for `accountdays` use
   `db.accountdays.deleteMany({a: ObjectId("<account id>")})`.
6. If the broker or host settings need to go back too, follow the Rollback
   sections of [Housekeeping in 0.62](housekeeping-0.62.md).
7. Account linking needs no change: 0.61.1 does not check the redirect URL
   at the token endpoint, and no data changes.
