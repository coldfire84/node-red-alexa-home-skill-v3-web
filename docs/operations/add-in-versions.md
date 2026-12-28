# Add-in versions and presence

Add-in 0.5 and later keep a retained presence message per install on
`presence/<username>/<installId>` while connected. The web app reads it for
two things:

- **Connected now** on the statistics page: installs connected, by version
  group, counted in memory only. Always on.
- **The version group per account**: `accounts.addInVersion` (`0.5.x`,
  `later`, `pre-release` or `unknown`, never the version as sent) and
  `accounts.lastPresenceAt`. Used to find accounts still on older add-ins
  (recent Node-RED activity and no recent `lastPresenceAt`, or an old group).
  **Off unless `RECORD_ADDIN_VERSIONS=1`.**

## The setting

| Variable | Values | Default |
|---|---|---|
| `RECORD_ADDIN_VERSIONS` | `1` to record the version group per account; anything else, or unset, records nothing | unset (off) |

Turn it on only once the privacy notice describes it. Turning it off stops new
writes; fields already written stay until the account is deleted.

When a new add-in release line ships (for example 0.6), add it to
`RELEASE_LINES` in `src/services/presence-format.js`; until then its
versions count as `later`.

## Before release: the presence topic for existing accounts

The broker only lets an account publish under topics in its topics document
or the pattern ACLs. The web app adds the `presence/%u/+` pattern ACL at
start-up and includes `presence/<username>/+` in new topics documents. For
existing documents, run inside the web app container:

```
node scripts/add-presence-topic.js           # dry run: counts only
node scripts/add-presence-topic.js --apply   # add the entry
```

It adds the one entry to the end of each account's list and changes nothing
else; running it again changes nothing. Output is counts only. Take a backup
first, and check the dry-run counts before `--apply`.

## Checks after release

The statistics page (Diagnostics, Node-RED) shows the broker's answer to each
of the web app's subscriptions (`state/#`, `response/#`,
`presence/+/+`); the log has the same lines (`[MQTT] Subscription to ...`).
Health now shows connected clients only while the presence subscription is
granted, and is over its limit when the broker refuses it.
