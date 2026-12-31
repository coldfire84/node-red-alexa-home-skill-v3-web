'use strict';
///////////////////////////////////////////////////////////////////////////
// Broker permission tests: npm run test:broker
///////////////////////////////////////////////////////////////////////////
// Starts the stack in compose.yaml (the production broker image and
// MongoDB, on 127.0.0.1), seeds it through the app's own code (seed.js)
// and migrations, checks the guards in front of the broker, runs every
// row of matrix.js in each permission state, checks that the matrix
// notices loosened rules exactly, checks that a removed permission
// stops working within the ACL cache time, and that a configuration
// reload keeps clients connected. Removes the stack at the end.
// See README.md.
//
//   npm run test:broker                          ACL cache 2 s
//   BROKER_CACHE_SECONDS=30 npm run test:broker  the production cache
//   node test/broker/run.js --list               print the matrix only
//   node test/broker/run.js --keep               leave the stack running
// Optional: BROKER_TEST_MQTT_PORT and BROKER_TEST_MONGO_PORT (free ports
// by default), BROKER_TEST_COMPOSE (the compose command, found by
// default: docker compose, podman compose or podman-compose),
// BROKER_REPORT (a file for every row's result as JSON, written also when
// a later step fails).
// Exit status: 0 every judged check as expected; 1 otherwise.
const { spawn, spawnSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { STATES, rows } = require('./matrix');
const { checkPolicy } = require('./policy');
const {
  Probe,
  open,
  close,
  subscribe,
  barrier,
  send,
  sleep,
  token,
} = require('./probe');
const { byId, ORDINARY } = require('./principals');
const { availabilityChecksAsync } = require('./availability');
const { reloadChecksAsync } = require('./reload');
const { adminRoleChecksAsync } = require('./admin-role');

const REPO = path.join(__dirname, '..', '..');
const CACHE_SECONDS = Number(process.env.BROKER_CACHE_SECONDS || 2);
const PROJECT = 'broker-acl-test-' + crypto.randomBytes(3).toString('hex');
const CONCURRENCY = 12;
const args = process.argv.slice(2);
const log = (line) => console.log(line);

const freePort = () =>
  new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(String(port)));
    });
  });

let MQTT_PORT;
let MONGO_PORT;
let APP_ENV;
function appEnv() {
  return {
    PATH: process.env.PATH,
    HOME: process.env.HOME || os.tmpdir(),
    NODE_ENV: 'production',
    MONGO_USER: 'app',
    MONGO_PASSWORD: 'app-test-password',
    MONGO_HOST: '127.0.0.1',
    MONGO_PORT,
    MQTT_USER: byId.service.username,
    MQTT_PASSWORD: byId.service.password,
    MQTT_URL: 'mqtt://127.0.0.1:' + MQTT_PORT,
    MQTT_PORT,
    BROKER_ACL_CACHE_SECONDS: String(CACHE_SECONDS),
  };
}

///////////////////////////////////////////////////////////////////////////
// The stack
///////////////////////////////////////////////////////////////////////////
function composeCommand() {
  if (process.env.BROKER_TEST_COMPOSE)
    return process.env.BROKER_TEST_COMPOSE.split(' ');
  for (const cmd of [
    ['docker', 'compose'],
    ['podman', 'compose'],
    ['podman-compose'],
  ]) {
    const r = spawnSync(cmd[0], cmd.slice(1).concat('version'), {
      stdio: 'ignore',
    });
    if (r.status === 0) return cmd;
  }
  throw new Error(
    'no compose command found: install docker or podman with compose'
  );
}

