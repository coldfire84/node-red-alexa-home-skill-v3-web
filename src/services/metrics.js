'use strict';
///////////////////////////////////////////////////////////////////////////
// Service metrics: one module owns every instrument
///////////////////////////////////////////////////////////////////////////
// Service-wide counters, gauges and histograms in the Prometheus format
// (@prometheus-io/client), read by the internal metrics endpoint
// (services/metrics-server.js). Labels are bounded: every label value is
// checked against its list below and anything else is recorded as "other",
// before it reaches an instrument. No account, username, device, install,
// request id or raw URL is ever a label, so nothing here is personal data.
//
// Commands are counted through usage.js (usage.command), which calls
// commandEnded() and commandTimed() here in the same call that adds the
// same event to the stored daily totals, with the same bucket index, so
// the stored figures and the endpoint agree (one instrument, two readers).
//
// Names follow the Prometheus conventions: snake_case, base units in the
// name, _total on counters, the smarthome_ prefix.
//   smarthome_commands_total{platform, outcome, side}
//       every counted command, once, when its outcome is known. side:
//       service (the service failed it), user (Node-RED answered with an
//       error, did not answer in time, or was known to be unavailable) or
//       none (success, or a normal refusal)
//   smarthome_command_duration_seconds{platform}
//       from the request reaching the web app (the first middleware) to
//       the reply handed to the network (the response's finish event), one
//       monotonic clock. Only commands sent to Node-RED and waited for;
//       answers given at once (fast-answers.js) and refusals before
//       sending are left out
//   smarthome_command_stage_duration_seconds{platform, stage}
//       relay (Alexa: the skill's start to the request reaching the web,
//       across two clocks, only with a valid X-Relay-Start), service (the
//       web's own time: before the publish and after Node-RED's answer)
//       and node_red (publish to Node-RED's answer handled)
//   smarthome_relay_header_rejected_total
//   smarthome_early_answers_total{rule, mode, result}   (fast-answers.js)
//   smarthome_commands_in_flight{platform}
//   smarthome_state_updates_total
//   smarthome_mqtt_messages_total{direction}
//   smarthome_http_requests_total{method, route, status_class} and
//   smarthome_http_request_duration_seconds{method, route, status_class}
//   smarthome_mongodb_pool_connections{state}, smarthome_mongodb_pool_wait_seconds
//   smarthome_node_red_installs{status, addin_version}
//   smarthome_ready (1 while the service announces itself online)
//   smarthome_eventloop_lag_p99_seconds, smarthome_eventloop_utilization_ratio
//       (runtime-sampler.js, the last 10 s window)
// and the library's default process and Node.js metrics.
///////////////////////////////////////////////////////////////////////////
const client = require('@prometheus-io/client');

/** Command duration buckets, in ms (inclusive upper bounds), then +Inf. */
const BUCKETS_MS = [
  5, 10, 20, 35, 50, 75, 100, 150, 200, 300, 500, 750, 1000, 1500, 2000,
];
const BUCKETS_S = BUCKETS_MS.map((ms) => ms / 1000);
/** The stored field for each bucket: le5 ... le2000, then inf. */
const BUCKET_FIELDS = BUCKETS_MS.map((ms) => 'le' + ms).concat(['inf']);

/** The index of the bucket for ms (inclusive, as Prometheus's le). */
function bucketIndex(ms) {
  for (let i = 0; i < BUCKETS_MS.length; i += 1)
    if (ms <= BUCKETS_MS[i]) return i;
  return BUCKETS_MS.length;
}
const bucketField = (ms) => BUCKET_FIELDS[bucketIndex(ms)];
/**
 * ms in seconds, nudged when float division would move it across a bucket
 * bound, so the histogram and the stored fields put it in the same bucket.
 */
function secondsOf(ms) {
  const i = bucketIndex(ms);
  let s = ms / 1000;
  if (i < BUCKETS_S.length && s > BUCKETS_S[i]) s = BUCKETS_S[i];
  if (i > 0 && s <= BUCKETS_S[i - 1]) s = BUCKETS_S[i - 1] * (1 + 1e-12);
  return s;
}

