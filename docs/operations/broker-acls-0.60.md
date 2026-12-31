# Broker access for accounts (0.60)

Before 0.60 each account could read and write every topic under its own
name: `command/`, `message/`, `state/`, `response/` and `presence/`
(one `acc: 3` document per pattern in `acls`). Nothing the add-ins do
needs that. An account could publish its own commands, retained too, and
add-in 0.4 acts on a retained command every time it reconnects. From 0.60
accounts get only what the add-ins use:

| Topic               | Accounts may             | Documents in `acls` |
| ------------------- | ------------------------ | ------------------- |
| `command/%u/#`      | read and subscribe       | `acc: 1`, `acc: 4`  |
| `message/%u/#`      | read and subscribe       | `acc: 1`, `acc: 4`  |
| `state/%u/#`        | publish                  | `acc: 2`            |
| `response/%u/#`     | publish                  | `acc: 2`            |
| `presence/%u/+`     | publish (no longer read) | `acc: 2`            |
| `notification/%u/#` | read and subscribe       | unchanged (0.59)    |
| `availability/%u/+` | publish (retained, Will) | `acc: 2` (new)      |
| `availability/platform` | read and subscribe   | `acc: 1`, `acc: 4` (new, no `%u`) |

go-auth grants a check when a document has the access value asked for, or 3. So `acc: 1` plus `acc: 4` is read only, and `acc: 2` alone is write
only. The service account is a superuser and is not affected, so Alexa
and Google are not affected either.

What the add-ins do, checked against a local broker of the same versions
(Mosquitto 1.6.14, go-auth 1.9.1):

- Add-in 0.4 subscribes to `command/` and `message/` and publishes on
  `state/` and `response/`. Nothing it does is refused.
- Add-in 0.5 subscribes to `command/` and `notification/`, and publishes
  on `state/`, `response/` and `availability/` (retained, with a retained
  Last Will). It never reads its own `availability/` topic. Nothing it
  does is refused.

`availability/` is new in 0.60: the 0.5 pre-releases published the same
message on `presence/`, which 0.60 no longer reads. It never had an
`acc: 3` document. `presence/%u/+` keeps its narrow document so the
narrowing below and a rollback to 0.59 work as before; a later release
removes it.

From 0.62 `presence/` is retired and its documents are removed, and the
broker no longer logs the debug lines the sampling below reads
(`scripts/remove-presence-topic.js` removes the documents).

`availability/platform` is the service's own retained availability
message (see [Availability in 0.60](availability-0.60.md)). The two
documents have no `%u`, so every account may read and subscribe to it,
and no account may publish it; only the service account, a superuser,
does. It has two levels, so no account's `availability/%u/+` reaches it,
whatever the username (an account named `platform` gets
`availability/platform/<install>`, three levels). No topics document
lists it.

Someone's own MQTT client that uses the account password to watch
`state/` or to send commands stops working. That is intended.

## Before the release

Run the broker permission tests on the release commit, on a machine with
Docker or Podman:

```
npm run test:broker
```

They start the production broker image with its configuration (no TLS)
and a test database, seed them through the app's own code and these
scripts, and check every row of the permission matrix before narrowing,
after `--apply` and after `--rollback --apply`. Every row must pass.
See [test/broker](../../test/broker/README.md).

## In two steps

1. **The deploy.** At start-up 0.60 writes the narrow documents beside the
   old `acc: 3` ones. It never deletes any. Access is the union of both,
   so nothing changes for accounts yet, and rolling the image back to 0.59
   is safe.
2. **The script.** `scripts/narrow-broker-acls.js --apply` removes the
   `acc: 3` documents. Access narrows within the broker's ACL cache time
   (30 s).

Admin, Statistics, Node-RED shows **Broker access for accounts**:
**Narrow** once step 2 is done, **Wide** before it or while any other rule
still gives accounts more. A document in `acls`, or an entry in an
account's own list, that lets accounts publish on `availability/platform`
or on another account's `availability/` topic also counts as wide. It also shows **Superusers with an MQTT
password, other than the service account**. The website's admin flag is
the broker's superuser flag, so such an account has unrestricted broker
access. Keep it at 0.

## Before you run it (optional, read only)

The mosquitto log keeps only about 12 minutes. To find out whether anyone
relies on the old access, sample it every 10 minutes for a day:

