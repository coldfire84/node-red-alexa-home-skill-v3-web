# Settings

The web app reads its settings from environment variables, set in its
`.env` file, and its feature flags from `src/config/flags.json`, which is
part of the release. `src/config/settings.js` is the only code that reads
the environment. It checks every setting when the app starts. A problem
stops the start and names the variable, never its value. Admin, Settings
shows the settings in use (secrets only as set or not set), the flags and
their state, and any variable the app no longer reads.

Before a release, run the same checks against the server's `.env` without
starting the app:

```
docker compose run --rm --no-deps red node scripts/check-config.js
```

It exits 0 when the app would start, 1 when it would not, and 3 when a
variable the app no longer reads was set to something the new release does
differently. The report says which, and what the release does instead. It
never prints a secret.

## Environment variables

Required: Always, In production (`NODE_ENV=production`), Outside preview
(`PREVIEW_MODE` not set), or No. A secret is used exactly as written,
spaces included.

| Variable | Default | Required | Secret | What it does |
| --- | --- | --- | --- | --- |
| `MONGO_USER` | None | Always | No | MongoDB user name. |
| `MONGO_PASSWORD` | None | Always | Yes | MongoDB password. |
| `MONGO_HOST` | `mongodb` | No | No | MongoDB host. |
| `MONGO_PORT` | `27017` | No | No | MongoDB port. |
| `MQTT_USER` | None | Outside preview | No | The service account: the web app's own broker login. |
| `MQTT_PASSWORD` | None | Outside preview | Yes | The service account's broker password. Change it with scripts/rotate-service-password.js. |
| `MQTT_PORT` | `1883` | No | No | Broker port, used when MQTT_URL is not set. |
| `MQTT_URL` | None | No | No | Broker address. Unset: mqtt://mosquitto with MQTT_PORT. |
| `REDIS_SERVER` | `redis` | No | No | Redis host for sessions and rate limits. |
| `COOKIE_SECRET` | None | In production | Yes | Signs the session cookie and keys the CSRF token. |
| `COOKIE_SECRET_PREVIOUS` | None | No | Yes | The cookie secret before the last rotation. Cookies signed with it are still accepted, so a rotation signs nobody out. Remove it a day after the rotation. |
| `BRAND` | None | Always | No | The service's name in pages and email. |
| `WEB_HOSTNAME` | None | In production | No | The public host name of the site. |
| `WEB_APP_PORT` | `3000` | No | No | The port the web app listens on. |
| `WEB_APP_HOST` | `0.0.0.0` | No | No | The address the web app listens on. |
| `NODE_ENV` | `development` | No | No | production in the image. |
| `TRUST_PROXY` | None | No | No | Proxies in front of the app: a number of hops, or addresses. Unset: 1 in production. |
| `PREVIEW_MODE` | `false` | No | No | Run as a preview copy next to the live app: pages only, on the same database. |
| `ALEXA_DEBUG` | None | No | No | true writes debug lines to the log. |
| `METRICS_PORT` | `9464` | No | No | Port of the internal metrics endpoint on 127.0.0.1. 0 turns it off. |
| `ALEXA_CLIENTID` | None | No | No | Login with Amazon client ID, for Alexa events. Set with ALEXA_CLIENTSECRET or not at all. |
| `ALEXA_CLIENTSECRET` | None | No | Yes | Login with Amazon client secret. |
| `MAIL_SERVER` | None | No | No | SMTP server. Without it and MAIL_USER no email is sent. |
| `MAIL_USER` | None | No | No | SMTP login, and the From address when MAIL_FROM is not set. |
| `MAIL_PASSWORD` | None | No | Yes | SMTP password. |
| `MAIL_FROM` | None | No | No | From address of email. Unset: MAIL_USER. |
| `MAIL_PORT` | `465` | No | No | SMTP port. Unset: 465. |
| `MAIL_SECURE` | `true` | No | No | true: TLS from the start of the SMTP connection (port 465). false: plain SMTP that must upgrade with STARTTLS, or nothing is sent. |
| `MAIL_PLAINTEXT_LOCAL` | `false` | No | No | Local tests only (Mailpit): SMTP without TLS, for a loopback or local test mail server only; set for any other MAIL_SERVER, mail does not start. |
| `MAIL_PER_SECOND` | None | No | No | Emails a second, at most. Unset: 1. |
| `MAIL_SIGNUP_PER_HOUR` | None | No | No | Sign-up link emails in any hour, site-wide, at most. Unset: 20. |
| `MAIL_HOURLY_LIMIT` | None | No | No | Emails in any hour, at most. Unset: 45. |
| `MAIL_OPERATIONAL_PER_HOUR` | None | No | No | Emails an hour the scheduled tasks may use, below MAIL_HOURLY_LIMIT. Unset: 30. |
| `MAIL_LIMIT_SECRET` | None | No | Yes | Keys the per-address email limits. Unset: COOKIE_SECRET. |
| `SUPPORT_EMAIL` | `support@cb-net.co.uk` | No | No | The help address in the email to the old address after an address change. |
| `INACTIVE_SEND_WINDOW` | None | No | No | UTC hours the unused-account task sends in. Unset: 03:00-07:00. |
| `INACTIVE_SEND_PER_HOUR` | None | No | No | Unused-account emails an hour. Unset: 30. |
| `INACTIVE_MAX_DELETIONS` | None | No | No | Unused-account deletions a run. Unset: 50. |
| `BROKER_ACL_CACHE_SECONDS` | `30` | No | No | The broker's auth cache, for scripts/narrow-broker-acls.js. |
| `FLAG_OVERRIDES` | None | No | No | Emergency override of feature flags: name=variant, comma-separated. Logged and shown in Admin. |
| `FEATURE_TEST_ACCOUNTS` | None | No | No | User names, comma-separated, of the early-access accounts, which get every account feature at its fullest setting, before a privacy notice date too. Only with each owner's written agreement. Set on the server only. |

