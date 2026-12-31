# Availability messages (0.60)

From 0.60 the service and add-in 0.5 each keep a retained MQTT message
that says they are connected and serving. The design is in
[docs/design/0.60-availability.md](../design/0.60-availability.md).

| Topic | Published by | Message |
| --- | --- | --- |
| `availability/<username>/<installId>` | add-in 0.5 and later, one per install | its online message while connected; cleared (an empty retained message) on a clean close and by its Last Will |
| `availability/platform` | the web app only, as the service account | `{"schema":1,"status":"online","since":"<ISO time>"}` or `{"schema":1,"status":"offline"}` |

The add-in topic was `presence/` before 0.60. Only 0.5 pre-releases used
it; 0.60 no longer subscribes to it. Add-ins 0.4 use neither topic and
behave as before. 0.62 removes `presence/` from the broker's records:
[Housekeeping in 0.62](housekeeping-0.62.md).

## What the web app does

- **online** once the broker has granted `state/#` and `response/#` on
  the current connection (a grant after a retry counts) and the database is
  connected. `since` is when that began.
- **offline** as the Last Will of its MQTT connection, on `SIGTERM` (a
  deploy, `docker compose stop`), and while the database is disconnected.
  On `SIGTERM` it waits at most 2 s for the broker to acknowledge it, then
  closes the connection.
- It also subscribes to `availability/platform`. If it reads `offline`
  or an empty message while it is ready, it publishes `online` again, so
  a late Last Will of an earlier process does not stick.
- Add-ins 0.5 hold state while the message says `offline` and send the
  latest state of the devices that changed once it is `online` again,
  spread over 30 s. No message, or an empty one, counts as online.
- The broker keeps no retained messages across its own restart. After one
  the web app publishes `online` again when it reconnects.

Admin, Statistics, Health shows the message as this web process last
published it.

## Deploy

Before the release, run the broker permission tests on the release
commit (`npm run test:broker`, see [test/broker](../../test/broker/README.md)):
every row must pass in all three states.

1. Deploy 0.60 as usual. At start-up it writes the `availability/%u/+`
   pattern (write only) and the two `availability/platform` documents (read
   and subscribe for every account). See
   [Broker access for accounts](broker-acls-0.60.md).
2. Add the entry to existing topics documents (dry run first):

   ```
   node scripts/add-availability-topic.js
   node scripts/add-availability-topic.js --apply
   ```

3. Check Admin, Statistics: Health says **online since** a time after the
   start, and Diagnostics shows `availability/+/+` and
   `availability/platform` granted.

## Rollback to 0.59

0.59 never publishes `availability/platform`, so the `offline` that 0.60
leaves when it stops would stay, and add-ins 0.5 would keep holding state.
The rollback therefore clears it once 0.59 is taking state: the platform
repository's `switch-web-image.sh --from 0.60.0 --to 0.59.0
--clear-availability` waits for 0.59 to log its `state/#` subscription
grant, publishes an empty retained message there as the service account,
and checks with a fresh subscription that nothing is retained. If it says
`NOT cleared`, fix the cause and run it with `--from 0.59.0 --to 0.59.0
--clear-availability` (the same tag changes no image): until then add-ins
0.5 hold their state. The full order is in the Rollback section of
[account-linking-0.60.md](account-linking-0.60.md).

Release note: rolling back to 0.59 loses only the statistics and the
version view of 0.5 add-ins (0.59 reads `presence/`, which 0.5 no longer
publishes). Commands, responses and state work as before, for 0.4 and 0.5
add-ins. The `availability/` documents left in `acls` are harmless.
