# Broker permission tests

These tests check what each account can and cannot do on the MQTT broker,
against a real broker: the
`iegomez/mosquitto-go-auth:1.9.1-mosquitto_1.6.14` image (pinned by
digest in `compose.yaml`; change it to match the broker you deploy) with
its MongoDB backend and the broker configuration in `mosquitto.conf`. They are separate from `npm test`,
which stubs the broker.

## Run

You need Docker or Podman with compose (`docker compose`, `podman
compose` or `podman-compose`) and the repository's `npm ci`.

```
npm run test:broker                           # ACL cache 2 s, about 1 minute
BROKER_CACHE_SECONDS=30 npm run test:broker   # the production cache, about 5 minutes
node test/broker/run.js --list                # print the matrix, start nothing
node test/broker/run.js --keep                # leave the stack and its files
BROKER_TEST_MONGO_IMAGE=docker.io/library/mongo:8.0.40 npm run test:broker   # another MongoDB
```

MongoDB is the image pinned by digest in `compose.yaml` (5.0.11) unless
`BROKER_TEST_MONGO_IMAGE` names another image: set it to match the
server you deploy to, or to check a server upgrade. go-auth reads the
documents with its own, older Go driver.

Each run starts its own stack (a compose project of its own, on free
ports on 127.0.0.1; `BROKER_TEST_MQTT_PORT` and `BROKER_TEST_MONGO_PORT`
fix them) and removes it at the end, also on Ctrl-C.
`BROKER_REPORT=file.json` writes every row's result and every check,
also when a later step fails. The exit status is 0 when every judged row
and check is as expected.

## What it does

1. **Seeds through the app's own code** (`seed.js`): the service account
   as start-up creates it, the test accounts as sign-up and verification
   make them, the pattern documents 0.59 wrote at start-up (presence/
   included), then `scripts/add-notification-topic.js --apply`, start-up
   (`src/services/broker-acls.js`), `scripts/add-availability-topic.js
   --apply` and `scripts/remove-presence-topic.js --apply`, run as an
   operator runs them. The last one deletes the retired presence/
   pattern, so every presence/ row in the matrix is a deny.
2. **Checks the guards in front of the broker**, with accounts whose
   names are not one safe topic level present: sign-up refuses such
   names (`test/guards/05-username-topic-level.test.js`, run from here);
   the notification migration counts them and its `--apply` refuses and
   changes nothing; the availability migration changes no ACL document
   (it writes topics documents only, which the broker does not read).
3. **Runs the matrix in three states**: `before` (0.60 started, the acc 3
   documents of 0.59 still there), `narrowed` (after
   `scripts/narrow-broker-acls.js --apply`, the 0.60 target) and
   `rolled-back` (after its `--rollback --apply`).
4. **Self-check**: in the narrowed state it adds a wide rule, first a
   pattern document `command/%u/# acc 3`, then `# acc 3` in alice's own
   list. Each must turn exactly the rows it predicts from deny to allow
   and change nothing else; once it is removed, every row must be as
   before.
5. **Configuration reload** (`reload.js`): writes `log_type all` into
   the broker's configuration and sends SIGHUP. A new connection must
   then log debug lines, and an account connected before the reload must
   still be connected, publish and receive on its existing subscription.
   The production configuration is written back with a second SIGHUP, and
   a new connection must log no debug lines.
6. **ACL cache**: deletes two acc 3 documents while alice is connected.
   A publish on her connection and delivery on her existing subscription
   must stop within the cache time plus 2 s, and an account never used
   before (nothing cached for it) must be refused at once; its login,
   publish and next answer must all succeed for that to count. With the production cache both kept working for
   about 30 s.
7. **Availability and early answers** (`availability.js`): a web app set
   up as `src/loaders/mqtt.js` sets it up, with the early-answer view of
   `src/services/fast-answers.js`, and accounts acting as add-in 0.5
   installs. A replay of 3,000 retained availability messages must arrive
   in full, with `availability/platform`'s retained message after it (the
   app subscribes at QoS 0: at QoS 1 the broker keeps 120 messages per
   client by default and cut the replay there, the end message included);
   the service account reads
   `$SYS/broker/uptime`; a clean close and the Last Will set an install
   offline; a reconnect inside the grace period and a same-client-ID
   takeover never answer early; after a broker restart an install that does
   not come back keeps its account waiting. It restarts the broker.
8. **Admin role and the service password** (`admin-role.js`), last, as it
   changes the service account's password: an ordinary account that
   connects is refused once `scripts/grant-admin.js --apply` has made it an
   admin, and still refused after `--legacy-superuser` (the superuser flag
   with an empty password). `scripts/rotate-service-password.js`: a failed
   broker check puts back the database credential and the env file; a
   rotation gives a password that connects, the old one is refused once
   the auth cache has expired, and no password is printed.

