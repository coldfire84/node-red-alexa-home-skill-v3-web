# Feature switches

These settings control features that wait for the privacy notice or need a
choice before they go live, and a few related service settings. The table
gives each default.

| Setting                    | Where                                           | Default                | What it does when on                                                                                                                                                                                           |
| -------------------------- | ----------------------------------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NOTICE_LIVE`              | Constant in `src/services/inactive-accounts.js` | `false`                | Lets the unused-account task send warning emails and start new deletions of unused accounts. While it is `false`, real runs only finish deletions that have already started, including those owners asked for. |
| `RECORD_ADDIN_VERSIONS`    | Environment variable                            | Unset (off)            | Records the add-in version group and the time of the last availability message on each account. Set it to `1` to switch it on.                                                                                 |
| `EMAIL_DUPLICATE_INSTALLS` | Environment variable                            | Unset (off)            | Emails the owner when 2 copies of one Node-RED install keep replacing each other. Set it to `1` to switch it on. While it is off, the app only counts these cases.                                             |
| `SUPPORT_EMAIL`            | Environment variable                            | `support@cb-net.co.uk` | The address for help in the email sent to the old address after an email address change.                                                                                                                       |
| `NODE_RED_NOTIFICATIONS`   | Environment variable                            | Unset (on)             | Publishes device-list revisions and a second copy of each alert for add-in 0.5 and later on `notification/`. Set it to `0` to switch it off, for example before rolling the notification topic back.           |
| `FAST_ANSWERS`             | Environment variable                            | Unset (`off`)          | Answers a command at once when it will fail: the web is not connected to the broker, every bridge of the account is offline, or no online bridge has the device. `log` only counts what it would answer. `on` answers. |
| `FAST_ANSWERS_SILENT`      | Environment variable                            | Unset (`off`)          | The same for accounts with no add-in 0.5 bridge whose Node-RED has not answered 3 commands and sent nothing for 10 minutes. `log` only counts. `on` answers, and still sends one command a minute.        |
| `OAUTH_REDIRECT_CHECK`     | Environment variable                            | Unset (refuse)         | Refuses an account linking code exchange whose redirect_uri differs from the one the code was issued for. Set it to `log` to only log the difference and answer, as 0.61 did. See [Account linking](account-linking-0.60.md). |
| `RECORD_TRAFFIC`           | Environment variable                            | Unset (off)            | Records account history: per account and day, commands by result, state updates and other requests, and command times, written once an hour to `accountdays` (kept 30 days), running totals on the account, and the last 20 commands in memory. Set it to `1` to switch it on. |
| `RECORD_BRIDGES`           | Environment variable                            | Unset (off)            | Records each Node-RED bridge's status (online, offline or unknown) and since when, in `bridges`, for My Devices and for the early-answer rules for offline bridges and devices. Set it to `1` to switch it on. See [Bridges](bridges.md). |
| `ADD_IN_LATEST`            | Environment variable                            | Unset                  | The newest add-in release, as `x.y.z`. My Devices then shows an update line on each bridge with an older version, and names the version in the line for older add-ins. Unset, no update line is shown. Set it when a new add-in is published on npm. |
| `METRICS_PORT`             | Environment variable                            | `9464`                 | The port of the internal metrics endpoint. `0` turns it off. Never publish it. See [Service metrics](metrics.md).                                                                                              |
| `METRICS_HOST`             | Environment variable                            | `127.0.0.1`            | The address the internal metrics endpoint binds to: `127.0.0.1` or `::1` only; any other value is ignored. See [Service metrics](metrics.md).                                                                                                |
| `MAIL_FROM`                | Environment variable                            | Unset (`MAIL_USER`)    | The From address of the service's email. `MAIL_USER` stays the SMTP login. Unset, email goes from `MAIL_USER` as before.                                                                                     |

## When to switch them on

The privacy notice in 0.58 describes all 3 features. It takes effect on its
effective date, `EFFECTIVE` in `src/services/privacy-notice.js`, which the
release sets to 30 days after the release day. Switch nothing on before that
date. See [Release 0.58 checklist](release-0.58.md).

- `NOTICE_LIVE` changes in code. Set it to `true` in a change released on or
  after the effective date. See
  [Unused accounts and data requests](inactive-accounts.md).
- `RECORD_ADDIN_VERSIONS` and `EMAIL_DUPLICATE_INSTALLS` need a restart of
  the web app. Switch them on on or after the effective date. See
  [Add-in versions and availability](add-in-versions.md).
- `SUPPORT_EMAIL` needs no change if the default address receives mail. See
  [Email address changes](email-address-changes.md).
- `NODE_RED_NOTIFICATIONS` needs no change. Set it to `0` and restart the
  web app only to stop publishing on `notification/`. See
  [Notification topic](notification-topic.md).

Switching a setting off again stops new writes and emails. Fields already
written stay until the account is deleted.

## Early answers

`FAST_ANSWERS` and `FAST_ANSWERS_SILENT` take `off`, `log` or `on`, and
need a restart of the web app. The rules are in
`src/services/fast-answers.js`. Every command is still sent to Node-RED,
except when the web is not connected to the broker (on mode), so a wrong
answer never stops a device.

1. Set both to `log` and restart. Leave them for a week.
2. Read the hourly log line `[Fast answers] Counts since start`. Per rule,
   `would_answer` is how many commands would have been answered at once,
   `contradicted` how many of those Node-RED answered after all, and
   `noAnswer` how many got no answer. `contradicted` should be 0 or close
   to it.
3. Set `FAST_ANSWERS_SILENT=on`. `FAST_ANSWERS=on` also needs the Lambda
   change that reads the web's error field, and `RECORD_BRIDGES=1`.
   Without bridge records, the rules for offline bridges and devices stay
   off, in both modes.

To roll back, set both to `off` and restart. Nothing is stored.

## Account history

`RECORD_TRAFFIC=1` records personal data, so it stays off until the privacy
notice text that describes account history is in force. Then set it and
restart the web app. What it records:

- Per account and UTC day, in `accountdays` (`<account id>:<day>`):
  commands by result, state updates from Node-RED, state reports sent to
  Alexa and Google, state queries, discovery requests, device list requests
  from the add-in, device change notifications, and command times in the
  same buckets as the metrics endpoint. Counts only: never device names,
  ids or message content. Held in memory and written once an hour as one
  bulk write, and on a normal stop. A crash loses at most the hour; the
  next start marks the days since the last write as possibly incomplete
  (`usagedays`, `gaps.uncleanStop`). A TTL index removes each document 30
  days after its day.
- Running totals on the account record (`lifetime`: commands and state
  updates since the first day), added once a day after 04:00 UTC.
- The last 20 commands of each account, in memory only (at most 5,000
  accounts, dropped after 24 hours with no command, empty after a restart).

The export and the deletion of an account cover all three
(`src/services/personal-data.js`). To stop recording, unset it and
restart. Documents already written expire within 30 days; running totals
stay until the account is deleted.

## Mail sender

`MAIL_FROM` sets the From address, for example a support address, while
`MAIL_USER` and `MAIL_PASSWORD` stay the SMTP login. The mail server must
allow the login to send as that address (an alias or a verified sender);
otherwise it refuses the email. Unset or blank, the From address is
`MAIL_USER`, exactly as before, so an existing set-up needs no change.