```
docker logs --since 10m mosquitto 2>&1 | grep -cE "^[0-9]+:[[:space:]]+(state|response|presence|availability)/"
docker logs --since 10m mosquitto 2>&1 | grep -v "from NRSmartHome_" | grep -cE "Received PUBLISH .*'(command|message)/"
```

Mosquitto 1.6 logs each subscription filter on its own line after
`Received SUBSCRIBE`; the first line counts the filters on these four
trees (the web app subscribes to `state/#`, `response/#`,
`availability/+/+` and `availability/platform` only when it connects;
0.59 subscribed to `presence/+/+` instead). The second counts publishes on
`command/` and `message/` from clients other than the web app (its client
ids start with `NRSmartHome_`). Anything above 0, beyond the web app's own
subscriptions, means someone's own client uses today's access. Do not copy
usernames out of the log.

## Run it

Inside the running web app container, which has the app's `.env`,
database and MQTT settings:

```
node scripts/narrow-broker-acls.js            # dry run: counts only
node scripts/narrow-broker-acls.js --apply    # narrow
```

1. Run the dry run. It prints counts only: no usernames, ids or topics.
   It connects to the broker as the service account with a client id of
   its own (the web app stays connected), listens for retained messages
   for a few seconds, and publishes nothing.
2. Check:
   - **Read and write pattern documents (acc 3)**: 5 before, 0 after.
   - **Narrow pattern documents missing**: 0 once 0.60 has started
     (`availability/%u/+` among them, which has no `acc: 3` document).
   - **Other documents that give accounts wider access** and **Of those,
     giving wider access** (accounts with their own ACL list): narrowing
     does not change these. Review them by hand.
   - **Superuser accounts with an MQTT password, other than the service
     account**: for the record; `--apply` warns when it is above 0.
   - **Retained ... messages** by kind.
3. Run `--apply`. In this order:
   1. It writes any missing narrow documents.
   2. It deletes the five `acc: 3` documents.
   3. It waits for the ACL cache (`BROKER_ACL_CACHE_SECONDS`, 30 by
      default, plus 5 s).
   4. It handles retained messages, at most 50 a second. On `command/`
      and `message/` it publishes a retained `{}` over them. Never send
      an empty message on `command/` or `message/`: add-in 0.4 reads
      every message there with `JSON.parse` and Node-RED stops on an
      empty one. `{}` matches no device and carries no alert, and add-in
      0.5 ignores retained commands. Messages already `{}` are left
      alone. Retained `state/` and `response/` messages are left as they
      are (the report counts them): Node-RED keeps publishing there while
      the script runs, and a clear after the scan would erase a newer
      message. Accounts can no longer read them, so they do no harm.

   Only in a coordinated maintenance window, when a retained `state/` or
   `response/` message must go, add `--clear-state`: it also clears them
   with an empty retained message. A retained update a client publishes
   during the run can then be lost, and nothing brings it back.

   It refuses, and changes nothing, if the broker cannot be reached, the
   service account (`MQTT_USER`) is not a superuser, or another
   `--apply` or `--rollback --apply` is running. The two take one lock (a
   document in `scriptlocks`), given back when the run ends, so they never
   overlap; a lock left by a run that died is taken over after 30 minutes,
   and the run that takes it over says so. Before each change a run checks
   that it still holds the lock with a lease that has not run out, so a
   run that stalled for longer than that stops with `this run no longer
   holds the lock` before it changes anything more. Run a dry run then, to
   see where the documents stand, before running again. If the broker
   stops taking messages part way through step 4, the access change is
   already done: run `--apply` again to handle the rest. Running it again
   changes nothing more.

4. Watch the mosquitto log for an hour for `Denied PUBLISH` and refused
   subscriptions from accounts, and the Admin statistics page for
   **Narrow**.
5. Check one account with add-in 0.4 and one with 0.5: a command from
   Alexa or Google works, and state reaches the portal.

## The way back

Either of these restores the old access, without a broker restart:

- `node scripts/narrow-broker-acls.js --rollback` (dry run), then
  `--rollback --apply`. It writes the five `acc: 3` documents first, then
  deletes the narrow ones of those five kinds. `notification/` and
  `availability/` are left as they are: neither had an `acc: 3` document,
  so deleting theirs would take access away rather than give it back. Retained
  messages that were cleared stay cleared, which is harmless. Running it
  again changes nothing. A later start of 0.60 writes the narrow documents
  again beside them, which changes nothing.
- Rolling the image back to 0.59.0: its start-up writes the `acc: 3`
  documents again. Narrow documents left behind are harmless.
