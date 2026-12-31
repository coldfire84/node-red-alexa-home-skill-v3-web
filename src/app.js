///////////////////////////////////////////////////////////////////////////
// Depends
///////////////////////////////////////////////////////////////////////////
// quiet: dotenv 17 and later print a line on every load
var dotenv = require('dotenv').config({ quiet: true });
var logger = require('./loaders/logger');
// PREVIEW_MODE=1: pages only, next to the live app (services/preview.js)
const preview = require('./services/preview');
const createApp = require('./server/create-app');
///////////////////////////////////////////////////////////////////////////
// Loaders/ Services
///////////////////////////////////////////////////////////////////////////
var db = require('./loaders/db'); // Load DB module, note connect happens later
var mqtt = require('./loaders/mqtt'); // Load MQTT client and connect
var redis = require('./loaders/redis-limiter'); // Load Limiter Redis connection
var state = require('./services/state'); // Load State API
const usage = require('./services/usage'); // Anonymous daily totals
const nodeRedClients = require('./services/node-red-clients');
const bridgeNotifications = require('./services/bridge-notifications');
const addInVersions = require('./services/add-in-versions');
const duplicateInstalls = require('./services/duplicate-installs');
// Daily jobs inside the app, with a lease so one process runs each
const tasks = require('./services/scheduled-tasks');
const notifications = require('./services/notifications');
const redisSessions = require('./loaders/redis-sessions'); // Session store connection
///////////////////////////////////////////////////////////////////////////
// Schema
///////////////////////////////////////////////////////////////////////////
///////////////////////////////////////////////////////////////////////////
// External Functions
///////////////////////////////////////////////////////////////////////////
const createACL = require('./services/func-services').createACL;
const setupServiceAccount =
  require('./services/func-services').setupServiceAccount;
const logAccountIndexStatus =
  require('./services/account-indexes').logAccountIndexStatus;