## How outcomes are judged

MQTT 3.1.1 acknowledges a publish the broker refuses: the message is
dropped, not answered. So a publish is judged by an observer, the service
account subscribed to `#` and `$SYS/#` (both subscriptions checked, and
a control message witnessed before any row runs). Silence counts only
after a barrier the broker has processed: the account's next packet is
answered, then a service control message reaches the observer, so
anything accepted before it has been delivered. A Will is sent when the
broker handles the dropped connection, so its barrier starts with the
broker's log line for that client. A retained publish is also judged by
what a new subscriber finds retained.

A subscription is judged by its SUBACK code and by whether a message the
service publishes (witnessed by the observer) reaches the account before
its next answer. `replay` rows keep a retained message first, so the
account's own subscription is what is judged; `clear-retained` and
`clear-will` rows keep a retained message and check whether an empty
retained publish or Will from the account removed it; a denial also
requires that no empty message reached subscribers. A refused replay
fails if the message arrives at all; an allowed one must arrive retained.

A failed login, a missing answer or a timeout is an error, never a deny.
A connection the broker closes is `protocol` (a malformed packet) on a
row that expects it, and an error on any other row. A filter the client library will not send is written to
the socket as it is, so the broker's answer is judged.

## The matrix

`matrix.js` is the expected behaviour, one row per check: principal,
action, topic, the expected result in each state (`allow`, `deny`,
`protocol`, `granted-undelivered`, or `record`, reported but not
judged) and a reason.

- **Per kind rows** are generated for every kind in `policy.js`, the
  access the tests expect, written by hand. It must match `TOPICS` in
  `src/services/mqtt-topics.js` (checked at the start of a run and by
  `test/features/28-broker-policy-table.test.js`), so a change to the
  topic table cannot move the ACL documents and the expected results
  together: `policy.js` has to be changed on purpose too. For each kind:
  publish at QoS 0 and 1, retained, as a Will and a retained Will, empty
  retained clears, subscribe exactly, with `+` and with `#`, and
  retained replay, on an account's own topics, a level deeper and the
  other account's (with its username and with wildcards at that level);
  both ways round for names where one is a prefix of the other (`alice`
  and `alice2`, `alice` and `alice-x`); and the two superusers.
- **Edge rows** are written by hand in `edgeRows()`: logins for every
  ordinary account, QoS 2, `availability/platform` (with retained Wills
  and clears from accounts and from `platform`, and the service's own),
  root `#`, `$SYS` (judged on `$SYS/broker/version`), leading, trailing
  and double slashes, case, wildcards and `%u` or `%c` inside topics,
  very long and very deep topics, an account's own ACL list (go-auth
  matches it as written: `%u` and `%c` are not replaced, and it grants
  only its owner), a username with a hyphen (`alice-x`) on its own
  topics and on `alice`'s, and usernames with `/`, `+` and `#`.

Principals are in `principals.js`; ordinary names follow the sign-up rule.
The admin account has the website's admin flag, which is the broker's
superuser flag: its rows document that it can read every account and
publish anywhere.

To add a row, add an object to `edgeRows()` with `principal`, `action`,
`topic`, `expect` (`deny`, `all('allow')`, or one value per state) and
`reason`; for a subscription, the last argument is the topic the service
publishes on.

What the broker does with some inputs is recorded rather than judged: an
account named `alice/x` reaches topics under alice's `state/alice/x/`
and `command/alice/x/`. That is why the guards above are judged.

## The production broker configuration

The production broker's configuration is kept outside this repository;
`mosquitto.conf` here is a copy without TLS and secrets. When the
production configuration changes, update the copy and run the workflow
by hand (Actions, Broker permissions, Run workflow), since no file here
changes on its own.

## Why TLS is not part of it

Production also listens on 8883 with TLS. Both listeners share one
authorisation (`per_listener_settings` is not set), so the same plugin
and the same documents decide every check whichever port a client uses.
TLS protects the connection itself, which is a separate concern from who
may do what, and testing it here would need certificates without testing
any permission. These tests use the plain listener. The only other
difference from production is a log file the tests read for the Will
barrier.

## In CI

`.github/workflows/broker-permissions.yml` runs the suite, with the 2 s
and the 30 s cache, on pull requests to `main` and `release/**`, on
pushes to those branches, in a merge queue, and on demand. On a pull
request it compares the merge commit with its first parent and runs only
when a broker related file changed: the topic table, the start-up ACL
writer, account creation and sign-up, the models, the database and MQTT
loaders, the broker subscriptions, platform availability and the inbound
handler, the ACL and topic scripts, this folder, the tests it runs, the
package files or the workflow. A final job is the check to require: it
passes when the tests passed, or when the filter ran and found no such
change, and fails otherwise. On a failure the matrix report and log are
uploaded. It needs no secrets and only reads the repository.
