# Changes

## 0.66.1

### Fixes

- Early-access accounts get features tied to a future privacy notice
  date at once, as their owners agreed in writing; every other account
  still waits for the date. Early-access accounts get no unused-account
  warning or deletion before that date: a run only counts them in the log.
- A flag switched off in the file or by `FLAG_OVERRIDES` now applies to
  early-access accounts too.
- My Account and My Devices show account history and bridges only for
  accounts they are recorded for.
- Recording starts at the privacy notice date without a restart, and a
  count is checked again before it is written.
- Early-access names are matched to accounts at start-up; the log gives
  the counts.

### Admin

- Refresh now on Service analytics, Accounts and Devices runs Refresh
  analytics and loads the page again when the new figures are ready. One
  request a minute.
- Settings is easier to read: one row per feature with one position (Off,
  Dry run, Early access or On), a line on who gets it and what comes
  next, and labels for what it does to people (deletes data, emails
  users, collects personal data, needs a privacy notice). The settings
  sit in short tables under headings. The page scrolls as one.

## 0.66.0

### Users

- Google Home shows temperature, humidity and motion sensors, with their
  readings. A new sensor shows as not ready in Google until its flow
  reports a reading.
- Speaker (basic) devices work with Google: volume up and down, and mute.
  This needs Node-RED nodes 0.5.0.
- Google offers only temperatures within a thermostat's range.
- A scene can be set as one that can be turned off, with "Can be turned
  off" on the device form. Saying "turn off" to it sends `Deactivate` to
  the flow, from Alexa and Google. This needs Node-RED nodes 0.5.0.
- When an account's Node-RED has not been seen for two days or more and
  misses a command's time limit, Alexa and Google are told its devices
  are unreachable straight away, for up to 5 minutes after the last
  timeout or until Node-RED is heard again. The Google command that
  timed out is answered as offline too, and Google Home shows the
  devices as offline meanwhile. Commands are still sent. This follows
  the fast answers switch at silent or on. It covers accounts with no
  bridge the service knows (Node-RED nodes before 0.5.0); accounts whose
  bridges it knows keep the offline answers for each bridge and device.
- Stricter PIN checks for locks with Google. A lock takes at most 5
  wrong PINs in 15 minutes, and an account at most 20 in a day; then
  Google pauses commands that need the PIN until the time My Devices
  shows. A new PIN for the lock ends its pause at once. The lock and its
  own app still work. The limits count over fixed periods that start
  with the first try, so up to twice as many can be tried across the end
  of one period and the start of the next.
- A new or changed PIN has 4 to 8 digits. A PIN set before still works
  until you change it, and the device is marked Needs review.
- My Devices no longer holds the PIN: the device form shows that a PIN is
  set, and leaving the field empty keeps it. A PIN that cannot be checked
  is shown with a request to set a new one.
- Sign-up starts with your email address only. The email that follows
  has a link that works once, for 12 hours; you then choose a username,
  password and country, and you are signed in with your account already
  verified. If the address already has an account, the email says so and
  how to sign in. The page gives the same answer for every address.
- New passwords (sign-up, reset, change) have 15 to 128 characters, with
  no rules about character types; spaces and any language's letters are
  allowed. A password found in known data breaches is refused: only the
  first 5 characters of its SHA-1 hash leave the service. Existing
  passwords keep working and are not checked.
- Verification, reset and sign-up links are stored only as a hash. Links
  sent before this release work until they expire.
- The help article on creating an account describes the new steps, in
  every language.

### Operator

- The `google-sensors` flag (off, all) controls who gets sensors in
  Google. See docs/operations/settings.md.
- Test accounts: the accounts named in the new `FEATURE_TEST_ACCOUNTS`
  setting, set on the server only, get every account feature at its
  fullest setting whatever its flag says: recording, the unused-account
  warnings and deletions, the two-copies emails, early answers `on` and
  Google sensors. The
  Privacy Policy date still applies to them. It replaces
  `GOOGLE_SENSORS_TEST_ACCOUNTS`. Admin, Settings and the start-up log
  show how many names are set, never the names.
