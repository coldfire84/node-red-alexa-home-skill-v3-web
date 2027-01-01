// Boots the web app with PREVIEW_MODE=1 and writes what it saw as JSON to
// PREVIEW_RESULT_FILE (else prints it as one line, PREVIEW_RESULT {...}). Run by test/features/06-preview-mode.test.js
// in a process of its own, as the main runner's app is not in preview mode.
//
// As in test/run.js, MongoDB runs in memory and Redis is stubbed. The MQTT
// and mail libraries are replaced by counters, so the result shows whether
// the app ever tried to connect or send.
'use strict';
const path = require('path');
const request = require('supertest');

const SRC = path.resolve(process.env.SRC_DIR || path.join(__dirname, '..', 'src'));
for (const name of ['MQTT_USER', 'MQTT_PASSWORD', 'MQTT_PORT', 'MQTT_URL', 'MAIL_SERVER', 'MAIL_USER', 'MAIL_PASSWORD']) {
  delete process.env[name];
}
// The bar's version is the default (services/preview.js)
delete process.env.PREVIEW_VERSION;
Object.assign(process.env, {
  NODE_ENV: 'test',
  PREVIEW_MODE: '1',
  BRAND: 'Test Brand',
  WEB_HOSTNAME: 'red.example.test',
  MONGO_USER: 'unused',
  MONGO_PASSWORD: 'unused',
  MONGO_HOST: 'unused',
});

const seen = { phase: 'boot', mqttConnects: 0, transports: 0, mailsSent: 0, timers: [], logs: [] };

// Timers set by the app's own code (not its libraries)
for (const name of ['setInterval', 'setTimeout']) {
  const real = global[name];
  global[name] = function (fn, ms, ...rest) {
    const from = new Error().stack
      .split('\n')
      .slice(2)
      .find((line) => line.includes(SRC) && !line.includes('node_modules'));
    const handle = real.call(this, fn, ms, ...rest);
    if (from) {
      seen.timers.push({ name, ms, phase: seen.phase, from: from.trim() });
      // As in test/run.js: the app's timers do not keep this process alive
      if (handle && handle.unref) handle.unref();
    }
    return handle;
  };
}

const fromSrc = (id) => require.resolve(id, { paths: [SRC] });
const srcFile = (relative) => require.resolve(path.join(SRC, relative));
function stub(resolvedPath, exports) {
  require.cache[resolvedPath] = { id: resolvedPath, filename: resolvedPath, loaded: true, exports };
}
stub(fromSrc('mqtt'), {
  connect() {
    seen.mqttConnects += 1;
    return new (require('events').EventEmitter)();
  },
});
stub(fromSrc('nodemailer'), {
  createTransport() {
    seen.transports += 1;
    return { sendMail: (message, cb) => { seen.mailsSent += 1; cb(null, { response: 'stub' }); } };
  },
});
stub(fromSrc('dotenv'), { config: () => ({ parsed: {} }) });
const session = require(fromSrc('express-session'));
stub(srcFile('loaders/redis-sessions'), { createStore: async () => new session.MemoryStore() });
stub(srcFile('loaders/redis-limiter'), {});
stub(srcFile('loaders/db'), { connect() {} });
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
// The log lines, to find the start-up line
const logger = require(srcFile('loaders/logger'));
const realLog = logger.log.bind(logger);
logger.log = (level, message, ...rest) => {
  seen.logs.push(String(message));
  return realLog(level, message, ...rest);
};

function loadApp() {
  const express = require(fromSrc('express'));
  return new Promise((resolve) => {
    express.application.listen = function () {
      resolve(this);
      return {};
    };
    require(path.join(SRC, 'app.js'));
  });
}

