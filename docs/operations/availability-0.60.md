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
behave as before. 0.62 removes `presence/` from the broker's records
(`scripts/remove-presence-topic.js`).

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