- Sync devices has a test run for every Google-linked account, which
  sends each a Request Sync only. Run it once sensors are on for all.
- Speaker (basic) for Google and scenes that can be turned off are
  offered only to accounts whose bridges all run add-in 0.5.0 or later.
- One warning line per Google device that times out, with the hashed
  account reference, the command name, the Google device type and
  whether Node-RED had not been seen for two days; no username, device
  id or parameters.
- A timeout for a command sent before the account's Node-RED last sent a
  message no longer counts toward the not-answering circuit.
- Every email goes through one queue in MongoDB and one sender, with
  retries, the existing hourly limits and lanes, and a lease so only one
  process sends. An address refused for good is not mailed for 180 days.
  See docs/operations/mail.md.
- An admin can no longer change another account's email address (the
  address a password reset goes to). Only the owner changes it, with
  the current password; an admin can still change its country.
- Admin, Mail: a read-only view of the queue, stuck messages, the last
  SMTP error and daily and monthly totals. No address or message text is
  shown, and nothing can be sent from it.
- New settings: `MAIL_PORT` (465), `MAIL_SECURE` (true),
  `MAIL_PER_SECOND` (1) and `MAIL_SIGNUP_PER_HOUR` (20). With
  `MAIL_SECURE=false` the connection must upgrade with STARTTLS, or
  nothing is sent; `MAIL_PLAINTEXT_LOCAL` (false) allows plain SMTP for
  a local test server only (localhost, a loopback address, or the mail
  test's Mailpit). Set with any other `MAIL_SERVER`, mail does not start.
- The flag `email-first-sign-up` (on) puts back the older sign-up form
  when set off in `FLAG_OVERRIDES`.
- New collections: `mailmessages`, `mailadmissions`, `mailsuppressions`,
  `maildailytotals`, `maillocks` and `signups`, in the personal-data
  registry and docs/operations/data-retention.md.
- `npm run test:mail` rehearses sign-up, reset and the queue against
  Mailpit in podman.
- Going back to 0.64.0: links sent by this release stop working, pending
  sign-ups are lost and queued mail is not sent; accounts it made sign in
  as usual.

### Notes

- Wrong-PIN counts are kept in a new collection, pinattempts, removed
  with the account and by MongoDB within two days. Its unique index is
  built at start-up; without it, Google PIN commands are refused.
- The tests run MongoDB with journaling, as production does.

## 0.64.0

### Users

- Humidity for temperature sensors and thermostats: tick Humidity on the
  device form and send `humidity` (0 to 100) from your flow. Alexa gets
  it as a humidity sensor, and Google shows it for thermostats that also
  report a room temperature. It needs Node-RED nodes 0.6.0.
- On Fahrenheit thermostats, Google commands now reach flows in
  Fahrenheit. Thermostat commands from Alexa and Google reach Node-RED in
  the device's own scale, converted from the other scale when needed, and
  range checks compare in that scale. Flows that converted Google's
  Celsius themselves should drop that conversion.
- Google shows the right setpoint and room temperature for Fahrenheit
  thermostats; before, 70 F showed as 158.
- Fahrenheit thermostats used with Google need Node-RED nodes 0.6.0.
- Ticking Thermostat on a new device also ticks Temperature sensor, so
  the room temperature can be reported; it can still be unticked.
- A raise or lower of a thermostat that would go past its range is now
  refused when the service knows the target temperature.
- A thermostat with no mode or setpoint stored is answered as not ready
  in Google Home, instead of failing.
- The service sets the starting state of a new device, and of an
  interface added on an edit, with the values the device form used to
  give. The form no longer sends state, so a save never replaces state
  your flow reported. Changing a thermostat's or temperature sensor's
  scale removes its stored setpoint and temperature, which were in the
  old scale.
- Google is told a command is pending, not done, when Node-RED
  acknowledged it automatically (Node-RED nodes 0.6.0); the state follows
  by Report State.
- My Devices knows Node-RED nodes 0.6.0 as the latest release, and
  shows an update line for bridges on 0.5.
- A saved device reaches the Node-RED bridge at once: the service tells
  the bridge the device list changed straight after the save, instead of
  about 3 seconds later. Alexa and Google are still told together after a
  short wait.
- The Node-RED device list carries each device's last valid state and
  temperature scale, so Node-RED nodes 0.6.0 can keep state across a
  restart. The list is never stored by a cache.
- Opening an admin page while signed in with an account that is not an
  admin shows the site's own page, in your language, with the account you
  are signed in as, instead of a bare Forbidden.
- The About page points to the Privacy Policy with one short paragraph
  instead of repeating it.
- The help covers humidity, thermostat scales and state kept across
  restarts, in every language.

### Notes

- Devices saved before this release keep the state they have. A device
  may still carry a starting state until its flow first reports.

## 0.63.1

### Users

- Answers to relative commands, such as "brighter", "turn it up", "make
  it warmer" or "open the blind a bit more", no longer tell Alexa or
  Google a guessed value. The device's real state follows when Node-RED
  reports it. Before, Alexa could be told the step as the brightness, a
  percentage below 0 or a fan speed of at most 10, and a light with no
  colour temperature range saved got no answer to "warmer" or "cooler".
  Answers to commands that set a value, such as "set to 50%", are as
  before.
- A Google request that sets a value and then changes it by a step, for
  example "set to 70%" then "brighter", no longer reports the first value.

## 0.63.0

### Users

- Alexa gets a change report for every device with Report state on, not
  only nine device types, so motion and contact sensors, temperature
  sensors and switches reach Alexa. A report lists only the properties
  that changed, and sensor readings are reported as physical changes. A
  change in a report that was replaced or not delivered goes in the next
  one.
- A motion sensor tells Alexa that motion has stopped no sooner than 30
  seconds after it started, as Amazon asks. The 30 seconds and the waiting
  report are kept across a restart of the service until Alexa has it. New
  motion is sent at once.
- Thermostats send Alexa only the modes and setpoints that are stored and
  valid, so a thermostat with no saved mode no longer shows as not
  responding.
- Google Home gets the state of smart switches, TVs and speakers.
- Google Home shows contact sensors, open or closed, read only.
- Google can pause, resume, stop, skip to the next and go back to the
  previous track on devices with Playback. The Node-RED nodes from 0.5.0
  pass these on as Pause, Play, Stop, Next and Previous.
- An interior blind can show as a curtain in Google Home: the new option
  Show as a curtain in Google Home on the device form. Alexa still sees a
  blind.
- Google gets open positions from 0 to 100 only, in whole percents, and a relative open or
  close reaches Node-RED as Google sends it. Google is no longer told a
  thermostat is in mode on.
- The country on the sign-up form, My Account and the admin account
  dialog is a list you can use with the keyboard and that the browser can
  fill in. The country shown is always the one sent.
- A form's busy label shows as soon as its button is clicked. The form is
  still sent once, and the button goes back to normal if the form is not
  sent.
- When the service takes more than 30 seconds to answer, the page says so
  and keeps waiting, so a slow change is shown when it is made and is not
  sent twice. If the service cannot be reached, the page asks you to reload
  and check before you try again.
- The help says what Google now does with contact sensors, playback and
  curtains, in every language.
- Removed the donation links.

### Operator

- Static files are named by their content (`?v=` and a hash) and are
  sent with `Cache-Control: public, max-age=31536000, immutable`, so
  browsers and the CDN keep them until they change. nginx needs no change,
  as long as it passes the app's Cache-Control through on `/static` (no
  `expires` or `add_header Cache-Control` there) and keeps the query
  string when it proxies.
