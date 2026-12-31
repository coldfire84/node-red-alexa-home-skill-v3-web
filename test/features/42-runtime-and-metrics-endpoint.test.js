'use strict';
// The runtime sampler (services/runtime-sampler.js) and the internal
// metrics endpoint (services/metrics-server.js): the 5-minute window from
// fixed samples, each figure's target (under, at, over), no samples yet,
// the container memory limit, start and stop; the listener's defaults
// (127.0.0.1:9464, 0 off), the text format and its Content-Type, 404 for
// any other path, 405 for any other method, 500 when collection fails, and
// a request that cannot break it. Nothing in the image or the docs exposes
// the port.
const assert = require('assert/strict');
const fs = require('fs');
const http = require('http');
const path = require('path');

const get = (port, pathname, method = 'GET') =>
  new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: pathname, method }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });

module.exports = async (t, { SRC }) => {
  const sampler = require(path.join(SRC, 'services', 'runtime-sampler'));
  const server = require(path.join(SRC, 'services', 'metrics-server'));
  const metrics = require(path.join(SRC, 'services', 'metrics'));

  // A sampler on fixed readings: each window 10 s, given lag, elu, cpu, rss
  function fixed(windows, options = {}) {
    let i = -1;
    let at = 0;
    const s = sampler.createRuntimeSampler(
      Object.assign(
        {
          now: () => at,
          cpuUsage: (prev) => (prev ? { user: windows[i].cpu * 10000 * 1000, system: 0 } : { user: 0, system: 0 }),
          elu: (a, b) => (b ? { utilization: windows[i].elu, active: windows[i].elu * 10000, idle: (1 - windows[i].elu) * 10000 } : {}),
          memory: () => windows[i].rss,
          limit: null,
        },
        options
      )
    );
    const histogram = { count: 0, value: 0, percentile: () => histogram.value * 1e6, reset() {}, enable() {}, disable() {} };
    s.settings.histogram = histogram;
    s.start();
    s.stop();
    s.sample(); // the first reading
    for (i = 0; i < windows.length; i += 1) {
      at += 10000;
      histogram.count = 1;
      histogram.value = windows[i].lag;
      s.sample();
    }
    return s;
  }

  await t.test('no samples yet: the summary says it is collecting', () => {
    const s = sampler.createRuntimeSampler({ limit: null });
    assert.deepEqual(s.summary(), { samples: 0, collecting: true, rssTargetBytes: 900 * 1024 * 1024 });
    assert.equal(s.latest(), null);
  });

  await t.test('the window keeps the last 30 samples and summarises them', () => {
    const many = Array.from({ length: 35 }, (_, k) => ({ lag: k === 0 ? 500 : 20, elu: 0.5, cpu: 0.2, rss: 100 + k }));
    const s = fixed(many);
    const sum = s.summary();
    assert.equal(sum.samples, 30);
    assert.equal(sum.lagP99Ms.value, 20, 'the 500 ms window has left the 5 minutes');
    assert.ok(Math.abs(sum.elu.value - 0.5) < 1e-9);
    assert.ok(Math.abs(sum.cpu.value - 0.2) < 1e-9);
    assert.equal(sum.rssBytes.value, 134, 'the newest reading');
    assert.equal(s.latest().lagP99Ms, 20);
  });

  await t.test('each figure against its target: under, at and over', () => {
    const at = (w) => fixed([w]).summary();
    const base = { lag: 10, elu: 0.1, cpu: 0.1, rss: 10 };
    assert.equal(at(Object.assign({}, base, { lag: 99.9 })).lagP99Ms.status, 'ok');
    assert.equal(at(Object.assign({}, base, { lag: 100 })).lagP99Ms.status, 'over');
    assert.equal(at(Object.assign({}, base, { elu: 0.69 })).elu.status, 'ok');
    assert.equal(at(Object.assign({}, base, { elu: 0.7 })).elu.status, 'over');
    assert.equal(at(Object.assign({}, base, { cpu: 0.69 })).cpu.status, 'ok');
    assert.equal(at(Object.assign({}, base, { cpu: 0.71 })).cpu.status, 'over');
    const mb = 1024 * 1024;
    assert.equal(at(Object.assign({}, base, { rss: 900 * mb - 1 })).rssBytes.status, 'ok');
    assert.equal(at(Object.assign({}, base, { rss: 900 * mb })).rssBytes.status, 'over');
    // With a container limit: 75% of it
    const limited = fixed([Object.assign({}, base, { rss: 700 * mb })], { limit: 1000 * mb }).summary();
    assert.equal(limited.rssBytes.target, 750 * mb);
    assert.equal(limited.rssBytes.status, 'ok');
  });

  await t.test('the container memory limit is read from cgroup v2 or v1, "max" is none', () => {
    assert.equal(sampler.containerLimit((p) => (p.endsWith('memory.max') ? '1073741824\n' : '')), 1073741824);
    assert.equal(sampler.containerLimit((p) => (p.endsWith('memory.max') ? 'max\n' : '9223372036854771712')), null);
    assert.equal(sampler.containerLimit((p) => {
      if (p.endsWith('memory.max')) throw new Error('none');
      return '536870912';
    }), 536870912);
    assert.equal(sampler.containerLimit(() => {
      throw new Error('none');
    }), null);
  });

  await t.test('start and stop: one timer, stopped cleanly; a broken reading never throws', () => {
    const s = sampler.createRuntimeSampler({ intervalMs: 60000, limit: null, cpuUsage: () => {
      throw new Error('no');
    } });
    s.start();
    s.start();
    s.sample();
    s.stop();
    s.stop();
    assert.equal(s.samples().length, 0);
  });

  await t.test('the endpoint settings: 127.0.0.1:9464 by default, 0 turns it off', () => {
    assert.deepEqual(server.settingsFromEnv({}), { port: 9464, host: '127.0.0.1' });
    assert.deepEqual(server.settingsFromEnv({ METRICS_PORT: '0' }), { port: null, host: '127.0.0.1' });
    assert.deepEqual(server.settingsFromEnv({ METRICS_PORT: 'lots' }), { port: 9464, host: '127.0.0.1' });
    assert.deepEqual(server.settingsFromEnv({ METRICS_PORT: '70000' }), { port: 9464, host: '127.0.0.1' });
    assert.deepEqual(server.settingsFromEnv({ METRICS_PORT: '9500', METRICS_HOST: ' ::1 ' }), { port: 9500, host: '::1' });
    // Loopback only: another address is refused
    for (const host of ['0.0.0.0', '10.0.0.2', '::', 'localhost.example.test'])
      assert.deepEqual(server.settingsFromEnv({ METRICS_HOST: host }), { port: 9464, host: '127.0.0.1' }, host);
  });

  await t.test('GET /metrics answers the text format; anything else 404 or 405; collection errors 500', async () => {
    const own = metrics.createMetrics();
    own.commandEnded('alexa', 'success');
    const listening = await server.startAsync({ metrics: own, port: 0, host: '127.0.0.1' });
    assert.ok(listening);
    const port = listening.address().port;
    assert.equal(listening.address().address, '127.0.0.1');
    try {
      const ok = await get(port, '/metrics');
      assert.equal(ok.status, 200);
      assert.equal(ok.headers['content-type'], 'text/plain; version=0.0.4; charset=utf-8');
      assert.match(ok.body, /smarthome_commands_total\{platform="alexa",outcome="success",side="none"\} 1/);
      assert.equal((await get(port, '/metrics?x=1')).status, 200);
      assert.equal((await get(port, '/')).status, 404);
      assert.equal((await get(port, '/metrics/')).status, 404);
      assert.equal((await get(port, '/%ZZ%00..')).status, 404);
      assert.equal((await get(port, '/metrics', 'POST')).status, 405);
      assert.equal((await get(port, '/metrics', 'HEAD')).status, 200);
      own.textAsync = async () => {
        throw new Error('broken');
      };
      assert.equal((await get(port, '/metrics')).status, 500);
      // Still answering after the failure
      assert.equal((await get(port, '/')).status, 404);
    } finally {
      await new Promise((r) => listening.close(r));
    }
    assert.equal(await server.startAsync({ metrics: own, port: null }), null, 'switched off');
  });

  await t.test('the port is never published: not in the image, and the docs say so', () => {
    const root = path.join(SRC, '..');
    const docker = fs.readFileSync(path.join(root, 'Dockerfile'), 'utf8');
    assert.ok(!/EXPOSE[^\n]*9464/.test(docker), 'the Dockerfile does not expose the metrics port');
    const doc = fs.readFileSync(path.join(root, 'docs', 'operations', 'metrics.md'), 'utf8');
    assert.match(doc, /127\.0\.0\.1/);
    assert.match(doc, /nginx/i);
    assert.match(doc, /never publish/i);
  });
};
