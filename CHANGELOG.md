# Changes

## 0.62.0

Details, settings and the deploy steps: [Release 0.62](docs/operations/release-0.62.md).

### Users

- My Devices lists each Node-RED bridge with its status, add-in version and
  devices (with `RECORD_BRIDGES=1`).
- My Account shows the account's activity for the last 30 days and its last
  commands in plain words (with `RECORD_TRAFFIC=1`).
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
  bar stays in the URL. `METRICS_HOST` accepts only a loopback address.
- Early answers load at most 200,000 bridge records, the newest first.
- Devices deleted here that Alexa still lists are sent to Alexa again.
- Account linking needs an exact redirect URL match.
- Clearer messages in all 15 languages.
- Early answers when Node-RED or a device cannot answer (`FAST_ANSWERS`,
  off by default).

### Operator

- A separate admin role and admin account (`scripts/grant-admin.js`); the
  service account no longer signs in to the website.
- Admin pages rebuilt: Service analytics (replaces Statistics), Accounts,
  Devices, OAuth services and Scheduled tasks.
- An internal metrics endpoint on `127.0.0.1:9464`.
- `MAIL_FROM` for the From address of the service's email.
- Broker housekeeping: a quieter broker log, retired `presence/` entries
  removed, shorter Docker log retention.

### Settings

New: `RECORD_BRIDGES`, `RECORD_TRAFFIC`, `FAST_ANSWERS`,
`FAST_ANSWERS_SILENT`, `ADD_IN_LATEST`, `OAUTH_REDIRECT_CHECK`,
`MAIL_FROM`, `METRICS_PORT`, `METRICS_HOST`. See
[Feature switches](docs/operations/feature-flags.md).
