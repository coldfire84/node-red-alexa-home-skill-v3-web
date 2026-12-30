# Feature switches

Five settings control features that wait for the privacy notice or need a
choice before they go live. The first 3 are off by default. `SUPPORT_EMAIL`
has a default address. `NODE_RED_NOTIFICATIONS` is on by default.

| Setting                    | Where                                           | Default                | What it does when on                                                                                                                                                                                           |
| -------------------------- | ----------------------------------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NOTICE_LIVE`              | Constant in `src/services/inactive-accounts.js` | `false`                | Lets the unused-account task send warning emails and start new deletions of unused accounts. While it is `false`, real runs only finish deletions that have already started, including those owners asked for. |
| `RECORD_ADDIN_VERSIONS`    | Environment variable                            | Unset (off)            | Records the add-in version group and the time of the last availability message on each account. Set it to `1` to switch it on.                                                                                 |
| `EMAIL_DUPLICATE_INSTALLS` | Environment variable                            | Unset (off)            | Emails the owner when 2 copies of one Node-RED install keep replacing each other. Set it to `1` to switch it on. While it is off, the app only counts these cases.                                             |
| `SUPPORT_EMAIL`            | Environment variable                            | `support@cb-net.co.uk` | The address for help in the email sent to the old address after an email address change.                                                                                                                       |
| `NODE_RED_NOTIFICATIONS`   | Environment variable                            | Unset (on)             | Publishes device-list revisions and a second copy of each alert for add-in 0.5 and later on `notification/`. Set it to `0` to switch it off, for example before rolling the notification topic back.           |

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