## Feature flags

Each flag is in `src/config/flags.json` with its owner, what it does,
when it was added and when it should be removed. A flag of kind release
turns on a finished feature at a set time. A flag of kind ops changes how
the service runs and can be changed at any time by a release or by
`FLAG_OVERRIDES`.

| Flag | Kind | State | What it does | Replaces |
| --- | --- | --- | --- | --- |
| `notice-recording` | release | Off until 5 January 2027 00:00 UTC, then on | Records each Node-RED bridge's status, account history and the add-in version group, which Privacy Policy revision 3 describes. | `RECORD_BRIDGES`, `RECORD_TRAFFIC`, `RECORD_ADDIN_VERSIONS` |
| `unused-account-emails` | release | Off until 5 January 2027 00:00 UTC, then on | Lets the Delete unused accounts task send warning emails and start new deletions. While off, a run only finishes deletions already started. The task must also be switched on in Admin. | `NOTICE_LIVE` in code |
| `duplicate-bridge-emails` | release | Off until 5 January 2027 00:00 UTC, then on | Emails the owner when 2 copies of one Node-RED bridge keep replacing each other. While off, these cases are only counted. | `EMAIL_DUPLICATE_INSTALLS` |
| `email-first-sign-up` | release | On | Sign-up asks for the email address first and creates the account from the emailed link. Off puts back the sign-up form of earlier releases; links already sent still work. | The sign-up form with username, password and country |
| `fast-answers` | ops | `log` | Early answers for commands that cannot succeed: `off`, `log` (count what would be answered), `silent` (answer for accounts whose Node-RED has stopped answering, count the rest) or `on` (answer both). | `FAST_ANSWERS`, `FAST_ANSWERS_SILENT` |
| `google-sensors` | ops | `off` | Temperature and motion sensors in Google Home: `off` or `all`. See Google sensors below. | None |

The three release flags tied to the Privacy Policy turn on by themselves
at its effective date. No restart or change is needed on the day. The app refuses
to start if a release flag would be on before that date, and always treats
them as off in a preview copy.

### Turning a flag off in an emergency

`FLAG_OVERRIDES` in `.env` sets flags by name, for example:

```
FLAG_OVERRIDES=duplicate-bridge-emails=off,fast-answers=off
```

A release flag can only be set to `off`. An ops flag can be set to any
of its variants. A name or variant that does not exist stops the start.
Restart the web app after a change (`docker compose up -d --force-recreate
red`). Each override is logged at start and shown in Admin, Settings.
Remove it again once a release has fixed the cause.

### Early-access accounts

The accounts named in `FEATURE_TEST_ACCOUNTS` are early-access accounts.
An account is named only when its owner has agreed in writing to early
access to features, including data a feature records before the Privacy
Policy that describes it takes effect. The operator keeps that written
record outside this repository; never name an account without it.

