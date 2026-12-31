'use strict';
///////////////////////////////////////////////////////////////////////////
// The internal metrics endpoint
///////////////////////////////////////////////////////////////////////////
// A second HTTP listener in the web process, separate from the Express app,
// answering GET /metrics with the service metrics (services/metrics.js) in
// the Prometheus text format 0.0.4. It is for internal use only:
//   - it binds to METRICS_HOST, 127.0.0.1 by default, so inside the
//     container only the process itself (docker exec) can reach it;
//   - METRICS_PORT is 9464 by default; 0 turns the listener off;
//   - the compose file must never publish the port, and nginx has no
//     location for it (docs/operations/metrics.md).
// No authentication while it is internal. The handler compares the path
// only (no URL parsing) and never throws: any other path answers 404, any
// other method 405, a failed collection 500.
///////////////////////////////////////////////////////////////////////////
const http = require('http');
const logger = require('../loaders/logger');

const DEFAULT_PORT = 9464;
const DEFAULT_HOST = '127.0.0.1';
const LOOPBACK = ['127.0.0.1', '::1'];

/** { port, host } from the environment; port null when switched off. */
function settingsFromEnv(env = process.env) {
  const raw = env.METRICS_PORT;
  let port = DEFAULT_PORT;
  if (raw !== undefined && String(raw).trim() !== '') {
    const n = Number(raw);
    port = Number.isInteger(n) && n >= 0 && n <= 65535 ? n : DEFAULT_PORT;
  }
  // Loopback only: any other address is refused and the default used, so
  // a setting cannot put the endpoint on the container's network
  const asked =
    typeof env.METRICS_HOST === 'string' ? env.METRICS_HOST.trim() : '';
  let host = DEFAULT_HOST;
  if (LOOPBACK.includes(asked)) host = asked;
  else if (asked !== '')
    require('../loaders/logger').log(
      'warn',
      '[Metrics] METRICS_HOST is not a loopback address: 127.0.0.1 is used'
    );
  return { port: port === 0 ? null : port, host };
}

/** The request handler for metrics (an object with textAsync, contentType). */
function handler(metrics) {
  return (req, res) => {
    try {
      const url = typeof req.url === 'string' ? req.url : '';
      const q = url.indexOf('?');
      const path = q === -1 ? url : url.slice(0, q);
      if (path !== '/metrics') {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Not found\n');
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, {
          Allow: 'GET, HEAD',
          'Content-Type': 'text/plain; charset=utf-8',
        });
        return res.end('Method not allowed\n');
      }
      Promise.resolve()
        .then(() => metrics.textAsync())
        .then(
          (body) => {
            res.writeHead(200, {
              'Content-Type': metrics.contentType,
              'Cache-Control': 'no-store',
            });
            res.end(req.method === 'HEAD' ? undefined : body);
          },
          () => {
            res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Could not collect the metrics\n');
          }
        )
        .catch(() => {});
    } catch (e) {
      try {
        res.writeHead(500);
        res.end();
      } catch (e2) {
        // The connection has gone
      }
    }
  };
}

/**
 * Starts the listener (resolves the server, or null when switched off or
 * the port cannot be opened: the web app carries on without it).
 */
function startAsync({ metrics, port, host } = {}) {
  if (port === null || port === undefined) return Promise.resolve(null);
  return new Promise((resolve) => {
    const server = http.createServer(handler(metrics));
    // Short limits: one scraper, small answers
    server.headersTimeout = 5000;
    server.requestTimeout = 10000;
    server.keepAliveTimeout = 5000;
    server.once('error', (e) => {
      logger.log('warn', '[Metrics] The metrics endpoint could not listen', {
        error: e.code || e.message,
      });
      resolve(null);
    });
    server.listen(port, host, () => {
      logger.log(
        'info',
        '[Metrics] Internal metrics endpoint on ' +
          host +
          ':' +
          server.address().port
      );
      server.unref();
      resolve(server);
    });
  });
}

module.exports = {
  settingsFromEnv,
  handler,
  startAsync,
  DEFAULT_PORT,
  DEFAULT_HOST,
};
