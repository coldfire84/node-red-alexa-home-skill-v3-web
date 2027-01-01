'use strict';
// The service tells the account's Node-RED (the add-in, a bridge) when its
// device list changes: a third consumer of the device-change step
// (services/notify.js) beside Alexa and Google, told at once (Alexa and
// Google keep their per-account debounce), publishing the account's revision as one retained QoS 1 message
// on notification/<username>/system/devices. One publisher per account
// topic: publishes for an account go one at a time and read the revision
// when they are sent, so an older one never lands after a newer one. Every
// system publish goes through one rate limiter. After a broker reconnect
// (and at start-up) every account with a revision is published again, each
// once, and a publish that failed is tried again while connected; there
// is no periodic sweep and nothing is stored about what was published. A
// first verification publishes the current revision at once, so an old
// message for a reused name is replaced. Deleting an account cancels
// its pending publish and clears the retained message before the account
// record goes, with a few tries it waits for. Nothing goes to notification/
// while it is switched off or its access rule is unsafe, and alerts are
// dropped, not queued, while the broker connection is down.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

const tick = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

module.exports = async (t, { app, broker, mail, fixtures, SRC }) => {
  // The sign-up form of earlier releases, kept behind the flag
  // email-first-sign-up (63-email-first-sign-up tests the new one)
  const legacyForm = require('../flags');
  legacyForm.set('email-first-sign-up', 'off');
  const { Account, SITE_ORIGIN, PASSWORD } = fixtures;
  const notify = require(path.join(SRC, 'services', 'notify'));
  const bridge = require(path.join(SRC, 'services', 'bridge-notifications'));
  const brokerAcls = require(path.join(SRC, 'services', 'broker-acls'));
  const accountDeletion = require(path.join(SRC, 'services', 'account-deletion'));
  const alertStats = require(path.join(SRC, 'services', 'node-red-alerts')).stats;
  const { alerts } = require(path.join(SRC, 'loaders', 'mqtt'));
  const savedNotify = Object.assign({}, notify.options);
  const savedBridge = Object.assign({}, bridge.options);
  const systemTopic = (username) => 'notification/' + username + '/system/devices';
  const since = () => broker.published.length;
  const publishedSince = (n, topic) => broker.published.slice(n).filter((p) => !topic || p.topic === topic);
  const revisions = (n, topic) => publishedSince(n, topic).map((p) => JSON.parse(p.message).revision);
  async function until(check, ms = 3000) {
    for (let waited = 0; waited < ms; waited += 10) {
      if (await check()) return true;
      await tick(10);
    }
    return false;
  }
  // Holds the broker's acknowledgement of every publish on topic until
  // release(): a publish in flight
  function hold(topic) {
    const publish = broker.publish;
    const held = [];
    broker.publish = (t2, message, options, callback) => {
      if (t2 !== topic) return publish(t2, message, options, callback);
      return publish(t2, message, options, (err) => held.push(() => callback(err)));
    };
    return {
      release() {
        broker.publish = publish;
        for (const done of held.splice(0)) done();
      },
    };
  }
  const body = (name) => ({
    friendlyName: name,
    description: 'Light',
    capabilities: ['PowerController'],
    displayCategories: ['LIGHT'],
    reportState: true,
    attributes: {},
  });
  const longDebounce = () => {
    notify.options.debounceMs = 60000;
    notify.options.maxWaitMs = 120000;
  };

  await notify.whenIdle();
  await bridge.whenIdle();
  notify.options.debounceMs = 30;
  notify.options.maxWaitMs = 300;
  bridge.options.ratePerSecond = 1000;
  bridge.options.clearRetryMs = 20;
  try {
    await t.test('each edit is announced at once as one retained QoS 1 message with the revision, without waiting for the Alexa and Google debounce', async () => {
      longDebounce();
      const user = await fixtures.createUser();
      const agent = await fixtures.login(app, user);
      const n = since();
      assert.equal((await agent.put('/devices').set('Origin', SITE_ORIGIN).send(body('Burst A'))).status, 201);
      // No drain: the debounce is a minute, and the bridge is told anyway
      assert.ok(await until(() => publishedSince(n, systemTopic(user.username)).length === 1, 1000), 'announced at once');
      const sent = publishedSince(n, systemTopic(user.username));
      assert.deepEqual(sent[0].options, { qos: 1, retain: true });
      const payload = JSON.parse(sent[0].message);
      assert.deepEqual(Object.keys(payload).sort(), ['revision', 'schema', 'time', 'type']);
      assert.equal(payload.schema, 1);
      assert.equal(payload.type, 'devices.changed');
      assert.equal(payload.revision, 1);
      assert.ok(!Number.isNaN(Date.parse(payload.time)));
      // Nothing else: no device data, and nothing on command/ or message/
      assert.ok(!sent[0].message.includes('Burst'));
      assert.equal(publishedSince(n).filter((p) => p.topic.includes(user.username)).length, 1);
      // A burst: each raised revision may be announced, never a lower one
      // after a higher one, and the last is the newest
      for (const name of ['Burst B', 'Burst C'])
        assert.equal((await agent.put('/devices').set('Origin', SITE_ORIGIN).send(body(name))).status, 201);
      assert.ok(await until(() => revisions(n, systemTopic(user.username)).at(-1) === 3, 1000), 'the newest announced');
      const seen = revisions(n, systemTopic(user.username));
      assert.deepEqual(seen, seen.slice().sort((a, b) => a - b), 'in order');

      // A write while that account's publish is in flight is sent after it
      await bridge.whenIdle();
      const held = hold(systemTopic(user.username));
      const m = since();
      assert.equal((await agent.put('/devices').set('Origin', SITE_ORIGIN).send(body('Burst D'))).status, 201);
      assert.ok(await until(() => publishedSince(m, systemTopic(user.username)).length === 1), 'in flight');
      assert.equal((await agent.put('/devices').set('Origin', SITE_ORIGIN).send(body('Burst E'))).status, 201);
      await tick(50);
      assert.equal(publishedSince(m, systemTopic(user.username)).length, 1, 'waits for the one in flight');
      held.release();
      assert.ok(await until(() => revisions(m, systemTopic(user.username)).at(-1) === 5, 1000));
      assert.deepEqual(revisions(m, systemTopic(user.username)), [4, 5]);
      await notify.drainAsync();
      await bridge.whenIdle();
    });
    notify.options.debounceMs = 30;
    notify.options.maxWaitMs = 300;

    await t.test('a first verification publishes the current revision at once', async () => {
      const username = 'verify' + Date.now().toString(36).slice(-6);
      const email = username + '@example.test';
      const created = await request(app).post('/new-user').set('Origin', SITE_ORIGIN).type('form').send({ username, email, country: 'GB', password: PASSWORD });
      assert.equal(created.status, 201);
      await fixtures.mailSettled();
      const token = mail.filter((m) => m.to === email).at(-1).token;
      const n = since();
      const res = await request(app).post('/verify').set('Origin', SITE_ORIGIN).type('form').send({ token });
      assert.equal(res.status, 202, res.text);
      assert.ok(await until(() => publishedSince(n, systemTopic(username)).length === 1, 1000), 'published');
      const sent = publishedSince(n, systemTopic(username))[0];
      assert.equal(JSON.parse(sent.message).revision, 0);
      assert.equal(sent.options.retain, true);
      const stored = await Account.findOne({ username }).lean();
      assert.equal(stored.devicesRevision, 0);
    });

    // Account.deleteOne records a marker on the broker list, so the order
    // of the clear and the record's removal can be read
    async function deleteMarked(fn) {
      const deleteOne = Account.deleteOne;
      Account.deleteOne = function () {
        broker.published.push({ topic: '(account record removed)', message: '', options: {} });
        return deleteOne.apply(this, arguments);
      };
      try {
        return await fn();
      } finally {
        Account.deleteOne = deleteOne;
      }
    }

    await t.test('deleting an account clears the retained message before the record goes, and nothing is published for it after', async () => {
      notify.options.debounceMs = 2000;
      notify.options.maxWaitMs = 5000;
      const user = await fixtures.createUser();
      const agent = await fixtures.login(app, user);
      assert.equal((await agent.put('/devices').set('Origin', SITE_ORIGIN).send(body('Pending'))).status, 201);
      // The edit's revision is announced at once
      await bridge.whenIdle();
      const n = since();
      await deleteMarked(async () => {
        const res = await fixtures.deleteAccount(agent, user._id);
        assert.equal(res.status, 202);
      });
      notify.options.debounceMs = 30;
      notify.options.maxWaitMs = 300;
      await notify.drainAsync();
      const order = publishedSince(n).filter((p) => p.topic === systemTopic(user.username) || p.topic === '(account record removed)');
      assert.equal(order[0].topic, systemTopic(user.username));
      assert.equal(order[0].message, '', 'an empty message clears it');
      assert.deepEqual(order[0].options, { qos: 1, retain: true });
      assert.equal(order[1].topic, '(account record removed)');
      // Nothing is published for the account after the clear
      assert.equal(publishedSince(n, systemTopic(user.username)).length, 1);
      assert.equal(await bridge.publishAccountAsync(user._id), 'skipped');
      assert.equal(publishedSince(n, systemTopic(user.username)).length, 1);
    });

    await t.test('a clear that fails is tried again while the deletion waits; after the last try the deletion carries on', async () => {
      const user = await fixtures.createUser();
      const topic = systemTopic(user.username);
      let attempts = 0;
      broker.publishError = (t2) => (t2 === topic && ++attempts <= 2 ? new Error('no ack') : null);
      try {
        const n = since();
        await deleteMarked(() => accountDeletion.deleteAccountAsync(user));
        assert.equal(attempts, 3);
        const order = publishedSince(n).filter((p) => p.topic === topic || p.topic === '(account record removed)');
        assert.deepEqual(order.map((p) => p.topic), [topic, '(account record removed)'], 'cleared before the record goes');
        // Failing for good: the deletion still finishes, the failure is
        // counted, and nothing tries again afterwards
        const other = await fixtures.createUser();
        const otherTopic = systemTopic(other.username);
        let tries = 0;
        broker.publishError = (t2) => (t2 === otherTopic ? (tries++, new Error('no ack')) : null);
        const failed = bridge.stats.clearFailed;
        assert.equal(await accountDeletion.deleteAccountAsync(other), true);
        assert.equal(tries, bridge.options.clearAttempts);
        assert.equal(bridge.stats.clearFailed, failed + 1);
        assert.equal(await Account.exists({ _id: other._id }), null);
        await tick(200);
        assert.equal(tries, bridge.options.clearAttempts, 'no tries once the deletion is over');
      } finally {
        broker.publishError = () => null;
      }
    });

    await t.test('a name used again after its account was deleted is published for the new account', async () => {
      longDebounce();
      const old = await fixtures.createUser();
      await accountDeletion.deleteAccountAsync(old);
      const fresh = await fixtures.createUser({ username: old.username });
      const agent = await fixtures.login(app, fresh);
      const n = since();
      assert.equal((await agent.put('/devices').set('Origin', SITE_ORIGIN).send(body('Reused'))).status, 201);
      await notify.drainAsync();
      assert.deepEqual(revisions(n, systemTopic(fresh.username)), [1]);
      notify.options.debounceMs = 30;
      notify.options.maxWaitMs = 300;
    });

    await t.test('one publisher per account: a publish waits for the one in flight and sends the revision current then', async () => {
      await bridge.whenIdle();
      const user = await fixtures.createUser();
      const topic = systemTopic(user.username);
      await Account.updateOne({ _id: user._id }, { $set: { devicesRevision: 7 } });
      const held = hold(topic);
      const n = since();
      const first = bridge.publishAccountAsync(user._id);
      assert.ok(await until(() => publishedSince(n, topic).length === 1), 'in flight');
      await Account.updateOne({ _id: user._id }, { $set: { devicesRevision: 8 } });
      // A change, a republish and another change, all while 7 is in flight
      const later = [bridge.publishAccountAsync(user._id), bridge.republishAll(), bridge.publishAccountAsync(user._id)];
      await tick(50);
      assert.equal(publishedSince(n, topic).length, 1, 'nothing else while one is in flight');
      held.release();
      await Promise.all([first, ...later]);
      await bridge.whenIdle();
      assert.deepEqual(revisions(n, topic), [7, 8]);
    });

    await t.test('a revision raised while a republish of the account is in flight is published after it', async () => {
      await bridge.whenIdle();
      const user = await fixtures.createUser();
      const agent = await fixtures.login(app, user);
      const topic = systemTopic(user.username);
      await Account.updateOne({ _id: user._id }, { $set: { devicesRevision: 1 } });
      const held = hold(topic);
      const n = since();
      broker.emit('connect');
      assert.ok(await until(() => publishedSince(n, topic).length === 1), 'in flight');
      // A device write raises it to 2 while 1 waits for the broker
      assert.equal((await agent.put('/devices').set('Origin', SITE_ORIGIN).send(body('In Flight'))).status, 201);
      const draining = notify.drainAsync();
      await tick(50);
      assert.equal(publishedSince(n, topic).length, 1, 'waits for the one in flight');
      held.release();
      await draining;
      await bridge.whenIdle();
      assert.deepEqual(revisions(n, topic), [1, 2]);
    });

    await t.test('at start-up and after every broker reconnect every verified account with a revision is published again, and nothing is stored', async () => {
      await bridge.whenIdle();
      const plain = await fixtures.createUser();
      const other = await fixtures.createUser();
      const unverified = await fixtures.createUser({ isVerified: false });
      const unsafe = await fixtures.createUser();
      const none = await fixtures.createUser();
      await Account.updateOne({ _id: plain._id }, { $set: { devicesRevision: 5 } });
      await Account.updateOne({ _id: other._id }, { $set: { devicesRevision: 2 } });
      await Account.updateOne({ _id: unverified._id }, { $set: { devicesRevision: 2 } });
      await Account.collection.updateOne({ _id: unsafe._id }, { $set: { username: unsafe.username + '/x', devicesRevision: 2 } });
      await Account.updateOne({ _id: none._id }, { $unset: { devicesRevision: 1 } });
      for (const how of ['start-up', 'reconnect', 'reconnect again']) {
        const republishes = bridge.stats.republishes;
        const n = since();
        if (how === 'start-up') bridge.start();
        else broker.emit('connect');
        await bridge.whenIdle();
        assert.equal(bridge.stats.republishes, republishes + 1, how);
        const topics = publishedSince(n).map((p) => p.topic);
        assert.deepEqual(revisions(n, systemTopic(plain.username)), [5], how);
        assert.deepEqual(revisions(n, systemTopic(other.username)), [2], how);
        assert.ok(!topics.includes(systemTopic(unverified.username)), 'not an unverified account');
        assert.ok(!topics.includes(systemTopic(none.username)), 'not an account without a revision');
        assert.ok(!topics.some((x) => x.startsWith('notification/' + unsafe.username + '/')), 'not an unsafe name');
      }
      for (const u of [plain, other]) {
        const stored = await Account.findById(u._id).lean();
        assert.equal(stored.devicesRevisionPublished, undefined, 'nothing recorded about the publish');
      }
      await Account.deleteOne({ _id: unsafe._id });
    });

    await t.test('a reconnect during a republish starts another when it ends', async () => {
      await bridge.whenIdle();
      const user = await fixtures.createUser();
      await Account.updateOne({ _id: user._id }, { $set: { devicesRevision: 3 } });
      const held = hold(systemTopic(user.username));
      const republishes = bridge.stats.republishes;
      const n = since();
      broker.emit('connect');
      assert.ok(await until(() => publishedSince(n, systemTopic(user.username)).length === 1), 'in flight');
      broker.emit('connect');
      broker.emit('connect');
      held.release();
      await bridge.whenIdle();
      assert.equal(bridge.stats.republishes, republishes + 2, 'one more, for both reconnects');
    });

    await t.test('a republish reads the accounts with one cursor and keeps a bounded number in flight', async () => {
      await bridge.whenIdle();
      for (let k = 0; k < 4; k++) {
        const u = await fixtures.createUser();
        await Account.updateOne({ _id: u._id }, { $set: { devicesRevision: 1 } });
      }
      bridge.options.republishInFlight = 2;
      // Every system publish waits for its acknowledgement until released
      const publish = broker.publish;
      const held = [];
      broker.publish = (t2, message, options, callback) =>
        t2.startsWith('notification/') ? publish(t2, message, options, (err) => held.push(() => callback(err))) : publish(t2, message, options, callback);
      const find = Account.find;
      let reads = 0;
      Account.find = function () {
        reads += 1;
        return find.apply(this, arguments);
      };
      const n = since();
      try {
        broker.emit('connect');
        assert.ok(await until(() => publishedSince(n).length === 2), 'two in flight');
        await tick(100);
        assert.equal(publishedSince(n).length, 2, 'no more than two in flight');
      } finally {
        broker.publish = publish;
        for (const done of held.splice(0)) done();
        bridge.options.republishInFlight = savedBridge.republishInFlight;
      }
      await bridge.whenIdle();
      Account.find = find;
      assert.equal(reads, 1, 'one read of the accounts');
      assert.ok(publishedSince(n).length >= 4, 'then the rest');
    });

    await t.test('a publish that fails is tried again with back-off while connected, with no periodic sweep', async () => {
      await bridge.whenIdle();
      bridge.options.retryBaseMs = 40;
      const user = await fixtures.createUser();
      const topic = systemTopic(user.username);
      await Account.updateOne({ _id: user._id }, { $set: { devicesRevision: 4 } });
      const tries = [];
      broker.publishError = (t2) => (t2 === topic && tries.push(Date.now()) <= 2 ? new Error('no ack') : null);
      // The account's read fails once as well
      const findOne = Account.findOne;
      let reads = 0;
      Account.findOne = function (filter) {
        if (filter && String(filter._id) === String(user._id) && ++reads === 3) return { lean: () => Promise.reject(new Error('read failed')) };
        return findOne.apply(this, arguments);
      };
      const n = since();
      try {
        assert.equal(await bridge.publishAccountAsync(user._id), 'failed');
        assert.equal(bridge.retrying(), 1);
        assert.ok(await until(() => publishedSince(n, topic).length === 1), 'published in the end');
      } finally {
        broker.publishError = () => null;
        Account.findOne = findOne;
        bridge.options.retryBaseMs = savedBridge.retryBaseMs;
      }
      assert.deepEqual(revisions(n, topic), [4]);
      assert.equal(tries.length, 3, 'two refused, the read failure, then sent');
      assert.equal(reads, 4);
      // Waits of 40, 80 and 160 ms between the tries (the read failed on the second)
      assert.ok(tries[1] - tries[0] >= 35, 'first wait: ' + (tries[1] - tries[0]));
      assert.ok(tries[2] - tries[1] >= 80 + 160 - 20, 'back-off doubled: ' + (tries[2] - tries[1]));
      await bridge.whenIdle();
      assert.equal(bridge.retrying(), 0, 'nothing left to retry');
    });

    await t.test('a retry due while disconnected is dropped, and the reconnect publishes the account', async () => {
      await bridge.whenIdle();
      bridge.options.retryBaseMs = 30;
      const user = await fixtures.createUser();
      const topic = systemTopic(user.username);
      await Account.updateOne({ _id: user._id }, { $set: { devicesRevision: 2 } });
      broker.publishError = (t2) => (t2 === topic ? new Error('no ack') : null);
      try {
        assert.equal(await bridge.publishAccountAsync(user._id), 'failed');
      } finally {
        broker.publishError = () => null;
      }
      const n = since();
      broker.connected = false;
      try {
        await tick(100);
        assert.equal(bridge.retrying(), 0, 'dropped');
        assert.equal(publishedSince(n, topic).length, 0);
      } finally {
        broker.connected = true;
        bridge.options.retryBaseMs = savedBridge.retryBaseMs;
      }
      broker.emit('connect');
      await bridge.whenIdle();
      assert.deepEqual(revisions(n, topic), [2]);
    });

    await t.test('a republish asked for while disconnected leaves nothing behind: the next connect republishes', async () => {
      await bridge.whenIdle();
      const user = await fixtures.createUser();
      const topic = systemTopic(user.username);
      await Account.updateOne({ _id: user._id }, { $set: { devicesRevision: 8 } });
      const republishes = bridge.stats.republishes;
      const n = since();
      broker.connected = false;
      try {
        await bridge.republishAll();
        await bridge.republishAll();
      } finally {
        broker.connected = true;
      }
      assert.equal(bridge.stats.republishes, republishes, 'nothing while disconnected');
      broker.emit('connect');
      await bridge.whenIdle();
      assert.equal(bridge.stats.republishes, republishes + 1);
      assert.deepEqual(revisions(n, topic), [8]);
    });

    await t.test('a retry that reaches its turn after a later back-off was set waits for that back-off', async () => {
      await bridge.whenIdle();
      bridge.options.retryBaseMs = 40;
      const user = await fixtures.createUser();
      const topic = systemTopic(user.username);
      await Account.updateOne({ _id: user._id }, { $set: { devicesRevision: 3 } });
      const publish = broker.publish;
      const attempts = [];
      let gate = null;
      let fail = true;
      broker.publish = (t2, message, options, callback) => {
        if (t2 !== topic) return publish(t2, message, options, callback);
        attempts.push(Date.now());
        const finish = () => (fail ? callback(new Error('no ack')) : publish(t2, message, options, callback));
        if (gate) gate.push(finish);
        else setImmediate(finish);
      };
      const n = since();
      try {
        assert.equal(await bridge.publishAccountAsync(user._id), 'failed');
        // A fresh publish is in flight when the 40 ms back-off ends, so the
        // retry queues behind it
        gate = [];
        const fresh = bridge.publishAccountAsync(user._id);
        assert.ok(await until(() => attempts.length === 2), 'fresh publish in flight');
        await tick(80);
        // The fresh publish fails too and sets an 80 ms back-off
        const held = gate;
        gate = null;
        for (const done of held) done();
        assert.equal(await fresh, 'failed');
        await tick(30);
        assert.equal(attempts.length, 2, 'the queued retry did not run before the new back-off');
        fail = false;
        assert.ok(await until(() => publishedSince(n, topic).length === 1), 'published in the end');
      } finally {
        broker.publish = publish;
        bridge.options.retryBaseMs = savedBridge.retryBaseMs;
      }
      await bridge.whenIdle();
      assert.equal(attempts.length, 3);
      assert.deepEqual(revisions(n, topic), [3]);
      assert.equal(bridge.retrying(), 0);
    });

    await t.test('a republish that completes cancels the retry an earlier failed read set', async () => {
      await bridge.whenIdle();
      bridge.options.retryBaseMs = 150;
      const find = Account.find;
      let failNext = true;
      Account.find = function () {
        if (!failNext) return find.apply(this, arguments);
        failNext = false;
        const cursor = {
          [Symbol.asyncIterator]: () => ({ next: () => Promise.reject(new Error('read failed')), return: async () => ({ done: true }) }),
          close: async () => {},
        };
        return { lean: () => ({ cursor: () => cursor }) };
      };
      const republishes = bridge.stats.republishes;
      try {
        broker.emit('connect');
        await bridge.whenIdle();
        broker.emit('connect');
        await bridge.whenIdle();
        await tick(300);
        await bridge.whenIdle();
        assert.equal(bridge.stats.republishes, republishes + 2, 'the failed pass and the one that completed, no more');
      } finally {
        Account.find = find;
        bridge.options.retryBaseMs = savedBridge.retryBaseMs;
      }
    });

    await t.test('a republish whose cursor cannot be set up is tried again', async () => {
      await bridge.whenIdle();
      bridge.options.retryBaseMs = 50;
      const user = await fixtures.createUser();
      const topic = systemTopic(user.username);
      await Account.updateOne({ _id: user._id }, { $set: { devicesRevision: 6 } });
      const find = Account.find;
      let failNext = true;
      Account.find = function () {
        if (failNext) {
          failNext = false;
          throw new Error('setup failed');
        }
        return find.apply(this, arguments);
      };
      const republishes = bridge.stats.republishes;
      const n = since();
      try {
        broker.emit('connect');
        await bridge.whenIdle();
        assert.ok(await until(() => revisions(n, topic).length === 1), 'published by the retry');
        await bridge.whenIdle();
      } finally {
        Account.find = find;
        bridge.options.retryBaseMs = savedBridge.retryBaseMs;
      }
      assert.equal(bridge.stats.republishes, republishes + 2);
      assert.deepEqual(revisions(n, topic), [6]);
    });

    await t.test('a republish closes its cursor and waits for its publishes even when closing fails', async () => {
      await bridge.whenIdle();
      const user = await fixtures.createUser();
      const topic = systemTopic(user.username);
      await Account.updateOne({ _id: user._id }, { $set: { devicesRevision: 9 } });
      const find = Account.find;
      let closes = 0;
      Account.find = function () {
        const query = find.apply(this, arguments);
        const cursorOf = query.cursor.bind(query);
        query.cursor = (o) => {
          const cursor = cursorOf(o);
          const close = cursor.close.bind(cursor);
          cursor.close = async () => {
            closes += 1;
            await close();
            throw new Error('close failed');
          };
          return cursor;
        };
        return query;
      };
      const held = hold(topic);
      const n = since();
      let settled = false;
      try {
        const pass = bridge.republishAll();
        pass.then(
          () => (settled = 'resolved'),
          () => (settled = 'rejected')
        );
        assert.ok(await until(() => closes >= 1), 'closed');
        await tick(50);
        assert.equal(settled, false, 'waits for the publish in flight');
        held.release();
        await pass;
      } finally {
        held.release();
        Account.find = find;
      }
      await tick();
      assert.equal(settled, 'resolved');
      assert.deepEqual(revisions(n, topic), [9]);
    });

    await t.test('a republish goes through the shared rate limiter', async () => {
      await bridge.whenIdle();
      bridge.options.ratePerSecond = 50;
      const at = [];
      broker.publishError = (topic) => {
        if (topic.startsWith('notification/')) at.push(Date.now());
        return null;
      };
      try {
        broker.emit('connect');
        await bridge.whenIdle();
      } finally {
        broker.publishError = () => null;
        bridge.options.ratePerSecond = 1000;
      }
      assert.ok(at.length >= 3, 'accounts republished: ' + at.length);
      const span = at[at.length - 1] - at[0];
      assert.ok(span >= (at.length - 1) * 20 * 0.9, at.length + ' publishes in ' + span + ' ms');
    });

    await t.test('one rate limiter for every system publish, clears included', async () => {
      await bridge.whenIdle();
      bridge.options.ratePerSecond = 20;
      const users = await Promise.all([1, 2, 3, 4, 5].map(() => fixtures.createUser()));
      const at = [];
      const mine = new Set(users.map((u) => systemTopic(u.username)));
      broker.publishError = (topic) => {
        if (mine.has(topic)) at.push(Date.now());
        return null;
      };
      try {
        await Promise.all([
          ...users.slice(0, 3).map((u) => bridge.publishAccountAsync(u._id)),
          ...users.slice(3).map((u) => bridge.clearAsync(u)),
        ]);
      } finally {
        broker.publishError = () => null;
        bridge.options.ratePerSecond = 1000;
      }
      assert.equal(at.length, 5);
      for (let k = 1; k < at.length; k++) assert.ok(at[k] - at[k - 1] >= 40, 'spaced: ' + (at[k] - at[k - 1]) + ' ms');
    });

    await t.test('alerts are dropped, not queued, while the broker connection is down', async () => {
      const user = await fixtures.createUser();
      const dropped = alertStats.dropped;
      const n = since();
      broker.connected = false;
      try {
        assert.equal(alerts(user.username, 1, 'Offline'), false);
      } finally {
        broker.connected = true;
      }
      await tick();
      assert.equal(publishedSince(n).filter((p) => p.topic.includes(user.username)).length, 0);
      assert.equal(alertStats.dropped, dropped + 1);
    });

    await t.test('with notification publishing switched off, or an unsafe access rule, nothing goes to notification/', async () => {
      const user = await fixtures.createUser();
      await Account.updateOne({ _id: user._id }, { $set: { devicesRevision: 1 } });
      for (const off of ['setting', 'unsafe']) {
        const n = since();
        let extra;
        if (off === 'setting') bridge.options.enabled = false;
        else {
          extra = await fixtures.model('acls').create({ topic: 'notification/%u/#', acc: 3 });
          await brokerAcls.setupAsync({ createACL: async (p) => ({ topic: p }) });
          assert.equal(brokerAcls.notificationState(), 'unsafe');
        }
        try {
          alerts(user.username, 1, 'Hello');
          assert.equal(await bridge.publishAccountAsync(user._id), 'skipped');
          assert.equal(await bridge.clearAsync(user), 'skipped');
          broker.emit('connect');
          await bridge.whenIdle();
          await tick();
          assert.equal(publishedSince(n).filter((p) => p.topic.startsWith('notification/')).length, 0, off);
          assert.equal(publishedSince(n, 'message/' + user.username + '/1').length, 1, 'the legacy alert still goes');
        } finally {
          bridge.options.enabled = true;
          if (extra) {
            await extra.deleteOne();
            await brokerAcls.setupAsync({ createACL: async (p) => ({ topic: p }) });
          }
        }
      }
    });
  } finally {
    await notify.whenIdle();
    await bridge.whenIdle();
    Object.assign(notify.options, savedNotify);
    Object.assign(bridge.options, savedBridge);
    broker.publishError = () => null;
    broker.connected = true;
  }
  legacyForm.reset();
};
