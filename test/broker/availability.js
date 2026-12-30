'use strict';
// Early answers against the real broker (src/services/fast-answers.js),
// run by run.js after the permission checks. A web app is set up as
// loaders/mqtt.js sets it up (the service account, the app's subscriptions
// in their order, the early-answer view in on mode), and accounts act as
// add-in 0.5 installs do: a retained online message on
// availability/<username>/<installId>, cleared by an empty retained
// message on a clean close or by the Last Will. Checked:
//   - availability/platform's retained message arrives after the whole
//     availability replay, with thousands of retained messages
//   - $SYS/broker/uptime is read by the service account
//   - a clean close and the Last Will set the install offline (after the
//     grace period the account is answered at once)
//   - a reconnect inside the grace period, and a same-client-ID takeover,
//     never answer early
//   - after a broker restart an install that does not come back keeps the
//     account waiting
const crypto = require('crypto');
const path = require('path');
const mqtt = require('mqtt');
const { byId } = require('./principals');

const SRC = path.join(__dirname, '..', '..', 'src');
// A replay under the broker's per-client queue (120 QoS 1 messages by
// default), and one far over it
const REPLAYED = 90;
const CUT = Number(process.env.BROKER_TEST_REPLAYED || 3000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const installId = () => crypto.randomUUID();

function connect(url, principal, extra = {}) {
  const p = byId[principal];
  return new Promise((resolve, reject) => {
    const c = mqtt.connect(
      url,
      Object.assign(
        {
          username: p.username,
          password: p.password,
          clientId: 'availability-test-' + crypto.randomBytes(6).toString('hex'),
          protocolVersion: 4,
          reconnectPeriod: 0,
          connectTimeout: 5000,
          keepalive: 60,
          clean: true,
        },
        extra
      )
    );
    const timer = setTimeout(() => reject(new Error(principal + ' did not connect')), 10000);
    c.once('connect', () => {
      clearTimeout(timer);
      resolve(c);
    });
    c.once('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
  });
}
const publish = (c, topic, payload, options = { qos: 1, retain: true }) =>
  new Promise((resolve, reject) =>
    c.publish(topic, payload, options, (e) => (e ? reject(e) : resolve()))
  );
const end = (c) => new Promise((r) => c.end(true, {}, () => r()));
const onlineMessage = (devices) =>
  JSON.stringify({ status: 'online', schema: 1, version: '0.5.0', runId: installId(), devices });

// An add-in 0.5 install: its client ID, its Last Will, its online message
async function installAsync(url, principal, id = installId(), extra = {}) {
  const username = byId[principal].username;
  const topic = 'availability/' + username + '/' + id;
  const c = await connect(url, principal, Object.assign({
    clientId: username + '-nrash-' + id,
    will: { topic, payload: '', qos: 1, retain: true },
  }, extra));
  await publish(c, topic, onlineMessage(['1']));
  return { c, id, topic, username };
}

// The web app's side: the service account with the app's own modules
async function webAsync(url, watch = new Set()) {
  const topics = require(path.join(SRC, 'services', 'mqtt-topics'));
  const { createSubscriptions } = require(path.join(SRC, 'services', 'broker-subscriptions'));
  const { createFastAnswers } = require(path.join(SRC, 'services', 'fast-answers'));
  // watch: the retained topics counted until availability/platform arrives
  const web = { offset: 0, marker: false, ours: new Set(), watch };
  const subscriptions = createSubscriptions(topics.SUBSCRIPTIONS, topics.qosOf, {
    after: topics.SUBSCRIBE_AFTER,
  });
  web.fa = createFastAnswers({
    now: () => Date.now() + web.offset,
    fastMode: () => 'on',
    silentMode: () => 'off',
    installRecords: { enabled: () => true, loadAsync: async () => [], noteLegacy: () => {} },
    recentIncident: () => false,
    serviceUser: () => byId.service.username,
  });
  await web.fa.loadRecordsAsync();
  const c = mqtt.connect(url, {
    username: byId.service.username,
    password: byId.service.password,
    clientId: 'web-test-' + crypto.randomBytes(4).toString('hex'),
    protocolVersion: 4,
    clean: true,
    resubscribe: false,
    reconnectPeriod: 1000,
    keepalive: 10,
  });
  web.c = c;
  web.fa.attach(c, { subscriptions });
  c.on('connect', () => {
    web.marker = false;
    web.ours = new Set();
    web.connectAt = Date.now();
    subscriptions.subscribe(c);
  });
  c.on('close', () => subscriptions.disconnected());
  c.on('message', (topic, message, packet) => {
    if (topic === 'availability/platform') {
      if (!web.marker) web.markerAt = Date.now();
      web.marker = true;
    } else if (!web.marker && packet.retain && web.watch && web.watch.has(topic)) {
      web.ours.add(topic);
    }
  });
  await new Promise((r) => c.once('connect', r));
  web.rule = (username, endpointId) => {
    const d = web.fa.decide({ username, endpointId, messageIds: ['t-' + crypto.randomBytes(4).toString('hex')], connected: c.connected });
    return d ? d.rule : 'wait';
  };
  web.end = () => end(c);
  return web;
}

// Waits until fn() is true (or ms pass); returns its last value
async function until(fn, ms = 10000) {
  const stop = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v || Date.now() > stop) return v;
    await sleep(50);
  }
}