let compose;
let workDir;
const logFile = () => path.join(workDir, 'log', 'mosquitto.log');
function composeRun(...extra) {
  const r = spawnSync(
    compose[0],
    compose
      .slice(1)
      .concat(
        ['-p', PROJECT, '-f', path.join(__dirname, 'compose.yaml')],
        extra
      ),
    {
      env: Object.assign({}, process.env, {
        BROKER_TEST_CONF: path.join(workDir, 'mosquitto.conf'),
        BROKER_TEST_LOG_DIR: path.join(workDir, 'log'),
        BROKER_TEST_MQTT_PORT: MQTT_PORT,
        BROKER_TEST_MONGO_PORT: MONGO_PORT,
      }),
      encoding: 'utf8',
    }
  );
  if (r.status !== 0)
    throw new Error(
      compose.join(' ') +
        ' ' +
        extra.join(' ') +
        ' failed:\n' +
        r.stdout +
        r.stderr
    );
  return r.stdout;
}

async function waitFor(what, fn, seconds = 90) {
  const until = Date.now() + seconds * 1000;
  for (;;) {
    try {
      if (await fn()) return;
    } catch (e) {
      // not yet
    }
    if (Date.now() > until) throw new Error(what + ' did not start');
    await sleep(1000);
  }
}

// The broker answers CONNECT (a refused login counts: it is up)
const brokerUp = () =>
  new Promise((resolve) => {
    const s = net.connect(Number(MQTT_PORT), '127.0.0.1');
    s.on('connect', () =>
      s.write(
        Buffer.from([
          0x10, 14, 0, 4, 0x4d, 0x51, 0x54, 0x54, 4, 2, 0, 10, 0, 2, 0x75, 0x70,
        ])
      )
    );
    s.on('data', (d) => {
      s.destroy();
      resolve(d[0] === 0x20);
    });
    s.on('error', () => resolve(false));
    setTimeout(() => {
      s.destroy();
      resolve(false);
    }, 2000);
  });

async function upAsync() {
  compose = composeCommand();
  MQTT_PORT = process.env.BROKER_TEST_MQTT_PORT || (await freePort());
  MONGO_PORT = process.env.BROKER_TEST_MONGO_PORT || (await freePort());
  APP_ENV = appEnv();
  workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'broker-test-'));
  fs.mkdirSync(path.join(workDir, 'log'));
  // The broker runs as its own user in the container
  fs.chmodSync(path.join(workDir, 'log'), 0o777);
  // Created here so the test can read it: the broker appends to it
  fs.writeFileSync(logFile(), '');
  fs.chmodSync(logFile(), 0o666);
  const conf = fs
    .readFileSync(path.join(__dirname, 'mosquitto.conf'), 'utf8')
    .replace(/CACHE_SECONDS/g, String(CACHE_SECONDS));
  fs.writeFileSync(path.join(workDir, 'mosquitto.conf'), conf);
  composeRun('up', '-d', 'mongo');
  const { MongoClient } = require(
    require.resolve('mongodb', { paths: [REPO] })
  );
  const url =
    'mongodb://app:app-test-password@127.0.0.1:' + MONGO_PORT + '/users';
  await waitFor('MongoDB', async () => {
    const client = await MongoClient.connect(url, {
      serverSelectionTimeoutMS: 1000,
    });
    await client.db('users').command({ ping: 1 });
    await client.close();
    return true;
  });
  composeRun('up', '-d', 'broker');
  await waitFor('The broker', brokerUp);
  const client = await MongoClient.connect(url);
  return { client, db: client.db('users') };
}

function down() {
  if (!compose) return;
  try {
    composeRun('down', '-v');
  } catch (e) {
    log('  could not remove the stack: ' + e.message.split('\n')[0]);
  }
  // podman-compose leaves the project network behind
  if (compose.join(' ').startsWith('podman'))
    spawnSync('podman', ['network', 'rm', PROJECT + '_default'], {
      stdio: 'ignore',
    });
}

