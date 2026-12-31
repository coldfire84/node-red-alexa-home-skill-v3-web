# Service metrics and the internal metrics endpoint

The web app keeps service-wide counters, gauges and histograms in the
Prometheus text format, for an outside tool to read later. It also keeps a
short runtime summary of the Node.js process. Neither holds personal data:
no label carries an account, username, device, install, request id or raw
URL, and every label value is checked against a fixed list
(`src/services/metrics.js`).

## The endpoint is internal only

The endpoint is a second HTTP listener in the web process. It is not part
of the Express app, so no public route reaches it, and the public app
answers 404 for `/metrics`.

| Setting        | Default     | What it does                                                              |
| -------------- | ----------- | ------------------------------------------------------------------------- |
| `METRICS_PORT` | `9464`      | The port of the listener. `0` turns it off.                               |
| `METRICS_HOST` | `127.0.0.1` | The address it binds to: `127.0.0.1` or `::1`. Any other value is ignored with a warning. |

Rules, for every release:

- Never publish the port. The compose file has no `ports:` entry for
  9464, and the Dockerfile exposes only the web port.
- nginx has no `location` for `/metrics` or for port 9464, and must not
  proxy to it. Do not add one until a scraper is chosen and the way it
  reaches the endpoint is decided (see below).
- `METRICS_HOST` accepts only a loopback address. When a scraper is added,
  binding to an internal Docker network that only the scraper joins needs
  a code change as well as the setting.
- After a release, check from outside the host, over IPv4 and IPv6, that
  port 9464 does not answer:

  ```sh
  curl -4 --max-time 5 http://<host>:9464/metrics   # must fail to connect
  curl -6 --max-time 5 http://<host>:9464/metrics   # must fail to connect
  curl --max-time 5 https://<site>/metrics          # must answer 404
  ```

To read it on the host:

```sh
docker exec <web container> node -e "require('http').get('http://127.0.0.1:9464/metrics', r => r.pipe(process.stdout))"
```

The handler answers `GET` and `HEAD` on `/metrics` only: any other path
answers 404, any other method 405, and a failed collection 500. It has no
authentication while it is internal.

## What it measures

| Metric                                                   | What                                                                                                                                                                      |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `smarthome_commands_total{platform, outcome, side}`      | Every counted command, once, when its outcome is known. `side` is `service` (the service failed it), `user` (Node-RED answered with an error, did not answer in time, or was known to be unavailable) or `none`. |
| `smarthome_command_duration_seconds{platform}`           | From the request reaching the web app to its reply handed to the network, for commands sent to Node-RED and waited for. Answers given at once and refusals before sending are left out. |
| `smarthome_command_stage_duration_seconds{platform, stage}` | `service`: the web app's own time before the publish and after the answer. `node_red`: publish to the answer handled. `relay`: the Alexa skill's start to the request reaching the web app (from the `X-Relay-Start` header, across two clocks, approximate). |
| `smarthome_relay_header_rejected_total`                  | `X-Relay-Start` headers dropped: not a whole number of ms, or more than 50 ms ahead or 3 s behind. A rising count points at a drifting clock.                                |
| `smarthome_early_answers_total{rule, mode, result}`      | Commands answered at once (or that would have been, in log mode), and answers that contradicted one.                                                                     |
| `smarthome_commands_in_flight{platform}`                 | Commands waiting for Node-RED.                                                                                                                                            |
| `smarthome_state_updates_total`                          | State updates from Node-RED.                                                                                                                                              |
| `smarthome_mqtt_messages_total{direction}`               | MQTT publish packets in and out.                                                                                                                                          |
| `smarthome_http_requests_total`, `smarthome_http_request_duration_seconds` | By method, route template (a fixed list, `other` for the rest) and status class.                                                                                    |
| `smarthome_mongodb_pool_connections{state}`, `smarthome_mongodb_pool_wait_seconds` | The database connection pool.                                                                                                                                     |
| `smarthome_node_red_installs{status, addin_version}`     | Online installs of add-in 0.5 and later, by version group.                                                                                                                |
| `smarthome_ready`                                        | 1 while the web app announces itself online.                                                                                                                              |
| `smarthome_eventloop_lag_p99_seconds`, `smarthome_eventloop_utilization_ratio` | The runtime sampler's last 10-second window.                                                                                                                  |

The library's default process and Node.js metrics are there too (CPU,
resident memory, heap, garbage collection, event loop).

Command durations use one bucket list, in seconds: 0.005, 0.01, 0.02,
0.035, 0.05, 0.075, 0.1, 0.15, 0.2, 0.3, 0.5, 0.75, 1, 1.5, 2. Alexa's 1.5 s
and Google's 2 s deadlines are exact bounds. The anonymous daily totals
(`usagedays`, fields `lat.*`) store the same buckets per day, fed by the
same call, so the stored figures and the endpoint agree.

## Runtime summary

Every 10 seconds the web app samples the event loop delay p99, event loop
utilisation, CPU and resident memory, and keeps the last 5 minutes in
memory. Targets: lag p99 under 100 ms, utilisation under 0.70, CPU under
70% of one core, memory under 900 MB, or 75% of the container's limit when
one is set. Nothing is written; a restart starts again.

## Exposing it later

Not in this release. When a scraper is chosen, prefer one that runs on the
host and pushes out (for example an agent on the same Docker network), so
nothing is exposed. If a pull from outside is needed, put it behind nginx
with a long bearer token over TLS, and a source address allow-list when the
scraper has fixed addresses.
