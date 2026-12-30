'use strict';
///////////////////////////////////////////////////////////////////////////
// Broker permission tests: npm run test:broker
///////////////////////////////////////////////////////////////////////////
// Starts the stack in compose.yaml (the production broker image and
// MongoDB, on 127.0.0.1), seeds it through the app's own code
// (seed.js) and migrations, runs every row of matrix.js in each
// permission state, checks that the matrix notices a loosened rule, and
// measures how long the ACL cache keeps a removed permission working.
// Removes the stack at the end. See README.md.
//
//   npm run test:broker                        ACL cache 2 s
//   BROKER_CACHE_SECONDS=30 npm run test:broker  the production cache
//   node test/broker/run.js --list             print the matrix only
//   node test/broker/run.js --keep             leave the stack running
// Optional: BROKER_TEST_MQTT_PORT (18883), BROKER_TEST_MONGO_PORT (27118),
// BROKER_TEST_COMPOSE (the compose command, found by default: docker
// compose, podman compose or podman-compose), BROKER_REPORT (a file for
// every row's result as JSON).
// Exit status: 0 every judged row as expected; 1 otherwise.
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { STATES, rows } = require('./matrix');
const { Probe, publish, subscribe, end, sleep, token } = require('./probe');
const { byId } = require('./principals');

const REPO = path.join(__dirname, '..', '..');
const CACHE_SECONDS = Number(process.env.BROKER_CACHE_SECONDS || 2);
const MQTT_PORT = process.env.BROKER_TEST_MQTT_PORT || '18883';
const MONGO_PORT = process.env.BROKER_TEST_MONGO_PORT || '27118';
const PROJECT = 'broker-acl-test';
const CONCURRENCY = 24;
const args = process.argv.slice(2);

