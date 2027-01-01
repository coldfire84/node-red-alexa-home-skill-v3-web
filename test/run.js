// Test runner.
//
// Boots the web app through its own src/app.js with external services
// replaced: MongoDB runs in memory; the MQTT broker, Redis, mail and rate
// limiters are stubbed. Nothing else is changed, so the same tests can run
// against any revision of src/ (see test/compare-baseline.sh).
//
//   npm test                      run all suites against ./src
//   SRC_DIR=/path/to/src npm test run against another checkout's src/
//   SUITES=characterisation       run one suite (characterisation, guards, hardening,
//                                 features)
//   TEST_FILES=97-,24-            only the files whose names contain one of these
//
// Suites:
//   characterisation  existing behaviour users rely on; must pass on every revision
//   guards            protections that also held before (by accident or another
//                     route); must pass on every revision
//   hardening         fixes; expected to fail on revisions before the fix
//   features          new behaviour; expected to fail on revisions before it
'use strict';
const path = require('path');
const fs = require('fs');
const { EventEmitter } = require('events');
const { test } = require('node:test');

const SRC = path.resolve(process.env.SRC_DIR || path.join(__dirname, '..', 'src'));
const SUITES = (process.env.SUITES || 'characterisation,guards,hardening,features').split(',');
// Optional: only the test files whose names contain one of these parts
// (TEST_FILES=97-,98- runs those two), for a quick run while working
const FILES = process.env.TEST_FILES ? process.env.TEST_FILES.split(',') : null;
// Optional JSON file with one {name, ok} entry per test (used by compare-baseline.js)
const RESULTS_FILE = process.env.RESULTS_FILE;
const results = [];

// Wrap a test context so each subtest's outcome is also recorded.
// t.test(name, { todo: 'why' }, fn) marks a known gap: it runs and reports,
// but does not fail the run; when it passes, the runner says so, so the todo
// can be removed. CONFORMANCE_STRICT=1 runs todo tests as ordinary tests.
const STRICT = process.env.CONFORMANCE_STRICT === '1';
function recording(t, prefix) {
  return {
    test: async (name, options, fn) => {
      if (typeof options === 'function') {
        fn = options;
        options = {};
      }
      const todo = !STRICT && options && options.todo;
      let ok = false; // cancelled or failed tests stay false
      await t.test(name, todo ? { todo } : {}, async (st) => {
        await fn(st);
        ok = true;
      });
      if (todo && ok) console.log('# now passes, remove its todo: ' + name);
      results.push({ name: prefix + ' / ' + name, ok: todo ? true : ok, todo: Boolean(todo) });
    },
  };
}

Object.assign(process.env, {
  NODE_ENV: 'test',
  BRAND: 'Test Brand',
  WEB_HOSTNAME: 'red.example.test',
  MQTT_USER: 'service-account',
  MQTT_PASSWORD: 'Service-Account-Password-1',
  MQTT_PORT: '1883',
  MONGO_USER: 'unused',
  MONGO_PASSWORD: 'unused',
  MONGO_HOST: 'unused',
  MQTT_URL: 'mqtt://unused',
  // The mail queue sends without spacing in the tests
  MAIL_PER_SECOND: '1000',
  // The hourly ceiling (services/mail-budget.js) has its own tests; the
  // suite's mail is not held back by it
  MAIL_HOURLY_LIMIT: '100000',
  MAIL_OPERATIONAL_PER_HOUR: '50000',
});

// Background timers in the app (MQTT command expiry, token refresh) must not
// keep the test process alive
const realSetInterval = global.setInterval;
global.setInterval = (...args) => realSetInterval(...args).unref();

// An unhandled rejection would end the Node process (as it does in
// production); record it instead so the remaining tests still run
const unhandledRejections = [];
process.on('unhandledRejection', (error) => {
  unhandledRejections.push(String(error && error.message).split('\n')[0]);
  console.error('# UNHANDLED REJECTION (would crash the server): ' + unhandledRejections.at(-1));
});

const fromSrc = (id) => require.resolve(id, { paths: [SRC] });
function stub(resolvedPath, exports) {
  require.cache[resolvedPath] = {
    id: resolvedPath,
    filename: resolvedPath,
    loaded: true,
    exports,
  };
}
const srcFile = (relative) => require.resolve(path.join(SRC, relative));

