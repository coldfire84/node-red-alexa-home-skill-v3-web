# Add-in versions and availability

Add-in 0.5 and later keep a retained availability message per install on
`availability/<username>/<installId>` while connected. Before 0.60 the
topic was `presence/`; only 0.5 pre-releases used it, and the web app no
longer reads it. The web app reads it for two things:

- **Connected now** on the statistics page: installs connected, by version
  group, counted in memory only. Always on.
- **The version group per account**: `accounts.addInVersion` (`0.5.x`,
  `later`, `pre-release` or `unknown`, never the version as sent) and
  `accounts.lastPresenceAt`. Accounts with recent Node-RED activity and no
  recent `lastPresenceAt` show as "No recent version recorded": mostly older
  add-ins, but also 0.5 accounts whose report was not recorded. Writes are
  limited per account (at most one an hour for the same group) in memory.
  **From 5 January 2027 (the flag `notice-recording`).**

## The settings

Two feature flags turn these on from 5 January 2027, when Privacy Policy
revision 3 takes effect; nothing needs to be set. See [Settings](settings.md).

| Flag | What it does |
|---|---|
| `notice-recording` | Records the version group per account (and the bridge records and account history). Before the date, nothing is recorded. |
| `duplicate-bridge-emails` | Emails an account's owner when two copies of one of its Node-RED bridges keep replacing each other. Before the date, these cases are only counted. |

The latest add-in release, the oldest supported one and known problems
are in `src/config/add-in-releases.json`.

## Two copies of one install

Two copies of one install (a restored backup, a copied folder) share its
MQTT client ID, so the broker keeps dropping one for the other. The broker
does not publish the dropped copy's Last Will, so availability alone stays
"online". Each availability message carries a `runId`, new each time Node-RED
starts. One runId, another, then the first again (A, B, A) on one install
within 30 minutes opens an incident (in memory); 15 minutes without a
change close it. A, B, C, A is not one.

With `duplicate-bridge-emails` on, the owner gets one email per incident
("Two copies of your Node-RED are using the same connection to {{brand}}
and keep replacing each other. Stop or disable the copy you no longer
use."), at
most one every 7 days per account, only to an active account with a
verified address, and at most 50 a day across the site (a counter per UTC
day in `dailycounts`). The account keeps `duplicateInstallNotice.reservedAt`
while it is being sent and `sentAt` once it was, so a restart or a second
web process does not send it again. A send that may have reached the mail
server counts as sent and is not tried again. Service analytics, under
Checks, shows the counts. From 0.58 the privacy notice describes the
version group, the last connection time and these emails.

Turn both settings on only once that notice has taken effect, on its
effective date (`src/services/privacy-notice.js`). Turning them off stops
new writes; fields already written stay until the account is deleted.

When a new add-in release line ships (for example 0.6), add it to
`RELEASE_LINES` in `src/services/presence-format.js`; until then its
versions count as `later`.

## Before release: the availability topic for existing accounts

The broker grants availability through the `availability/%u/+` pattern
ACL (write only, `acc: 2`; the go-auth MongoDB backend reads the `acls`
collection, not the topics documents). The web app writes that pattern at
start-up and includes `availability/<username>/+` at the end of new topics
documents, so its own lists stay consistent. For existing deployments, once
0.60 has started, run inside the web app container:

```
node scripts/add-availability-topic.js           # dry run: counts only
node scripts/add-availability-topic.js --apply   # add the entry
```

It adds the one entry to the end of each account's list (after
`notification/`, so `scripts/add-notification-topic.js` must have run),
changing nothing else; the `presence/` entry stays, so a rollback to 0.59
finds its lists. It never writes to `acls`, and says whether the pattern is
there yet. Running it again changes nothing. A topics document belongs to
the account whose `topics` field refers to it; one shared by several
accounts is left alone and counted, as are accounts whose document is
missing. Output is counts only. Take a backup first, and check the dry-run
counts before `--apply`.

`scripts/add-presence-topic.js` gave the documents their `presence/`
entry before 0.60. 0.62 retires `presence/` and replaces that script with
`scripts/remove-presence-topic.js`: [Housekeeping in 0.62](housekeeping-0.62.md).

## Checks after release

The statistics page (Diagnostics, Node-RED) shows the broker's answer to each
of the web app's subscriptions (`state/#`, `response/#`,
`availability/+/+`, `availability/platform`); the log has the same lines
(`[MQTT] Subscription to ...`). Health now shows connected clients only
while the availability subscription is granted, and is over its limit when
the broker refuses it.
