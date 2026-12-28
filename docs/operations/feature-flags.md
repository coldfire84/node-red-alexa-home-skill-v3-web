# Feature switches

Four settings control features that wait for the privacy notice or need a
choice before they go live. The first 3 are off by default. `SUPPORT_EMAIL`
has a default address.

| Setting                    | Where                                           | Default                | What it does when on                                                                                                                                               |
| -------------------------- | ----------------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `NOTICE_LIVE`              | Constant in `src/services/inactive-accounts.js` | `false`                | Allows runs of the unused-account task that send email and delete accounts. While it is `false`, only test runs work.                                              |
| `RECORD_ADDIN_VERSIONS`    | Environment variable                            | Unset (off)            | Records the add-in version group and the time of the last presence message on each account. Set it to `1` to switch it on.                                         |
| `EMAIL_DUPLICATE_INSTALLS` | Environment variable                            | Unset (off)            | Emails the owner when 2 copies of one Node-RED install keep replacing each other. Set it to `1` to switch it on. While it is off, the app only counts these cases. |
| `SUPPORT_EMAIL`            | Environment variable                            | `support@cb-net.co.uk` | The address for help in the email sent to the old address after an email address change.                                                                           |

## When to switch them on

- `NOTICE_LIVE` changes in code. Set it to `true` in the same change that
  updates the privacy notice and the emails to say one year. See
  [Unused accounts and data requests](inactive-accounts.md).
- `RECORD_ADDIN_VERSIONS` and `EMAIL_DUPLICATE_INSTALLS` need a restart of
  the web app. Switch them on only after the privacy notice describes them.
  See [Add-in versions and presence](add-in-versions.md).
- `SUPPORT_EMAIL` needs no change if the default address receives mail. See
  [Email address changes](email-address-changes.md).

Switching a setting off again stops new writes and emails. Fields already
written stay until the account is deleted.
