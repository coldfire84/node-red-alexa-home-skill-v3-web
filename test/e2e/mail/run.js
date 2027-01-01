'use strict';
///////////////////////////////////////////////////////////////////////////
// End to end: sign-up, password reset and the mail queue against a real
// SMTP server (Mailpit) and the app run from this tree. Manual, local
// only, not run in CI (docs/operations/mail.md, "Local rehearsal").
//
//   node test/e2e/mail/run.js [--keep] [--serve]
//
// Starts MongoDB, Redis and Mailpit in podman on 127.0.0.2 (Redis has a
// fixed port, 6379, in the app), starts the app with MAIL_SERVER pointing
// at Mailpit, drives it over HTTP with a cookie jar, reads the mail from
// Mailpit's API, and removes the containers at the end (--keep leaves
// them). Addresses are in example.test. Exit 0 when every step passed.
// --serve: after the steps, makes the accounts npm run a11y signs in with
// (an ordinary one and an admin) and one sign-up link, prints the
// settings for it, and keeps the app running until stopped (Ctrl+C).
//
// Steps (docs/operations/mail.md, "Local rehearsal"): an account left
// unverified by 0.64.0 (its link, a resend, sign-up with its address);
// sign-up and finish, signed in, sign out and in again; sign-up again with
// the same address (the already-have-an-account email, the same answer);
// lost password, the link works once; a change of address (the notice
// before the link, then verified); a mail server that does not answer
// (retried, arrives once); a permanent refusal (550: failed, suppressed,
// the next sign-up sends nothing); a restart with mail queued and one
// being sent; the sign-up email in every language; screenshots of each
// screen and email at 1440 and 390 pixels; going back to 0.64.0 on the
// same database.
//
// 0.64.0 runs from its image (MAIL_E2E_OLD_IMAGE, default
// localhost/red:0.64.0) in a podman network with the same MongoDB and
// Redis, and sends over SMTPS on port 465, as it always does, to a second
// Mailpit with a certificate made for the run. Screenshots go to
// MAIL_E2E_SHOTS (default: a new folder in the system's temporary folder)
// and need Chromium (CHROME, or Playwright's).
///////////////////////////////////////////////////////////////////////////
const { spawn, spawnSync } = require('child_process');
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const net = require('net');
const os = require('os');
const screens = require('./screens');

const ROOT = path.join(__dirname, '..', '..', '..');
const HOST = '127.0.0.2';
const NAME = 'mail-e2e-' + process.pid;
const KEEP = process.argv.includes('--keep');
const SERVE = process.argv.includes('--serve');
const A11Y_USER = 'a11yuser';
const A11Y_ADMIN = 'a11yadmin';
const MONGO_IMAGE =
  'docker.io/library/mongo@sha256:e7a7fdda54cdfdb217d82af7f63cb6e0506bb010208aae7e5a99331ced7de9ed';
const REDIS_IMAGE = 'docker.io/library/redis:7.0.4';
const MAILPIT_IMAGE = 'docker.io/axllent/mailpit:latest';
const OLD_IMAGE = process.env.MAIL_E2E_OLD_IMAGE || 'localhost/red:0.64.0';
const NET = NAME + '-net';
const WEB_HOSTNAME = 'red.example.test';
const ORIGIN = 'https://' + WEB_HOSTNAME;
const BRAND = 'Test Brand';
// Passwords for this run only: a well-known phrase is refused as breached.
// The finish and reset steps make the breached-password range request, as
// the live site does; offline the check is unavailable and they pass
const PASSWORD = 'mail rehearsal ' + Math.random().toString(36).slice(2, 12);
const NEW_PASSWORD =
  'another rehearsal ' + Math.random().toString(36).slice(2, 12);
const RETRY_WAIT_MS = 90 * 1000;
const results = [];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stamp = Date.now().toString(36);
let n = 0;
const fresh = (tag) => tag + '-' + stamp + '-' + ++n + '@example.test';

function podman(args, { check = true } = {}) {
  const r = spawnSync('podman', args, { encoding: 'utf8' });
  if (check && r.status !== 0)
    throw new Error('podman ' + args.join(' ') + ': ' + r.stderr);
  return r;
}

function freePort() {
  return new Promise((resolve) => {
    const s = net.createServer().listen(0, HOST, () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

async function waitFor(what, fn, ms = 60000) {
  const until = Date.now() + ms;
  for (;;) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (e) {
      // not yet
    }
    if (Date.now() > until) throw new Error('timed out waiting for ' + what);
    await sleep(500);
  }
}

// A browser: cookies, the Origin header and the form token
// The app trusts one proxy (TRUST_PROXY=1), so a browser can stand for
// another client address: the rate limits are per address
class Browser {
  constructor(base, lang, clientAddress) {
    this.base = base;
    this.jar = new Map();
    this.forwarded = clientAddress ? { 'X-Forwarded-For': clientAddress } : {};
    if (lang) this.jar.set('lang', lang);
  }
  cookieHeader() {
    return [...this.jar].map(([k, v]) => k + '=' + v).join('; ');
  }
  keep(res) {
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const i = pair.indexOf('=');
      const value = pair.slice(i + 1);
      if (/Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(c) || value === '')
        this.jar.delete(pair.slice(0, i));
      else this.jar.set(pair.slice(0, i), value);
    }
  }
  async get(p) {
    const res = await fetch(this.base + p, {
      redirect: 'manual',
      headers: Object.assign(
        { Cookie: this.cookieHeader(), Accept: 'text/html' },
        this.forwarded
      ),
    });
    this.keep(res);
    return { status: res.status, headers: res.headers, text: await res.text() };
  }
  async post(p, form) {
    const res = await fetch(this.base + p, {
      method: 'POST',
      redirect: 'manual',
      headers: Object.assign(
        {
          Cookie: this.cookieHeader(),
          Origin: ORIGIN,
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'text/html',
        },
        this.forwarded
      ),
      body: new URLSearchParams(form).toString(),
    });
    this.keep(res);
    return { status: res.status, headers: res.headers, text: await res.text() };
  }
  // A form's token from the page at p
  async token(p) {
    const page = await this.get(p);
    const m = /name="_csrf" value="([^"]+)"/.exec(page.text);
    return { page, _csrf: m ? m[1] : undefined };
  }
}

