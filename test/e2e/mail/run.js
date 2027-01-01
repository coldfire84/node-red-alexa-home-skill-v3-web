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
// Steps: sign-up and finish, signed in, sign out and in again; sign-up
// again with the same address (the already-have-an-account email, the same
// answer); lost password, the link works once; a temporary refusal (451)
// is retried and arrives once; a permanent refusal (550) fails, suppresses
// the address and the next sign-up sends nothing; the sign-up email in
// every language.
///////////////////////////////////////////////////////////////////////////
const { spawn, spawnSync } = require('child_process');
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const net = require('net');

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

// Mailpit
let MAILPIT;
async function mailTo(address) {
  const res = await fetch(
    MAILPIT +
      '/api/v1/search?query=' +
      encodeURIComponent('to:"' + address + '"')
  );
  const body = await res.json();
  return body.messages || [];
}
async function messageOf(id) {
  return (await fetch(MAILPIT + '/api/v1/message/' + id)).json();
}
async function oneMailTo(address, ms) {
  const list = await waitFor(
    'mail to ' + address,
    async () => ((await mailTo(address)).length ? mailTo(address) : null),
    ms
  );
  return messageOf(list[0].ID);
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

async function main() {
  const [mongoPort, mailSmtp, mailApi, webPort] = await Promise.all([
    freePort(),
    freePort(),
    freePort(),
    freePort(),
  ]);
  MAILPIT = 'http://' + HOST + ':' + mailApi;
  podman([
    'run',
    '-d',
    '--rm',
    '--name',
    NAME + '-mongo',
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
  await waitFor(
    'Mailpit',
    async () => (await fetch(MAILPIT + '/api/v1/info')).ok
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

  const env = Object.assign({}, process.env, {
    NODE_ENV: 'development',
    MONGO_USER: 'app',
    MONGO_PASSWORD: 'app-test-password',
    MONGO_HOST: HOST,
    MONGO_PORT: String(mongoPort),
    REDIS_SERVER: HOST,
    MQTT_USER: 'mail-e2e-service',
    MQTT_PASSWORD: 'not-used-here',
    MQTT_URL: 'mqtt://' + HOST + ':1',
    BRAND,
    WEB_HOSTNAME,
    TRUST_PROXY: '1',
    WEB_APP_HOST: HOST,
    WEB_APP_PORT: String(webPort),
    METRICS_PORT: '0',
    COOKIE_SECRET: 'mail-e2e-cookie-secret-' + stamp,
    MAIL_SERVER: HOST,
    MAIL_PORT: String(mailSmtp),
    MAIL_SECURE: 'false',
    MAIL_USER: 'test',
    MAIL_PASSWORD: 'test',
    MAIL_FROM: 'noreply@example.test',
    MAIL_SIGNUP_PER_HOUR: '200',
    MAIL_HOURLY_LIMIT: '400',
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
  const app = spawn(process.execPath, ['src/app.js'], {
    cwd: ROOT,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let appLog = '';
  app.stdout.on('data', (d) => (appLog += d));
  app.stderr.on('data', (d) => (appLog += d));
  const base = 'http://' + HOST + ':' + webPort;
  try {
    await waitFor(
      'the app',
      async () => (await fetch(base + '/new-user')).status === 200,
      90000
    );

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
        const second = await again.post(link, {});
        assert.notEqual(second.status, 303, 'the link works once');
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
            users
              .collection('mailmessages')
              .findOne({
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
    if (SERVE) await serve(base, users);
  } finally {
    app.kill('SIGTERM');
    if (madeEnv) fs.rmSync(envFile, { force: true });
    await db.close();
    if (!KEEP)
      for (const c of ['mongo', 'redis', 'mailpit'])
        podman(['rm', '-f', NAME + '-' + c], { check: false });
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
  if (!KEEP)
    for (const c of ['mongo', 'redis', 'mailpit'])
      podman(['rm', '-f', NAME + '-' + c], { check: false });
  process.exitCode = 1;
});
