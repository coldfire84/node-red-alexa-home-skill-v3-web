# Changes

## 0.62.0

Details, settings and the deploy steps: [Release 0.62](docs/operations/release-0.62.md).

### Users

- My Devices lists each Node-RED bridge with its status, add-in version and
  devices (from 5 January 2027).
- My Account shows the account's activity for the last 30 days and its last
  commands in plain words (from 5 January 2027).
- The Privacy Policy, revision 3, describes bridge records and account
  history, and takes effect on 5 January 2027. Its notice shows again to
  every signed-in user and says what changes on that date. Bridge records
  and account history start on that date.
- Deleting an account tells Alexa and Google Home, inside the deletion's
  wait. What the web app has queued for the account is dropped first, and
  a send already under way is waited for, so the DeleteReport comes last.
  If that send is still going when a try must start, neither call is made
  in the wait. A Google Home delete not done in the wait is tried again
  every hour once the account is gone. A deletion run by the script in
  its own process does not drop the web app's queue.
- Every change from a signed-in session needs the session's CSRF token,
  as well as the same-site origin check and the SameSite=Lax cookie. Only
  sign-in, sign-up, the emailed-code forms, sign-out and the privacy
  notice's Dismiss (which check the token themselves), and the OAuth token
  endpoint and the Alexa, Google and add-in APIs (bearer tokens) are
  exempt.
- The Admin search forms are sent in the form body, so an email address
  searched there stays out of URLs and logs. A search typed in the address
  bar stays in the URL.
- Early answers load at most 200,000 bridge records. With more, the rules
  for offline bridges and devices stay off.
- Devices deleted here that Alexa still lists are sent to Alexa again.
- Account linking needs an exact redirect URL match.
- Clearer messages in all 15 languages.
- Early answers when Node-RED or a device cannot answer (the flag
  `fast-answers`, counting only at first).
- My Devices says when a bridge's add-in version is no longer supported or
  has a known problem.
- Bridge is kept as an English word in every language.

### Operator

- A separate admin role and admin account (`scripts/grant-admin.js`); the
  service account no longer signs in to the website.
- Admin pages rebuilt: Service analytics (replaces Statistics), Accounts,
  Devices, OAuth services and Scheduled tasks.
- An internal metrics endpoint on `127.0.0.1:9464`.
- `MAIL_FROM` for the From address of the service's email.
- Settings and feature flags in one place: every variable is checked at
  start, Admin, Settings shows them, and `scripts/check-config.js` runs the
  same checks before a release. Features waiting for the Privacy Policy
  turn on by themselves on its effective date.
- `scripts/reset-admin-password.js` resets an admin's password on the
  server. Every admin address gets an email when an admin password is
  reset, by the script or by the emailed link, and the admin's sessions
  end.
- In production, a `COOKIE_SECRET` shorter than 24 characters stops the
  start; 24 to 31 logs a warning. `COOKIE_SECRET_PREVIOUS` lets the secret be rotated
  without signing anyone out.
- Broker housekeeping: a quieter broker log, retired `presence/` entries
  removed, shorter Docker log retention.

### Settings

New: `MAIL_FROM`, `METRICS_PORT`, `COOKIE_SECRET_PREVIOUS`,
`FLAG_OVERRIDES`. No longer read: `RECORD_ADDIN_VERSIONS`,
`EMAIL_DUPLICATE_INSTALLS`, `NODE_RED_NOTIFICATIONS`, `METRICS_HOST`,
`PREVIEW_VERSION` and others; the app logs each one still set. See
[Settings](docs/operations/settings.md).