- Admin, Scheduled tasks shows each task as a card and the recent runs by
  day. Nothing scrolls sideways, on a wide screen or a phone, and a key
  explains the marks for the last runs.
- The admin count of accounts that can sign in includes an admin whose
  new email address is not verified yet, as they can still sign in with
  the old one.
- The broker access check reads accounts in batches and stops with its
  task.
- Early answers load the bridge records once the database is connected,
  so they work from the first moments after a restart, and a failed load
  is tried again within seconds.
- `test/prod-mongo.sh` (`npm run test:prod-mongo`) runs the tests against
  a chosen MongoDB version and feature compatibility, with access control,
  and as the app's own database user. It checks that every aggregation
  runs and every declared index is built.
- The operations docs keep how each feature works and how to run it. The
  release and rollback steps of past releases are no longer in this
  repository.

## 0.62.1

Released 31 December 2026.

### Users

- Sign in, Create account, Send the reset link and Save password show
  that the form is being sent. Once the form passes its checks, the button
  says so, for example "Signing in…", with a small spinner, and a second
  click does not send the form again. Screen readers hear the change, and
  the spinner stands still when the device asks for less motion. The
  button goes back to normal when the page is shown again with the
  browser's Back button. In every language.

### Operator

- My Account shows no Delete your account box for an admin account, which
  the server refuses to delete. One line says it is an admin account that
  cannot be deleted while it has the role, and names the operations guide.