// The app's settings, as its container has them
const APP_ENV = {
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
const log = (line) => console.log(line);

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
let confDir;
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
        BROKER_TEST_CONF: path.join(confDir, 'mosquitto.conf'),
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
    s.on('connect', () => {
      // CONNECT, MQTT 3.1.1, client id "up", no login
      s.write(
        Buffer.from([
          0x10, 14, 0, 4, 0x4d, 0x51, 0x54, 0x54, 4, 2, 0, 10, 0, 2, 0x75, 0x70,
        ])
      );
    });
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
  confDir = fs.mkdtempSync(path.join(os.tmpdir(), 'broker-test-'));
  const conf = fs
    .readFileSync(path.join(__dirname, 'mosquitto.conf'), 'utf8')
    .replace(/CACHE_SECONDS/g, String(CACHE_SECONDS));
  fs.writeFileSync(path.join(confDir, 'mosquitto.conf'), conf);
  downQuiet();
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

function downQuiet() {
  try {
    composeRun('down', '-v');
  } catch (e) {
    // nothing to remove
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
function node(file, ...argv) {
  const r = spawnSync(process.execPath, [file].concat(argv), {
    cwd: REPO,
    env: APP_ENV,
    encoding: 'utf8',
  });
  const out = (r.stdout || '') + (r.stderr || '');
  if (r.status !== 0)
    throw new Error(
      path.basename(file) +
        ' ' +
        argv.join(' ') +
        ' exited ' +
        r.status +
        ':\n' +
        out
    );
  return out;
}
const seed = (step) =>
  log(
    '  ' +
      node(path.join(__dirname, 'seed.js'), step)
        .split('\n')
        .find((l) => l.startsWith('seed '))
  );
const script = (name, ...argv) => {
  node(path.join(REPO, 'scripts', name), ...argv);
  log('  ' + name + ' ' + argv.join(' ') + ': done');
};
const cacheWait = () => sleep((CACHE_SECONDS + 1) * 1000);

///////////////////////////////////////////////////////////////////////////
// Running rows
///////////////////////////////////////////////////////////////////////////
async function runRowsAsync(probe, list, state) {
  const results = [];
  for (let i = 0; i < list.length; i += CONCURRENCY) {
    const batch = list.slice(i, i + CONCURRENCY);
    const got = await Promise.all(batch.map((row) => probe.runAsync(row)));
    batch.forEach((row, j) => {
      const expected = row.expect[state];
      const { outcome, detail } = got[j];
      const ok = expected === 'record' || outcome === expected;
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
      ' not' +
      ' (' +
      recorded.length +
      ' recorded only)'
  );
  for (const r of failed) log('    FAIL ' + rowText(r));
  for (const r of recorded) log('    record ' + rowText(r));
  return failed.length;
}

// The rows a loosened rule must change: run with the narrowed
// expectations; it must make rows fail
async function selfCheckAsync(probe, db, matrix) {
  const experiments = [
    {
      name: 'a pattern document command/%u/# acc 3',
      apply: () =>
        db.collection('acls').insertOne({ topic: 'command/%u/#', acc: 3 }),
      undo: () =>
        db.collection('acls').deleteOne({ topic: 'command/%u/#', acc: 3 }),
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
    },
  ];
  const list = matrix.filter(
    (r) => r.principal === 'alice' && r.expect.narrowed !== 'record'
  );
  let missed = 0;
  for (const x of experiments) {
    await x.apply();
    await cacheWait();
    const failed = (await runRowsAsync(probe, list, 'narrowed')).filter(
      (r) => !r.ok
    );
    await x.undo();
    await cacheWait();
    log(
      '  self-check, ' +
        x.name +
        ': ' +
        failed.length +
        ' of ' +
        list.length +
        ' rows fail, as they must' +
        (failed.length ? '' : ' NOT')
    );
    for (const r of failed.slice(0, 6)) log('    caught ' + rowText(r));
    if (failed.length > 6) log('    ... and ' + (failed.length - 6) + ' more');
    if (failed.length === 0) missed += 1;
  }
  const clean = (await runRowsAsync(probe, list, 'narrowed')).filter(
    (r) => !r.ok
  );
  log('  self-check, rules restored: ' + clean.length + ' rows fail');
  return missed + clean.length;
}

// How long a removed permission keeps working: alice publishes on
// command/ (granted by the acc 3 document) and receives on state/ (an
// existing subscription, granted by acc 3) once a second; both documents
// are deleted at t = 0. A new connection is checked too.
async function cacheMeasureAsync(probe, db) {
  const pub = await probe.connect('alice');
  const sub = await probe.connect('alice');
  const got = new Set();
  sub.on('message', (t, p) => got.add(String(p)));
  await subscribe(sub, 'state/alice/#');
  const tick = async () => {
    const a = token();
    const b = token();
    await publish(pub, 'command/alice/1', a, { qos: 1 });
    await probe.asServiceAsync((s) =>
      publish(s, 'state/alice/1', b, { qos: 1 })
    );
    let fresh = 'n/a';
    const c = await probe.connect('alice');
    const f = token();
    await publish(c, 'command/alice/1', f, { qos: 1 });
    await sleep(400);
    await end(c);
    fresh = probe.seen.has(f);
    return { publish: probe.seen.has(a), deliver: got.has(b), fresh };
  };
  const warm = await tick();
  if (!warm.publish || !warm.deliver) {
    log('  cache: not measured, the permission did not work before removal');
    return;
  }
  await db
    .collection('acls')
    .deleteMany({ topic: { $in: ['command/%u/#', 'state/%u/#'] }, acc: 3 });
  const t0 = Date.now();
  const last = { publish: null, deliver: null, fresh: null };
  while (Date.now() - t0 < (CACHE_SECONDS + 15) * 1000) {
    const r = await tick();
    const at = (Date.now() - t0) / 1000;
    for (const k of Object.keys(last)) if (r[k] === true) last[k] = at;
    await sleep(600);
  }
  await end(pub);
  await end(sub);
  const say = (v) =>
    v === null
      ? 'stopped at once'
      : 'still worked ' + v.toFixed(1) + ' s after removal';
  log(
    '  cache (' +
      CACHE_SECONDS +
      ' s): a publish on a connected client ' +
      say(last.publish) +
      '; delivery on an existing subscription ' +
      say(last.deliver) +
      '; a new connection ' +
      say(last.fresh)
  );
}

///////////////////////////////////////////////////////////////////////////
async function main() {
  const matrix = rows();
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
  const { client, db } = await upAsync();
  const all = [];
  let failures = 0;
  let probe;
  try {
    log('Seeding as 0.59 had it, then 0.60 start-up and migrations');
    seed('accounts');
    seed('0.59');
    script('add-notification-topic.js', '--apply');
    seed('0.60');
    script('add-availability-topic.js', '--apply');
    seed('awkward-accounts');
    probe = new Probe('mqtt://127.0.0.1:' + MQTT_PORT);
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
    script('narrow-broker-acls.js', '--apply');
    await runState('narrowed');
    failures += await selfCheckAsync(probe, db, matrix);
    log('State rolled-back: narrow-broker-acls.js --rollback --apply');
    script('narrow-broker-acls.js', '--rollback', '--apply');
    await cacheWait();
    await runState('rolled-back');
    log('ACL cache measurement');
    await cacheMeasureAsync(probe, db);
  } finally {
    if (probe) await probe.stopAsync().catch(() => {});
    await client.close();
    if (args.includes('--keep')) log('Stack left running (' + PROJECT + ')');
    else downQuiet();
    fs.rmSync(confDir, { recursive: true, force: true });
  }
  if (process.env.BROKER_REPORT)
    fs.writeFileSync(process.env.BROKER_REPORT, JSON.stringify(all, null, 1));
  log(
    failures === 0
      ? 'Broker permission tests passed'
      : 'Broker permission tests: ' + failures + ' failed'
  );
  return failures === 0 ? 0 : 1;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error('Broker permission tests could not run: ' + (e && e.stack));
    if (!args.includes('--keep') && compose) downQuiet();
    process.exit(1);
  }
);
