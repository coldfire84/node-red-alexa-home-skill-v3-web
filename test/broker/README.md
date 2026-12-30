# Broker permission tests

These tests check what each account can and cannot do on the MQTT broker,
against the broker production runs: the
`iegomez/mosquitto-go-auth:1.9.1-mosquitto_1.6.14` image (pinned by
digest in `compose.yaml`) with its MongoDB backend and the production
configuration in `mosquitto.conf`. They are separate from `npm test`,
which stubs the broker.

## Run

You need Docker or Podman with compose (`docker compose`, `podman
compose` or `podman-compose`) and the repository's `npm ci`.

```
npm run test:broker                           # ACL cache 2 s, about 2 minutes
BROKER_CACHE_SECONDS=30 npm run test:broker   # the production cache, about 6 minutes
node test/broker/run.js --list                # print the matrix, start nothing
node test/broker/run.js --keep                # leave the stack running afterwards
```

The run starts its own stack on 127.0.0.1 (MQTT 18883, MongoDB 27118;
`BROKER_TEST_MQTT_PORT` and `BROKER_TEST_MONGO_PORT` change them) and
removes it at the end. `BROKER_REPORT=file.json` writes every row's
result. The exit status is 0 when every judged row is as expected.

## What it does

1. **Seeds through the app's own code** (`seed.js`): the service account
   as start-up creates it, the test accounts as sign-up and verification
   make them, the pattern documents 0.59 wrote at start-up, then
   `scripts/add-notification-topic.js --apply`, 0.60 start-up
   (`src/services/broker-acls.js`) and `scripts/add-availability-topic.js
   --apply`, run as an operator runs them. The accounts whose names sign-up
   refuses are added last, because the notification migration refuses to
   run while one exists.
2. **Runs the matrix in three states**: `before` (0.60 started, the acc 3
   documents of 0.59 still there), `narrowed` (after
   `scripts/narrow-broker-acls.js --apply`, the 0.60 target) and
   `rolled-back` (after its `--rollback --apply`).
3. **Self-check**: in the narrowed state it adds a wide rule, first a
   pattern document `command/%u/# acc 3`, then `# acc 3` in one
   account's own list, and runs that account's rows again. Rows must fail;
   the run fails if a loosened rule goes unnoticed. The rule is removed
   again and the rows must pass.
4. **Cache measurement**: deletes two acc 3 documents and reports how long
   a connected client can still publish, how long an existing subscription
   still receives, and whether a new connection is refused at once. It
   is reported, not asserted. With the production cache (30 s) both kept
   working for about 30 s; a new connection was refused at once.

## How outcomes are judged

MQTT 3.1.1 acknowledges a publish the broker refuses: the message is
dropped, not answered with an error. So a publish is judged by an
observer, the service account subscribed to `#` and `$SYS/#`, and a
retained publish also by what a new subscriber finds retained
afterwards. A subscription is judged by its SUBACK and by whether a
message the service then publishes is delivered. Every row uses new
connections and a payload of its own.

## The matrix

`matrix.js` is the expected behaviour, one row per check: principal,
action, topic, the expected result in each state (`allow`, `deny`,
`partial` for a subscription granted whose message is not delivered, or
`record`, reported but not judged) and a reason.

- **Per kind rows** are generated from `TOPICS` in
  `src/services/mqtt-topics.js`: publish at QoS 0 and 1, retained and as
  a Will, and subscribe exactly, with `+` and with `#`, on an account's
  own topics, a level deeper, and another account's; a username that is a
  prefix of another (`ali`, `alice`); and the two superusers. A new kind
  gets rows without editing the matrix.
- **Edge rows** are written by hand in `EDGE_ROWS`:
  `availability/platform` and `availability/platform/x`, an account
  named `platform`, root `#`, `$SYS/#`, leading, trailing and double
  slashes, case variants, wildcards and `%u` inside topics, very long and
  very deep topics, logins, and usernames with `/`, `+` and `#`.

Principals are in `principals.js`. The admin account has the website's
admin flag, which is the broker's superuser flag: its rows document that
it can read every account and publish anywhere.

To add a row, add an object to `EDGE_ROWS` with `principal`, `action`,
`topic`, `expect` (`all('deny')`, or one value per state) and `reason`;
for a subscription, `probe` is the topic the service publishes on.

What the broker does with some inputs is recorded rather than judged:
an account named `alice/x` reaches topics under `alice`'s
`state/alice/x/` and `command/alice/x/`, which is why sign-up allows
only lower case letters and digits and the notification migration
refuses to run while such a name exists; a published topic with `+` or
`#`, or 302 levels deep, closes the connection (152 levels is accepted).

## Why TLS is not part of it

Production also listens on 8883 with TLS. Both listeners share one
authorisation (`per_listener_settings` is not set), so the same plugin
and the same documents decide every check whichever port a client uses.
TLS protects the connection itself, which is a separate concern from who
may do what, and testing it here would need certificates without testing
any permission. These tests use the plain listener.

## In CI

`.github/workflows/broker-permissions.yml` runs the suite on pull
requests to `main` and `release/**`, on pushes to `main`, and on
demand. It runs only when a broker related file changes (the topic table,
the start-up ACL writer, the broker subscriptions, the platform
availability, the MQTT loader and inbound handler, the ACL and topic
scripts, this folder, the package files or the workflow); otherwise the
job is skipped. A final job reports the result, so it can be a required
check without holding up unrelated pull requests. On a failure the
matrix report and log are uploaded. It needs no secrets and only reads
the repository.