// Mailpit: the one this tree's app sends to, and 0.64.0's (SMTPS)
let MAILPIT;
let OLD_MAILPIT;
async function mailTo(address, mailpit = MAILPIT) {
  const res = await fetch(
    mailpit +
      '/api/v1/search?query=' +
      encodeURIComponent('to:"' + address + '"')
  );
  const body = await res.json();
  return body.messages || [];
}
async function messageOf(id, mailpit = MAILPIT) {
  return (await fetch(mailpit + '/api/v1/message/' + id)).json();
}
async function oneMailTo(address, ms, mailpit = MAILPIT) {
  const list = await waitFor(
    'mail to ' + address,
    async () => {
      const found = await mailTo(address, mailpit);
      return found.length ? found : null;
    },
    ms
  );
  return messageOf(list[0].ID, mailpit);
}
function chaos(recipient) {
  return fetch(MAILPIT + '/api/v1/chaos', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      Recipient: recipient || { ErrorCode: 451, Probability: 0 },
    }),
  });
}
const linkIn = (text, kind) => {
  const m = new RegExp(
    'https://' +
      WEB_HOSTNAME.replace(/\./g, '\\.') +
      '(/' +
      kind +
      '/[A-Za-z0-9_-]+)'
  ).exec(text);
  return m && m[1];
};

async function step(name, fn) {
  const started = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - started });
    console.log('ok   ' + name);
  } catch (e) {
    results.push({ name, ok: false, error: e.message });
    console.log('FAIL ' + name + ': ' + e.message);
  }
}

// An account made as a person makes one: sign-up, the link, the finish form
async function signUpAs(base, username, clientAddress) {
  const email = fresh(username);
  const b = new Browser(base, undefined, clientAddress);
  const start = await b.token('/new-user');
  await b.post('/new-user', { email, _csrf: start._csrf });
  const link = linkIn((await oneMailTo(email)).Text, 'new-user/finish');
  const form = await b.token(link);
  const done = await b.post('/new-user/finish', {
    token: link.split('/').pop(),
    username,
    password: PASSWORD,
    country: 'GB',
    _csrf: form._csrf,
  });
  assert.equal(done.status, 303, 'finish ' + username);
}

async function serve(base, users) {
  await signUpAs(base, A11Y_USER, '198.51.100.1');
  await signUpAs(base, A11Y_ADMIN, '198.51.100.2');
  await users
    .collection('accounts')
    .updateOne({ username: A11Y_ADMIN }, { $set: { admin: true } });
  const email = fresh('a11y-finish');
  const b = new Browser(base, undefined, '198.51.100.3');
  const start = await b.token('/new-user');
  await b.post('/new-user', { email, _csrf: start._csrf });
  const finishPath = linkIn((await oneMailTo(email)).Text, 'new-user/finish');
  console.log('\nServing until stopped (Ctrl+C). For npm run a11y:');
  console.log(
    '  A11Y_BASE=' +
      base +
      ' A11Y_USER=' +
      A11Y_USER +
      ' A11Y_ADMIN=' +
      A11Y_ADMIN +
      " A11Y_PASSWORD='" +
      PASSWORD +
      "' A11Y_FINISH_PATH=" +
      finishPath
  );
  console.log('  Mailpit: ' + MAILPIT);
  await new Promise((resolve) => {
    process.once('SIGINT', resolve);
    process.once('SIGTERM', resolve);
  });
}

// The containers of a run, by their part of the name
const PARTS = ['mongo', 'redis', 'mailpit', 'mailpit-tls', 'old'];
function removeAll() {
  for (const c of PARTS) podman(['rm', '-f', NAME + '-' + c], { check: false });
  podman(['network', 'rm', '-f', NET], { check: false });
}

// A certificate for the SMTPS Mailpit that 0.64.0 sends to (its name in
// the podman network), trusted by that app only (NODE_EXTRA_CA_CERTS)
function makeCertificate(dir) {
  const r = spawnSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      path.join(dir, 'key.pem'),
      '-out',
      path.join(dir, 'cert.pem'),
      '-days',
      '2',
      '-subj',
      '/CN=mailpit-tls',
      '-addext',
      'subjectAltName=DNS:mailpit-tls',
    ],
    { encoding: 'utf8' }
  );
  if (r.status !== 0) throw new Error('openssl: ' + r.stderr);
  // Read by the containers' own users
  fs.chmodSync(dir, 0o755);
  for (const f of ['key.pem', 'cert.pem'])
    fs.chmodSync(path.join(dir, f), 0o644);
}

