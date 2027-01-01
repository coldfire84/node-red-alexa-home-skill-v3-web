'use strict';
// Availability (add-in 0.5 and later): the web app subscribes to availability/+/+
// at QoS 1 and records the broker's answer; messages of up to 16 KB (a
// device list) are read; install IDs as the last topic level; the format
// read strictly; versions counted in a few fixed shapes only.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { broker, SRC }) => {
  const format = require(path.join(SRC, 'services', 'presence-format'));
  const inbound = require(path.join(SRC, 'services', 'mqtt-inbound'));
  const nodeRedClients = require(path.join(SRC, 'services', 'node-red-clients'));
  const { subscriptions } = require(path.join(SRC, 'loaders', 'mqtt'));
  const INSTALL = '0f8e2a4c-1b3d-4e5f-8a9b-0c1d2e3f4a5b';

  await t.test('availability is subscribed at QoS 0 and its grant is recorded per connection', async () => {
    const before = broker.subscribe;
    const asked = [];
    broker.subscribe = (filter, options, callback) => asked.push({ filter, options, callback });
    try {
      broker.emit('connect');
      // With early answers counting (the flag fast-answers, log by
      // default), availability/platform waits for the availability grant
      assert.deepEqual(
        asked.map((a) => [a.filter, a.options.qos]).filter(([f]) => f.startsWith('state') || f.startsWith('response') || f.startsWith('availability')),
        [
          ['state/#', 0],
          ['response/#', 0],
          ['availability/+/+', 0],
        ]
      );
      const availability = asked[2];
      assert.equal(subscriptions.state()['availability/+/+'].state, 'pending');
      availability.callback(null, [{ topic: 'availability/+/+', qos: 0 }]);
      assert.ok(
        asked.some((a) => a.filter === 'availability/platform' && a.options.qos === 0),
        'availability/platform once availability/+/+ is granted'
      );
      assert.deepEqual(subscriptions.state()['availability/+/+'], { state: 'granted', qos: 0 });
      assert.equal(nodeRedClients.summary().availabilitySubscription, 'granted');
      // The broker's ACL refuses it (return code 128)
      asked.length = 0;
      broker.emit('connect');
      asked[2].callback(null, [{ topic: 'availability/+/+', qos: 128 }]);
      assert.equal(subscriptions.state()['availability/+/+'].state, 'refused');
      // An error, or no grant for it
      asked.length = 0;
      broker.emit('connect');
      asked[2].callback(new Error('closed'));
      assert.equal(subscriptions.state()['availability/+/+'].state, 'failed');
      // A grant does not outlive its connection; a late answer is ignored
      asked.length = 0;
      broker.emit('connect');
      const late = asked[2];
      broker.emit('close');
      late.callback(null, [{ topic: 'availability/+/+', qos: 1 }]);
      assert.equal(subscriptions.state()['availability/+/+'].state, 'disconnected');
      // A subscribe that throws counts as failed
      broker.subscribe = () => {
        throw new Error('not connected');
      };
      assert.doesNotThrow(() => broker.emit('connect'));
      assert.equal(subscriptions.state()['availability/+/+'].state, 'failed');
    } finally {
      broker.subscribe = before;
    }
  });

  await t.test('availability messages up to 16 KB are read: a full device list fits', async () => {
    const devices = Array.from({ length: 1000 }, (_, i) => String(1000000 + i));
    const full = Buffer.from(JSON.stringify({ status: 'online', schema: 1, version: '0.5.0', devices }));
    assert.ok(full.length > 1024 && full.length <= 16 * 1024);
    const read = inbound.parse('availability/ann/' + INSTALL, full, {});
    assert.equal(read.kind, 'availability');
    assert.equal(read.clientId, INSTALL);
    assert.equal(format.readOnline(read.payload).devices.length, 1000);
    const over = Buffer.from(JSON.stringify({ status: 'online', pad: 'x'.repeat(16 * 1024) }));
    assert.equal(inbound.parse('availability/ann/' + INSTALL, over, {}), null);
  });

  await t.test('the availability format is read strictly', async () => {
    const online = { status: 'online', schema: 1, version: '0.5.0' };
    assert.deepEqual(format.readOnline(online), { type: 'node-red', version: '0.5.0', schema: 1, inventory: 'omitted', devices: [], runId: null });
    // The optional runId: a lower-case UUID, made per process start
    const RUN = '5b1e9c2a-7d4f-4a8b-9c0d-1e2f3a4b5c6d';
    assert.equal(format.readOnline(Object.assign({}, online, { runId: RUN })).runId, RUN);
    assert.deepEqual(format.readOnline(Object.assign({}, online, { type: 'node-red', devices: ['b', 'a'] })).devices, ['a', 'b']);
    assert.equal(format.readOnline(Object.assign({}, online, { devices: [] })).inventory, 'valid');
    const unreadable = [
      null,
      [],
      'online',
      { status: 'offline', schema: 1, version: '0.5.0' },
      { status: 'online', version: '0.5.0' }, // no schema
      Object.assign({}, online, { schema: 2 }),
      Object.assign({}, online, { extra: true }),
      Object.assign({}, online, { type: 'Node-RED' }),
      Object.assign({}, online, { type: 'x'.repeat(33) }),
      Object.assign({}, online, { version: '' }),
      Object.assign({}, online, { version: 'v'.repeat(33) }),
      Object.assign({}, online, { version: '<b>0.5</b>' }),
      Object.assign({}, online, { version: 5 }),
      Object.assign({}, online, { devices: 'a' }),
      Object.assign({}, online, { devices: ['a', 'a'] }),
      Object.assign({}, online, { devices: [''] }),
      Object.assign({}, online, { devices: [7] }),
      Object.assign({}, online, { devices: ['x'.repeat(257)] }),
      Object.assign({}, online, { devices: Array.from({ length: 1001 }, (_, i) => 'd' + i) }),
      Object.assign({}, online, { runId: 'r_8Kq-2zX' }),
      Object.assign({}, online, { runId: '5B1E9C2A-7D4F-4A8B-9C0D-1E2F3A4B5C6D' }),
      Object.assign({}, online, { runId: '5b1e9c2a-7d4f-4a8b-9c0d-1e2f3a4b5c6d0' }),
      Object.assign({}, online, { runId: '' }),
      Object.assign({}, online, { runId: null }),
      Object.assign({}, online, { runId: 12345678 }),
    ];
    for (const payload of unreadable) assert.equal(format.readOnline(payload), null, JSON.stringify(payload));
    assert.equal(format.isInstallId(INSTALL), true);
    for (const id of [INSTALL.toUpperCase(), 'nrash-0.5.0-1f2e', '', null, INSTALL + '0']) {
      assert.equal(format.isInstallId(id), false, String(id));
    }
  });

  await t.test('versions are counted in a few fixed shapes; anything else is unknown', async () => {
    const cases = [
      ['0.5.0', '0.5.x'],
      ['0.5.12', '0.5.x'],
      ['0.5.1234', '0.5.x'],
      ['0.5.1', '0.5.x'],
      ['0.6.0', '0.6.x'],
      ['0.6.3', '0.6.x'],
      ['0.5.0-beta.1', 'pre-release'],
      ['0.6.0-rc.1', 'pre-release'],
      ['0.5.0-anything-at-all', 'pre-release'],
      ['0.7.0', 'later'],
      ['1.0.0', 'later'],
      ['1234.0.0', 'later'],
      ['0.4.9', 'unknown'],
      ['0.4.9-beta', 'unknown'],
      ['12345.0.0', 'unknown'],
      ['0.5', 'unknown'],
      ['0.5.0.1', 'unknown'],
      ['0.5.0+build', 'unknown'],
      ['latest', 'unknown'],
      ['<script>', 'unknown'],
      ['0.5.0-' + 'x'.repeat(40), 'unknown'],
      ['', 'unknown'],
      [undefined, 'unknown'],
      [{ toString: () => '0.5.0' }, 'unknown'],
    ];
    // A short fixed list: every case maps into it
    assert.deepEqual(format.BUCKETS, ['0.5.x', '0.6.x', 'later', 'pre-release', 'unknown']);
    for (const [version] of cases) assert.ok(format.BUCKETS.includes(format.versionBucket(version)));
    for (const [version, bucket] of cases) assert.equal(format.versionBucket(version), bucket, String(version));
    // Counted only for the Node-RED add-in and the schema this app reads,
    // from the message only
    assert.equal(format.countedVersion({ status: 'online', schema: 1, version: '0.5.1' }), '0.5.x');
    assert.equal(format.countedVersion({ status: 'online', schema: 1, type: 'node-red', version: '0.5.1' }), '0.5.x');
    assert.equal(format.countedVersion({ status: 'online', schema: 1, type: 'other', version: '0.5.1' }), 'unknown');
    assert.equal(format.countedVersion({ status: 'online', schema: 2, version: '0.5.1' }), 'unknown');
    assert.equal(format.countedVersion({ status: 'online' }), 'unknown');
    assert.equal(format.countedVersion(null), 'unknown');
    // An availability topic's last level: the install ID, or the install's MQTT
    // client ID (nrash-<installId>, no version in it); other client IDs are
    // not installs
    assert.equal(format.installIdOf(INSTALL), INSTALL);
    assert.equal(format.installIdOf('nrash-' + INSTALL), INSTALL);
    for (const level of ['nrash-0.5.0-1f2e', 'nrash-0.5.0-' + INSTALL, 'ann-' + INSTALL, 'nrash-', '-nrash-' + INSTALL, 'ann-nrash-' + INSTALL.toUpperCase(), null]) {
      assert.equal(format.installIdOf(level), null, String(level));
    }
    // With the username before it: <username>-nrash-<installId>
    assert.equal(format.installIdOf('ann.b-nrash-' + INSTALL, 'ann.b'), INSTALL);
    assert.equal(format.installIdOf('ann-nrash-x-nrash-' + INSTALL, 'ann-nrash-x'), INSTALL);
    assert.deepEqual(format.readClientId('ann-nrash-' + INSTALL), { installId: INSTALL, username: 'ann' });
    assert.equal(format.installIdOf('bob-nrash-' + INSTALL, 'ann'), null, 'another account');
    assert.equal(format.namesOtherAccount('bob-nrash-' + INSTALL, 'ann'), true);
    assert.equal(format.namesOtherAccount('ann-nrash-' + INSTALL, 'ann'), false);
    assert.equal(format.namesOtherAccount('nrash-' + INSTALL, 'ann'), false);
    assert.equal(format.namesOtherAccount('ann-' + INSTALL, 'ann'), false, 'the old form is not read');
  });

  await t.test('an install connected through the broker is counted, by version, and goes', async () => {
    const before = nodeRedClients.summary();
    const topic = 'availability/availability-counted/' + INSTALL;
    const message = { status: 'online', schema: 1, type: 'node-red', version: '0.5.3', devices: ['1'] };
    broker.emit('message', topic, Buffer.from(JSON.stringify(message)), { retain: true });
    const during = nodeRedClients.summary();
    assert.equal(during.clientsOnline, before.clientsOnline + 1);
    assert.ok(during.versions.some((v) => v.version === '0.5.x'));
    assert.ok(!JSON.stringify(during).includes('0.5.3'), 'never the version as sent');
    broker.emit('message', topic, Buffer.alloc(0), {});
    assert.equal(nodeRedClients.summary().clientsOnline, before.clientsOnline);
  });

  await t.test('one install is one client, whether named by its install ID or its MQTT client ID', async () => {
    const before = nodeRedClients.summary().clientsOnline;
    const online = Buffer.from(JSON.stringify({ status: 'online', schema: 1, version: '0.5.0' }));
    broker.emit('message', 'availability/availability-alias/nrash-' + INSTALL, online, {});
    broker.emit('message', 'availability/availability-alias/' + INSTALL, online, {});
    assert.equal(nodeRedClients.summary().clientsOnline, before + 1);
    // Offline on the other form clears it
    broker.emit('message', 'availability/availability-alias/nrash-' + INSTALL, Buffer.alloc(0), {});
    assert.equal(nodeRedClients.summary().clientsOnline, before);
    assert.equal(format.clientKey('nrash-' + INSTALL), INSTALL);
    assert.equal(format.clientKey('nrash-0.5.0-1f2e'), 'nrash-0.5.0-1f2e');
    // The form with the username is the same install too
    broker.emit('message', 'availability/availability-alias/availability-alias-nrash-' + INSTALL, online, {});
    broker.emit('message', 'availability/availability-alias/nrash-' + INSTALL, online, {});
    assert.equal(nodeRedClients.summary().clientsOnline, before + 1);
    broker.emit('message', 'availability/availability-alias/' + INSTALL, Buffer.alloc(0), {});
    assert.equal(nodeRedClients.summary().clientsOnline, before);
  });

  await t.test('a client ID naming another account is counted and never read', async () => {
    const inbound = require(path.join(SRC, 'services', 'mqtt-inbound'));
    const before = nodeRedClients.summary().clientsOnline;
    const dropped = inbound.stats.otherAccount;
    const online = Buffer.from(JSON.stringify({ status: 'online', schema: 1, version: '0.5.0' }));
    broker.emit('message', 'availability/availability-mine/availability-theirs-nrash-' + INSTALL, online, {});
    assert.equal(inbound.stats.otherAccount, dropped + 1);
    assert.equal(nodeRedClients.summary().clientsOnline, before, 'not counted as online');
    assert.equal(inbound.parse('availability/availability-mine/availability-theirs-nrash-' + INSTALL, Buffer.from('{}'), {}), null);
    // A 58-character client ID of the right account is read
    const id = 'ann-user-abcdef-nrash-' + INSTALL;
    assert.equal(id.length, 58);
    assert.equal(inbound.parse('availability/ann-user-abcdef/' + id, Buffer.from('{}'), {}).clientId, id);
  });

  await t.test('each subscription answer is logged; Admin gets every subscription', async () => {
    const logger = require(path.join(SRC, 'loaders', 'logger'));
    const lines = [];
    const log = logger.log;
    const before = broker.subscribe;
    const asked = [];
    logger.log = (level, message) => lines.push([level, message]);
    broker.subscribe = (filter, options, callback) => asked.push({ filter, callback });
    try {
      broker.emit('connect');
      asked[0].callback(null, [{ topic: 'state/#', qos: 0 }]);
      asked[1].callback(null, [{ topic: 'response/#', qos: 128 }]);
      asked[2].callback(new Error('closed'));
    } finally {
      logger.log = log;
      broker.subscribe = before;
    }
    const answers = lines.filter(([, m]) => /Subscription to/.test(m));
    assert.deepEqual(answers, [
      ['info', '[MQTT] Subscription to state/#: granted at QoS 0'],
      ['error', '[MQTT] Subscription to response/#: refused'],
      ['error', '[MQTT] Subscription to availability/+/+: failed'],
    ]);
    assert.deepEqual(
      Object.fromEntries(Object.entries(nodeRedClients.summary().subscriptions).map(([f, s]) => [f, s.state])),
      { 'state/#': 'granted', 'response/#': 'refused', 'availability/+/+': 'failed', 'availability/platform': 'pending' }
    );
    // Later tests start from no connection
    broker.emit('close');
  });
};
