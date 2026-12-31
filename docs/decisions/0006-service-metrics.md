# 6. Service metrics: library, names and measurement

- Status: accepted
- Date: 2026-12-30

## Context

The admin pages need command, latency and runtime figures, and an outside
tool may later scrape the service. The service does not run an
observability platform of its own: it keeps a few headline figures and
exposes the rest in the Prometheus text format on an internal port. The
figures should follow current practice, use off-the-shelf libraries, and
say plainly where the in-app figures differ from a Prometheus and Grafana
set-up.

## Options

1. **@prometheus-io/client**, the Prometheus project's Node.js client (the
   package formerly published as prom-client, which is now marked
   deprecated in its favour). Four small packages, Node ^22, ^24 and >=26.
   Default runtime metrics built in.
2. **The OpenTelemetry metrics SDK** with the Prometheus exporter and the
   runtime instrumentation. About four times the dependencies; the Node.js
   runtime conventions are still in development status; no process CPU or
   resident memory without a further package. Better suited once traces and
   an OTLP backend are needed.
3. **Hand-written exposition.** Rejected: the format and the runtime
   collectors are already solved.

## Decision

Option 1, version 0.16.1 (checked current on 2026-12-30).

- Prometheus naming: snake_case, base units, `_total` on counters, the
  `smarthome_` prefix.
- Histograms for every duration, one bucket list in seconds (0.005 to 2)
  with Alexa's 1.5 s and Google's 2 s deadlines as exact bounds.
- Bounded labels only, each with its value list in
  `src/services/metrics.js`; anything else is recorded as `other`. No
  account, username, device, install, request id or raw URL.
- One module owns every instrument. Each command is counted in one call
  (`usage.command`) that updates the registry and the stored daily totals
  with the same bucket, so the two agree.
- A separate listener on 127.0.0.1:9464 (`METRICS_PORT`; from 0.62 the
  address is fixed in code),
  never published (docs/operations/metrics.md).

## Consequences

- Four small dependencies; the cost per observation is well under a
  microsecond.
- The names follow what the usual OpenTelemetry-to-Prometheus translation
  produces, so a later move keeps queries working.
- The admin pages read daily rollups in MongoDB and the process's memory,
  not Prometheus. Whole UTC days only, no per-minute history, availability
  as seen from inside the process, no alerting, and the runtime summary
  covers the last 5 minutes only. A scraper added later fills those gaps.
- Revisit when a scraper is added or traces are needed.