// MQTT broker: records publishes (with their options); tests emit 'message'
// to simulate Node-RED. A publish's callback runs on the next turn, with the
// error broker.publishError(topic) returns (none by default), as the client
// does once the broker acknowledges it.
const broker = new EventEmitter();
broker.published = [];
broker.connected = true;
broker.publishError = () => null;
broker.publish = (topic, message, options, callback) => {
  if (typeof options === 'function') {
    callback = options;
    options = {};
  }
  const error = broker.publishError(topic);
  if (!error) broker.published.push({ topic, message: String(message), options: options || {} });
  if (typeof callback === 'function') setImmediate(() => callback(error || undefined));
};
// The app's own subscriptions (kind/+/...) are never answered here. One for
// a single account (availability/<username>/+, account deletion) is.
broker.subscribed = [];
broker.subscribe = (filter, options, callback) => {
  broker.subscribed.push(filter);
  const levels = String(filter).split('/');
  if (typeof callback === 'function' && levels[0] === 'availability' && levels[1] !== '+')
    setImmediate(() => callback(null, [{ topic: filter, qos: 0 }]));
};
broker.unsubscribe = () => {};
stub(fromSrc('mqtt'), {
  connect: (url, options) => {
    broker.connectOptions = options;
    return broker;
  },
});
// .env file, Redis, MongoDB connect (the runner connects), mail, rate limits
stub(fromSrc('dotenv'), { config: () => ({ parsed: {} }) });
const session = require(fromSrc('express-session'));
// connect-redis 6 exported a factory taking express-session; 7 and later
// export { RedisStore }. The stub answers both, so older revisions still run.
class FakeRedisStore extends session.MemoryStore {
  constructor() {
    super();
  }
}
const fakeConnectRedis = () => FakeRedisStore;
fakeConnectRedis.RedisStore = FakeRedisStore;
// connect-redis 11 cannot be required (ES module only); the app imports it
// in loaders/redis-sessions, stubbed below
try {
  stub(fromSrc('connect-redis'), fakeConnectRedis);
} catch (e) {
  if (e.code !== 'ERR_PACKAGE_PATH_NOT_EXPORTED') throw e;
}
stub(srcFile('loaders/redis-sessions'), {
  createStore: async () => new FakeRedisStore(),
});
stub(srcFile('loaders/redis-limiter'), {});
stub(srcFile('loaders/db'), { connect() {} });
// One pass-through function for each, so a test can tell them apart
const passThrough = () => (req, res, next) => next();
stub(srcFile('loaders/limiter'), {
  defaultLimiter: passThrough(),
  restrictiveLimiter: passThrough(),
  getStateLimiter: passThrough(),
  assistantAddressLimiter: passThrough(),
  googleAccountLimiter: passThrough(),
  alexaGrantAccountLimiter: passThrough(),
  emailChangeAccountLimiter: passThrough(),
  credentialLimiter: passThrough(),
});
const mail = [];
function FakeMailer() {}
FakeMailer.prototype.send = (to, from, subject, text, html, cb) => {
  mail.push({ to, from, subject, text });
  cb(true);
};
FakeMailer.prototype.buildVerifyEmail = (token) => ({ text: token, html: token });
FakeMailer.prototype.buildLostPasswordBody = (token) => ({ text: token, html: token });
// Revisions before the mail queue: the mailer
if (fs.existsSync(path.join(SRC, 'services', 'sendemail.js'))) stub(srcFile('services/sendemail'), FakeMailer);
// The mail queue's SMTP adapter (services/mail/smtp.js): records each
// email in mail; mail.respond(email) gives the outcome ({ outcome:
// 'sent' } by default; a test may set it, and must put it back)
mail.respond = () => ({ outcome: 'sent' });
if (fs.existsSync(path.join(SRC, 'services', 'mail', 'smtp.js')))
  stub(srcFile('services/mail/smtp.js'), {
    send: async (message) => {
      const result = mail.respond(message) || { outcome: 'sent' };
      // token: the one-time code in the email's link, if it has one
      const link = /\/(?:verify|change-password|new-user\/finish)\/([A-Za-z0-9_-]+)/.exec(message.text || '');
      if (result.outcome === 'sent') mail.push({ to: message.to, from: message.from, subject: message.subject, text: message.text, html: message.html, token: link ? link[1] : undefined });
      return result;
    },
    close() {},
  });
// The breached-password check (services/breached-passwords) never reaches
// the network: every password is 'ok' unless a test sets its verdict
const breachVerdicts = new Map();
if (fs.existsSync(path.join(SRC, 'services', 'breached-passwords', 'index.js')))
  stub(srcFile('services/breached-passwords/index.js'), {
    name: 'test stub',
    checkPassword: async (password) => breachVerdicts.get(password) || 'ok',
  });