///////////////////////////////////////////////////////////////////////////
// Variables
///////////////////////////////////////////////////////////////////////////
// MongoDB Settings, used for express session handler DB connection
var mongo_user = process.env.MONGO_USER;
var mongo_password = process.env.MONGO_PASSWORD;
var mongo_host = process.env.MONGO_HOST || 'mongodb';
var mongo_port = process.env.MONGO_PORT || '27017';
// MQTT Settings
var mqtt_user = process.env.MQTT_USER;
var mqtt_password = process.env.MQTT_PASSWORD;
// Cookie Secret
var cookieSecret = process.env.COOKIE_SECRET || 'ihytsrf334';
if (cookieSecret == 'ihytsrf334') {
  logger.log(
    'warn',
    '[App] Using default Cookie Secret, please supply new secret using COOKIE_SECRET environment variable'
  );
} else {
  logger.log('info', '[App] Using user-defined cookie secret');
}
///////////////////////////////////////////////////////////////////////////
// Main
///////////////////////////////////////////////////////////////////////////
// *****
// Pre-flight checks
// *****
// Validate dotenv was successful
if (dotenv.error) {
  logger.log(
    'error',
    '[Core] dotenv parsing failed, please ensure you have mapped .env file to /usr/src/app/.env'
  );
  throw dotenv.error;
}
// Validate CRITICAL environment variables passed to container (preview
// mode does not connect to MQTT, so needs MongoDB's only)
if (preview.enabled()) {
  preview.logStartup(logger);
  if (!(process.env.MONGO_USER && process.env.MONGO_PASSWORD)) {
    logger.log(
      'error',
      '[Core] You MUST supply MONGO_USER and MONGO_PASSWORD environment variables'
    );
    process.exit(1);
  }
} else if (
  !(
    process.env.MONGO_USER &&
    process.env.MONGO_PASSWORD &&
    process.env.MQTT_USER &&
    process.env.MQTT_PASSWORD &&
    process.env.MQTT_PORT
  )
) {
  logger.log(
    'error',
    '[Core] You MUST supply MONGO_USER, MONGO_PASSWORD, MQTT_USER, MQTT_PASSWORD and MQTT_PORT environment variables'
  );
  process.exit(1);
}
// Validate BRAND environment variables passed to container
if (!process.env.BRAND) {
  logger.log('error', '[Core] You MUST supply BRAND environment variable');
  process.exit(1);
}
// Warn on not supply of MONGO/ MQTT host names
if (
  !(process.env.MONGO_HOST && (process.env.MQTT_URL || preview.enabled()))
) {
  logger.log(
    'warn',
    "[Core] Using 'mongodb' for Mongodb and 'mosquitto' for MQTT service endpoints, no MONGO_HOST/ MQTT_URL environment variable supplied"
  );
}
// Warn on not supply of MAIL username/ password/ server
if (
  !preview.enabled() &&
  !(
    process.env.MAIL_SERVER &&
    process.env.MAIL_USER &&
    process.env.MAIL_PASSWORD
  )
) {
  logger.log(
    'warn',
    '[Core] No MAIL_SERVER/ MAIL_USER/ MAIL_PASSWORD environment variable supplied. System generated emails will generate errors'
  );
}
// Warn once when Alexa events cannot be sent (no Login with Amazon
// credentials); Alexa linking still succeeds
require('./services/alexa-gateway').warnIfNotConfigured();
///////////////////////////////////////////////////////////////////////////
// Passport Configuration
///////////////////////////////////////////////////////////////////////////
require('./loaders/passport');
///////////////////////////////////////////////////////////////////////////
// Create Server
///////////////////////////////////////////////////////////////////////////
const createServer = async () => {
  try {
    // Connect to MongoDB
    db.connect();
    // Preview mode: none of the start-up writes, index builds or MQTT ACLs
    // below; the live app has made them on the same database
    if (preview.enabled()) return listen();
    // Setup superuser / service account
    var boolSetupServiceAccount = await setupServiceAccount(
      mqtt_user,
      mqtt_password
    );
    // Superuser setup failed, exit
    if (boolSetupServiceAccount == false) process.exit(1);
    // Admin accounts hold no superuser flag and no broker password, also
    // after a rollback to a release that wrote them (services/
    // admin-role.js). If it fails, stop: the container restarts and tries
    // again, rather than run with an admin account the broker accepts
    try {
      await require('./services/admin-role').cleanAdminAccountsAsync();
    } catch (e) {
      logger.log('error', '[App] Admin account clean-up failed', {
        error: e && e.name,
      });
      process.exit(1);
    }
    // Report whether the unique account indexes exist (read-only, never fails
    // start-up; they are created by scripts/create-account-indexes.js)
    logAccountIndexStatus(require('mongoose').connection.db, logger);
    // The same for the unique index on the addresses accounts hold: built
    // by scripts/backfill-addresses.js --apply, never here; a warning while
    // it is missing
    require('./services/address-index').logIndexStatusAsync(
      require('mongoose').connection.db,
      logger
    );
    // Collapse duplicate Alexa token documents to one per account, before
    // the app takes requests. If it still fails after a few tries (logged,
    // see alexa-gateway.js), stop: the container restarts rather than run
    // with duplicates
    try {
      await require('./services/alexa-gateway').tidyOnStartAsync();
    } catch (e) {
      process.exit(1);
    }
    // Retention index for the anonymous daily usage totals (400 days);
    // never fails start-up
    usage.ensureIndexAsync();
    // Account history: its retention index (30 days), the hourly write and
    // the check for a stop without the final write. Only with
    // RECORD_TRAFFIC=1; never fails start-up
    require('./services/activity')
      .startAsync()
      .catch(() => {});
    // Create MQTT ACLs (services/broker-acls.js): if a required one fails
    // the API will not function, exit; the availability one never stops it
    const acls = await require('./services/broker-acls').setupAsync({
      createACL,
    });
    if (acls.required !== true) process.exit(1);
    // Subscribe only now the ACLs are there
    mqtt.subscriptions.allow();
    // Device-list revisions to Node-RED, now the notification ACL is
    // checked: published again for every account, then after each
    // reconnect (services/bridge-notifications.js)
    bridgeNotifications.start();
    await listen();
    // The scheduled tasks' timer (first check two minutes from now). The
    // test runner checks the tasks itself
    if (process.env.NODE_ENV !== 'test') tasks.start();
    // Home Graph deletes of deleted accounts not done in time, hourly
    if (process.env.NODE_ENV !== 'test')
      require('./services/platform-unlink').start();
  } catch (e) {
    logger.log(
      'error',
      '[App] Create Server catch error handler, error: ' + e.stack
    );
  }
};

