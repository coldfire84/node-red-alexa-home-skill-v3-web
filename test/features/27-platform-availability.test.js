'use strict';
// The service announces itself on availability/platform
// (services/platform-availability.js): retained, QoS 1, "online" with
// since once state/# and response/# are granted on the current connection
// (retries included) and the database is connected; "offline" without
// since as the Last Will, on SIGTERM (acknowledged within 2 s, then the
// client ends, forced when it is not) and while the database is down. It
// republishes "online" when it reads "offline" or an empty message while
// ready, and drops its unacknowledged availability publishes when the
// connection closes. The MQTT client reads keepalive (10 s) and leaves
// resubscribing to the tracker. Admin statistics shows the message as
// last published.
const assert = require('assert/strict');
const path = require('path');
const fs = require('fs');
const { EventEmitter } = require('events');

module.exports = async (t, { app, broker, fixtures, SRC }) => {
  const availability = require(path.join(SRC, 'services', 'platform-availability'));
  const { createSubscriptions } = require(path.join(SRC, 'services', 'broker-subscriptions'));
  const topics = require(path.join(SRC, 'services', 'mqtt-topics'));
  const inbound = require(path.join(SRC, 'services', 'mqtt-inbound'));
  const TOPIC = 'availability/platform';
  const tick = () => new Promise((r) => setImmediate(r));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // A client that records publishes and lets the test answer subscriptions
  // (grant(filter, qos) or refuse(filter)) and acknowledgements
  function fakeClient({ ack = true } = {}) {
    const c = new EventEmitter();
    c.connected = false;
    c.published = [];
    c.removed = [];
    c.ended = [];
    c.waiting = new Map();
    c.subscribe = (filter, options, cb) => c.waiting.set(filter, cb);
    c.grant = (filter) => c.waiting.get(filter)(null, [{ topic: filter, qos: topics.qosOf(filter) }]);
    c.refuse = (filter) => c.waiting.get(filter)(null, [{ topic: filter, qos: 128 }]);
    let id = 0;
    c.publish = (topic, message, options, cb) => {
      id += 1;
      c.published.push({ topic, message: String(message), options, id });
      c.emit('packetsend', { cmd: 'publish', topic, qos: options.qos, messageId: id });
      if (ack) setImmediate(() => cb && cb());
      else c.pending = cb;
    };
    c.removeOutgoingMessage = (messageId) => c.removed.push(messageId);
    c.end = (force, options, cb) => {
      c.ended.push(force);
      c.connected = false;
      setImmediate(cb);
    };
    c.connect = () => {
      c.connected = true;
      c.emit('connect');
    };
    c.drop = () => {
      c.connected = false;
      c.emit('close');
    };
    return c;
  }
  function setup({ db = 1, ack = true, retry, shutdownMs } = {}) {
    const client = fakeClient({ ack });
    const database = new EventEmitter();
    database.readyState = db;
    let platform;
    const subscriptions = createSubscriptions(topics.SUBSCRIPTIONS, topics.qosOf, {
      retry: retry || { firstMs: 5, maxMs: 10 },
      onChange: () => platform.update(),
    });
    platform = availability.createPlatformAvailability({ subscriptions: () => subscriptions, database, shutdownMs });
    platform.attach(client);
    client.on('connect', () => subscriptions.subscribe(client));
    client.on('close', () => subscriptions.disconnected());
    const ours = () => client.published.filter((p) => p.topic === TOPIC).map((p) => Object.assign(JSON.parse(p.message), { retain: p.options.retain, qos: p.options.qos }));
    const grantAll = () => topics.SUBSCRIPTIONS.forEach((f) => client.grant(f));
    return { client, database, subscriptions, platform, ours, grantAll };
  }
  const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;

  await t.test('the client: keepalive 10 s, no resubscribe by MQTT.js, and an "offline" Last Will without since', () => {
    const options = broker.connectOptions;
    assert.equal(options.keepalive, 10);
    assert.equal('keepAlive' in options, false);
    assert.equal(options.resubscribe, false);
    assert.deepEqual(options.will, { topic: TOPIC, payload: '{"schema":1,"status":"offline"}', qos: 1, retain: true });
    assert.deepEqual(JSON.parse(options.will.payload), { schema: 1, status: 'offline' });
  });

  await t.test('the web app subscribes to availability/platform at QoS 1; it is not an inbound account message', () => {
    assert.ok(topics.SUBSCRIPTIONS.includes(TOPIC));
    assert.equal(topics.qosOf(TOPIC), 1);
    assert.deepEqual(topics.REQUIRED_SUBSCRIPTIONS, ['state/#', 'response/#']);
    const dropped = inbound.stats.dropped;
    assert.equal(inbound.parse(TOPIC, Buffer.from('{"schema":1,"status":"online"}'), {}), null);
    assert.equal(inbound.stats.dropped, dropped, 'not counted as dropped');
  });

  await t.test('online once every required subscription is granted, a retry included, and the database is connected', async () => {
    const { client, ours } = setup();
    client.connect();
    assert.deepEqual(ours(), [], 'nothing before the grants');
    client.grant('state/#');
    client.grant('availability/+/+');
    client.grant(TOPIC);
    client.refuse('response/#');
    assert.deepEqual(ours(), [], 'response/# refused');
    await sleep(30);
    client.grant('response/#');
    const sent = ours();
    assert.equal(sent.length, 1);
    assert.equal(sent[0].status, 'online');
    assert.equal(sent[0].schema, 1);
    assert.match(sent[0].since, ISO);
    assert.equal(sent[0].retain, true);
    assert.equal(sent[0].qos, 1);
    assert.deepEqual(Object.keys(JSON.parse(client.published.at(-1).message)), ['schema', 'status', 'since']);
    // Once per connection
    client.emit('message', 'state/x/1', Buffer.from('{}'));
    assert.equal(ours().length, 1);
  });

  await t.test('the optional subscriptions do not hold it back', () => {
    const { client, ours } = setup();
    client.connect();
    client.grant('state/#');
    client.grant('response/#');
    assert.deepEqual(ours().map((m) => m.status), ['online']);
  });

  await t.test('granted while the database is down: offline, then online once it connects; a disconnect publishes offline, the return online', async () => {
    const { client, database, ours, grantAll } = setup({ db: 0 });
    client.connect();
    grantAll();
    assert.deepEqual(ours().map((m) => m.status), ['offline']);
    database.readyState = 1;
    database.emit('connected');
    assert.deepEqual(ours().map((m) => m.status), ['offline', 'online']);
    const first = ours()[1].since;
    await sleep(5);
    database.readyState = 0;
    database.emit('disconnected');
    assert.deepEqual(ours().map((m) => m.status), ['offline', 'online', 'offline']);
    assert.equal('since' in ours()[2], false, 'offline has no since');
    database.emit('disconnected');
    assert.equal(ours().length, 3, 'once');
    database.readyState = 1;
    database.emit('reconnected');
    assert.deepEqual(ours().map((m) => m.status), ['offline', 'online', 'offline', 'online']);
    assert.notEqual(ours()[3].since, first, 'a new since');
  });

  await t.test('a connection made while the database is down publishes offline once, before any grant; online once it returns', () => {
      const { client, database, ours, grantAll } = setup({ db: 0 });
      client.connect();
      assert.deepEqual(ours().map((m) => m.status), ['offline'], 'at once, nothing announced yet');
      assert.equal('since' in ours()[0], false);
      grantAll();
      database.emit('disconnected');
      assert.equal(ours().length, 1, 'once per connection');
      // A broker restart: the connection drops and comes back
      client.drop();
      client.connect();
      assert.deepEqual(ours().map((m) => m.status), ['offline', 'offline'], 'again on the new connection');
      grantAll();
      database.readyState = 1;
      database.emit('connected');
      assert.deepEqual(ours().map((m) => m.status), ['offline', 'offline', 'online']);
    });

  await t.test('reading offline or an empty message while ready publishes online again; online, other topics, or not ready do not', () => {
    const { client, database, ours, grantAll } = setup();
    client.connect();
    grantAll();
    const since = ours()[0].since;
    client.emit('message', TOPIC, Buffer.from('{"schema":1,"status":"offline"}'), { retain: true });
    client.emit('message', TOPIC, Buffer.alloc(0), { retain: true });
    assert.deepEqual(ours().map((m) => m.status), ['online', 'online', 'online']);
    assert.ok(ours().every((m) => m.since === since), 'the same online period');
    client.emit('message', TOPIC, Buffer.from('{"schema":1,"status":"online","since":"x"}'));
    client.emit('message', TOPIC, Buffer.from('not json'));
    client.emit('message', 'availability/alice/x', Buffer.alloc(0));
    assert.equal(ours().length, 3);
    database.readyState = 0;
    database.emit('disconnected');
    client.emit('message', TOPIC, Buffer.from('{"schema":1,"status":"offline"}'));
    assert.deepEqual(ours().map((m) => m.status), ['online', 'online', 'online', 'offline']);
  });

  await t.test('a closed connection drops its unacknowledged availability messages; the next connection publishes online after its grants', () => {
    const { client, ours, grantAll } = setup({ ack: false });
    client.connect();
    grantAll();
    const id = client.published.at(-1).id;
    // Another QoS 1 message, not ours, is left to MQTT.js
    client.emit('packetsend', { cmd: 'publish', topic: 'command/alice/1', qos: 1, messageId: 999 });
    client.drop();
    assert.deepEqual(client.removed, [id]);
    client.connect();
    assert.equal(ours().length, 1, 'nothing before the grants');
    grantAll();
    assert.deepEqual(ours().map((m) => m.status), ['online', 'online']);
    // Acknowledged before the close: nothing to drop
    client.emit('packetreceive', { cmd: 'puback', messageId: client.published.at(-1).id });
    client.drop();
    assert.deepEqual(client.removed, [id]);
  });

  await t.test('SIGTERM: offline, acknowledged, then the client ends; nothing is published after', async () => {
    const { client, ours, grantAll, platform } = setup();
    client.connect();
    grantAll();
    assert.equal(await platform.stopAsync(), true);
    assert.deepEqual(ours().map((m) => m.status), ['online', 'offline']);
    assert.equal(ours()[1].retain, true);
    assert.deepEqual(client.ended, [false]);
    client.emit('message', TOPIC, Buffer.alloc(0));
    assert.equal(ours().length, 2);
  });

  await t.test('SIGTERM without an acknowledgement: forced end after the wait; when not connected: no publish', async () => {
    const one = setup({ ack: false, shutdownMs: 50 });
    one.client.connect();
    one.grantAll();
    const started = Date.now();
    await one.platform.stopAsync();
    assert.ok(Date.now() - started >= 45, 'waited');
    assert.ok(Date.now() - started < 1000, 'bounded');
    assert.deepEqual(one.client.ended, [true]);
    const two = setup();
    await two.platform.stopAsync();
    assert.deepEqual(two.ours(), []);
    assert.deepEqual(two.client.ended, [true]);
    // The shutdown task is wired in the app
    const appJs = fs.readFileSync(path.join(SRC, 'app.js'), 'utf8');
    assert.match(appJs, /mqtt\.availability\.stopAsync\(\)/);
  });

  await t.test('Admin statistics shows the message as last published', async () => {
    const { client, grantAll } = setup();
    client.connect();
    grantAll();
    const record = availability.record();
    assert.equal(record.status, 'online');
    const admin = await fixtures.createUser({ superuser: true });
    try {
      const session = await fixtures.login(app, admin);
      await require(path.join(SRC, 'services', 'admin-stats')).countAndSaveAsync();
      const page = await session.get('/admin/stats');
      assert.equal(page.status, 200);
      assert.match(page.text, new RegExp('as this web process last published it: online since ' + record.since.replace(/\./g, '\\.')));
    } finally {
      await fixtures.Account.updateOne({ _id: admin._id }, { $set: { superuser: false } });
    }
  });
};