async function main() {
  const { MongoMemoryServer } = require('mongodb-memory-server');
  const mongoose = require(fromSrc('mongoose'));
  const mongo = await MongoMemoryServer.create({
    binary: { version: process.env.MONGOMS_VERSION || '6.0.19' },
  });
  const out = {};
  try {
    await mongoose.connect(mongo.getUri('users'));
    const app = await loadApp();
    // Let anything start-up queued run before the boot phase ends
    await new Promise((r) => setImmediate(r));
    seen.phase = 'requests';
    const page = (url, lang) => {
      return request(app).get(lang ? '/' + lang + (url === '/' ? '/' : url) : url).set('Accept', 'text/html');
    };
    const pick = (res) => ({
      status: res.status,
      cacheControl: res.headers['cache-control'],
      robots: res.headers['x-robots-tag'],
      etag: res.headers.etag || null,
      text: res.text,
    });
    out.home = pick(await page('/'));
    out.homeDe = pick(await page('/', 'de'));
    out.help = pick(await page('/help'));
    out.css = pick(await request(app).get('/static/css/site.css'));
    out.photoFont = pick(await request(app).get('/static/fonts/funnel-sans-latin.woff2'));
    out.notFound = pick(await page('/no-such-page'));
    out.robotsTxt = pick(await request(app).get('/robots.txt'));
    out.registerPage = pick(await page('/new-user'));
    out.apiCommand = pick(
      await request(app).post('/api/v1/command').set('Authorization', 'Bearer x').send({ directive: {} })
    );
    out.googleAction = pick(await request(app).post('/api/ghome/action').send({}));
    out.tokenExchange = pick(await request(app).post('/auth/exchange').send({}));
    out.register = pick(
      await request(app)
        .post('/new-user')
        .type('form')
        .send({ username: 'previewuser', email: 'previewuser@example.test', country: 'GB', password: 'Correct-Horse-42' })
    );
    // Email-first sign-up makes no account from that request: the account
    // for the checks below, as the older form made it
    const Account = require(srcFile('models/account'));
    if (!(await Account.exists({ username: 'previewuser' })))
      await Account.register(
        new Account({ username: 'previewuser', email: 'previewuser@example.test', country: 'GB', region: 'Europe', active: true }),
        'Correct-Horse-42'
      );
    // Models build no indexes in preview mode: the accounts collection
    // (created by the insert) has its _id index only
    out.mongooseAutoIndex = mongoose.get('autoIndex');
    out.mongooseAutoCreate = mongoose.get('autoCreate');
    out.accountIndexes = (await mongoose.connection.db.collection('accounts').indexes()).map((i) => i.name);
    // Device numbers come from the counters collection; no index is made
    const sequence = require(srcFile('models/sequence'));
    out.nextValue = await sequence.nextValue(mongoose.connection, 'endpointId');
    out.counterIndexes = (await mongoose.connection.db.collection('counters').indexes()).map((i) => i.name);
    // The services that would call out or publish
    const preview = require(srcFile('services/preview'));
    const { http } = require(srcFile('services/platform-http'));
    out.outbound = await http.post('https://api.amazon.com/auth/o2/token', {}).then(
      () => 'sent',
      (e) => e.name
    );
    const account = await Account.findOne({ username: 'previewuser' });
    const notify = require(srcFile('services/notify'));
    notify.changed(account, [1]);
    notify.linked(account);
    out.notifyDeleted = await notify.deletedForOwner('previewuser', [1]);
    out.notifyStats = notify.stats.changes;
    const adminResend = require(srcFile('services/admin-resend'));
    out.resend = await Promise.all(
      [adminResend.previewAsync('all'), adminResend.startAsync({}), adminResend.resumeAsync()].map((p) =>
        p.then(() => 'ran', (e) => e.message)
      )
    );
    const { mqttClient } = require(srcFile('loaders/mqtt'));
    out.publish = await new Promise((resolve) =>
      mqttClient.publish('command/previewuser/1', '{}', (e) => resolve(e ? e.name : 'published'))
    );
    // Scheduled tasks and notifications: nothing starts, nothing is written
    const tasks = require(srcFile('services/scheduled-tasks'));
    const notifications = require(srcFile('services/notifications'));
    tasks.start();
    tasks.poke();
    await tasks.tick();
    out.taskRequest = await tasks.requestRunAsync('inactive-accounts', { mode: 'dry', by: 'previewuser' }).then(
      () => 'requested',
      (e) => e.status + ' ' + e.message
    );
    out.taskStatus = await tasks.statusAsync().then((s) => ({ preview: s.preview, tasks: s.tasks.length }));
    await notifications.notify({
      type: 'task.failed',
      key: 'inactive-accounts',
      facts: { task: 'inactive-accounts', status: 'failed', reason: 'bad limit', failures: 1, at: new Date() },
    });
    out.notices = await notifications.activeAsync();
    // Pages in preview: an admin sees the task page, and every change to a
    // task or an alert is refused; a change of email address is refused
    const PASSWORD = 'Correct-Horse-42';
    const admin = await Account.register(
      new Account({ username: 'previewadmin', email: 'previewadmin@example.test', country: 'GB', region: 'Europe', active: true, isVerified: true, admin: true }),
      PASSWORD
    );
    const ORIGIN = 'https://' + process.env.WEB_HOSTNAME;
    const agent = request.agent(app);
    out.adminLogin = (await agent.post('/login').set('Origin', ORIGIN).type('form').send({ username: admin.username, password: PASSWORD })).status;
    const tasksPage = await agent.get('/admin/tasks').set('Accept', 'text/html');
    out.adminTasksPage = tasksPage.status;
    out.adminTasksReadOnly = /This page is read-only in the preview/.test(tasksPage.text);
    const taskPage = await agent.get('/admin/tasks/inactive-accounts').set('Accept', 'text/html');
    // The session's CSRF token, as the page's scripts send it
    const token = (/<meta name="csrf-token" content="([^"]+)">/.exec(taskPage.text) || [])[1];
    out.adminTaskPage = taskPage.status;
    out.adminTaskReadOnly = /This page is read-only in the preview/.test(taskPage.text) && !/data-action=/.test(taskPage.text);
    const post = (url, body) =>
      agent.post(url).set('Origin', ORIGIN).set('X-CSRF-Token', token || '').set('Content-Type', 'application/json').send(body).then((r) => r.status + ' ' + (r.body && r.body.error));
    // Service analytics counts when opened, with nothing stored
    const statsPage = await agent.get('/admin/analytics').set('Accept', 'text/html');
    out.countPages = [statsPage].map((p) => ({
      status: p.status,
      counted: /<span class="stamp">Figures to [^<]+<\/span>/.test(p.text),
      countAgain: /Count again/.test(p.text),
      countTaskButton: /data-count-task=/.test(p.text),
    }));
    out.countRun = {
      stats: await post('/admin/tasks/refresh-analytics/run', { mode: 'apply' }),
      unused: await post('/admin/tasks/find-unused-accounts/run', { mode: 'apply' }),
    };
    out.taskChanges = {
      on: await post('/admin/tasks/inactive-accounts/enabled', { enabled: true, version: 0 }),
      off: await post('/admin/tasks/inactive-accounts/enabled', { enabled: false, version: 0 }),
      hour: await post('/admin/tasks/inactive-accounts/schedule', { hourUtc: 4, version: 0 }),
      run: await post('/admin/tasks/inactive-accounts/run', { mode: 'apply' }),
      dry: await post('/admin/tasks/inactive-accounts/run', { mode: 'dry' }),
      dismiss: await post('/admin/notifications/task.failed:inactive-accounts/dismiss', {}),
    };
    const before = await Account.findById(admin._id).lean();
    const change = await agent
      .post('/account/' + admin._id)
      .set('Origin', ORIGIN)
      .set('X-CSRF-Token', token || '')
      .type('form')
      .send({ email: 'changed@example.test', country: 'GB', currentPassword: PASSWORD });
    out.emailChange = { status: change.status, text: change.text };
    const after = await Account.findById(admin._id).lean();
    out.emailChangeWrote = JSON.stringify(before) !== JSON.stringify(after);
    out.emailChangeLinks = await mongoose.connection.db.collection('verifyemails').countDocuments({ email: 'changed@example.test' });
    out.collections = (await mongoose.connection.db.listCollections().toArray()).map((c) => c.name).sort();
    out.counts = Object.assign({}, preview.counts);
    // A timer set from the app's code on purpose, so the test can tell the
    // timer record works
    await http.sleep(1);
  } catch (e) {
    out.error = e.stack;
  } finally {
    await mongoose.disconnect();
    await mongo.stop();
  }
  out.seen = seen;
  // A file when asked for one: the pages make the result too long to be
  // sure of a pipe before the process exits
  if (process.env.PREVIEW_RESULT_FILE) {
    require('fs').writeFileSync(process.env.PREVIEW_RESULT_FILE, JSON.stringify(out));
  } else {
    process.stdout.write('\nPREVIEW_RESULT ' + JSON.stringify(out) + '\n');
  }
  process.exit(0);
}
main();