///////////////////////////////////////////////////////////////////////////
// Seeding and migrations, as the app and an operator run them
///////////////////////////////////////////////////////////////////////////
// Asynchronous, so the observer keeps reading (and acknowledging) while a
// script waits for the ACL cache
function node(file, argv, env = APP_ENV) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [file].concat(argv), {
      cwd: REPO,
      env,
    });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('close', (status) => resolve({ status, out }));
  });
}
async function must(file, ...argv) {
  const r = await node(file, argv);
  if (r.status !== 0)
    throw new Error(
      path.basename(file) +
        ' ' +
        argv.join(' ') +
        ' exited ' +
        r.status +
        ':\n' +
        r.out
    );
  return r.out;
}
const seed = async (step) =>
  log(
    '  ' +
      (await must(path.join(__dirname, 'seed.js'), step))
        .split('\n')
        .find((l) => l.startsWith('seed '))
  );
const scriptPath = (name) => path.join(REPO, 'scripts', name);
const script = async (name, ...argv) => {
  await must(scriptPath(name), ...argv);
  log('  ' + name + ' ' + argv.join(' ') + ': done');
};
const cacheWait = () => sleep((CACHE_SECONDS + 1) * 1000);

///////////////////////////////////////////////////////////////////////////
// Checks outside the matrix
///////////////////////////////////////////////////////////////////////////
const checks = [];
function judge(name, ok, detail = '') {
  checks.push({ name, ok });
  log(
    '  ' + (ok ? 'ok   ' : 'FAIL ') + name + (detail ? ' (' + detail + ')' : '')
  );
  return ok;
}
const line = (out, label) =>
  (out.split('\n').find((l) => l.includes(label)) || '').trim();

// The guards in front of the broker, with the unsafe usernames present
async function boundariesAsync(db) {
  // The two npm test files, each case required by name
  const resultsFile = path.join(workDir, 'npm-test-results.json');
  const npmTest = await node(
    path.join(REPO, 'test', 'run.js'),
    [],
    Object.assign({}, process.env, {
      SUITES: 'guards,features',
      TEST_FILES: '05-username-topic-level,28-broker-policy-table',
      RESULTS_FILE: resultsFile,
    })
  );
  let results = [];
  try {
    results = JSON.parse(fs.readFileSync(resultsFile, 'utf8'));
  } catch (e) {
    // judged below
  }
  const named = (part) => results.filter((r) => r.name.includes(part));
  const refused = named('sign-up refuses the username');
  const accepted = named('sign-up accepts the username');
  const policy = named('policy.js covers every kind');
  judge(
    'sign-up accepts a valid username and refuses, by the username rule, each of 8 that are not one safe topic level',
    npmTest.status === 0 &&
      refused.length === 8 &&
      refused.every((r) => r.ok) &&
      accepted.length === 1 &&
      accepted[0].ok,
    refused.filter((r) => r.ok).length +
      ' of ' +
      refused.length +
      ' refused, control ' +
      (accepted[0] ? accepted[0].ok : 'missing')
  );
  judge(
    'the policy table matches TOPICS',
    npmTest.status === 0 && policy.length === 1 && policy[0].ok
  );
  const acls = await db
    .collection('acls')
    .find({}, { projection: { _id: 0, topic: 1, acc: 1 } })
    .toArray();
  const dry = await node(scriptPath('add-notification-topic.js'), []);
  judge(
    'the notification migration counts the unsafe usernames',
    dry.status === 0 && /not one safe topic level: 3/.test(dry.out),
    line(dry.out, 'not one safe topic level')
  );
  const apply = await node(scriptPath('add-notification-topic.js'), [
    '--apply',
  ]);
  const after = await db
    .collection('acls')
    .find({}, { projection: { _id: 0, topic: 1, acc: 1 } })
    .toArray();
  judge(
    'the notification migration --apply refuses while one exists, and changes no ACL document',
    apply.status === 1 &&
      /refused/i.test(apply.out) &&
      JSON.stringify(after) === JSON.stringify(acls),
    'exit ' + apply.status
  );
  const avail = await node(scriptPath('add-availability-topic.js'), [
    '--apply',
  ]);
  const after2 = await db
    .collection('acls')
    .find({}, { projection: { _id: 0, topic: 1, acc: 1 } })
    .toArray();
  judge(
    'the availability migration neither refuses nor skips them, and changes no ACL document: it writes topics documents only, which the broker does not read',
    avail.status === 0 && JSON.stringify(after2) === JSON.stringify(acls),
    line(avail.out, 'Accounts with a topics document') +
      ', ' +
      line(avail.out, 'entry added')
  );
}

