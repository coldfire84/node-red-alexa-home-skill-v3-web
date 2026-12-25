# Archived maintenance scripts

One-off scripts kept for reference and possible future use. They are not
part of the usual operation of the service.

- `resend-device-lists.js`: sent each recently active account's full device
  list to Alexa (AddOrUpdateReport) and Google (Request Sync), so devices
  changed before change notifications existed reached both. Replaced by
  Manage, Resend device lists in the web app (superuser only), which runs
  inside the app and refreshes expired Alexa tokens through the app's own
  per-account queue. The script only reads Alexa tokens: an account whose
  token has expired is reported as outstanding.
- `repair-devices.js`: repaired device records saved before the device
  rules existed (see the comments at the top of the script).

Both run inside the app's container, from any directory, and read the app's
`.env` (database and Login with Amazon settings) and `ghomejwt.json` (the
Home Graph key) from the app folder at run time. They contain no keys or
passwords. Each prints its usage, options and exit statuses at the top of
the file; output is counts only.