- `scripts/admin-role.js` lists, adds and removes admins, a dry run unless
  `--apply`. `remove` refuses for the last admin account that can sign
  in, unless `--allow-no-admin` is given. Only one change to the admin
  role runs at a time. `scripts/grant-admin.js` keeps the one-off 0.62
  cutover modes. See Add or remove an admin in
  docs/operations/admin-role.md, which now starts with the everyday steps.
- Refresh analytics checks the broker access again, so "Broker access for
  accounts" on Service analytics is current after
  `scripts/remove-presence-topic.js` or `scripts/narrow-broker-acls.js`,
  without a restart.
- Service analytics no longer ends with "Dates are UTC. Counted at …" and
  a Count again button. The time of the figures stays at the top of the
  page. Run now on Admin, Scheduled tasks, Refresh analytics counts again.

## 0.62.0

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
- Usernames can have hyphens, as in `home-lights`. A username is 5 to 15
  lower-case letters, numbers and hyphens, starts and ends with a letter
  or number, and has no two hyphens in a row. Existing usernames are
  unchanged.
- A failed sign-up lists every problem in a summary at the top of the
  form, each linked to its field, and shows each one again above its
  field, which is marked. Each message says what to change. A username
  problem no longer looks like a password problem.
- Every password field has a Show button to check what was typed. It
  says so to screen readers, and the password is hidden again when the
  form is sent. Password fields are no longer spell-checked or
  capitalised, and tell password managers whether they want a new
  password or the current one.
- The help now matches version 0.5.0 of the Node-RED nodes, in every
  language.
- A password may start with a full stop, as the published rule allows.
- Forms with a password field are sent with POST, so a password never
  appears in a URL, even when the page's script does not load.
- Admin tables that scroll can be reached with the keyboard.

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

## 0.61.1

Released 30 December 2026.

### Users

- The privacy notice says a privacy request record holds the account ID,
  date, type and outcome, and no username or email address.
- Every text added or changed in 0.61 is translated into all supported
  languages. Help articles are marked as translated from the current
  English.

### Operator

- Admin, Privacy requests shows each account's internal ID, and every
  export and erase record stores it.
- `scripts/backfill-request-account-id.js` adds the account ID to earlier
  erase records where exactly one deletion matches. It only reports unless
  given `--apply`.

## 0.61.0

Released 30 December 2026. Runbook:
[Data requests](docs/operations/data-requests.md).

### Users

- The privacy notice and My Account say what deleting an account removes
  and keeps, and how to get a copy of your data. The privacy notice shows
  again.
- The account owner gets one confirmation email when the deletion is done.
- Deleting an account needs the page's CSRF token.
- Sign-in, sessions, linking codes and tokens are refused while an account
  is being deleted. Sessions of a disabled account end on their next
  request.

### Operator

- Admin, Privacy requests (`/admin/data-requests`) finds an account, shows
  what is held, and exports it as JSON or erases it. Each request is
  recorded without details of the person who asked, and the records are
  kept for 2 years.
- Every way of deleting an account uses one registry of the stores that
  hold personal data (`src/services/personal-data.js`). A test fails if a
  model is missing from it.
- Erasure also removes email send records and queued deletion emails. Only
  the internal ID, kept for 60 days, and the request record remain.
  `scripts/reapply-deletions.js` applies deletions again after a restore.
- Admin and service accounts are never deleted.

## 0.60.0