// Capture the Express app instead of listening on a port
const APP_START_TIMEOUT_MS = 30000;
function loadApp() {
  const express = require(fromSrc('express'));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('app did not start within ' + APP_START_TIMEOUT_MS + ' ms')),
      APP_START_TIMEOUT_MS
    );
    express.application.listen = function () {
      clearTimeout(timer);
      resolve(this);
      return {};
    };
    require(path.join(SRC, 'app.js'));
  });
}

// Revisions with the admin role store the end of the admin cutover; the
// suites start each file with it open
async function resetAdminCutoverAsync(mongoose) {
  const roleFile = path.join(SRC, 'services', 'admin-role.js');
  if (!fs.existsSync(roleFile)) return;
  await mongoose.connection.db
    .collection('settings')
    .deleteOne({ _id: 'admin-cutover' });
  require(roleFile).resetForTests();
}

// A server URI with the database name in its path; options (such as
// ?authSource=admin) stay after it
function withDb(uri, db) {
  const [base, query] = uri.split('?');
  return base.replace(/\/$/, '') + '/' + db + (query ? '?' + query : '');
}

test('web app (' + SRC + ')', async (t) => {
  const { MongoMemoryServer } = require('mongodb-memory-server');
  const mongoose = require(fromSrc('mongoose'));
  // TEST_MONGO_URI: a MongoDB server of the caller's, empty, such as the
  // one test/prod-mongo.sh starts at a chosen version and feature
  // compatibility; otherwise an in-memory server
  const mongo = process.env.TEST_MONGO_URI
    ? { getUri: (db) => withDb(process.env.TEST_MONGO_URI, db), stop: async () => {} }
    : await MongoMemoryServer.create({
        binary: { version: process.env.MONGOMS_VERSION || '6.0.19' },
        // Journaled, as production is: writes that wait for the journal
        // (services/lock-pin.js) are refused by the in-memory engine
        instance: { storageEngine: 'wiredTiger' },
      });
  // What the app asks of the server, for features/99-server-calls.test.js
  const calls = require('./server-calls').start(SRC);
  try {
    await mongoose.connect(mongo.getUri('users'), { monitorCommands: true });
    calls.watch(mongoose.connection.getClient());
    const app = await loadApp();
    const fixtures = require('./fixtures')(SRC);
    // Every suite and every file: a check over the whole run can judge it
    const fullRun = !FILES && ['characterisation', 'guards', 'hardening', 'features'].every((s) => SUITES.includes(s));
    const ctx = { app, broker, mail, fixtures, SRC, calls, fullRun, breachVerdicts };
    for (const suite of SUITES) {
      const dir = path.join(__dirname, suite);
      if (!fs.existsSync(dir)) continue;
      const files = fs
        .readdirSync(dir)
        .filter((f) => f.endsWith('.test.js'))
        .filter((f) => !FILES || FILES.some((part) => f.includes(part)))
        .sort();
      await t.test(suite, async (st) => {
        for (const file of files) {
          // A test file that hangs fails after two minutes instead of
          // stalling the whole run
          await st.test(file, { timeout: 120000 }, async (ft) => {
            // Each file starts with the admin cutover open (services/
            // admin-role.js), so the service account can sign in as an
            // admin: a file that signs in with an admin account ends it
            await resetAdminCutoverAsync(mongoose);
            // Revisions with feature flags: each file starts with them as
            // the file has them, before the privacy notice date
            if (fs.existsSync(path.join(SRC, 'config', 'flags.js'))) require('./flags').reset();
            try {
              await require(path.join(dir, file))(recording(ft, suite + ' / ' + file), ctx);
            } catch (e) {
              results.push({ name: suite + ' / ' + file + ' / (setup)', ok: false });
              throw e;
            }
          });
        }
      });
    }
  } catch (e) {
    // A failure outside the suites (the app did not start): the forced exit
    // below can come before the test runner reports it
    console.error(e);
    process.exitCode = 1;
    throw e;
  } finally {
    await mongoose.disconnect();
    await mongo.stop();
    results.push({
      name: 'process / no unhandled promise rejections',
      ok: unhandledRejections.length === 0,
    });
    if (RESULTS_FILE) fs.writeFileSync(RESULTS_FILE, JSON.stringify(results, null, 1));
    if (unhandledRejections.length || results.some((r) => !r.ok)) process.exitCode = 1;
    // Older revisions leave some requests unanswered; their sockets would keep
    // the process alive. Exit once results have been written.
    setTimeout(() => process.exit(), 5000).unref();
  }
});