An early-access account gets every account feature at its fullest setting
at once, before a privacy notice date too. Every other account gets what
the flag says, and waits for the date.

| Flag | An early-access account gets |
| --- | --- |
| `notice-recording` | on: its bridge records, account history, add-in version group and last commands are written |
| `unused-account-emails` | nothing early: before the date a run only logs how many early-access accounts would be warned, reminded or deleted |
| `duplicate-bridge-emails` | on: it is emailed when 2 copies of its bridge replace each other |
| `fast-answers` | `on` |
| `google-sensors` | `all`: its temperature and motion sensors in Google, in SYNC and QUERY |

`email-first-sign-up` is not an account feature: sign-up comes before
there is an account, so it follows the flag for everyone.

What wins, first to last: preview mode (the notice flags are off in a
preview copy); a flag switched off (`DISABLED` in the file, or
`FLAG_OVERRIDES`), for early-access accounts too; early access; the
privacy notice date; the flag's own value. So a switch-off always stops a
feature for everyone.

1. Set `FEATURE_TEST_ACCOUNTS` in the server's `.env` to the user names,
   comma-separated, and restart. Letter case and spaces around the names
   do not matter. Never put the names in the repository. At start the app
   matches each name to an account and logs how many are named and how
   many were found; a name with no account gets nothing. Admin, Settings
   shows the count beside each flag, never the names. List only existing
   accounts whose owners have agreed. A name with no account is logged as
   a warning (a count): remove it, because an account signed up later
   with that name would join at the next restart.
2. Check the features on those accounts.
3. To end early access for an account, remove its name and restart:
   recording for it stops at once (counts held in memory are checked
   again before they are written). What was recorded early expires on its
   own (account history after 30 days, last commands after 24 hours,
   bridge records as described in bridges.md). If the owner asks for it
   to go sooner, erase the account from Admin, Data requests
   (data-requests.md).

The email limits (the task's sending window and hourly pace, the
two-copies daily limit) apply to early-access accounts as to everyone.
An account the app cannot name (only an id at hand) is never an
early-access account, and a decision that carries an account id must
carry the id the name was matched to. Records written earlier for other
accounts stay until they expire, and are still read, exported and erased.
Admin, Service analytics shows the early-access accounts' figures among
the top accounts before the date (Admin only); no page another user sees
shows them.

### Early answers

An early answer does not stop the command. It is still sent to Node-RED,
so a device that was wrongly reported as offline still acts on it. The
one exception is `on` while the web app is not connected to the broker,
when there is nowhere to send it.

1. 0.62 starts in `log`. Leave it for a week.
2. Read the hourly log line `[Fast answers] Counts since start`. Per rule,
   `would_answer` is how many commands would have been answered at once,
   `contradicted` how many of those Node-RED answered after all, and
   `noAnswer` how many got no answer. `contradicted` should be 0 or
   close to it.
3. Set `FLAG_OVERRIDES=fast-answers=silent` and restart. `on` also needs
   the Lambda change that reads the web's error field, and the bridge
   records (on from 5 January 2027). Without them the rules for offline
   bridges and devices stay off.
4. Once a setting has run for a week with `contradicted` at or near 0,
   change the default in
   `src/config/flags.json` in a release and remove the override.

To roll back, set `FLAG_OVERRIDES=fast-answers=off` and restart. Nothing
is stored.

### Google sensors

1. After the deploy the flag is `off`: Google gets no temperature or
   motion sensors, except for early-access accounts.
2. Set `FEATURE_TEST_ACCOUNTS` to your own user name and restart (see
   Early-access accounts). The flag stays `off` for everyone else. Save one
   temperature sensor with humidity and one motion sensor, or ask Google
   to sync. Check the Google Home app and a voice answer for each, the
   state before the first reading, and a scale change.
3. When that passes, set `FLAG_OVERRIDES=google-sensors=all`, restart,
   and run Admin, Sync devices, for every Google-linked account. Then
   change the default in `src/config/flags.json` in a release and remove
   the override and your name from `FEATURE_TEST_ACCOUNTS`.

To roll back, set `FLAG_OVERRIDES=google-sensors=off` and restart. Google
removes the sensors at each account's next sync.

### Adding or removing a flag