///////////////////////////////////////////////////////////////////////////
// Running rows
///////////////////////////////////////////////////////////////////////////
// Rows run a batch at a time; two rows that touch the same topic never run
// together (retained messages)
function batches(list) {
  const out = [];
  let pending = list.slice();
  while (pending.length) {
    const batch = [];
    const topics = new Set();
    const rest = [];
    for (const row of pending) {
      const touched = [row.topic, row.probe].filter(Boolean);
      if (batch.length < CONCURRENCY && !touched.some((t) => topics.has(t))) {
        batch.push(row);
        touched.forEach((t) => topics.add(t));
      } else rest.push(row);
    }
    out.push(batch);
    pending = rest;
  }
  return out;
}

const all = [];
async function runRowsAsync(
  probe,
  list,
  state,
  expectOf = (row) => row.expect[state]
) {
  const results = [];
  for (const batch of batches(list)) {
    const got = await Promise.all(batch.map((row) => probe.runAsync(row)));
    batch.forEach((row, j) => {
      const expected = expectOf(row);
      let { outcome, detail } = got[j];
      // A disconnect only a row that expects one may have
      if (
        outcome === 'protocol' &&
        expected !== 'protocol' &&
        expected !== 'record'
      ) {
        outcome = 'error';
        detail += ' (an unexpected disconnect)';
      }
      const ok =
        outcome !== 'error' && (expected === 'record' || outcome === expected);
      results.push({
        n: row.n,
        state,
        principal: row.principal,
        action: row.action,
        topic: row.topic,
        expected,
        outcome,
        ok,
        detail,
        reason: row.reason,
      });
    });
  }
  results.sort((a, b) => a.n - b.n);
  return results;
}

const shortTopic = (t) =>
  t.length > 60 ? t.slice(0, 40) + '...(' + t.length + ' chars)' : t;
const rowText = (r) =>
  '#' +
  r.n +
  ' ' +
  r.principal +
  ' ' +
  r.action +
  ' ' +
  (shortTopic(r.topic) || '-') +
  ': ' +
  r.outcome +
  (r.expected === 'record' ? '' : ' (expected ' + r.expected + ')') +
  ', ' +
  r.detail;

function report(state, results) {
  const failed = results.filter((r) => !r.ok);
  const recorded = results.filter((r) => r.expected === 'record');
  log(
    '  ' +
      state +
      ': ' +
      results.length +
      ' rows, ' +
      (results.length - failed.length) +
      ' as expected, ' +
      failed.length +
      ' not (' +
      recorded.length +
      ' recorded only)'
  );
  for (const r of failed) log('    FAIL ' + rowText(r));
  if (state === 'narrowed')
    for (const r of recorded) log('    record ' + rowText(r));
  return failed.length;
}

// Each loosened rule must turn exactly the rows it predicts from deny to
// allow, leave the others as they are, and be gone again once undone
// Rows an own-list "# acc 3" does not change: malformed packets, logins,
// and publishing under $SYS, which the broker refuses to every client
const ALLOW_ALL_EXCEPT = new Set(['protocol']);
const ownListUnchanged = (row) =>
  row.action === 'connect' ||
  (row.action.startsWith('pub-') && row.topic.startsWith('$SYS/'));

