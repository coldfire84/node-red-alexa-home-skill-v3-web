'use strict';
const config = require('../config/settings');
///////////////////////////////////////////////////////////////////////////
// Preview mode (PREVIEW_MODE=1): a second copy of the app, a newer release,
// running next to the live one against the same MongoDB and Redis, so the
// site can be tried before everyone gets it. It serves pages only:
// - no MQTT connection (loaders/mqtt.js gets the stand-in client below), so
//   no command, state message or alert passes through it;
// - no calls to Amazon or Google (platform-http.js, func-alexa.js,
//   func-ghome.js and notify.js refuse them), so no state report, device
//   list, Home Graph request, AcceptGrant or token refresh;
// - no email (services/mail queues nothing and counts it), and the page says so;
// - no background timers or start-up jobs (app.js, mqtt.js, notify.js,
//   usage.js, admin-resend.js);
// - no index or collection changes on the shared database
//   (models/mongoose.js, models/sequence.js, app.js);
// - every answer says Cache-Control: no-store and X-Robots-Tag: noindex,
//   nofollow, and every page shows a bar saying it is the preview.
// Changes made through the pages (devices, accounts) are saved to the
// shared database, as the bar says, except those an older live release
// cannot read: a change of email address (routes/default.js), and scheduled
// tasks and admin alerts (routes/admin-tasks.js) are refused.
// Off (unset or anything but 1): the app behaves as it always has.
///////////////////////////////////////////////////////////////////////////
const { EventEmitter } = require('events');

const ENABLED = config.get().PREVIEW_MODE === true;
// The release shown in the bar
// The release line, such as 0.62, from package.json
const VERSION = String(require('../../package.json').version).split('.').slice(0, 2).join('.');
// Paths called by servers (Alexa Lambda, Google, Node-RED): not answered
const SERVER_PATHS = ['/api', '/auth/exchange'];
const UNAVAILABLE = 'Not available in preview';

// What preview mode turns off, for the start-up log line
const OFF = [
  'MQTT connection',
  'Alexa and Google calls (state reports, device lists, Home Graph, AcceptGrant, token refresh)',
  'email',
  'background timers (command expiry, notification counters, usage totals, device list resends)',
  'start-up database writes (service account, MQTT ACLs, Alexa token tidy)',
  'index and collection creation',
  'server API paths (' + SERVER_PATHS.join(', ') + ')',
];

// What was refused or skipped, for the log
const counts = {
  emailNotSent: 0,
  outboundRefused: 0,
  notificationsSkipped: 0,
  publishRefused: 0,
};

class PreviewError extends Error {
  constructor(what) {
    super(what + ': not available in preview');
    this.name = 'PreviewError';
    this.code = 'PREVIEW';
  }
}

const enabled = () => ENABLED;

/**
 * The client loaders/mqtt.js uses in place of a broker connection: it never
 * connects, and a publish fails at once (its callback gets a PreviewError).
 */
function offlineMqttClient() {
  const client = new EventEmitter();
  client.connected = false;
  client.preview = true;
  client.subscribe = () => client;
  client.unsubscribe = () => client;
  client.publish = (topic, message, options, callback) => {
    const done = typeof options === 'function' ? options : callback;
    counts.publishRefused += 1;
    if (typeof done === 'function') done(new PreviewError('MQTT publish'));
    return client;
  };
  client.end = (force, options, callback) => {
    const done = [force, options, callback].find(
      (f) => typeof f === 'function'
    );
    if (done) done();
    return client;
  };
  return client;
}

/** Throws a PreviewError (a call to Amazon or Google was about to be made). */
function refuseOutbound(url) {
  counts.outboundRefused += 1;
  let host = 'an outside service';
  try {
    host = new URL(url).host;
  } catch (e) {}
  throw new PreviewError('Call to ' + host);
}

/** The text after "the email was sent" answers: a note that it was not. */
const mailNote = (req) => (ENABLED ? ' ' + req.t('preview.noEmail') : '');

// A language prefix ("/de", "/pt-br"): taken off before matching, so a
// prefixed address can never reach a server path
const LANGUAGE_PREFIX = /^\/[a-z]{2}(?:-[a-z]{2})?(?=\/|$)/;

/**
 * A server API path, matched as loosely as Express routes it: any letter
 * case, percent-encoded letters, repeated slashes and a language prefix.
 */
function isServerPath(rawPath) {
  let path = String(rawPath || '');
  try {
    path = decodeURIComponent(path);
  } catch (e) {
    // an undecodable path is matched as it came
  }
  path = path.toLowerCase().replace(/\/{2,}/g, '/');
  path = path.replace(LANGUAGE_PREFIX, '') || '/';
  return SERVER_PATHS.some(
    (p) => path === p.toLowerCase() || path.startsWith(p.toLowerCase() + '/')
  );
}

/**
 * First middleware: no caching or indexing of any answer (static files
 * included, whatever they set), the bar's data for the views, and server
 * API paths answered with 503.
 */
function middleware() {
  return function previewMode(req, res, next) {
    const writeHead = res.writeHead;
    res.writeHead = function (...args) {
      if (!this.headersSent) {
        this.setHeader('Cache-Control', 'no-store');
        this.setHeader('X-Robots-Tag', 'noindex, nofollow');
        this.removeHeader('ETag');
        this.removeHeader('Last-Modified');
      }
      return writeHead.apply(this, args);
    };
    res.locals.preview = { version: VERSION };
    if (isServerPath(req.path)) {
      return res.status(503).type('text/plain').send(UNAVAILABLE);
    }
    next();
  };
}

/** The start-up log line. */
function logStartup(logger) {
  logger.log(
    'warn',
    '[Preview] PREVIEW_MODE=1: serving pages only for preview ' +
      VERSION +
      '. Off: ' +
      OFF.join('; ')
  );
}

module.exports = {
  isServerPath,
  enabled,
  VERSION,
  OFF,
  SERVER_PATHS,
  UNAVAILABLE,
  counts,
  PreviewError,
  offlineMqttClient,
  refuseOutbound,
  mailNote,
  middleware,
  logStartup,
};