Released 30 December 2026. Runbooks:
[Account linking](docs/operations/account-linking-0.60.md),
[Broker permissions](docs/operations/broker-acls-0.60.md) and
[Availability](docs/operations/availability-0.60.md).

### Users

- Account linking needs an exact redirect URL match.
- Authorisation codes work once and expire after 10 minutes. PKCE S256 is
  supported. Access tokens last 60 minutes.
- Sign-up, lost password and resending the verification email give the
  same answer whatever the address.
- The add-in's connection topic is `availability/<username>/<installId>`,
  replacing `presence/`. The service publishes its own state on
  `availability/platform`, and add-ins 0.5 hold state while it is offline.
- Saving a device with a name already in use gets a 409 answer.

### Operator

- Admin, Services holds each OAuth client's redirect URLs. While a list is
  empty, the host must match over https and the match is logged.
- `scripts/retire-linking-codes.js` retires linking codes before a
  rollback.
- The service writes narrow broker permissions at start, each topic read
  only or write only. `scripts/narrow-broker-acls.js` removes the older
  read and write documents (dry run, `--apply`, `--rollback`).
- `scripts/add-availability-topic.js` adds the availability topic for
  existing accounts.
- Mail goes in an account lane and an operational lane under one hourly
  limit. Statistics shows each lane.
- `npm run test:broker` runs the broker permission tests against the
  broker image.

### Settings

New: `MAIL_HOURLY_LIMIT`, `MAIL_OPERATIONAL_PER_HOUR`.

## 0.59.0

Released 29 December 2026. Runbook:
[Notification topic](docs/operations/notification-topic.md).

### Users

- The device form has one column at every width, and Save and Close stay
  in view.
- On My Devices, screen readers announce the Delete question, and fields
  that need review are shown as text.
- `GET /api/v1/getstate/:id` answers 404 for a device the account does not
  have.

### Operator

- A read-only topic, `notification/<username>/`, tells the Node-RED add-in
  when the account's device list changes. The decision is in
  [ADR 0003](docs/decisions/0003-notification-topic.md).
- `GET /api/v1/devices` returns the device list's revision in
  `X-Devices-Revision`.
- `scripts/add-notification-topic.js --apply` writes the broker permission
  for the topic, and `--rollback` removes it.
- Deleting an account clears its retained message first.

### Settings

New: `NODE_RED_NOTIFICATIONS=0` turns the notification topic off.

## 0.58.2

Released 29 December 2026.

### Users

- The Privacy Policy takes effect on 5 January 2027. Its notice shows once
  more with the new date.
- Each device on My Devices has one action, its name, which opens the Edit
  form. Delete is in the Edit form and asks first.

### Operator

- Admin pages that check task progress no longer count against the page
  request limit, and stop checking while their tab is hidden.
- Sign-in, lost password, password change and email verification have
  their own limit, which applies to every account.

## 0.58.1

Released 29 December 2026.

### Users

- The menu icon on My Devices shows again. The icon file's address now
  changes with its contents.
- The landing page photo fills the first screen, with its own crop for
  phones and tablets.

## 0.58.0

Released 29 December 2026.

### Users

- Changing the email address needs the current password. The old address
  is told, and changes are limited per day.
- Password reset links are tied to the account's current address. A reset
  cancels a pending address change.
- Two accounts cannot hold the same address.
- My Devices moves into the account menu. Delete is in the device edit
  form.
- A Privacy Policy update, with a site notice before it takes effect.

### Operator

- `scripts/backfill-addresses.js` sets each account's address list and
  builds its unique index. It is a test run unless given `--apply`.
- The add-in sends presence messages on `presence/<user>/<install>`.
  `scripts/add-presence-topic.js` adds the topic for existing accounts.
- State reports skip unchanged values, and each device has an ordered,
  capped queue.
- Admin, Scheduled tasks lists each task with its run history. Statistics
  and Unused accounts are counted by scheduled tasks, so the pages open at
  once. Admins are told of failed runs.
- A report and a paced task for unused accounts. New deletions stay off
  until switched on.

### Settings