async function selfCheckAsync(probe, db, matrix) {
  const list = matrix.filter(
    (r) => ORDINARY.includes(r.principal) && r.expect.narrowed !== 'record'
  );
  const experiments = [
    {
      name: 'a pattern document command/%u/# acc 3',
      apply: () =>
        db.collection('acls').insertOne({ topic: 'command/%u/#', acc: 3 }),
      undo: () =>
        db.collection('acls').deleteOne({ topic: 'command/%u/#', acc: 3 }),
      // The policy with command/ read and write: every row predicted
      expect: (() => {
        const loose = rows({ command: { pub: true, sub: true } });
        return (row) => loose[row.n - 1].expect.narrowed;
      })(),
      mustFlip: (row) =>
        row.principal === 'alice' &&
        row.topic.startsWith('command/alice/') &&
        row.expect.narrowed === 'deny',
    },
    {
      name: "# acc 3 in alice's own list",
      apply: () =>
        db
          .collection('accounts')
          .updateOne(
            { username: 'alice' },
            { $set: { acls: [{ topic: '#', acc: 3 }] } }
          ),
      undo: () =>
        db
          .collection('accounts')
          .updateOne({ username: 'alice' }, { $unset: { acls: '' } }),
      // Alice may then do anything: every row of hers allows, but those
      // the broker refuses as malformed; nobody else's change
      expect: (row) =>
        row.principal === 'alice'
          ? ALLOW_ALL_EXCEPT.has(row.expect.narrowed) || ownListUnchanged(row)
            ? row.expect.narrowed
            : 'allow'
          : row.expect.narrowed,
      mustFlip: (row) =>
        row.principal === 'alice' &&
        row.topic.includes('bobby') &&
        !row.topic.includes('l149') &&
        row.expect.narrowed === 'deny',
    },
  ];
  for (const x of experiments) {
    await x.apply();
    await cacheWait();
    const results = await runRowsAsync(probe, list, 'narrowed', x.expect);
    const wrong = results.filter((r) => !r.ok);
    const flipped = results.filter(
      (r, i) => x.mustFlip(list[i]) && r.outcome === 'allow'
    ).length;
    const predicted = list.filter(x.mustFlip).length;
    judge(
      'self-check, ' +
        x.name +
        ': ' +
        flipped +
        ' of ' +
        predicted +
        ' predicted rows turn from deny to allow, ' +
        wrong.length +
        ' rows otherwise wrong',
      predicted > 0 && flipped === predicted && wrong.length === 0
    );
    for (const r of wrong.slice(0, 8)) log('    unexpected ' + rowText(r));
    await x.undo();
    await cacheWait();
    const back = (await runRowsAsync(probe, list, 'narrowed')).filter(
      (r) => !r.ok
    );
    judge(
      'self-check, ' + x.name + ' undone: every row as before',
      back.length === 0,
      back.length + ' rows not'
    );
    for (const r of back.slice(0, 8)) log('    FAIL ' + rowText(r));
  }
}

