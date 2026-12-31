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
  to check. Shown once `RECORD_BRIDGES` is on; until then the panel shows
  when Node-RED was last seen, as before.
- **My Account** has an Activity section: commands and state updates in the
  last 30 days, the typical answer time and where the time goes, and the
  last commands in plain words ("Turn on", "Set brightness"). Shown once
  `RECORD_TRAFFIC` is on.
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
  gives a different redirect URL from the one the code was issued for
  (`OAUTH_REDIRECT_CHECK`).
- Messages that were vague or long are rewritten in all 15 languages, and
  the "Not responding" help article gives its checks as steps.
- With early answers on (`FAST_ANSWERS`), Alexa and Google Home get an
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
  `METRICS_HOST` accepts only a loopback address. See
  [Service metrics](metrics.md).
- **`MAIL_FROM`** sets the From address of the service's email.
- **Broker housekeeping**: a quieter broker log, the retired `presence/`
  topic entries removed, and Docker logs kept for less than 30 days. See
  [Housekeeping in 0.62](housekeeping-0.62.md).
- **Scripts**: `grant-admin.js`, `rotate-service-password.js` and
  `remove-presence-topic.js`.

### Settings

Each is described in [Feature switches](feature-flags.md).

| Setting | At the release | When to change it |
| --- | --- | --- |
| `ADD_IN_LATEST` | `0.5.0` | Raise it when a newer add-in is published on npm. |
| `FAST_ANSWERS` | `log` | `on` after a week in `log` with `contradicted` at or near 0, with `RECORD_BRIDGES=1` and the Lambda change that reads the web's error field. |
| `FAST_ANSWERS_SILENT` | `log` | `on` after the same week in `log`. |
| `RECORD_BRIDGES` | Unset (off) | `1` from 5 January 2027, not before. |
| `RECORD_TRAFFIC` | Unset (off) | `1` from 5 January 2027, not before. |
| `OAUTH_REDIRECT_CHECK` | Unset (refuse) | `log` only if a platform's linking is refused (see [Account linking](account-linking-0.60.md)). |
| `MAIL_FROM` | Unset | Optional. |
| `METRICS_PORT`, `METRICS_HOST` | Unset (`9464`, `127.0.0.1`) | Leave as they are. |

`RECORD_ADDIN_VERSIONS`, `EMAIL_DUPLICATE_INSTALLS` and `NOTICE_LIVE`
are unchanged by 0.62.

## Before the release

1. **The Privacy Policy effective date stays 5 January 2027.** `EFFECTIVE`
   in `src/services/privacy-notice.js` is `2027-01-05` and `REVISION` is
   `3`. The new revision changes the notice's cookie value, so the notice
   shows again to everyone who closed it, and to accounts created since the
   first notice. `RECORD_BRIDGES` and `RECORD_TRAFFIC` stay off until 5
   January 2027. The notice is shown until 30 days after that date, to 4
   February 2027: if the removal of the notice, its Dismiss route and its
   cookie code was planned for an earlier date, move it to 4 February 2027
   or later.
2. Create the admin account as [The admin role](admin-role.md), "Before the
   release", describes: a new account with a service address, verified, with
   no devices and no links. Do not use your everyday account.
3. Take a backup with `scripts/backup/backup.sh`. Check that the run ends
   with exit code 0 and that `SHA256SUMS` lists both encrypted files.
4. Note the tag of the image that runs now (0.61.1). You need it to roll
   back.
5. Build the image from the release commit, tagged `v0.62.0`:
   `podman build -t <image>:0.62.0 .`. Run `npm test` and
   `npm run test:broker` on that commit first.

## Release

1. In the web's `.env`, set `ADD_IN_LATEST=0.5.0`, `FAST_ANSWERS=log` and
   `FAST_ANSWERS_SILENT=log`. Leave `RECORD_BRIDGES` and `RECORD_TRAFFIC`
   unset.
2. Switch the web to the 0.62 image and restart it:
   `docker compose up -d red` in `<compose-dir>`.
3. Grant the admin role and sign in with the admin account, as steps 2 to 4
   of "Release steps" in [The admin role](admin-role.md) describe. The first
   sign-in ends the cutover: from then on the service account cannot sign in
   to the website.
4. Do the broker and host housekeeping in one quiet window, as
   [Housekeeping in 0.62](housekeeping-0.62.md) describes.

## Checks after the release

1. The web log shows the broker subscriptions `state/#`, `response/#` and
   `availability/+/+` as granted.
2. Signed in as the admin, open every Admin page once. Service analytics
   opens first. Run Refresh analytics from Scheduled tasks, wait a minute and
   reload: Checks, Accounts and devices in detail, shows "Admin accounts" as
   1.
3. Sign in with a test account. My Devices and My Account open, and the
   Privacy Policy notice shows. A command to one Alexa and one Google test
   device works.
4. In the web container, `wget -qO- http://127.0.0.1:9464/metrics | head`
   answers. From outside the container the port does not answer.
5. Link a test account to Alexa again. Linking works, and the web log shows
   no refused redirect URL.
6. After an hour, the web log has a `[Fast answers] Counts since start`
   line.

## From 5 January 2027 (Privacy Policy revision 3 in force)

1. On or after 5 January 2027, not before, set `RECORD_BRIDGES=1` and
   `RECORD_TRAFFIC=1` in the web's `.env` and restart:
   `docker compose up -d red`.
2. Check: My Devices lists the test account's bridges. After the next hour,
   My Account shows Activity for the test account, and Service analytics
   shows the stored bridge records.

## After a week of early answers in log mode

Read the counts as "Early answers" in [Feature switches](feature-flags.md)
describes. Set `FAST_ANSWERS_SILENT=on`, and `FAST_ANSWERS=on` once
`RECORD_BRIDGES=1` is set and the Lambda change is live. Restart after each
change.

## Rollback to 0.61.1

1. Give the admin account the old superuser flag, so 0.61 shows it the Admin
   pages ("Rollback to 0.61.x" in [The admin role](admin-role.md)):

   ```
   node scripts/grant-admin.js --email <address> --legacy-superuser
   node scripts/grant-admin.js --email <address> --legacy-superuser --apply
   ```

2. Switch the web back to the 0.61.1 image and restart it:
   `docker compose up -d red` in `<compose-dir>`. 0.61.1 ignores the new
   settings.
3. The `bridges` and `accountdays` collections stay. 0.61 does not read
   them. Bridge records expire within 90 days and account history within 30
   days. While rolled back, a copy or deletion request needs them by hand:
   see [Bridges](bridges.md) for `bridges`, and for `accountdays` use
   `db.accountdays.deleteMany({a: ObjectId("<account id>")})`.
4. If the broker or host settings need to go back too, follow the Rollback
   sections of [Housekeeping in 0.62](housekeeping-0.62.md).
5. Account linking needs no change: 0.61.1 does not check the redirect URL
   at the token endpoint, and no data changes.