const OTHER = 'other';
const STAGES = ['relay', 'service', 'node_red'];
/** Which side a command's outcome is on (owner decision: split rates). */
const SIDE = {
  success: 'none',
  challenge: 'none',
  invalidValue: 'none',
  failed: 'service',
  nodeRedError: 'user',
  timeout: 'user',
  late: 'user',
  bridgeOffline: 'user',
  deviceOffline: 'user',
  notAnswering: 'user',
  unknownDevice: 'user',
};
/** Outcomes answered at once, without a Node-RED round trip. */
const EARLY_OUTCOMES = new Set([
  'bridgeOffline',
  'deviceOffline',
  'notAnswering',
  'unknownDevice',
]);
/** Outcomes with an answer from Node-RED. */
const ANSWERED_OUTCOMES = new Set(['success', 'nodeRedError', 'late']);

// Route templates counted by name; every other route is "other"
const ROUTES = [
  '/api/v1/command2',
  '/api/v1/getstate/:dev_id',
  '/api/v1/devices',
  '/api/v1/authorization',
  '/api/ghome/action',
  '/auth/start',
  '/auth/finish',
  '/auth/exchange',
  '/login',
  '/logout',
  '/my-account',
  '/devices',
  '/static',
];

// Every label and the values it may take
const LABELS = {
  platform: ['alexa', 'google'],
  outcome: Object.keys(SIDE),
  side: ['none', 'service', 'user'],
  stage: STAGES,
  direction: ['in', 'out'],
  state: ['in_use', 'available'],
  status: ['online', 'offline', 'unknown'],
  method: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  route: ROUTES,
  status_class: ['1xx', '2xx', '3xx', '4xx', '5xx'],
  rule: [
    'not_connected',
    'bridge_offline',
    'device_not_listed',
    'not_answering',
  ],
  mode: ['log', 'on'],
  result: ['answered', 'would_answer', 'contradicted'],
  // The add-in version groups (presence-format.js, from the release lines)
  addin_version: require('./presence-format').BUCKETS,
};
const ALLOWED = Object.fromEntries(
  Object.entries(LABELS).map(([k, v]) => [k, new Set(v)])
);
/** value when it is on the label's list, otherwise "other". */
function labelValue(name, value) {
  const allowed = ALLOWED[name];
  return allowed && allowed.has(String(value)) ? String(value) : OTHER;
}
function labels(values) {
  const out = {};
  for (const [name, value] of Object.entries(values))
    out[name] = labelValue(name, value);
  return out;
}

/**
 * The instruments, in their own registry. options.register: a registry to
 * use (tests). Never throws from a recording function.
 */