const listen = async () => {
  try {
    // Create Express instance
    const app = createApp({
      sessionStore: await redisSessions.createStore(),
      cookieSecret: cookieSecret,
    });

    // NodeJS App Settings
    var port, host, app_uri, app_id;
    // Set TCP port
    if (process.env.VCAP_APP_PORT) port = process.env.VCAP_APP_PORT;
    else port = process.env.WEB_APP_PORT || 3000;
    // Set IP/ host
    if (process.env.VCAP_APP_HOST) port = process.env.VCAP_APP_HOST;
    else host = process.env.WEB_APP_HOST || '0.0.0.0';
    // Express Settings
    if (process.env.VCAP_APPLICATION) {
      var application = JSON.parse(process.env.VCAP_APPLICATION);
      app_uri = application['application_uris'][0];
      app_id = 'https://' + app_uri;
    } else {
      app_uri = process.env.WEB_HOSTNAME || 'localhost';
      app_id = 'https://' + app_uri;
    }
    // Read and render the help articles before taking requests, so the
    // first visit to a help page (or the sitemap) does not wait for it
    try {
      require('./services/help').load();
    } catch (e) {
      logger.log('error', '[App] Loading the help articles failed: ' + e.message);
    }
    // Create HTTP Server, to be proxied
    var server = app.listen(port, function () {
      logger.log('info', '[Core] App listening on: ' + host + ':' + port);
      logger.log('info', '[Core] App_ID -> ' + app_id);
    });
    // Set timeout to 5 seconds
    server.setTimeout = 5000;
  } catch (e) {
    logger.log(
      'error',
      '[App] Create Server catch error handler, error: ' + e.stack
    );
  }
};

///////////////////////////////////////////////////////////////////////////
// Scheduled tasks and the admins' alerts (Admin, Scheduled tasks)
///////////////////////////////////////////////////////////////////////////
tasks.register(require('./services/tasks/inactive-accounts').task);
// Refresh analytics and Find unused accounts (read-only)
tasks.register(require('./services/tasks/counts').refreshAnalytics);
tasks.register(require('./services/tasks/counts').findUnusedAccounts);
notifications.addChannel(notifications.emailChannel());

///////////////////////////////////////////////////////////////////////////
// Statistics: anonymous daily totals and Node-RED client counts
///////////////////////////////////////////////////////////////////////////
// Not in preview mode: no broker connection, and the live app keeps the totals
if (!preview.enabled()) {
  nodeRedClients.attach(mqtt.mqttClient, { subscriptions: mqtt.subscriptions });
  bridgeNotifications.attach(mqtt.mqttClient);
  // The add-in version group per account (off unless RECORD_ADDIN_VERSIONS=1)
  addInVersions.attach(mqtt.mqttClient);
  // Two copies of one install replacing each other (email off unless
  // EMAIL_DUPLICATE_INSTALLS=1)
  duplicateInstalls.attach(mqtt.mqttClient);
  // Bridge records: each Node-RED bridge's status and since when (off
  // unless RECORD_BRIDGES=1); early answers read them for rules 3 to 5
  const bridges = require('./services/bridges');
  bridges.attach(mqtt.mqttClient, { subscriptions: mqtt.subscriptions });
  require('./services/fast-answers').settings.bridgeRecords =
    bridges.recordsForFastAnswers();
  // Early answers for commands that will obviously fail (off unless
  // FAST_ANSWERS or FAST_ANSWERS_SILENT is log or on)
  require('./services/fast-answers').attach(mqtt.mqttClient, {
    subscriptions: mqtt.subscriptions,
  });
  // Each minute the process runs is counted, and each one it was not
  // announcing itself online (services/platform-availability.js)
  usage.start({ online: serviceOnline });
  // The internal metrics endpoint (services/metrics.js,
  // services/metrics-server.js): what it reads, and the runtime sampler
  startMetrics();
}

