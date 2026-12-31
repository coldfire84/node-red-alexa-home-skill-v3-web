# Notification topic

From 0.59 the web app publishes notifications for the Node-RED add-in on a
new topic tree, `notification/<username>/`. Add-in 0.5 and later read it;
add-in 0.4 never subscribes to it. The decision is in
[ADR 0003](../decisions/0003-notification-topic.md).

| Topic                                                             | What                                                                                                                | QoS | Retained |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | --- | -------- |
| `notification/<username>/user/<endpointId>` or `.../user/account` | An alert for the person, the same text as on `message/`                                                             | 1   | No       |
| `notification/<username>/system/devices`                          | `{"schema":1,"type":"devices.changed","revision":n,"time":...}`: the account's device-list revision, no device data | 1   | Yes      |

Only the service account publishes on `notification/`. Accounts may read
and subscribe there, nothing else.

## The access rule

The broker reads one pattern for this tree from the `acls` collection,
as two documents:

```
{ topic: "notification/%u/#", acc: 1 }   read: messages are delivered
{ topic: "notification/%u/#", acc: 4 }   subscribe: the subscription is granted
```

go-auth compares access values by equality. `acc: 1` alone refuses the
subscription, `acc: 4` alone delivers nothing, and `acc: 3` would let
accounts publish on the tree. Never write `acc: 2` or `acc: 3` for a
`notification/` topic, or for a wildcard topic such as `#` or `+/%u/#`,
in `acls` or in an account's own `acls` list. If the web app finds one at
start-up, it logs an error and publishes nothing on `notification/` until
the document is removed and the app restarted.

The web app does not write these documents at start-up. The migration
script writes them after it has checked every username.

## Before you run it: check the broker setting

The broker replaces `%u` with the username as it is. A username with a
`/` would reach another account's levels. A username with `+` or `#` is
only safe because Mosquitto refuses every access check for it while
`auth_plugin_deny_special_chars` is `true`, its default.

Check that the broker configuration does not turn it off:

```
grep -rn "auth_plugin_deny_special_chars" /path/to/mosquitto/config
```

No line, or a line with `true`, is correct. If it says `false`, stop and
fix the configuration first.

## Run the migration

Run it inside the running web app container, which has the app's `.env`,
database and MQTT settings:

```
node scripts/add-notification-topic.js           # dry run: counts only
node scripts/add-notification-topic.js --apply   # write
```

1. Run the dry run. It prints counts only, no usernames.
2. Check **Usernames that are not one safe topic level**. It must be 0.
   `--apply` is refused otherwise. If it is not 0, stop and escalate. Do
   not rename an account by hand: its devices, topics document, Node-RED
   credentials and retained messages are keyed by its username. List the
   affected account ids with a read-only query, and remove or migrate them
   only under a written plan.
3. Check **Notification documents that let accounts publish (acc 2 or 3)**
   and **Accounts whose own ACL lets them publish on notification/**. Both
   must be 0. `--apply` is refused otherwise. Remove those entries first.
4. Note **Superuser accounts with an MQTT password, other than the service
   account**. These accounts can publish anywhere on the broker, including
   on `notification/`. The count is for the record; this release does not
   change them.
5. Run `--apply`. It removes any copies of the two documents that
   earlier runs left (the dry run counts them as **Duplicate notification
   pattern documents**; one per access value is kept), writes the two
   documents (with a unique index, so two runs at the same time cannot
   write either twice) and adds
   `notification/<username>/#` to the end of each account's topics
   document. Running it again changes nothing.
6. Wait 30 seconds for the broker's access cache.
7. Check one account with add-in 0.5: Node-RED shows no refused
   subscription, and a device change in the portal reaches it within a
   few seconds. Check one account with add-in 0.4: commands and alerts
   still work.

## The setting

From 0.62 the web app always publishes on `notification/`, and
`NODE_RED_NOTIFICATIONS` is no longer read (see [Settings](settings.md)).
In 0.59 to 0.61 it is on unless it is `0`. With `0`, those releases
publish nothing on `notification/`: no revisions, no clears and no second
copy of alerts. Alerts on `message/` are not affected. While it is `0`,
deleting an account does not clear its retained message either; the
message is replaced when the name is next verified.

## What the web app publishes, and when

- After a device change, with the same short wait as the Alexa and Google
  updates, one retained message per account with its revision.
- At start-up and after every reconnect to the broker, the revision of
  every verified account that has one. The broker loses retained messages
  when it restarts, and this puts them back. The web app reads the
  accounts in one pass and has a bounded number of publishes waiting at a
  time; a reconnect during a pass starts another when it ends.
- A publish the broker does not take is tried again after a few seconds,
  with the wait doubling up to five minutes, while the web app stays
  connected. One due while disconnected is dropped, because the reconnect
  republishes every account. Retries are held in memory only.
- One account's messages are sent one at a time and carry the revision
  current when they are sent, so an older revision never replaces a newer
  one, and a change made during a publish is sent after it. At most 100
  system messages a second, for all of these together.
- Nothing is published on a timer. Three rare cases leave an add-in
  treating an older list as current: the web app stops between a device
  write and its revision increase; the revision increase fails after the
  write is saved (the request answers an error, although the device was
  saved); or the broker drops a delivery to a connected client. The add-in
  then holds back state for a device added in that window, and still sends
  state for a device deleted in it, until the next device change, a
  Node-RED restart or the Refresh button in the device node's editor.
- While the broker connection is down, alerts are dropped, not queued.
- When an account is first verified, its revision (0) at once, so a
  message left for a name that is used again is replaced.
- When an account is deleted, an empty retained message, which clears it,
  before the account record is removed, tried three times. If all three
  fail, the deletion carries on and the log counts it; the message is
  replaced when the name is next verified.

## The way back

1. On 0.62, first roll the web image back to 0.61.1. Set
   `NODE_RED_NOTIFICATIONS=0` and restart the web app, so it stops
   publishing.
2. Run `node scripts/add-notification-topic.js --rollback`. This is a dry
   run: it counts the messages to clear and the documents to delete.
3. Run `node scripts/add-notification-topic.js --rollback --apply`. It
   connects to the broker as the service account and clears every verified
   account's retained `system/devices` message first. Only if every clear
   worked does it delete the `notification/%u/#` documents in `acls`,
   whatever their access value, and remove the topics entries. Other
   `notification/` documents are counted and left alone; review them by
   hand.
   If the broker cannot be reached it stops and deletes nothing.

Add-in 0.5 installs then see their notification subscription refused on
the next connect. Commands, state and the device list at start carry on.
Add-in 0.4 is not affected.