function createMetrics(options = {}) {
  const register = options.register || new client.Registry();
  // Read when the endpoint is scraped; each returns numbers or rows
  const providers = {
    inFlight: () => ({}),
    ready: () => null,
    earlyAnswers: () => [],
    fleet: () => [],
    eventLoop: () => null,
  };
  const safe = (fn) => {
    try {
      return fn();
    } catch (e) {
      return undefined;
    }
  };

  const commands = new client.Counter({
    name: 'smarthome_commands_total',
    help: 'Commands counted once each when their outcome is known, by platform, outcome and side (service, user or none).',
    labelNames: ['platform', 'outcome', 'side'],
    registers: [register],
  });
  const duration = new client.Histogram({
    name: 'smarthome_command_duration_seconds',
    help: 'Time from a command request reaching the web app to its reply handed to the network, for commands sent to Node-RED and waited for.',
    labelNames: ['platform'],
    buckets: BUCKETS_S,
    registers: [register],
  });
  const stages = new client.Histogram({
    name: 'smarthome_command_stage_duration_seconds',
    help: 'Time spent in each part of a command: relay (Alexa skill to the web, approximate), service (the web app) and node_red (publish to the answer handled).',
    labelNames: ['platform', 'stage'],
    buckets: BUCKETS_S,
    registers: [register],
  });
  const relayRejectedCounter = new client.Counter({
    name: 'smarthome_relay_header_rejected_total',
    help: 'X-Relay-Start headers dropped: not a whole number of ms, or outside the clock check.',
    registers: [register],
  });
  const stateUpdates = new client.Counter({
    name: 'smarthome_state_updates_total',
    help: 'State updates received from Node-RED.',
    registers: [register],
  });
  const mqttMessages = new client.Counter({
    name: 'smarthome_mqtt_messages_total',
    help: 'MQTT publish packets received (in) and sent (out) by the web app.',
    labelNames: ['direction'],
    registers: [register],
  });
  const httpRequests = new client.Counter({
    name: 'smarthome_http_requests_total',
    help: 'HTTP requests answered, by method, route template and status class.',
    labelNames: ['method', 'route', 'status_class'],
    registers: [register],
  });
  const httpDuration = new client.Histogram({
    name: 'smarthome_http_request_duration_seconds',
    help: 'Time from an HTTP request reaching the web app to its reply handed to the network.',
    labelNames: ['method', 'route', 'status_class'],
    buckets: BUCKETS_S,
    registers: [register],
  });
  const poolWait = new client.Histogram({
    name: 'smarthome_mongodb_pool_wait_seconds',
    help: 'Time waiting for a MongoDB connection from the pool.',
    buckets: [0.001, 0.005, 0.01, 0.05, 0.1, 0.5, 1, 5],
    registers: [register],
  });
  const pool = { total: 0, inUse: 0 };
  new client.Gauge({
    name: 'smarthome_mongodb_pool_connections',
    help: 'MongoDB pool connections in use and available.',
    labelNames: ['state'],
    registers: [register],
    collect() {
      this.set({ state: 'in_use' }, Math.max(0, pool.inUse));
      this.set({ state: 'available' }, Math.max(0, pool.total - pool.inUse));
    },
  });
  new client.Counter({
    name: 'smarthome_early_answers_total',
    help: 'Commands answered at once (or that would have been, in log mode), and answers from Node-RED that contradicted one, by rule, mode and result.',
    labelNames: ['rule', 'mode', 'result'],
    registers: [register],
    collect() {
      // The counts fast-answers.js keeps since the start, as they are
      this.reset();
      for (const row of safe(providers.earlyAnswers) || []) {
        if (!(row && row.n > 0)) continue;
        this.inc(
          labels({ rule: row.rule, mode: row.mode, result: row.result }),
          row.n
        );
      }
    },
  });
  new client.Gauge({
    name: 'smarthome_commands_in_flight',
    help: 'Commands sent to Node-RED and waiting for its answer.',
    labelNames: ['platform'],
    registers: [register],
    collect() {
      const counts = safe(providers.inFlight) || {};
      for (const platform of LABELS.platform)
        this.set({ platform }, counts[platform] || 0);
    },
  });
  new client.Gauge({
    name: 'smarthome_node_red_installs',
    help: 'Node-RED installs by status and add-in version group (online installs of add-in 0.5 and later).',
    labelNames: ['status', 'addin_version'],
    registers: [register],
    collect() {
      this.reset();
      for (const row of safe(providers.fleet) || []) {
        if (!row) continue;
        this.inc(
          labels({ status: row.status, addin_version: row.version }),
          row.count || 0
        );
      }
    },
  });
  new client.Gauge({
    name: 'smarthome_ready',
    help: '1 while the web app is connected to MongoDB and the broker and announces itself online, otherwise 0.',
    registers: [register],
    collect() {
      this.set(safe(providers.ready) ? 1 : 0);
    },
  });
  new client.Gauge({
    name: 'smarthome_eventloop_lag_p99_seconds',
    help: 'Event loop delay p99 over the last 10 s window (the runtime sampler).',
    registers: [register],
    collect() {
      const last = safe(providers.eventLoop);
      if (last && Number.isFinite(last.lagP99Ms))
        this.set(last.lagP99Ms / 1000);
    },
  });
  new client.Gauge({
    name: 'smarthome_eventloop_utilization_ratio',
    help: 'Event loop utilisation, active over active and idle, over the last 10 s window (the runtime sampler).',
    registers: [register],
    collect() {
      const last = safe(providers.eventLoop);
      if (last && Number.isFinite(last.elu)) this.set(last.elu);
    },
  });

  let defaults = false;
  return {
    register,
    providers,
    /** Adds the library's default process and Node.js metrics, once. */
    collectDefaults() {
      if (defaults) return;
      defaults = true;
      client.collectDefaultMetrics({ register });
    },
    /** A command's outcome (usage.js, after its own checks). */
    commandEnded(platform, outcome) {
      safe(() =>
        commands.inc(
          labels({ platform, outcome, side: SIDE[outcome] || OTHER })
        )
      );
    },
    /** A command's times in ms: total, and the parts measured. */
    commandTimed(platform, { totalMs, parts = {} }) {
      safe(() => {
        const p = labelValue('platform', platform);
        if (Number.isFinite(totalMs))
          duration.observe({ platform: p }, secondsOf(totalMs));
        for (const stage of STAGES)
          if (Number.isFinite(parts[stage]))
            stages.observe({ platform: p, stage }, secondsOf(parts[stage]));
      });
    },
    relayRejected() {
      safe(() => relayRejectedCounter.inc());
    },
    stateUpdate() {
      safe(() => stateUpdates.inc());
    },
    mqttMessage(direction) {
      safe(() =>
        mqttMessages.inc({ direction: labelValue('direction', direction) })
      );
    },
    /** One HTTP request: method, route template, status code, seconds. */
    httpRequest({ method, route, status, seconds }) {
      safe(() => {
        const values = labels({
          method,
          route,
          status_class: Math.floor(Number(status) / 100) + 'xx',
        });
        httpRequests.inc(values);
        if (Number.isFinite(seconds) && seconds >= 0)
          httpDuration.observe(values, seconds);
      });
    },
    /** Follows a MongoDB client's connection pool events. */
    attachPool(mongoClient) {
      if (!mongoClient || typeof mongoClient.on !== 'function') return;
      mongoClient.on('connectionCreated', () => (pool.total += 1));
      mongoClient.on(
        'connectionClosed',
        () => (pool.total = Math.max(0, pool.total - 1))
      );
      mongoClient.on('connectionCheckedOut', (event) => {
        pool.inUse += 1;
        const ms = event && Number(event.durationMS);
        if (Number.isFinite(ms) && ms >= 0)
          safe(() => poolWait.observe(ms / 1000));
      });
      mongoClient.on(
        'connectionCheckedIn',
        () => (pool.inUse = Math.max(0, pool.inUse - 1))
      );
      mongoClient.on('connectionPoolCleared', () => (pool.inUse = 0));
    },
    /** Counts MQTT publish packets in and out of client (MQTT.js). */
    attachMqtt(mqttClient) {
      if (!mqttClient || typeof mqttClient.on !== 'function') return;
      mqttClient.on('packetreceive', (packet) => {
        if (packet && packet.cmd === 'publish') this.mqttMessage('in');
      });
      mqttClient.on('packetsend', (packet) => {
        if (packet && packet.cmd === 'publish') this.mqttMessage('out');
      });
    },
    /** The endpoint's body (Prometheus text format 0.0.4). */
    textAsync: () => register.metrics(),
    contentType: client.prometheusContentType,
  };
}

/**
 * The route template for metrics, from the request's path (never a value
 * from it): one of ROUTES, or "other".
 */
function routeOf(req) {
  try {
    const url =
      typeof req.originalUrl === 'string'
        ? req.originalUrl
        : String(req.url || '');
    const q = url.indexOf('?');
    const path = (q === -1 ? url : url.slice(0, q)).replace(/\/+$/, '') || '/';
    if (path.startsWith('/static/')) return '/static';
    if (/^\/api\/v1\/getstate\/[^/]+$/.test(path))
      return '/api/v1/getstate/:dev_id';
    return labelValue('route', path);
  } catch (e) {
    return OTHER;
  }
}

module.exports = Object.assign(createMetrics(), {
  createMetrics,
  bucketIndex,
  bucketField,
  secondsOf,
  routeOf,
  labelValue,
  BUCKETS_MS,
  BUCKETS_S,
  BUCKET_FIELDS,
  STAGES,
  SIDE,
  EARLY_OUTCOMES,
  ANSWERED_OUTCOMES,
  LABELS,
  ROUTES,
  OTHER,
});