// A removed permission must stop working within the cache time on
// connections that already used it: alice publishes on command/ (acc 3)
// and receives on an existing state/ subscription (acc 3) once a second;
// both documents are deleted at t = 0
async function cacheCheckAsync(probe, db) {
  const url = 'mqtt://127.0.0.1:' + MQTT_PORT;
  const pub = await open(url, 'alice');
  const sub = await open(url, 'alice');
  if (pub.connackCode !== 0 || sub.connackCode !== 0)
    return judge('cache: alice logs in', false);
  if ((await subscribe(sub, 'state/alice/#')) !== 1)
    return judge('cache: alice subscribes to state/ before the removal', false);
  const tick = async () => {
    const a = token();
    const b = token();
    if (
      (await send(pub, 'command/alice/1', a, { qos: 1 })) !== true ||
      (await barrier(pub)) !== true
    )
      throw new Error('the warm connection stopped answering');
    await probe.servicePublishAsync('state/alice/1', b, {});
    if ((await barrier(sub)) !== true)
      throw new Error('the subscribed connection stopped answering');
    await probe.syncAsync();
    return {
      publish: probe.seen.has(a),
      deliver: sub.received.some((m) => m.payload === b),
    };
  };
  const warm = await tick();
  if (
    !judge(
      'cache: the permissions work before the removal',
      warm.publish && warm.deliver
    )
  )
    return;
  await db
    .collection('acls')
    .deleteMany({ topic: { $in: ['command/%u/#', 'state/%u/#'] }, acc: 3 });
  const t0 = Date.now();
  // A username that has never been used, so the broker has nothing cached
  // for it: the removal applies at once. Its login, publish and next
  // answer must all succeed for its silence to count
  const cold = await open(url, 'cold');
  const f = token();
  const coldSent =
    cold.connackCode === 0
      ? await send(cold, 'command/' + byId.cold.username + '/1', f, { qos: 1 })
      : 'login ' + cold.connackCode;
  const coldAnswered = coldSent === true ? await barrier(cold) : coldSent;
  await close(cold);
  await probe.syncAsync();
  judge(
    'cache: a username never used before is refused at once',
    coldAnswered === true && !probe.seen.has(f),
    coldAnswered === true
      ? probe.seen.has(f)
        ? 'delivered'
        : 'not delivered'
      : 'not judged: ' + coldAnswered
  );
  const last = { publish: null, deliver: null };
  let deniedAfter = { publish: false, deliver: false };
  while (Date.now() - t0 < (CACHE_SECONDS + 10) * 1000) {
    const r = await tick();
    const at = (Date.now() - t0) / 1000;
    for (const k of Object.keys(last)) if (r[k]) last[k] = at;
    if (at > CACHE_SECONDS + 2) {
      deniedAfter.publish = deniedAfter.publish || !r.publish;
      deniedAfter.deliver = deniedAfter.deliver || !r.deliver;
    }
    await sleep(500);
  }
  await close(pub);
  await close(sub);
  const deadline = CACHE_SECONDS + 2;
  const say = (v) =>
    v === null
      ? 'stopped at once'
      : 'last worked ' + v.toFixed(1) + ' s after removal';
  judge(
    'cache (' +
      CACHE_SECONDS +
      ' s): a publish on a warm connection stops by ' +
      deadline +
      ' s (' +
      say(last.publish) +
      ')',
    (last.publish === null || last.publish <= deadline) && deniedAfter.publish
  );
  judge(
    'cache (' +
      CACHE_SECONDS +
      ' s): delivery on an existing subscription stops by ' +
      deadline +
      ' s (' +
      say(last.deliver) +
      ')',
    (last.deliver === null || last.deliver <= deadline) && deniedAfter.deliver
  );
}

