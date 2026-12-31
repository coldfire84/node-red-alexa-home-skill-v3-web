# Housekeeping in 0.62

Four changes on the broker and the host: the broker log level, the retired
`presence/` topic, Docker logs kept for less than 30 days, and one quiet
window for the restarts they need. Steps marked **(owner, sudo)** need root
on the host. Placeholders: `<compose-dir>` is the folder with the Compose
file, `<broker-config-dir>` the folder with the broker's `mosquitto.conf`.
The container names are the ones the other operations pages use (`red`
for the web app, `mosquitto` for the broker).

## Broker log level

The broker logged every message type (`log_type all`) and go-auth logged
each access check (`auth_opt_log_level debug`). Both cost disk, and the
lines hold usernames and client addresses for the whole log period. From
0.62:

```
log_type error
log_type warning
log_type notice
auth_opt_log_level warn
```

Notices keep connections and disconnections, for diagnosis. go-auth at
`warn` still logs failures. `test/broker/mosquitto.conf` is the same
configuration without TLS and secrets.

Mosquitto reloads `log_type` on SIGHUP, so that part needs no restart.
go-auth reads its options when the plugin loads, so its level changes at
the next broker restart, in the quiet window below. The broker permission
suite checks that a SIGHUP with a changed `log_type` keeps connected
clients connected, with their access (`test/broker/reload.js`).

### Steps

1. Back up the configuration. If the `auth_opt_` lines are in a separate
   file (an `include_dir` file, for example), back that up too. If the
   files are owned by root, this and the next step are the owner's
   **(owner, sudo)**.

   ```
   cp -p <broker-config-dir>/mosquitto.conf <broker-config-dir>/mosquitto.conf.bak-<date>
   ```

2. Replace `log_type all` with the three `log_type` lines above. Set
   `auth_opt_log_level warn` where the `auth_opt_` lines are.
3. Note the broker's start time:
   `docker inspect -f '{{.State.StartedAt}}' mosquitto`.
4. Reload: `docker kill -s HUP mosquitto`.

### Checks

- `docker inspect -f '{{.State.StartedAt}}' mosquitto` shows the same time
  as before: the broker did not restart.
- `docker logs --since 5m mosquitto 2>&1 | grep -c 'Received PINGREQ'` is 0
  a few minutes after the reload (debug lines are gone). Lines such as
  `New client connected` still appear when a client connects.
- `docker logs --since 5m mosquitto 2>&1 | grep -c 'disconnected'` shows no
  burst after the reload.
- Admin shows the web app's broker subscriptions granted, as before. A
  command to one Alexa and one Google test device works.

A check that reads debug lines, such as the sampling in
[Broker access for accounts](broker-acls-0.60.md), needs `log_type all`
while it runs: set it, send SIGHUP, sample, set it back, send SIGHUP.

### Rollback

Restore the backup and run `docker kill -s HUP mosquitto`. If the broker
has restarted with the new go-auth level, restore that file too and
restart the broker (`docker compose restart mosquitto` in `<compose-dir>`)
in a quiet hour: every Node-RED connection drops and reconnects.

## Retired presence entries

`presence/<username>/+` was the add-in's availability topic before 0.60.
Add-in 0.5 and the web app use `availability/`, and nothing publishes or
reads `presence/`. From 0.62 the web app:

- no longer writes the `presence/%u/+` pattern at start-up,
- no longer lists `presence/<username>/+` in new topics documents,
- reports a `presence/%u/+` document still in `acls` as retired, not as
  wide. Admin, Statistics shows **Narrow (retired presence ACL left: run
  scripts/remove-presence-topic.js)** under Broker access for accounts, and
  the start-up log has `[MQTT] The retired presence/ ACL is still in acls`.

`scripts/remove-presence-topic.js` removes what older releases left. Its
output is counts only.

### Order

1. Take the usual backup and deploy 0.62 with the release routine.
2. Optional: restore the backup on the local test stack and run steps 3
   to 5 there first.
3. Dry run, inside the web app container. Nothing is changed:

   ```
   docker compose exec red node scripts/remove-presence-topic.js
   ```

   It counts the `presence/%u/+` documents in `acls`, the topics
   documents with the entry, those already without it, accounts that share
   a topics document (left alone) and accounts whose document is missing.

4. Apply:

   ```
   docker compose exec red node scripts/remove-presence-topic.js --apply
   ```

   It deletes every `presence/%u/+` document in `acls` (`acc: 2` since
   0.60, and `acc: 3` if one was never narrowed), and takes the
   `presence/<username>/+` entry out of each account's topics document.
   No other entry is removed or reordered. A document shared by several
   accounts, or referred to by none, is left alone.

5. Run `--apply` again. It reports `Presence pattern documents deleted: 0`
   and `Presence entry removed: 0`.
6. Admin, Statistics, after Refresh: Broker access for accounts is
   **Narrow**.

Before the release, run the broker permission suite on the release commit
(`npm run test:broker`, on a machine with Docker or Podman). It seeds its
own broker and database as 0.59 left them, runs `--apply`, and expects
every `presence/` row of the matrix to be refused in every state.

Between the deploy and `--apply`, a verification or topic reset for an
account whose document still has the entry saves a new document with the
0.62 list. The old document stays; it is harmless.

### Rollback

- To keep 0.62 and put the entries back:

  ```
  docker compose exec red node scripts/remove-presence-topic.js --rollback
  docker compose exec red node scripts/remove-presence-topic.js --rollback --apply
  ```

  The first is a dry run. The second puts the entry back where 0.61 lists
  it (after `message/<username>/#`, or at the end of a list without it)
  and writes `presence/%u/+` with `acc: 2`, as 0.61 start-up does.
  Running it again changes nothing.
