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
`notification/` topic. If the web app finds one at start-up, it logs an
error and publishes nothing on `notification/` until the document is
removed and the app restarted.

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
   `--apply` is refused otherwise. Rename or remove those accounts first.
3. Check **Notification documents that let accounts publish (acc 2 or 3)**.
   It must be 0. `--apply` is refused otherwise. Delete those documents
   first.
4. Note **Superuser accounts with an MQTT password, other than the service
   account**. These accounts can publish anywhere on the broker, including
   on `notification/`. The count is for the record; this release does not
   change them.
5. Run `--apply`. It writes the two documents and adds
   `notification/<username>/#` to the end of each account's topics
   document. Running it again changes nothing.
6. Wait 30 seconds for the broker's access cache.
7. Check one account with add-in 0.5: Node-RED shows no refused
   subscription, and a device change in the portal reaches it within a
   few seconds. Check one account with add-in 0.4: commands and alerts
   still work.

## The setting

`NODE_RED_NOTIFICATIONS` is on unless it is `0`. With `0`, the web app
publishes nothing on `notification/`: no revisions, no clears and no second
copy of alerts. Alerts on `message/` are not affected. It needs a restart of
the web app. See [Feature switches](feature-flags.md).

## What the web app publishes, and when

- After a device change, with the same short wait as the Alexa and Google
  updates, one retained message per account with its revision.
- At start-up and after every reconnect to the broker, the revision of
  every verified account that has one. At most 100 system messages a
  second, for all of these together.
- When an account is first verified, its revision (0) at once, so a
  message left for a name that is used again is replaced.
- When an account is deleted, an empty retained message, which clears it,
  before the account record is removed. A clear that fails is tried again
  in the background.

## The way back

1. Set `NODE_RED_NOTIFICATIONS=0` and restart the web app, so it stops
   publishing.
2. Run `node scripts/add-notification-topic.js --rollback`. This is a dry
   run: it counts the messages to clear and the documents to delete.
3. Run `node scripts/add-notification-topic.js --rollback --apply`. It
   connects to the broker as the service account and clears every verified
   account's retained `system/devices` message first. Only if every clear
   worked does it delete the two documents and remove the topics entries.
   If the broker cannot be reached it stops and deletes nothing.

Add-in 0.5 installs then see their notification subscription refused on
the next connect. Commands, state and the device list at start carry on.
Add-in 0.4 is not affected.