///////////////////////////////////////////////////////////////////////////
async function main() {
  const matrix = rows();
  const problems = checkPolicy(
    require(path.join(REPO, 'src', 'services', 'mqtt-topics'))
  );
  if (problems.length) {
    log(
      'test/broker/policy.js does not match src/services/mqtt-topics.js:\n  ' +
        problems.join('\n  ')
    );
    log(
      'Change policy.js on purpose to the access you expect, then run again.'
    );
    return 1;
  }
  if (args.includes('--list')) {
    for (const r of matrix)
      log(
        [
          r.n,
          r.principal,
          r.action,
          shortTopic(r.topic) || '-',
          STATES.map((s) => s + ':' + r.expect[s]).join(' '),
          r.reason,
        ].join(' | ')
      );
    log(matrix.length + ' rows');
    return 0;
  }
  log(
    'Broker permission tests: ' +
      matrix.length +
      ' rows per state, ACL cache ' +
      CACHE_SECONDS +
      ' s'
  );
  let failures = 0;
  let probe;
  let client;
  try {
    const stack = await upAsync();
    client = stack.client;
    const db = stack.db;
    log('Seeding as 0.59 had it, then start-up and migrations');
    await seed('accounts');
    await seed('0.59');
    await script('add-notification-topic.js', '--apply');
    await seed('0.60');
    await script('add-availability-topic.js', '--apply');
    // 0.62 start-up no longer writes presence/%u/+; the script deletes the
    // acc 3 document 0.59 left, so every presence/ row is a deny
    const presence = () =>
      db.collection('acls').countDocuments({ topic: 'presence/%u/+' });
    judge('0.59 left a presence/ pattern document', (await presence()) === 1);
    await script('remove-presence-topic.js', '--apply');
    judge(
      'remove-presence-topic.js --apply deletes the presence/ pattern',
      (await presence()) === 0
    );
    await seed('awkward-accounts');
    log('Guards in front of the broker');
    await boundariesAsync(db);
    probe = new Probe('mqtt://127.0.0.1:' + MQTT_PORT, logFile());
    await probe.startAsync();
    await cacheWait();
    const runState = async (state) => {
      const results = await runRowsAsync(probe, matrix, state);
      all.push(...results);
      failures += report(state, results);
    };
    log('State before: 0.60 started, acc 3 documents of 0.59 still there');
    await runState('before');
    log('State narrowed: narrow-broker-acls.js --apply');
    await script('narrow-broker-acls.js', '--apply');
    await runState('narrowed');
    log('Self-check');
    await selfCheckAsync(probe, db, matrix);
    log('State rolled-back: narrow-broker-acls.js --rollback --apply');
    await script('narrow-broker-acls.js', '--rollback', '--apply');
    await cacheWait();
    await runState('rolled-back');
    log('Configuration reload (SIGHUP) with a changed log_type');
    await reloadChecksAsync({
      url: 'mqtt://127.0.0.1:' + MQTT_PORT,
      probe,
      judge,
      confFile: path.join(workDir, 'mosquitto.conf'),
      logFile: logFile(),
      sighupBrokerAsync: async () => {
        composeRun('kill', '-s', 'SIGHUP', 'broker');
      },
    });
    log('ACL cache');
    await cacheCheckAsync(probe, db);
    probe.log.poll();
    judge(
      'the broker dropped no outgoing messages to a test connection',
      probe.log.dropped.length === 0,
      probe.log.dropped.slice(0, 3).join(' | ') || 'none'
    );
    log('Availability and early answers (src/services/fast-answers.js)');
    await availabilityChecksAsync({
      url: 'mqtt://127.0.0.1:' + MQTT_PORT,
      judge,
      log,
      restartBrokerAsync: async () => {
        composeRun('restart', 'broker');
        await waitFor('The broker', brokerUp);
      },
    });
    // Last: the rotation changes the service account's password
    log('Admin role (scripts/grant-admin.js) and the service password');
    await seed('grant-candidate');
    await adminRoleChecksAsync({
      url: 'mqtt://127.0.0.1:' + MQTT_PORT,
      db,
      judge,
      log,
      node,
      scriptPath,
      appEnv: () => APP_ENV,
      workDir,
      cacheWait,
    });
  } catch (e) {
    log('Broker permission tests could not finish: ' + (e && e.stack));
    failures += 1;
  } finally {
    if (process.env.BROKER_REPORT)
      fs.writeFileSync(
        process.env.BROKER_REPORT,
        JSON.stringify({ rows: all, checks }, null, 1)
      );
    if (probe) await probe.stopAsync().catch(() => {});
    if (client) await client.close();
    if (args.includes('--keep'))
      log('Stack left running (' + PROJECT + '), files in ' + workDir);
    else {
      down();
      if (workDir) fs.rmSync(workDir, { recursive: true, force: true });
    }
  }
  failures += checks.filter((c) => !c.ok).length;
  log(
    failures === 0
      ? 'Broker permission tests passed'
      : 'Broker permission tests: ' + failures + ' failed'
  );
  return failures === 0 ? 0 : 1;
}

// Ctrl-C or a CI cancel: remove the stack
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => {
    if (!args.includes('--keep')) down();
    process.exit(130);
  });

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(e);
    process.exit(1);
  }
);