- To roll back to 0.61: run `--rollback --apply` first, then switch the
  image as usual. 0.61 start-up writes the pattern again, and its
  verification and topic reset find the documents with the 0.61 list. No
  client publishes on `presence/`, so nothing is lost in between.

## Docker logs kept for less than 30 days

The privacy notice says logs are kept for up to 30 days. Docker's
json-file driver limits logs by size only, so it cannot keep that
promise. journald can: with daily journal files and an age limit, every
entry goes before it is 30 days old. journald deletes whole files, so an
entry can be up to MaxRetentionSec plus MaxFileSec old when its file
goes. MaxFileSec=1day with MaxRetentionSec=28day keeps every entry under
29 days; 29day is the most that stays under 30.

If the host already runs with these settings, do the checks only.

### Steps

1. **(owner, sudo)** Back up journald's configuration and set the limits in
   a drop-in file, which leaves `journald.conf` as the distribution ships
   it:

   ```
   sudo cp -p /etc/systemd/journald.conf /etc/systemd/journald.conf.bak-<date>
   sudo mkdir -p /etc/systemd/journald.conf.d /var/log/journal
   sudoedit /etc/systemd/journald.conf.d/90-retention.conf
   ```

   ```
   [Journal]
   Storage=persistent
   MaxFileSec=1day
   MaxRetentionSec=28day
   SystemMaxUse=<size cap, for example 5G>
   SystemKeepFree=<space to leave free, for example 10G>
   ```

   Then `sudo systemctl restart systemd-journald`. SystemMaxUse is a size
   cap: when 28 days of logs do not fit, journald deletes the oldest files
   sooner, which keeps less than 28 days. Size it from the daily growth
   (`journalctl --disk-usage` on two days running), with room to spare.

2. Back up the Compose file:

   ```
   cp -p <compose-dir>/docker-compose.yaml <compose-dir>/docker-compose.yaml.bak-<date>
   ```

   Give each service:

   ```yaml
       logging:
         driver: journald
         options:
           tag: <service name>
           mode: non-blocking
   ```

   `mode: non-blocking` stops a slow journal from holding up a container's
   writes to stdout; lines can be dropped instead when its buffer is full.

3. `docker compose up -d` in `<compose-dir>`, in the quiet window below. It
   recreates every container, the broker included. The json-file logs of
   the old containers go with them.

### Checks

- `docker inspect -f '{{.HostConfig.LogConfig.Type}}' <container>` is
  `journald` for each container.
- `docker logs --since 5m <container>` still works for each container.
- `journalctl CONTAINER_NAME=<container> --since -5min` shows lines.
- **(owner, sudo)** `sudo journalctl --disk-usage` and `df -h /`, daily for
  the first week, to see the growth.
- After 31 days, and again after any rollback: `journalctl -o short-iso |
  head -1` shows an entry less than 30 days old.

Other log stores: nginx writes its access log to stdout here, so journald
holds it. A log file on the host outside Docker (for example a broker
`log_dest file`) needs a logrotate rule of its own. **(owner, sudo)** List
them with `sudo find /var/log <compose-dir> -name '*.log' -mtime -2`, and
for each add a file in `/etc/logrotate.d/`:

```
/path/to/file.log {
    daily
    rotate 29
    maxage 29
    missingok
    notifempty
    compress
}
```

### Rollback

1. **(owner, sudo)** Remove the drop-in file (or restore the
   `journald.conf` backup) and run `sudo systemctl restart
   systemd-journald`.
2. Restore the Compose file backup and run `docker compose up -d`, in a
   quiet hour.
3. **(owner, sudo)** journald keeps the container lines it already holds:
   `sudo journalctl --vacuum-time=29d`, daily, until they are gone, then
   the `journalctl -o short-iso | head -1` check.

## One quiet window for the restarts

A broker restart drops every Node-RED connection, and the broker keeps no
retained messages over a restart. What recovers by itself: the web app
publishes `availability/platform` and the device-list notifications again
when it reconnects; add-in 0.5 publishes its availability again and sends
its state after a random 0 to 30 s; go-auth's cache starts empty, so each
reconnect checks MongoDB once.

When: the quietest hour of the last 30 days, which Admin, Service
analytics, Traffic names, once 0.62 has two weeks of counts. Until then,
an hour the owner picks.

### In the window, in order

1. Back up the broker configuration, the Compose file and `.env` (mode
   0600). **(owner, sudo)** Back up journald's configuration.
2. Rotate the service account's password: steps 1 and 2 of "The service
   account's password" in [The admin role](admin-role.md). Its step 3 is
   replaced by step 5 here.
3. Set `auth_opt_log_level warn`, if not done yet.
4. Switch the logging driver, if not done yet (above).
5. `docker compose up -d` in `<compose-dir>`. It recreates the broker, the
   web app and the others. That also ends the old password's cache entry
   at the broker and every old broker session.

### Checks after

- `docker logs --since 10m mosquitto 2>&1 | grep -c 'New client connected'`
  climbs over the next minutes as Node-RED installs reconnect.
- `docker logs --since 10m red 2>&1 | grep 'Subscription to'` shows each of
  the web app's subscriptions granted, and Admin shows the service online.
- A command to one Alexa and one Google test device works, and the state
  reaches My Devices.
- The Docker log checks above.

Rotating the password outside a window leaves the old password valid at
the broker until its auth cache entry expires, and old connections open
until they drop. Do that only if the owner chooses it.
