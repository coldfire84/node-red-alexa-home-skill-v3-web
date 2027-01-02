# Bridges

A bridge is a user's Node-RED running add-in 0.5 or later. Each one keeps a
retained message on `availability/<username>/<installId>` while it is
connected. The add-in calls the last topic level its install ID; the web
stores it as the bridge ID. From 5 January 2027 (the flag
`notice-recording`, see [Settings](settings.md)) the web keeps one
record per bridge in the `bridges` collection
(`src/services/bridges.js`):

- the bridge ID, the add-in version (as sent, when it is a plain version
  string, else `unknown`), how many devices it lists (never the ids), a
  12-character hash of its run id, its status (`online`, `offline` or
  `unknown`), since when, its online periods of the last 30 days (at most
  60), first seen and last online;
- one record with bridge ID `legacy` when an add-in 0.4 or earlier answers
  for the account, with when it last did.

My Devices shows them. The early-answer rules for offline bridges and
devices (the flag `fast-answers`) read the offline and `legacy` records at start.

## How the status is kept

- An online message updates the record. `since` stays while the bridge
  was online with the same run, so a broker restart does not reset it.
- An empty message (the add-in's clean close or its Last Will) sets
  offline. Nothing else does.
- At most one write per bridge every 30 seconds. A change inside that
  window is held in memory and the latest one written when it ends.
- Writes are paced at 50 a second, so the retained replay after a web or
  broker restart does not load MongoDB.
- Two minutes after the availability subscription is granted, bridges
  stored as online that were not in the replay become `unknown`, since the
  web lost the broker. My Devices shows them as "Status unknown". The next
  online message clears it.
- An account has at most 20 bridges, and at most 20 waiting to be
  written. A new one past that is refused and counted (`refusedCap` in
  the summary).
- Every record has `expireAt`: 90 days after it went offline or unknown.
  A daily job (also 5 minutes after start) moves it on for online bridges while the web is connected
  to the broker, drops online periods older than 30 days, and removes
  records whose account id is in `deletedaccounts`. A TTL index removes
  expired records. Pages and the export show only the last 30 days.
- If the TTL index cannot be created at start, nothing is recorded and
  the log says so at error level.

## What My Devices shows

The Node-RED panel on My Devices lists the account's bridges in the order they were first seen, named "Bridge"
and the first 4 characters of the bridge ID (`src/services/bridge-view.js`). Each row shows the status in words,
the add-in version, the device count and the first-seen date.

- A bridge offline for less than 2 minutes shows as Unknown, checking, so a Node-RED restart does not show as
  offline.
- An offline bridge gets the line "Alexa and Google Home cannot reach your devices until Node-RED reconnects."
  with a link to the help article about a disconnected node.
- An account with only an older add-in shows one row, "Older add-in", with a line asking to update.
- A bridge on a version older than the latest in `src/config/add-in-releases.json` shows an update line.
- The connection history opens from the panel header: the last 7 days, gaps under 2 minutes joined.
- Before the records start, the panel shows only when Node-RED was last seen.

## Switching it on

1. The privacy notice text that describes bridge records must be in force
   (`EFFECTIVE` in `src/services/privacy-notice.js`).
2. The flag `notice-recording` turns the records on at 00:00 UTC on that
   date. No restart is needed. The indexes are created at start.
3. Check: after a few minutes, `db.bridges.countDocuments({status: 'online'})`
   is above 0, and the web log has no `[Bridges]` warnings.
4. My Devices of an early-access account with add-in 0.5 lists its bridge as online.

## Switching it off, and rollback

Set `FLAG_OVERRIDES=notice-recording=off` and restart (this also stops
account history and the add-in version group). Nothing more is written; records
expire within 90 days, or drop the collection: `db.bridges.drop()`.

Rolling back to 0.61.x leaves the collection in place. 0.61 does not know
it, so while rolled back:

- a copy request needs the account's records by hand:
  `mongoexport --db=<db> --collection=bridges --query='{"accountId":{"$oid":"<account id>"}}'`
- a deletion request needs them removed by hand:
  `db.bridges.deleteMany({accountId: ObjectId("<account id>")})` and
  `db.bridges.deleteMany({username: "<username>"})`.

Run both once on the local test stack before release.

## Account deletion

The deletion drops held changes and fences the account for an hour, removes
the records by account id and by username, waits for a write already under
way, and removes them again after the account record has gone. A message
that arrives later finds no account and writes nothing.
