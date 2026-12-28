# Add-in versions and presence

Add-in 0.5 and later keep a retained presence message per install on
`presence/<username>/<installId>` while connected. The web app reads it for
two things:

- **Connected now** on the statistics page: installs connected, by version
  group, counted in memory only. Always on.
- **The version group per account**: `accounts.addInVersion` (`0.5.x`,
  `later`, `pre-release` or `unknown`, never the version as sent) and
  `accounts.lastPresenceAt`. Accounts with recent Node-RED activity and no
  recent `lastPresenceAt` show as "No recent version recorded": mostly older
  add-ins, but also 0.5 accounts whose report was not recorded. Writes are
  limited per account (at most one an hour for the same group) in memory.
  **Off unless `RECORD_ADDIN_VERSIONS=1`.**

## The settings

| Variable | Values | Default |
|---|---|---|
| `RECORD_ADDIN_VERSIONS` | `1` to record the version group per account; anything else, or unset, records nothing | unset (off) |
| `EMAIL_DUPLICATE_INSTALLS` | `1` to email an account's owner when two copies of one of its Node-RED installs keep replacing each other; anything else, or unset, only counts it | unset (off) |

## Two copies of one install

Two copies of one install (a restored backup, a copied folder) share its
MQTT client ID, so the broker keeps dropping one for the other. The broker
does not publish the dropped copy's Last Will, so presence alone stays
"online". Each presence message carries a `runId`, new each time Node-RED
starts. Two runIds taking turns on one install within 30 minutes open an
incident (in memory); 15 minutes without a change close it.

With `EMAIL_DUPLICATE_INSTALLS=1`, the owner gets one email per incident
("Two copies of your Node-RED are using the same connection and keep
replacing each other. Stop or disable the copy you no longer use."), at
most one a day per account and 50 a day across the site. The account keeps
when it was sent and a hash of the incident (`duplicateInstallNotice`), so
a restart or a second web process does not send it again. Statistics, under
Diagnostics, shows the counts. Before turning it on, check that the privacy
notice covers service emails of this kind (it names verification and
password reset emails).

Turn it on only once the privacy notice describes it. Turning it off stops new
writes; fields already written stay until the account is deleted.

When a new add-in release line ships (for example 0.6), add it to
`RELEASE_LINES` in `src/services/presence-format.js`; until then its
versions count as `later`.

## Before release: the presence topic for existing accounts

The broker grants presence through the `presence/%u/+` pattern ACL (the
go-auth MongoDB backend reads the `acls` collection, not the topics
documents). The web app adds that pattern at start-up and includes
`presence/<username>/+` in new topics documents, so its own lists stay
consistent. For existing deployments, run inside the web app container:

```
node scripts/add-presence-topic.js           # dry run: counts only
node scripts/add-presence-topic.js --apply   # add the entry
```

It adds the pattern ACL if missing, and the one entry to the end of each
account's list, changing nothing else; running it again changes nothing. A
topics document belongs to the account whose `topics` field refers to it;
one shared by several accounts is left alone and counted, as are accounts
whose document is missing. Output is counts only. Take a backup
first, and check the dry-run counts before `--apply`.

## Checks after release

The statistics page (Diagnostics, Node-RED) shows the broker's answer to each
of the web app's subscriptions (`state/#`, `response/#`,
`presence/+/+`); the log has the same lines (`[MQTT] Subscription to ...`).
Health now shows connected clients only while the presence subscription is
granted, and is over its limit when the broker refuses it.