async function availabilityChecksAsync({ url, judge, log, restartBrokerAsync }) {
  const opened = [];
  let web;
  try {
    const service = await connect(url, 'service');
    opened.push(service);
    await publish(service, 'availability/platform', JSON.stringify({ schema: 1, status: 'online', since: new Date().toISOString() }));

    const alice = await connect(url, 'alice');
    opened.push(alice);
    const retainAll = async (count) => {
      const list = [];
      for (let i = 0; i < count; i += 1) list.push('availability/alice/' + installId());
      for (let i = 0; i < list.length; i += 200)
        await Promise.all(list.slice(i, i + 200).map((topic) => publish(alice, topic, onlineMessage(['1']))));
      return list;
    };
    const clearAll = async (list) => {
      for (let i = 0; i < list.length; i += 200)
        await Promise.all(list.slice(i, i + 200).map((topic) => publish(alice, topic, '')));
    };

    // Far over the queue: the broker cuts the replay, and the view must
    // not take the installs past the cut for gone
    log('  publishing ' + CUT + ' retained availability messages');
    const many = await retainAll(CUT);
    const cut = await webAsync(url, new Set(many));
    // A plain subscriber at QoS 0, for comparison (recorded, not judged)
    const plain = await connect(url, 'service');
    let plainCount = 0;
    plain.on('message', (topic, m, packet) => {
      if (packet.retain && topic.startsWith('availability/alice/')) plainCount += 1;
    });
    plain.subscribe('availability/alice/+', { qos: 0 });
    // Settled by the 30 s fallback when the marker was dropped too (a
    // decision reads the quiet period)
    await until(() => cut.rule('alice', 2) === 'wait' && cut.fa.summary().settled, 45000);
    await sleep(1000);
    log('  replay of ' + CUT + ': ' + cut.ours.size + ' arrived at QoS 1 before availability/platform (marker ' + (cut.marker ? 'seen' : 'not seen') + '), ' + plainCount + ' at QoS 0');
    judge(
      'a replay the broker may have cut is detected: rules 3 to 5 wait',
      cut.fa.summary().replayCut && cut.ours.size >= 100 && cut.rule('alice', 2) === 'wait',
      'replayed ' + cut.fa.summary().replayed
    );
    await end(plain);
    await cut.end();
    await clearAll(many);

    // Under the queue: availability/platform's retained message comes
    // after the whole replay
    const replayed = await retainAll(REPLAYED);
    const started = Date.now();
    web = await webAsync(url, new Set(replayed));
    await until(() => web.marker, 60000);
    judge(
      'availability/platform arrives after the whole availability replay (' + REPLAYED + ' retained messages)',
      web.marker && web.ours.size === REPLAYED,
      'replayed before it: ' + web.ours.size + ', marker after ' + (web.markerAt ? web.markerAt - started : '-') + ' ms'
    );
    judge('the view settles on that message, before the 30 s fallback', web.fa.summary().settled && !web.fa.summary().replayCut && web.markerAt - web.connectAt < 30000);
    await until(() => web.fa.summary().brokerUptimeRead, 5000);
    judge('the service account reads $SYS/broker/uptime', web.fa.summary().brokerUptimeRead);
    await clearAll(replayed);
    // Lists sent live are trusted at once; the rest after 10 minutes of
    // broker uptime
    web.offset += 10 * 60 * 1000;

    // A clean close: an empty retained message, then the end
    const bobby = await installAsync(url, 'bobby');
    await until(() => web.rule('bobby', 2) === 'device_not_listed', 5000);
    judge('an online install with a list: a device it does not list is answered at once', web.rule('bobby', 2) === 'device_not_listed' && web.rule('bobby', 1) === 'wait');
    await publish(bobby.c, bobby.topic, '');
    await end(bobby.c);
    await sleep(500);
    const inGrace = web.rule('bobby', 1);
    web.offset += 16000;
    judge('a clean close sets offline: wait in the grace period, then BRIDGE_UNREACHABLE', inGrace === 'wait' && web.rule('bobby', 1) === 'bridge_offline', 'in the grace period: ' + inGrace);

    // The Last Will: the connection drops
    const lost = await installAsync(url, 'alice2');
    await until(() => web.rule('alice2', 2) === 'device_not_listed', 5000);
    lost.c.stream.destroy();
    await sleep(1500);
    web.offset += 16000;
    const afterWill = web.rule('alice2', 1);
    judge('the Last Will sets offline', afterWill === 'bridge_offline', afterWill);

    // The same install reconnects inside the grace period
    const back = await installAsync(url, 'alice2', lost.id);
    opened.push(back.c);
    back.c.stream.destroy();
    await sleep(300);
    const again = await installAsync(url, 'alice2', lost.id);
    opened.push(again.c);
    await sleep(500);
    const inside = web.rule('alice2', 1);
    web.offset += 16000;
    judge('a reconnect inside the grace period does not answer early', inside === 'wait' && web.rule('alice2', 1) === 'wait', inside + ', then ' + web.rule('alice2', 1));

    // A same-client-ID takeover: the second connection replaces the first
    const first = await installAsync(url, 'platform');
    opened.push(first.c);
    await until(() => web.rule('platform', 1) === 'wait' && web.rule('platform', 2) === 'device_not_listed', 5000);
    const seen = new Set();
    const sampler = setInterval(() => seen.add(web.rule('platform', 1)), 10);
    const second = await installAsync(url, 'platform', first.id);
    opened.push(second.c);
    await sleep(1500);
    clearInterval(sampler);
    web.offset += 16000;
    seen.add(web.rule('platform', 1));
    judge('a same-client-ID takeover never answers early', !seen.has('bridge_offline'), [...seen].join(', '));

    // A broker restart: the install does not come back
    if (restartBrokerAsync) {
      // bobby: the closed install (offline) and a new one, online
      const stale = await installAsync(url, 'bobby');
      opened.push(stale.c);
      await until(() => web.rule('bobby', 2) === 'device_not_listed', 5000);
      log('  restarting the broker');
      await restartBrokerAsync();
      await until(() => web.c.connected, 30000);
      // Settled by the marker or the 30 s fallback
      await until(() => web.rule('bobby', 2) === 'wait' && web.fa.summary().settled, 45000);
      web.offset += 16000;
      const after = [web.rule('bobby', 1), web.rule('bobby', 2)];
      judge('after a broker restart an install that does not come back keeps the account waiting', web.fa.summary().settled && after.every((r) => r === 'wait'), after.join(', '));
    }
  } finally {
    for (const c of opened) await end(c).catch(() => {});
    if (web && web.end) await web.end().catch(() => {});
  }
}

module.exports = { availabilityChecksAsync };