async function main() {
  const [mongoPort, mailSmtp, mailApi, oldMailApi, webPort, oldWebPort] =
    await Promise.all([
      freePort(),
      freePort(),
      freePort(),
      freePort(),
      freePort(),
      freePort(),
    ]);
  MAILPIT = 'http://' + HOST + ':' + mailApi;
  OLD_MAILPIT = 'http://' + HOST + ':' + oldMailApi;
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'mail-e2e-'));
  makeCertificate(work);
  // The .env file 0.64.0 reads in its folder: empty, the settings come
  // from the environment
  const oldEnvFile = path.join(work, 'old.env');
  fs.writeFileSync(oldEnvFile, '# mail end-to-end run: empty\n');
  fs.chmodSync(oldEnvFile, 0o644);
  podman(['network', 'create', NET]);
  const inNetwork = (part) => ['--network', NET, '--network-alias', part];
  podman([
    'run',
    '-d',
    '--rm',
    '--name',
    NAME + '-mongo',
    ...inNetwork('mongo'),
    '-p',
    HOST + ':' + mongoPort + ':27017',
    '-e',
    'MONGO_INITDB_ROOT_USERNAME=root',
    '-e',
    'MONGO_INITDB_ROOT_PASSWORD=root-test-password',
    '-v',
    path.join(ROOT, 'test', 'broker', 'mongo-init.js') +
      ':/docker-entrypoint-initdb.d/mongo-init.js:ro',
    '--tmpfs',
    '/data/db',
    '--tmpfs',
    '/data/configdb',
    MONGO_IMAGE,
  ]);
  podman([
    'run',
    '-d',
    '--rm',
    '--name',
    NAME + '-redis',
    ...inNetwork('redis'),
    '-p',
    HOST + ':6379:6379',
    REDIS_IMAGE,
  ]);
  podman([
    'run',
    '-d',
    '--rm',
    '--name',
    NAME + '-mailpit',
    ...inNetwork('mailpit'),
    '-p',
    HOST + ':' + mailSmtp + ':1025',
    '-p',
    HOST + ':' + mailApi + ':8025',
    '-e',
    'MP_SMTP_AUTH_ACCEPT_ANY=1',
    '-e',
    'MP_SMTP_AUTH_ALLOW_INSECURE=1',
    MAILPIT_IMAGE,
    '--enable-chaos',
  ]);
  // SMTPS on 465 for 0.64.0, which always sends there
  podman([
    'run',
    '-d',
    '--rm',
    '--name',
    NAME + '-mailpit-tls',
    ...inNetwork('mailpit-tls'),
    '--sysctl',
    'net.ipv4.ip_unprivileged_port_start=0',
    '-p',
    HOST + ':' + oldMailApi + ':8025',
    '-v',
    work + ':/certs:ro',
    '-e',
    'MP_SMTP_AUTH_ACCEPT_ANY=1',
    MAILPIT_IMAGE,
    '--smtp',
    '0.0.0.0:465',
    '--smtp-tls-cert',
    '/certs/cert.pem',
    '--smtp-tls-key',
    '/certs/key.pem',
    '--smtp-require-tls',
  ]);
  await waitFor(
    'Mailpit',
    async () =>
      (await fetch(MAILPIT + '/api/v1/info')).ok &&
      (await fetch(OLD_MAILPIT + '/api/v1/info')).ok
  );
  const mongoUrl =
    'mongodb://app:app-test-password@' + HOST + ':' + mongoPort + '/users';
  const { MongoClient } = require(
    require.resolve('mongodb', { paths: [require.resolve('mongoose')] })
  );
  const db = await waitFor('MongoDB', async () => {
    const c = await MongoClient.connect(mongoUrl, {
      serverSelectionTimeoutMS: 1000,
    });
    await c.db('users').command({ ping: 1 });
    return c;
  });
  const users = db.db('users');
  // Between steps: the per-address limits start again, as on another day
  const newDay = () => users.collection('mailadmissions').deleteMany({});

  const common = {
    NODE_ENV: 'development',
    MONGO_USER: 'app',
    MONGO_PASSWORD: 'app-test-password',
    MQTT_USER: 'mail-e2e-service',
    MQTT_PASSWORD: 'not-used-here',
    BRAND,
    WEB_HOSTNAME,
    TRUST_PROXY: '1',
    METRICS_PORT: '0',
    COOKIE_SECRET: 'mail-e2e-cookie-secret-' + stamp,
    MAIL_USER: 'test',
    MAIL_PASSWORD: 'test',
    MAIL_FROM: 'noreply@example.test',
    MAIL_HOURLY_LIMIT: '400',
  };
  const env = Object.assign({}, process.env, common, {
    MONGO_HOST: HOST,
    MONGO_PORT: String(mongoPort),
    REDIS_SERVER: HOST,
    MQTT_URL: 'mqtt://' + HOST + ':1',
    WEB_APP_HOST: HOST,
    WEB_APP_PORT: String(webPort),
    MAIL_SERVER: HOST,
    MAIL_PORT: String(mailSmtp),
    MAIL_SECURE: 'false',
    // Mailpit offers no STARTTLS
    MAIL_PLAINTEXT_LOCAL: 'true',
    MAIL_SIGNUP_PER_HOUR: '200',
    MAIL_PER_SECOND: '20',
  });
  // The app needs a .env file in its folder; the settings above come from
  // the environment, which wins. An empty one is made for the run when
  // there is none, and removed after it
  const envFile = path.join(ROOT, '.env');
  const madeEnv = !fs.existsSync(envFile);
  if (madeEnv)
    fs.writeFileSync(
      envFile,
      '# mail end-to-end run: empty, removed after it\n'
    );
  const base = 'http://' + HOST + ':' + webPort;
  const oldBase = 'http://' + HOST + ':' + oldWebPort;
  // The app from this tree; app.log() its output so far
  let app = null;
  let appLog = '';
  async function startApp() {
    const proc = spawn(process.execPath, ['src/app.js'], {
      cwd: ROOT,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    proc.stdout.on('data', (d) => (appLog += d));
    proc.stderr.on('data', (d) => (appLog += d));
    proc.exited = new Promise((resolve) => proc.once('exit', resolve));
    app = proc;
    await waitFor(
      'the app',
      async () => (await fetch(base + '/new-user')).status === 200,
      90000
    );
    return proc;
  }
  // Stops the app: SIGTERM lets it finish its work, SIGKILL stands for a
  // crash. Resolves once it has exited
  async function stopApp(signal = 'SIGTERM', ms = 90000) {
    if (!app || app.exitCode !== null || app.signalCode !== null) return;
    const proc = app;
    proc.kill(signal);
    const timer = setTimeout(() => proc.kill('SIGKILL'), ms);
    await proc.exited;
    clearTimeout(timer);
  }
  // 0.64.0 from its image, on the same database, Redis and a Mailpit of
  // its own that takes SMTPS on 465
  async function startOld() {
    const envArgs = Object.entries(
      Object.assign({}, common, {
        MONGO_HOST: 'mongo',
        MONGO_PORT: '27017',
        REDIS_SERVER: 'redis',
        MQTT_URL: 'mqtt://127.0.0.1:1',
        WEB_APP_HOST: '0.0.0.0',
        WEB_APP_PORT: '3000',
        MAIL_SERVER: 'mailpit-tls',
        NODE_EXTRA_CA_CERTS: '/certs/cert.pem',
      })
    ).flatMap(([k, v]) => ['-e', k + '=' + v]);
    podman([
      'run',
      '-d',
      '--rm',
      '--name',
      NAME + '-old',
      '--network',
      NET,
      '-p',
      HOST + ':' + oldWebPort + ':3000',
      '-v',
      oldEnvFile + ':/usr/src/app/.env:ro',
      '-v',
      work + ':/certs:ro',
      ...envArgs,
      OLD_IMAGE,
    ]);
    await waitFor(
      OLD_IMAGE,
      async () => (await fetch(oldBase + '/login')).status === 200,
      90000
    );
  }
  const stopOld = () => {
    podman(['stop', '-t', '30', NAME + '-old'], { check: false });
    podman(['rm', '-f', NAME + '-old'], { check: false });
  };
  const oldLog = () =>
    podman(['logs', NAME + '-old'], { check: false }).stdout || '';
  const oldImageThere =
    podman(['image', 'exists', OLD_IMAGE], { check: false }).status === 0;

  try {
    // An account 0.64.0 made and left unverified, with 0.64.0's link
    const old = {
      // 0.64.0's rule: 5 to 15 characters
      username: 'old' + stamp.slice(-6),
      email: fresh('old-unverified'),
      password: 'Old-Rehearsal-Password-' + stamp,
    };
    await step('0.64.0 makes an account and leaves it unverified', async () => {
      assert.ok(oldImageThere, 'no image ' + OLD_IMAGE);
      await startOld();
      try {
        const b = new Browser(oldBase, undefined, '203.0.113.1');
        const { _csrf } = await b.token('/new-user');
        const made = await b.post('/new-user', {
          username: old.username,
          email: old.email,
          password: old.password,
          country: 'GB',
          _csrf,
        });
        assert.ok(made.status < 300, 'sign-up on 0.64.0: ' + made.status);
        const mail = await oneMailTo(old.email, 30000, OLD_MAILPIT);
        old.link = linkIn(mail.Text, 'verify');
        assert.ok(old.link, 'a verification link from 0.64.0');
        assert.match(old.link.split('/').pop(), /^[0-9a-f]{32}$/);
        const account = await users
          .collection('accounts')
          .findOne({ username: old.username });
        assert.equal(account.isVerified, false);
      } finally {
        stopOld();
      }
    });

    await startApp();

    let firstAnswer;
    const strip = (text, address) =>
      text
        .split(address)
        .join('<address>')
        .replace(/name="_csrf" value="[^"]+"/g, '');
    const address = fresh('first');
    let username;
    await step(
      'sign up, open the link, finish: signed in on My Devices; sign out and in again',
      async () => {
        const b = new Browser(base);
        const { _csrf } = await b.token('/new-user');
        const sent = await b.post('/new-user', { email: address, _csrf });
        assert.equal(sent.status, 202);
        firstAnswer = strip(sent.text, address);
        const mail = await oneMailTo(address);
        assert.equal(
          mail.Subject,
          'Finish creating your ' + BRAND + ' account'
        );
        const link = linkIn(mail.Text, 'new-user/finish');
        assert.ok(link, 'a link in the email');
        const page = await b.token(link);
        assert.equal(page.page.status, 200);
        username = 'first' + stamp.slice(-6);
        const done = await b.post('/new-user/finish', {
          token: link.split('/').pop(),
          username,
          password: PASSWORD,
          country: 'GB',
          _csrf: page._csrf,
        });
        assert.equal(done.status, 303, done.text.slice(0, 300));
        const devices = await b.get('/devices');
        assert.equal(devices.status, 200);
        assert.match(devices.text, /Your account is ready\./);
        const out = await b.token('/logout');
        await b.post('/logout', { _csrf: out._csrf });
        const again = new Browser(base);
        const login = await again.token('/login');
        const signedIn = await again.post('/login', {
          username,
          password: PASSWORD,
          _csrf: login._csrf,
        });
        assert.equal(signedIn.status, 302);
        assert.equal((await again.get('/devices')).status, 200);
        // The used link: no form to open, and a finish with it is refused
        const replay = new Browser(base);
        const reopened = await replay.get(link);
        assert.equal(reopened.status, 400, 'the used link opens no form');
        const second = await replay.post('/new-user/finish', {
          token: link.split('/').pop(),
          username: username + 'x',
          password: PASSWORD,
          country: 'GB',
        });
        assert.notEqual(second.status, 303, 'the link works once');
        assert.equal(second.status, 400);
      }
    );

    await step(
      'sign up again with the same address: the already-have-an-account email, the same answer',
      async () => {
        await newDay();
        await fetch(MAILPIT + '/api/v1/messages', { method: 'DELETE' });
        const b = new Browser(base);
        const { _csrf } = await b.token('/new-user');
        const sent = await b.post('/new-user', {
          email: address.toUpperCase(),
          _csrf,
        });
        assert.equal(sent.status, 202);
        assert.equal(strip(sent.text, address.toUpperCase()), firstAnswer);
        const mail = await oneMailTo(address);
        assert.match(mail.Subject, /already have/i);
        assert.equal(linkIn(mail.Text, 'new-user/finish'), null);
      }
    );

    await step(
      "the account 0.64.0 left unverified: a resend, sign-up with its address sends the already-have-an-account email, and 0.64.0's link verifies it",
      async () => {
        assert.ok(old.link, 'no account from 0.64.0');
        await newDay();
        const b = new Browser(base, undefined, '203.0.113.2');
        const resend = await b.token('/verify-resend');
        assert.equal(
          (
            await b.post('/verify-resend', {
              email: old.email,
              _csrf: resend._csrf,
            })
          ).status,
          202
        );
        const again = await oneMailTo(old.email);
        const newLink = linkIn(again.Text, 'verify');
        assert.ok(newLink, 'a new verification link');
        assert.match(newLink.split('/').pop(), /^[A-Za-z0-9_-]{43}$/);
        await fetch(MAILPIT + '/api/v1/messages', { method: 'DELETE' });
        const c = new Browser(base, undefined, '203.0.113.3');
        const start = await c.token('/new-user');
        assert.equal(
          (await c.post('/new-user', { email: old.email, _csrf: start._csrf }))
            .status,
          202
        );
        const existing = await oneMailTo(old.email);
        assert.match(existing.Subject, /already have/i);
        assert.equal(linkIn(existing.Text, 'new-user/finish'), null);
        // The link 0.64.0 sent (its code stored as it is) still verifies
        const verified = await c.post('/verify', {
          token: old.link.split('/').pop(),
        });
        assert.equal(verified.status, 202, verified.text.slice(0, 200));
        const account = await users
          .collection('accounts')
          .findOne({ username: old.username });
        assert.equal(account.isVerified, true);
        // The newer link has nothing left to verify
        const late = await c.post('/verify', {
          token: newLink.split('/').pop(),
        });
        assert.equal(late.status, 400);
        const login = new Browser(base, undefined, '203.0.113.4');
        const form = await login.token('/login');
        assert.equal(
          (
            await login.post('/login', {
              username: old.username,
              password: old.password,
              _csrf: form._csrf,
            })
          ).status,
          302
        );
      }
    );

    await step('lost password: one email, the link resets once', async () => {
      await newDay();
      await fetch(MAILPIT + '/api/v1/messages', { method: 'DELETE' });
      const b = new Browser(base);
      const { _csrf } = await b.token('/lost-password');
      await b.post('/lost-password', { email: address, _csrf });
      const mail = await oneMailTo(address);
      const link = linkIn(mail.Text, 'change-password');
      assert.ok(link, 'a reset link');
      const form = await b.token(link);
      assert.equal(form.page.status, 200);
      const reset = await b.post('/change-password', {
        token: link.split('/').pop(),
        password: NEW_PASSWORD,
        confirm: NEW_PASSWORD,
        _csrf: form._csrf,
      });
      assert.ok(
        [200, 202, 302, 303].includes(reset.status),
        'reset: ' + reset.status
      );
      const again = await b.post('/change-password', {
        token: link.split('/').pop(),
        password: PASSWORD,
        confirm: PASSWORD,
        _csrf: form._csrf,
      });
      assert.ok(again.status >= 400, 'the second use is refused');
      await sleep(1000);
      assert.equal((await mailTo(address)).length, 1);
    });

    // The account's address after the change below
    let changedAddress;
    await step(
      'change of address: the notice to the old address is sent before the link to the new one, which verifies it',
      async () => {
        await newDay();
        await fetch(MAILPIT + '/api/v1/messages', { method: 'DELETE' });
        const b = new Browser(base, undefined, '203.0.113.5');
        const login = await b.token('/login');
        assert.equal(
          (
            await b.post('/login', {
              username,
              password: NEW_PASSWORD,
              _csrf: login._csrf,
            })
          ).status,
          302
        );
        const account = await users
          .collection('accounts')
          .findOne({ username });
        const page = await b.token('/my-account');
        assert.equal(page.page.status, 200);
        changedAddress = fresh('changed');
        const saved = await b.post('/account/' + account._id, {
          email: changedAddress,
          country: 'GB',
          currentPassword: NEW_PASSWORD,
          _csrf: page._csrf,
        });
        assert.equal(saved.status, 201, saved.text.slice(0, 200));
        const notice = await oneMailTo(address);
        const link = await oneMailTo(changedAddress);
        // When Mailpit took each, to the millisecond
        const [noticeAt] = await mailTo(address);
        const [linkAt] = await mailTo(changedAddress);
        assert.ok(
          Date.parse(noticeAt.Created) <= Date.parse(linkAt.Created),
          'the notice first'
        );
        assert.equal(
          linkIn(notice.Text, 'verify'),
          null,
          'no link in the notice'
        );
        const verifyLink = linkIn(link.Text, 'verify');
        assert.ok(verifyLink, 'a link to the new address');
        const done = await b.post('/verify', {
          token: verifyLink.split('/').pop(),
          _csrf: page._csrf,
        });
        assert.equal(done.status, 202, done.text.slice(0, 200));
        const after = await users.collection('accounts').findOne({ username });
        assert.equal(after.email, changedAddress);
        assert.equal(
          after.emailChange && after.emailChange.previous,
          undefined
        );
      }
    );

    // A 4xx reply holds the whole sender for SENDER_HOLD_MS (a provider's
    // limit), too long for this run: the mail server not answering stands
    // in for a temporary failure
    await step(
      'a mail server that does not answer: the email is retried and arrives once',
      async () => {
        podman(['pause', NAME + '-mailpit']);
        const to = fresh('retry');
        const b = new Browser(base);
        const { _csrf } = await b.token('/new-user');
        assert.equal(
          (await b.post('/new-user', { email: to, _csrf })).status,
          202
        );
        let queued;
        try {
          queued = await waitFor('a retry', () =>
            users.collection('mailmessages').findOne({
              kind: 'signup-link',
              state: 'queued',
              attempts: { $gte: 1 },
            })
          );
        } finally {
          podman(['unpause', NAME + '-mailpit']);
        }
        assert.equal(queued.outcome, 'unavailable');
        await oneMailTo(to, RETRY_WAIT_MS);
        await sleep(2000);
        assert.equal((await mailTo(to)).length, 1);
      }
    );

    await step(
      'a permanent refusal (550) fails, suppresses the address, and the next sign-up sends nothing',
      async () => {
        await (await chaos({ ErrorCode: 550, Probability: 100 })).text();
        const to = fresh('refused');
        const b = new Browser(base);
        const { _csrf } = await b.token('/new-user');
        assert.equal(
          (await b.post('/new-user', { email: to, _csrf })).status,
          202
        );
        await waitFor('the failure', () =>
          users
            .collection('mailmessages')
            .findOne({ kind: 'signup-link', state: 'failed' })
        );
        await waitFor(
          'the suppression',
          async () =>
            (await users.collection('mailsuppressions').countDocuments()) >= 1
        );
        await (await chaos(null)).text();
        await newDay();
        const c = new Browser(base);
        const t2 = await c.token('/new-user');
        assert.equal(
          (await c.post('/new-user', { email: to, _csrf: t2._csrf })).status,
          202
        );
        await sleep(5000);
        assert.equal((await mailTo(to)).length, 0);
      }
    );

    await step(
      'a restart with mail queued and one being sent: every email arrives, the interrupted one at most twice',
      async () => {
        await newDay();
        // The mail server stops answering, so the first email stays being
        // sent while the others wait
        podman(['pause', NAME + '-mailpit']);
        const to = [fresh('restart'), fresh('restart'), fresh('restart')];
        let sending;
        try {
          for (const [i, address] of to.entries()) {
            const b = new Browser(base, undefined, '203.0.113.' + (20 + i));
            const { _csrf } = await b.token('/new-user');
            assert.equal(
              (await b.post('/new-user', { email: address, _csrf })).status,
              202
            );
          }
          sending = await waitFor(
            'an email being sent',
            () =>
              users.collection('mailmessages').findOne({
                kind: 'signup-link',
                state: 'sending',
                to: { $in: to },
              }),
            30000
          );
          // A crash while it is being sent
          await stopApp('SIGKILL');
        } finally {
          podman(['unpause', NAME + '-mailpit']);
        }
        await startApp();
        // The dead process's lease and claim run out first (MAIL_CLAIM_MS)
        for (const address of to) await oneMailTo(address, 6 * 60 * 1000);
        await sleep(3000);
        for (const address of to) {
          const count = (await mailTo(address)).length;
          if (address === sending.to)
            assert.ok(count <= 2, 'the interrupted one: ' + count);
          else assert.equal(count, 1, address);
        }
      }
    );

    await step('the sign-up email in every language', async () => {
      const i18n = require(path.join(ROOT, 'src', 'services', 'i18n'));
      const problems = [];
      for (const [i, { code }] of i18n.LANGUAGES.entries()) {
        const to = fresh('lang-' + code.toLowerCase());
        // Documentation addresses (RFC 5737), one for each language
        const b = new Browser(base, code, '192.0.2.' + (i + 1));
        const { _csrf } = await b.token('/new-user');
        const sent = await b.post('/new-user', { email: to, _csrf });
        let mail;
        try {
          mail = await oneMailTo(to, 30000);
        } catch (e) {
          const signups = await users
            .collection('signups')
            .countDocuments({ email: to });
          const recent = await users
            .collection('mailmessages')
            .find(
              {},
              {
                projection: {
                  kind: 1,
                  state: 1,
                  outcome: 1,
                  locale: 1,
                  _id: 0,
                },
              }
            )
            .sort({ createdAt: -1 })
            .limit(3)
            .toArray();
          problems.push(
            code +
              ': no email (answer ' +
              sent.status +
              ', pending sign-ups ' +
              signups +
              ', latest ' +
              JSON.stringify(recent) +
              ')'
          );
          continue;
        }
        const expected = i18n
          .translator(code)
          .t('email.signup.subject', { brand: BRAND });
        if (mail.Subject !== expected)
          problems.push(code + ': ' + mail.Subject);
        if (
          code !== 'en' &&
          code !== 'en-US' &&
          /Finish creating/.test(mail.Text)
        )
          problems.push(code + ': English body');
      }
      assert.deepEqual(problems, []);
    });

    await step(
      'screenshots of each sign-up screen and email at 1440 and 390 pixels',
      async () => {
        const dir =
          process.env.MAIL_E2E_SHOTS ||
          fs.mkdtempSync(path.join(os.tmpdir(), 'mail-e2e-shots-'));
        fs.mkdirSync(dir, { recursive: true });
        const browser = await screens.launch();
        // An email as Mailpit shows its HTML part
        const mailShot = async (tab, message, file) => {
          await tab.goto(MAILPIT + '/view/' + message.ID + '.html');
          await tab.shot(path.join(dir, file));
        };
        try {
          for (const [i, width] of [1440, 390].entries()) {
            await newDay();
            const w = '-' + width + '.png';
            const tab = await browser.tab(width, {
              'X-Forwarded-For': '203.0.113.' + (40 + i),
            });
            const to = fresh('shots');
            await tab.goto(base + '/new-user');
            await tab.shot(path.join(dir, '01-sign-up' + w));
            await tab.submit(
              'document.getElementById("email").value = ' +
                JSON.stringify(to) +
                '; HTMLFormElement.prototype.submit.call(document.getElementById("email").form); true'
            );
            await tab.shot(path.join(dir, '02-check-your-email' + w));
            const mail = await oneMailTo(to);
            const link = linkIn(mail.Text, 'new-user/finish');
            await tab.goto(base + link);
            await tab.shot(path.join(dir, '04-finish' + w));
            await tab.submit(
              'const f = document.getElementById("username").form;' +
                ' f.username.value = ' +
                JSON.stringify('shots' + width + stamp.slice(-5)) +
                '; f.password.value = ' +
                JSON.stringify(PASSWORD) +
                '; if (f.country) f.country.value = "GB"; HTMLFormElement.prototype.submit.call(f); true'
            );
            await tab.shot(path.join(dir, '05-account-ready' + w));
            await tab.goto(base + link);
            await tab.shot(path.join(dir, '06-link-used' + w));
            await tab.close();
            const other = await browser.tab(width, {
              'X-Forwarded-For': '203.0.113.' + (50 + i),
            });
            await mailShot(other, mail, '03-email-sign-up-link' + w);
            await fetch(MAILPIT + '/api/v1/messages', { method: 'DELETE' });
            await newDay();
            await other.goto(base + '/new-user');
            await other.submit(
              'document.getElementById("email").value = ' +
                JSON.stringify(to) +
                '; HTMLFormElement.prototype.submit.call(document.getElementById("email").form); true'
            );
            await mailShot(
              other,
              await oneMailTo(to),
              '07-email-already-have-an-account' + w
            );
            await newDay();
            const lost = new Browser(base, undefined, '203.0.113.' + (60 + i));
            const form = await lost.token('/lost-password');
            await lost.post('/lost-password', { email: to, _csrf: form._csrf });
            const reset = await waitFor('the reset email', async () => {
              const list = await mailTo(to);
              const m = list.find((x) => !/already have/i.test(x.Subject));
              return m && messageOf(m.ID);
            });
            await mailShot(other, reset, '08-email-reset' + w);
            await other.goto(base + linkIn(reset.Text, 'change-password'));
            await other.shot(path.join(dir, '09-reset' + w));
            await other.close();
          }
        } finally {
          await browser.close();
        }
        const files = fs.readdirSync(dir).filter((f) => f.endsWith('.png'));
        assert.equal(files.length, 18, files.join(' '));
        console.log('     screenshots in ' + dir);
      }
    );

    await step(
      'back to 0.64.0 on the same database: 0.66 links give not found, queued mail is not sent, new mail is sent at once, 0.66 accounts sign in',
      async () => {
        assert.ok(oldImageThere, 'no image ' + OLD_IMAGE);
        await newDay();
        await fetch(MAILPIT + '/api/v1/messages', { method: 'DELETE' });
        // A sign-up link, a verification link and a reset link from 0.66
        const b = new Browser(base, undefined, '203.0.113.70');
        const start = await b.token('/new-user');
        const signupTo = fresh('rollback-signup');
        await b.post('/new-user', { email: signupTo, _csrf: start._csrf });
        const signupLink = linkIn(
          (await oneMailTo(signupTo)).Text,
          'new-user/finish'
        );
        assert.ok(signupLink, 'a sign-up link');
        const login = await b.token('/login');
        await b.post('/login', {
          username,
          password: NEW_PASSWORD,
          _csrf: login._csrf,
        });
        const account = await users
          .collection('accounts')
          .findOne({ username });
        const page = await b.token('/my-account');
        const pendingTo = fresh('rollback-change');
        assert.equal(
          (
            await b.post('/account/' + account._id, {
              email: pendingTo,
              country: 'GB',
              currentPassword: NEW_PASSWORD,
              _csrf: page._csrf,
            })
          ).status,
          201
        );
        const verifyLink = linkIn((await oneMailTo(pendingTo)).Text, 'verify');
        assert.ok(verifyLink, 'a verification link');
        await newDay();
        const r = new Browser(base, undefined, '203.0.113.71');
        const lost = await r.token('/lost-password');
        await r.post('/lost-password', {
          email: changedAddress,
          _csrf: lost._csrf,
        });
        const resetMail = await waitFor('the reset email', async () => {
          const list = await mailTo(changedAddress);
          const m = list.find((x) => /reset|password/i.test(x.Subject));
          return m && messageOf(m.ID);
        });
        const resetLink = linkIn(resetMail.Text, 'change-password');
        assert.ok(resetLink, 'a reset link');
        // Mail left in the queue: the mail server stops answering
        podman(['pause', NAME + '-mailpit']);
        const queuedTo = [fresh('rollback-queued'), fresh('rollback-queued')];
        try {
          for (const [i, to] of queuedTo.entries()) {
            const q = new Browser(base, undefined, '203.0.113.' + (72 + i));
            const t = await q.token('/new-user');
            await q.post('/new-user', { email: to, _csrf: t._csrf });
          }
          await waitFor('2 emails queued', async () => {
            const n = await users.collection('mailmessages').countDocuments({
              to: { $in: queuedTo },
              state: { $in: ['queued', 'sending'] },
            });
            return n === 2;
          });
          await stopApp('SIGTERM');
        } finally {
          podman(['unpause', NAME + '-mailpit']);
        }
        const left = await users.collection('mailmessages').countDocuments({
          to: { $in: queuedTo },
          state: { $in: ['queued', 'sending'] },
        });
        assert.ok(left >= 1, 'mail still queued when 0.66 stopped: ' + left);
        // 0.64.0 starts with the new collections there
        for (const c of ['mailmessages', 'signups', 'mailsuppressions'])
          assert.ok(
            (await users.listCollections({ name: c }).toArray()).length,
            c
          );
        await startOld();
        try {
          const o = new Browser(oldBase, undefined, '203.0.113.80');
          // The sign-up link: 0.64.0 has no such page
          const finish = await o.get(signupLink);
          assert.equal(finish.status, 404, 'sign-up link: ' + finish.status);
          // The verification link: not found
          const verify = await o.post('/verify', {
            token: verifyLink.split('/').pop(),
          });
          assert.equal(verify.status, 400, 'verification: ' + verify.status);
          assert.match(verify.text, /not found|could not find|invalid/i);
          // The reset link: not found
          const resetToken = resetLink.split('/').pop();
          const resetPage = await o.token(resetLink);
          const reset = await o.post('/change-password', {
            token: resetToken,
            password: 'Rollback-Password-1-' + stamp,
            confirm: 'Rollback-Password-1-' + stamp,
            _csrf: resetPage._csrf,
          });
          assert.ok(reset.status >= 400, 'reset: ' + reset.status);
          // An account made by 0.66 signs in
          const l = new Browser(oldBase, undefined, '203.0.113.81');
          const form = await l.token('/login');
          assert.equal(
            (
              await l.post('/login', {
                username,
                password: NEW_PASSWORD,
                _csrf: form._csrf,
              })
            ).status,
            302
          );
          assert.equal((await l.get('/devices')).status, 200);
          // A new request is sent at once, by 0.64.0 itself
          const n = new Browser(oldBase, undefined, '203.0.113.82');
          const lp = await n.token('/lost-password');
          await n.post('/lost-password', {
            email: changedAddress,
            _csrf: lp._csrf,
          });
          await oneMailTo(changedAddress, 30000, OLD_MAILPIT);
          // The queued mail is not sent, by either
          await sleep(15000);
          for (const to of queuedTo) {
            assert.equal((await mailTo(to)).length, 0, to);
            assert.equal((await mailTo(to, OLD_MAILPIT)).length, 0, to);
          }
          assert.doesNotMatch(oldLog(), /Unhandled|TypeError|MongoServerError/);
        } finally {
          stopOld();
        }
      }
    );
    if (SERVE) await serve(base, users);
  } finally {
    await stopApp('SIGTERM', 30000);
    if (madeEnv) fs.rmSync(envFile, { force: true });
    await db.close();
    if (!KEEP) {
      removeAll();
      fs.rmSync(work, { recursive: true, force: true });
    }
    const failed = results.filter((r) => !r.ok);
    if (failed.length || !results.length)
      console.log('\nApp log (last 3000 characters):\n' + appLog.slice(-3000));
    console.log(
      '\n' +
        (results.length - failed.length) +
        ' passed, ' +
        failed.length +
        ' failed'
    );
    process.exitCode = failed.length ? 1 : 0;
  }
}

main().catch((e) => {
  console.error(e);
  if (!KEEP) removeAll();
  process.exitCode = 1;
});
