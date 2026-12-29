'use strict';
// The service tells the account's Node-RED (the add-in, a bridge) when its
// device list changes: a third consumer of the device-change step
// (services/notify.js) beside Alexa and Google, with the same per-account
// debounce, publishing the account's revision as one retained QoS 1 message
// on notification/<username>/system/devices. One publisher per account
// topic: publishes for an account go one at a time and read the revision
// when they are sent, so an older one never lands after a newer one. Every
// system publish goes through one rate limiter. After a broker reconnect
// (and at start-up) every account with a revision is published again, each
// once; while connected, the accounts behind are published again from time
// to time. A first verification publishes the current revision at once, so
// an old message for a reused name is replaced. Deleting an account cancels
// its pending publish and clears the retained message before the account
// record goes, with a few tries it waits for. Nothing goes to notification/
// while it is switched off or its access rule is unsafe, and alerts are
// dropped, not queued, while the broker connection is down.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

const tick = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

module.exports = async (t, { app, broker, mail, fixtures, SRC }) => {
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
    await t.test('a burst of edits is one retained QoS 1 message with the revision, without Alexa or Google', async () => {
      longDebounce();
      const user = await fixtures.createUser();
      const agent = await fixtures.login(app, user);
      const n = since();
      for (const name of ['Burst A', 'Burst B', 'Burst C'])
        assert.equal((await agent.put('/devices').set('Origin', SITE_ORIGIN).send(body(name))).status, 201);
      assert.equal(publishedSince(n, systemTopic(user.username)).length, 0, 'waiting for the debounce');
      await notify.drainAsync();
      const sent = publishedSince(n, systemTopic(user.username));
      assert.equal(sent.length, 1, 'one message for the burst');
      assert.deepEqual(sent[0].options, { qos: 1, retain: true });
      const payload = JSON.parse(sent[0].message);
      assert.deepEqual(Object.keys(payload).sort(), ['revision', 'schema', 'time', 'type']);
      assert.equal(payload.schema, 1);
      assert.equal(payload.type, 'devices.changed');
      // Raised before and after each write
      assert.equal(payload.revision, 6);
      assert.ok(!Number.isNaN(Date.parse(payload.time)));
      const stored = await Account.findById(user._id).lean();
      assert.equal(stored.devicesRevisionPublished, 6);
      // Nothing else: no device data, and nothing on command/ or message/
      assert.ok(!sent[0].message.includes('Burst'));
      assert.equal(publishedSince(n).filter((p) => p.topic.includes(user.username)).length, 1);

      // A write while that account's publish is in flight is sent after it
      const held = hold(systemTopic(user.username));
      const m = since();
      assert.equal((await agent.put('/devices').set('Origin', SITE_ORIGIN).send(body('Burst D'))).status, 201);
      const draining = notify.drainAsync();
      assert.ok(await until(() => publishedSince(m, systemTopic(user.username)).length === 1), 'in flight');
      assert.equal((await agent.put('/devices').set('Origin', SITE_ORIGIN).send(body('Burst E'))).status, 201);
      held.release();
      await draining;
      await notify.drainAsync();
      assert.deepEqual(revisions(m, systemTopic(user.username)), [8, 10]);
    });
    notify.options.debounceMs = 30;
    notify.options.maxWaitMs = 300;

    await t.test('a first verification publishes the current revision at once', async () => {
      const username = 'verify' + Date.now().toString(36).slice(-6);
      const email = username + '@example.test';
      const created = await request(app).post('/new-user').set('Origin', SITE_ORIGIN).type('form').send({ username, email, country: 'GB', password: PASSWORD });
      assert.equal(created.status, 201);
      const token = mail.filter((m) => m.to === email).at(-1).text;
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

    await t.test('deleting an account cancels its pending publish and clears the retained message before the record goes', async () => {
      notify.options.debounceMs = 2000;
      notify.options.maxWaitMs = 5000;
      const user = await fixtures.createUser();
      const agent = await fixtures.login(app, user);
      assert.equal((await agent.put('/devices').set('Origin', SITE_ORIGIN).send(body('Pending'))).status, 201);
      const n = since();
      await deleteMarked(async () => {
        const res = await agent.delete('/account/' + user._id).set('Origin', SITE_ORIGIN);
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
      // The pending publish never went, and nothing is published for the account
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
      assert.deepEqual(revisions(n, systemTopic(fresh.username)), [2]);
      notify.options.debounceMs = 30;
      notify.options.maxWaitMs = 300;
    });

    await t.test('one publisher per account: a publish waits for the one in flight and sends the revision current then', async () => {
      await bridge.whenIdle();
      const user = await fixtures.createUser();
      const topic = systemTopic(user.username);
      await Account.updateOne({ _id: user._id }, { $set: { devicesRevision: 7, devicesRevisionPublished: 6 } });
      const held = hold(topic);
      const n = since();
      const first = bridge.publishAccountAsync(user._id);
      assert.ok(await until(() => publishedSince(n, topic).length === 1), 'in flight');
      await Account.updateOne({ _id: user._id }, { $set: { devicesRevision: 8 } });
      // A change, the sweep and another change, all while 7 is in flight
      const later = [bridge.publishAccountAsync(user._id), bridge.sweep('all'), bridge.publishAccountAsync(user._id)];
      await tick(50);
      assert.equal(publishedSince(n, topic).length, 1, 'nothing else while one is in flight');
      held.release();
      await Promise.all([first, ...later]);
      await bridge.whenIdle();
      assert.deepEqual(revisions(n, topic), [7, 8]);
      assert.equal((await Account.findById(user._id).lean()).devicesRevisionPublished, 8);
    });

    await t.test('after a broker reconnect every account with a revision is published again once, those behind first', async () => {
      await bridge.whenIdle();
      const behind = await fixtures.createUser();
      const current = await fixtures.createUser();
      const unverified = await fixtures.createUser({ isVerified: false });
      const unsafe = await fixtures.createUser();
      await Account.updateOne({ _id: behind._id }, { $set: { devicesRevision: 5, devicesRevisionPublished: 4 } });
      await Account.updateOne({ _id: current._id }, { $set: { devicesRevision: 2, devicesRevisionPublished: 2 } });
      await Account.updateOne({ _id: unverified._id }, { $set: { devicesRevision: 2 } });
      await Account.collection.updateOne({ _id: unsafe._id }, { $set: { username: unsafe.username + '/x', devicesRevision: 2 } });
      const sweeps = bridge.stats.sweeps;
      const n = since();
      broker.emit('connect');
      await bridge.whenIdle();
      assert.equal(bridge.stats.sweeps, sweeps + 1);
      const topics = publishedSince(n).map((p) => p.topic);
      const i = topics.indexOf(systemTopic(behind.username));
      const j = topics.indexOf(systemTopic(current.username));
      assert.ok(i > -1 && j > -1, 'both published');
      assert.ok(i < j, 'the account behind first');
      assert.equal(publishedSince(n, systemTopic(behind.username)).length, 1, 'once in a sweep');
      assert.deepEqual(revisions(n, systemTopic(current.username)), [2]);
      assert.ok(!topics.includes(systemTopic(unverified.username)), 'not an unverified account');
      assert.ok(!topics.some((x) => x.startsWith('notification/' + unsafe.username + '/')), 'not an unsafe name');
      assert.equal((await Account.findById(behind._id).lean()).devicesRevisionPublished, 5);
      await Account.deleteOne({ _id: unsafe._id });
    });

    await t.test('a reconnect during a sweep starts another when it ends', async () => {
      await bridge.whenIdle();
      const user = await fixtures.createUser();
      await Account.updateOne({ _id: user._id }, { $set: { devicesRevision: 3, devicesRevisionPublished: 2 } });
      const held = hold(systemTopic(user.username));
      const sweeps = bridge.stats.sweeps;
      const n = since();
      broker.emit('connect');
      assert.ok(await until(() => publishedSince(n, systemTopic(user.username)).length === 1), 'in flight');
      broker.emit('connect');
      broker.emit('connect');
      held.release();
      await bridge.whenIdle();
      assert.equal(bridge.stats.sweeps, sweeps + 2, 'one more, for both reconnects');
    });

    await t.test('while connected, an account whose publish failed is published again by the periodic sweep', async () => {
      await bridge.whenIdle();
      const user = await fixtures.createUser();
      const topic = systemTopic(user.username);
      await Account.updateOne({ _id: user._id }, { $set: { devicesRevision: 4, devicesRevisionPublished: 3 } });
      broker.publishError = (t2) => (t2 === topic ? new Error('no ack') : null);
      try {
        assert.equal(await bridge.publishAccountAsync(user._id), 'failed');
      } finally {
        broker.publishError = () => null;
      }
      const n = since();
      bridge.options.sweepEveryMs = 30;
      bridge.options.sweepJitterMs = 0;
      // Restarted while disconnected, so only the periodic sweep runs
      broker.connected = false;
      bridge.start();
      broker.connected = true;
      try {
        assert.ok(await until(() => publishedSince(n, topic).length === 1), 'published again');
        await bridge.whenIdle();
        assert.equal((await Account.findById(user._id).lean()).devicesRevisionPublished, 4);
      } finally {
        bridge.options.sweepEveryMs = savedBridge.sweepEveryMs;
        bridge.options.sweepJitterMs = savedBridge.sweepJitterMs;
        broker.connected = false;
        bridge.start();
        broker.connected = true;
      }
    });

    await t.test('a publish that fails in a reconnect sweep is retried by the periodic sweep, even for an account already current', async () => {
      await bridge.whenIdle();
      const user = await fixtures.createUser();
      const topic = systemTopic(user.username);
      await Account.updateOne({ _id: user._id }, { $set: { devicesRevision: 2, devicesRevisionPublished: 2 } });
      broker.publishError = (t2) => (t2 === topic ? new Error('no ack') : null);
      try {
        broker.emit('connect');
        await bridge.whenIdle();
      } finally {
        broker.publishError = () => null;
      }
      const n = since();
      await bridge.sweep('behind');
      await bridge.whenIdle();
      assert.deepEqual(revisions(n, topic), [2], 'published again');
      assert.equal((await Account.findById(user._id).lean()).devicesRevisionPublished, 2);
    });

    await t.test('an account a full sweep could not publish is retried by later sweeps, with back-off, whatever its markers', async () => {
      await bridge.whenIdle();
      const readFails = await fixtures.createUser();
      const unsetFails = await fixtures.createUser();
      for (const u of [readFails, unsetFails])
        await Account.updateOne({ _id: u._id }, { $set: { devicesRevision: 3, devicesRevisionPublished: 3 } });
      const findOne = Account.findOne;
      const updateOne = Account.updateOne;
      const unsetTopic = systemTopic(unsetFails.username);
      Account.findOne = function (filter) {
        if (filter && String(filter._id) === String(readFails._id)) return { lean: () => Promise.reject(new Error('read failed')) };
        return findOne.apply(this, arguments);
      };
      Account.updateOne = function (filter, update) {
        if (filter && String(filter._id) === String(unsetFails._id) && update && update.$unset) return Promise.reject(new Error('write failed'));
        return updateOne.apply(this, arguments);
      };
      broker.publishError = (t2) => (t2 === unsetTopic ? new Error('no ack') : null);
      bridge.options.retryBaseMs = 60000;
      try {
        broker.emit('connect');
        await bridge.whenIdle();
      } finally {
        Account.findOne = findOne;
        Account.updateOne = updateOne;
        broker.publishError = () => null;
      }
      const mine = (n) => publishedSince(n).filter((p) => p.topic === systemTopic(readFails.username) || p.topic === unsetTopic);
      try {
        // Not yet: the back-off has not passed
        let n = since();
        await bridge.sweep('behind');
        await bridge.whenIdle();
        assert.equal(mine(n).length, 0, 'waits for its back-off');
        bridge.options.retryBaseMs = 0;
        n = since();
        await bridge.sweep('behind');
        await bridge.whenIdle();
        assert.deepEqual(revisions(n, systemTopic(readFails.username)), [3], 'read failure retried');
        assert.deepEqual(revisions(n, unsetTopic), [3], 'failed publish retried');
        // Done once it succeeded
        n = since();
        await bridge.sweep('behind');
        await bridge.whenIdle();
        assert.equal(mine(n).length, 0, 'not retried after it succeeded');
      } finally {
        bridge.options.retryBaseMs = savedBridge.retryBaseMs;
      }
    });

    await t.test('a full sweep reads the accounts in one pass', async () => {
      await bridge.whenIdle();
      const find = Account.find;
      let reads = 0;
      Account.find = function () {
        reads += 1;
        return find.apply(this, arguments);
      };
      try {
        await bridge.sweep('all');
        await bridge.whenIdle();
      } finally {
        Account.find = find;
      }
      assert.equal(reads, 1);
    });

    await t.test('the pending mark has a partial index', async () => {
      const index = Account.schema.indexes().find(([fields]) => fields.devicesRevisionPending === 1);
      assert.ok(index, 'declared');
      assert.deepEqual(index[1].partialFilterExpression, { devicesRevisionPending: true });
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
};
