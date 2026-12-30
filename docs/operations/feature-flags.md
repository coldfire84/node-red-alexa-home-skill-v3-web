# Feature switches

Seven settings control features that wait for the privacy notice or need a
choice before they go live. The first 3 and the last 2 are off by default.
`SUPPORT_EMAIL` has a default address. `NODE_RED_NOTIFICATIONS` is on by
default.

| Setting                    | Where                                           | Default                | What it does when on                                                                                                                                                                                           |
| -------------------------- | ----------------------------------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NOTICE_LIVE`              | Constant in `src/services/inactive-accounts.js` | `false`                | Lets the unused-account task send warning emails and start new deletions of unused accounts. While it is `false`, real runs only finish deletions that have already started, including those owners asked for. |
| `RECORD_ADDIN_VERSIONS`    | Environment variable                            | Unset (off)            | Records the add-in version group and the time of the last availability message on each account. Set it to `1` to switch it on.                                                                                 |
| `EMAIL_DUPLICATE_INSTALLS` | Environment variable                            | Unset (off)            | Emails the owner when 2 copies of one Node-RED install keep replacing each other. Set it to `1` to switch it on. While it is off, the app only counts these cases.                                             |
| `SUPPORT_EMAIL`            | Environment variable                            | `support@cb-net.co.uk` | The address for help in the email sent to the old address after an email address change.                                                                                                                       |
| `NODE_RED_NOTIFICATIONS`   | Environment variable                            | Unset (on)             | Publishes device-list revisions and a second copy of each alert for add-in 0.5 and later on `notification/`. Set it to `0` to switch it off, for example before rolling the notification topic back.           |
| `FAST_ANSWERS`             | Environment variable                            | Unset (`off`)          | Answers a command at once when it will fail: the web is not connected to the broker, every install of the account is offline, or no online install has the device. `log` only counts what it would answer. `on` answers. |
| `FAST_ANSWERS_SILENT`      | Environment variable                            | Unset (`off`)          | The same for accounts with no add-in 0.5 install whose Node-RED has not answered 3 commands and sent nothing for 10 minutes. `log` only counts. `on` answers, and still sends one command a minute.        |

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
   change that reads the web's error field, and the install records that a
   later change stores. Until those records exist, the rules for offline
   installs and devices stay off, in both modes.

A line `The availability replay may have been cut by the broker` means the
broker held back part of the availability messages after a connect. It
keeps 120 QoS 1 messages per client by default. Until the next connect,
every rule but the one for a lost broker connection waits, as the installs
past the cut are not known. Once the broker keeps more
(`max_queued_messages`), set `FAST_ANSWERS_MAX_REPLAY` below the new limit.

To roll back, set both to `off` and restart. Nothing is stored.