New, both off by default: `RECORD_ADDIN_VERSIONS` records add-in
versions, and `EMAIL_DUPLICATE_INSTALLS` emails when two copies of one
install replace each other.

## 0.57.1

Released 28 December 2026.

### Users

- Password reset, email verification, API sign-in, the OAuth token
  endpoint, device updates and Alexa commands accept only text of the
  expected shape for the values they look up.

## 0.57.0

Released 27 December 2026.

### Users

- A new design across every page, with light and dark themes. Pages fit a
  320 px screen.
- My Devices has one toolbar for search, type, sort and view.
- A help centre with search, flow examples to copy or download and a
  getting-started checklist. It replaces the old documentation page.
- The site and help in 17 languages, each with its own addresses, such as
  `/de/`. Account emails use the account's language.
- A new privacy notice.
- Account linking always asks for the password.

### Operator

- A job deletes accounts unused for two years after warning emails. It is
  included but not scheduled.
- `scripts/export-account.js` exports one account's data.
- Email addresses and one-time codes are kept out of the logs.

## 0.56.0

Released 25 December 2026.

### Users

- The site in 16 languages, replacing the Google Translate widget. The
  language comes from the browser, or from the choice in the footer, which
  is saved to the account.
- The privacy policy and terms of service are shown in the visitor's
  language, with a link to the English text, which is binding.
- Account linking pages, emails and server messages are translated.
- The home and about pages no longer show user and device counts.

### Operator

- Pages in a visitor's language stay out of shared caches.
- Bootstrap is served from the app instead of a CDN.
- `.env.template` and `.ghomejwt.example` are removed from the
  repository.
- [ADR 0001](docs/decisions/0001-site-languages.md) explains how the site
  picks and shows languages.

## 0.55.2

Released 25 December 2026.

### Users

- Linking or relinking the Alexa skill sends the account's device list to
  Alexa.
- Not found and error pages use the site's layout.
- A reworked header menu, with a light, dark or system theme choice.

### Operator

- Google requests and Alexa skill linking are rate limited per account.
  Before sign-in, failed authentications are limited per address.
- The log warns when every visitor seems to come from one private address,
  which means the proxy hides client addresses.
- The admin sync page is renamed "Sync devices to Alexa and Google".

## 0.55.1

Released 25 December 2026.

### Users

- Device names may contain apostrophes.
- Device issues show as a "Needs review" chip, with the details in the
  edit form.
- The site follows the device's light or dark setting.

### Operator

- Admins can resend device lists to Alexa and Google from the admin pages,
  with a dry run first. The command-line resend and repair scripts are
  archived.
- The Home Graph key and icons are read from the app folder, whatever the
  working directory.

### Settings

New: `TRUST_PROXY` sets which proxies may give the client address. One
proxy is trusted by default.

## 0.55.0

Released 24 December 2026. This release has no tag.

### Users

- Adding, changing or deleting a device tells Alexa and Google, so
  discovery does not need to be run again.
- Discovery lists the base Alexa interface on every device, so Alexa finds
  new devices.
- Devices are checked against Amazon's and Google's specifications when
  saved. Devices saved before keep working.
- Changing the password while signed in asks for the current password.
- Usernames and email addresses are compared ignoring letter case, and an
  address used by another account is refused.

### Operator

- A Node.js 26 image that runs as the unprivileged `node` user. Files
  mounted into the container must be readable by uid 1000.
- Current dependencies, including Mongoose 9, Express 5 and mqtt 5.
- Alexa token handling and event delivery follow Amazon's documentation.
  An account is unlinked only when Amazon reports the skill disabled.
- Browser requests that change data are accepted only from this site.
  Session cookies are HttpOnly and SameSite=Lax.
- Credentials are redacted from the logs at every level.
- `scripts/create-account-indexes.js` creates case-insensitive unique
  indexes for usernames and email addresses (`--dry-run` first).
- Encrypted backup and restore-test scripts in `scripts/backup/`.
- An admin statistics page.
- A test suite, run with `npm test`.
- Data written by this release stays readable by 0.54, so the previous
  image can be rolled back to.

## Earlier releases

Releases before 0.55.0 have no notes here. Their changes are in the commit
history and the git tags.
