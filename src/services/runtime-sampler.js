'use strict';
///////////////////////////////////////////////////////////////////////////
// Runtime sampler: a few headline figures of the Node.js process
///////////////////////////////////////////////////////////////////////////
// Every 10 seconds: the event loop delay p99 of the window (its own
// perf_hooks.monitorEventLoopDelay at 10 ms resolution, reset after each
// read, so no other reader disturbs it), event loop utilisation over the
// window (performance.eventLoopUtilization deltas), CPU over the window
// (process.cpuUsage deltas, as a share of one core) and resident memory.
// The last 30 windows (5 minutes) are kept in memory; nothing is written.
// A restart starts again with no samples.
//
// summary() gives the four figures over the last 5 minutes with their
// targets: event loop lag p99 (the highest window p99) under 100 ms,
// utilisation (time-weighted) under 0.70, CPU under 70% of one core, RSS
// under 900 MB, or 75% of the container's memory limit when one is set.
///////////////////////////////////////////////////////////////////////////
const fs = require('fs');
const { monitorEventLoopDelay, performance } = require('perf_hooks');

const INTERVAL_MS = 10 * 1000;
const WINDOWS = 30;
const TARGETS = {
  lagP99Ms: 100,
  elu: 0.7,
  cpu: 0.7,
  rssBytes: 900 * 1024 * 1024,
};

/** The cgroup v2 (or v1) memory limit in bytes, or null when there is none. */
function containerLimit(read = (p) => fs.readFileSync(p, 'utf8')) {
  for (const p of [
    '/sys/fs/cgroup/memory.max',
    '/sys/fs/cgroup/memory/memory.limit_in_bytes',
  ]) {
    try {
      const text = String(read(p)).trim();
      const n = Number(text);
      // "max", or the huge number v1 reports for no limit
      if (Number.isFinite(n) && n > 0 && n < 2 ** 60) return n;
    } catch (e) {
      // Not there: try the next one
    }
  }
  return null;
}

/** Status of value against a target where lower is better. */
const statusOf = (value, target) =>
  !Number.isFinite(value) ? 'unknown' : value < target ? 'ok' : 'over';

/**
 * options: intervalMs, windows, now (ms, monotonic), cpuUsage, memory
 * (rss in bytes), elu (performance.eventLoopUtilization), histogram (a
 * monitorEventLoopDelay), limit (container memory limit, bytes or null).
 */
function createRuntimeSampler(options = {}) {
  const settings = Object.assign(
    {
      intervalMs: INTERVAL_MS,
      windows: WINDOWS,
      now: () => performance.now(),
      cpuUsage: (prev) => process.cpuUsage(prev),
      memory: () => process.memoryUsage.rss(),
      elu: (a, b) => performance.eventLoopUtilization(a, b),
      histogram: null,
      limit: undefined,
    },
    options
  );
  const samples = [];
  let timer = null;
  let histogram = null;
  let last = null;

  function begin() {
    last = {
      at: settings.now(),
      cpu: settings.cpuUsage(),
      elu: settings.elu(),
    };
  }

  /** Takes one sample (the timer calls it; tests may too). */
  function sample() {
    try {
      if (!last) return begin();
      const at = settings.now();
      const elapsedMs = at - last.at;
      if (!(elapsedMs > 0)) return;
      const cpu = settings.cpuUsage(last.cpu);
      const eluNow = settings.elu();
      const window = settings.elu(eluNow, last.elu);
      const lagP99Ms =
        histogram && histogram.count > 0 ? histogram.percentile(99) / 1e6 : 0;
      if (histogram) histogram.reset();
      samples.push({
        at,
        elapsedMs,
        lagP99Ms,
        elu:
          window && Number.isFinite(window.utilization)
            ? window.utilization
            : 0,
        activeMs: window ? window.active : 0,
        idleMs: window ? window.idle : 0,
        cpu: (cpu.user + cpu.system) / 1000 / elapsedMs,
        rssBytes: settings.memory(),
      });
      while (samples.length > settings.windows) samples.shift();
      last = { at, cpu: settings.cpuUsage(), elu: eluNow };
    } catch (e) {
      // Never in the way of the service
    }
  }

  function start() {
    if (timer) return;
    try {
      histogram =
        settings.histogram || monitorEventLoopDelay({ resolution: 10 });
      histogram.enable();
    } catch (e) {
      histogram = null;
    }
    try {
      begin();
    } catch (e) {
      last = null;
    }
    timer = setInterval(sample, settings.intervalMs);
    if (timer.unref) timer.unref();
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
    if (histogram) {
      try {
        histogram.disable();
      } catch (e) {
        // Already off
      }
    }
  }

  /** The newest window, or null (the metrics gauges read it). */
  const latest = () =>
    samples.length ? Object.assign({}, samples[samples.length - 1]) : null;

  /**
   * The four figures over the kept windows, each { value, target, status },
   * and samples (how many windows); null figures while there are none.
   */
  function summary() {
    const limit =
      settings.limit === undefined ? containerLimit() : settings.limit;
    const rssTarget = limit ? Math.floor(limit * 0.75) : TARGETS.rssBytes;
    if (samples.length === 0)
      return { samples: 0, collecting: true, rssTargetBytes: rssTarget };
    let lag = 0;
    let active = 0;
    let idle = 0;
    let cpuMs = 0;
    let elapsed = 0;
    for (const s of samples) {
      lag = Math.max(lag, s.lagP99Ms);
      active += s.activeMs;
      idle += s.idleMs;
      cpuMs += s.cpu * s.elapsedMs;
      elapsed += s.elapsedMs;
    }
    const elu = active + idle > 0 ? active / (active + idle) : 0;
    const cpu = elapsed > 0 ? cpuMs / elapsed : 0;
    const rss = samples[samples.length - 1].rssBytes;
    return {
      samples: samples.length,
      collecting: false,
      lagP99Ms: {
        value: lag,
        target: TARGETS.lagP99Ms,
        status: statusOf(lag, TARGETS.lagP99Ms),
      },
      elu: {
        value: elu,
        target: TARGETS.elu,
        status: statusOf(elu, TARGETS.elu),
      },
      cpu: {
        value: cpu,
        target: TARGETS.cpu,
        status: statusOf(cpu, TARGETS.cpu),
      },
      rssBytes: {
        value: rss,
        target: rssTarget,
        status: statusOf(rss, rssTarget),
      },
      rssTargetBytes: rssTarget,
    };
  }

  return {
    settings,
    start,
    stop,
    sample,
    latest,
    summary,
    samples: () => samples.slice(),
  };
}

module.exports = Object.assign(createRuntimeSampler(), {
  createRuntimeSampler,
  containerLimit,
  statusOf,
  TARGETS,
  INTERVAL_MS,
  WINDOWS,
});
