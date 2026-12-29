# 3. A notification topic for messages from the service to Node-RED

- Status: accepted
- Date: 2026-12-29

## Context

The service already reacts to every device change in one place
(`src/services/notify.js`): when a device is created, edited or deleted it
tells Alexa (AddOrUpdateReport, DeleteReport) and Google (Request Sync). The
add-in in Node-RED is not told. It fetches the device list when it starts, so
a flow can keep sending state for a device that was deleted, and the service
has to recognise and count those messages.

We want the add-in to act as a bridge: told by the service when something
changes, so it can keep its device list current without polling, stop state
for devices that no longer exist before it leaves Node-RED, and still let
users add nodes for a new device at once.

Today the service reaches Node-RED on two topics: `command/<username>/<endpointId>`
and `message/<username>/<endpointId>` (alerts for the user). Add-in 0.4 and
earlier subscribe to both with `#` and parse every message without error
handling, so an unexpected or empty message there can stop Node-RED. Machine
messages therefore cannot share those topics.

Options considered:

1. Typed messages on `message/`. Rejected: 0.4 would receive them, and
   clearing a retained one sends an empty payload that 0.4 cannot handle.
2. A new root named `control/`. Rejected: it overlaps with `command/` in
   meaning.
3. A new `notification/` root with two kinds, user and system, which 0.4
   never subscribes to. Chosen.

## Decision

- `notification/<username>/user/<endpointId or account>`: notifications meant
  for a person, the same content as `message/` today. QoS 1, not retained.
- `notification/<username>/system/<name>`: notifications between the service
  and the add-in. The first is `system/devices`: retained, QoS 1, carrying the
  account's device-list revision (`{"schema":1,"type":"devices.changed","revision":n,"time":...}`),
  no device data.
- Only the service account publishes on `notification/`. Accounts may only
  read it. One read-only pattern `notification/%u/#` per account, so the
  add-in's `notification/<username>/#` subscription matches; this is to be
  confirmed on a local broker before release.
- The bridge is a third consumer of the existing device-change step in
  `notify.js`, beside Alexa and Google, with the same per-account debounce.
  A per-account revision counter is increased once after each device write,
  in its own update. Each account's messages go out one at a time and carry
  the revision read when they are sent; a change during a publish is sent
  after it. A publish the broker does not take is tried again, with a
  growing wait, while the service stays connected. The device list API
  reads the revision before the list and returns it, so a list is never
  older than its label. Deleting an account clears its retained
  `system/devices` message.
- The broker keeps retained messages in memory only. At start-up and every
  time the service connects to the broker again, it republishes the current
  revision of every account that has one, rate-limited. Nothing is stored
  about what was published, and nothing polls: there is no periodic sweep
  on the service and no periodic fetch in the add-in.
- Three rare cases are accepted: the service stopping between a device
  write and its revision increase; the revision increase failing after the
  write is saved (the request answers an error, although the device was
  saved); and the broker silently dropping a delivery to a client that
  stays connected. In each, the add-in keeps treating its older list as
  current. It holds back state for a device added in that window, and still
  sends state for a device deleted in it, until the next device change, a
  Node-RED restart or the Refresh button in the device node's editor.
  Closing them would need transactions or end-to-end acknowledgements,
  which is more than they are worth.
- User alerts are published on both `message/` (for 0.4) and
  `notification/.../user/` (for 0.5 and later). The service cannot tell
  whether an account still runs 0.4, so it sends both; each install reads
  only one.
- The add-in from 0.5 subscribes to `command/` and `notification/` and never
  to `message/`. It fetches the device list once at start (with jitter) and
  again only when the announced revision is newer, once, after a random wait.
  While its list is known to be current it does not send state for devices
  missing from it and says so once a day per device; when the list may be
  stale it blocks nothing.
- The service keeps its own handling of state for unknown devices as a
  backstop, for older add-ins and stale lists.
- `message/` is retired once support for 0.4 ends and a count of connecting
  clients shows older add-ins have gone: the second publish stops and the
  `message/%u/#` pattern is removed, with a dry run and a way back.

The service side, the access-rule migration for existing accounts (with a
dry run and a way back) and the add-in side ship together, so the behaviour
is in place end to end; the add-in is published after the service change is
live.

## Consequences

- No polling: one device-list fetch per real change per install, spread out,
  and none after a reconnect when the list is current.
- Less noise reaches the service, and users see in Node-RED why a state
  message was not sent.
- Every alert is published twice until `message/` is retired.
- Each account gets one more access pattern, added by a migration script.
- Further service-to-add-in messages (for example a request to resend state,
  or version advice) can be added as new `system/` names without new topics.