///////////////////////////////////////////////////////////////////////////
// Service metrics: the runtime sampler and the internal metrics endpoint
///////////////////////////////////////////////////////////////////////////
function serviceOnline() {
  const latest = require('./services/platform-availability').record();
  return Boolean(latest && latest.status === 'online');
}
function startMetrics() {
  const metrics = require('./services/metrics');
  const sampler = require('./services/runtime-sampler');
  const mongoose = require('mongoose');
  Object.assign(metrics.providers, {
    inFlight: () => {
      const counts = { alexa: 0, google: 0 };
      for (const waiting of mqtt.ongoingCommands.values())
        if (waiting.platform in counts) counts[waiting.platform] += 1;
      return counts;
    },
    ready: serviceOnline,
    earlyAnswers: () =>
      require('./services/fast-answers').summary().earlyAnswers,
    fleet: () =>
      nodeRedClients.summary().versions.map((v) => ({
        status: 'online',
        version: v.version,
        count: v.clients,
      })),
    eventLoop: () => sampler.latest(),
  });
  metrics.attachMqtt(mqtt.mqttClient);
  const attachPool = () => {
    try {
      metrics.attachPool(mongoose.connection.getClient());
    } catch (e) {
      // No pool figures
    }
  };
  if (mongoose.connection.readyState === 1) attachPool();
  else mongoose.connection.once('open', attachPool);
  sampler.start();
  // The last-commands ring's sweep of idle accounts
  require('./services/recent-commands').start();
  // The listener: internal only, never under the test runner
  if (process.env.NODE_ENV === 'test') return;
  const server = require('./services/metrics-server');
  const { port, host } = server.settingsFromEnv();
  if (port === null) return;
  metrics.collectDefaults();
  server.startAsync({ metrics, port, host });
}

///////////////////////////////////////////////////////////////////////////
// Shutdown
///////////////////////////////////////////////////////////////////////////
// Send pending device change notifications and write the day's pending
// totals before the process ends (at most 5 s; docker stop waits 10 s).
// Not under the test runner, whose own exit code must stand.
require('./loaders/shutdown').onSignals({
  signals: process.env.NODE_ENV === 'test' ? [] : ['SIGTERM', 'SIGINT'],
  tasks: [
    // Tell add-ins the service is going: "offline" on availability/platform,
    // acknowledged by the broker within 2 s, then the MQTT client ends
    // (services/platform-availability.js)
    () => mqtt.availability.stopAsync(),
    // Then write what the sends added to the totals
    () =>
      require('./services/notify')
        .drainAsync()
        .then(() => usage.flushAsync()),
    () => usage.stopAsync(),
    // The hour's account history, and a record that the stop was clean
    () => require('./services/activity').stopAsync(),
    // A resend of device lists stops after the account it is sending and
    // is marked interrupted, to be resumed from the admin page
    () => require('./services/admin-resend').stopAsync(),
    // A scheduled task's run is stopped, recorded as interrupted and left
    // due for the next start. A count stops at its next pause, and stops
    // waiting for a read that does not answer (services/pacer.js)
    () => tasks.stopAsync(),
    // Preview mode: a Statistics or Unused accounts count started by a
    // page is stopped the same way, and the one waiting its turn and any
    // later one do not start (one gate for both, count-results.js)
    () => require('./services/admin-stats').stopAsync(),
    () => require('./services/unused-accounts-report').stopAsync(),
  ],
  budgetMs: 5000,
  // Only once the tasks above have stopped (the scheduled task runner
  // among them). If one has not, the process ends without closing it
  close: () => require('./models/mongoose').disconnect(),
});

createServer();