Add a flag to `src/config/flags.json` with its kind, owner, description,
created date and a remove-by date, and read it only through
`src/config/features.js`; a test checks that no other file names a flag.
Admin, Settings marks a flag past its remove-by date. Remove it by deleting
the flag and the code path it guarded in the same change.

## Add-in versions

`src/config/add-in-releases.json` lists the latest add-in release, the
oldest one still supported, the release lines My Devices groups bridges by,
and known problems by version range. My Devices shows an update line on a
bridge running an older version, and a note when a version is no longer
supported or has a known problem. Change the file in a release when a new
add-in is published on npm. See [Add-in versions and availability](add-in-versions.md).

## Retired variables

These are no longer read. The app logs a warning naming each one that is
still set, and check-config reports whether the new release behaves the
same. Remove them from `.env` after the release.

| Variable | Now |
| --- | --- |
| `GOOGLE_SENSORS_TEST_ACCOUNTS` | `FEATURE_TEST_ACCOUNTS` names the test accounts. |
| `RECORD_ADDIN_VERSIONS` | The flag `notice-recording` decides. |
| `RECORD_BRIDGES` | The flag `notice-recording` decides. |
| `RECORD_TRAFFIC` | The flag `notice-recording` decides. |
| `EMAIL_DUPLICATE_INSTALLS` | The flag `duplicate-bridge-emails` decides. |
| `NODE_RED_NOTIFICATIONS` | `notification/` is always published. |
| `FAST_ANSWERS` | The flag `fast-answers` decides. |
| `FAST_ANSWERS_SILENT` | The flag `fast-answers` decides. |
| `OAUTH_REDIRECT_CHECK` | A different redirect URL is always refused. |
| `ADD_IN_LATEST` | `src/config/add-in-releases.json` gives the latest release. |
| `METRICS_HOST` | The metrics endpoint is always on 127.0.0.1. |
| `PREVIEW_VERSION` | The version in `package.json` is shown. |
| `INACTIVE_TRACKING_START` | The start day is in `src/services/inactive-accounts.js`. |
| `MAIL_ACCOUNT_RESERVE` | `MAIL_OPERATIONAL_PER_HOUR` sets the operational lane. |
| `VCAP_APP_PORT` | `WEB_APP_PORT` sets the port. |
| `VCAP_APP_HOST` | `WEB_APP_HOST` sets the address. |
| `VCAP_APPLICATION` | `WEB_HOSTNAME` sets the host name. |
| `ALEXA_ACCEPT_GRANT_TIMEOUT_MS` | The value is fixed in code. |
| `ALEXA_COMMAND_DEADLINE_MS` | The value is fixed in code. |
| `NOTIFY_DEBOUNCE_MS` | The value is fixed in code. |

## Rotating the cookie secret

Optional. The app starts with a `COOKIE_SECRET` of 24 characters or more,
and logs a warning recommending rotation while it is shorter than 32. A
rotation signs nobody out: the old secret moves to
`COOKIE_SECRET_PREVIOUS`, so cookies signed with it are still accepted,
and the CSRF tokens of open pages stay valid.

On the server, in `<compose-dir>`, run these lines as they are. They
write the new secret straight into `.env` through a temporary file, so it
never appears on screen, in the shell history or in the process list.

```
umask 077
cp -p .env .env.before-rotation
NEW_SECRET="$(openssl rand -base64 36 | tr -d '\n')" awk '
  /^COOKIE_SECRET_PREVIOUS=/ { next }
  /^COOKIE_SECRET=/ { print "COOKIE_SECRET_PREVIOUS=" substr($0, 15); print "COOKIE_SECRET=" ENVIRON["NEW_SECRET"]; next }
  { print }
' .env > .env.new
chmod 600 .env.new
mv .env.new .env
docker compose run --rm --no-deps red node scripts/check-config.js
docker compose up -d --force-recreate red
```

`openssl rand -base64 36` gives 48 characters. check-config must end
with exit 0 before the restart. If it does not, put the old file back with
`mv .env.before-rotation .env`.

A day later (sessions last 24 hours), remove the old secret and the backup:

```
umask 077
grep -v '^COOKIE_SECRET_PREVIOUS=' .env > .env.new
chmod 600 .env.new
mv .env.new .env
rm .env.before-rotation
docker compose up -d --force-recreate red
```
