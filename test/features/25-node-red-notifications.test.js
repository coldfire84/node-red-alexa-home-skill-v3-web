'use strict';
// The service tells the account's Node-RED (the add-in, a bridge) when its
// device list changes: a third consumer of the device-change step
// (services/notify.js) beside Alexa and Google, with the same per-account
// debounce, publishing the account's revision as one retained QoS 1 message
// on notification/<username>/system/devices. Every system publish goes
// through one rate limiter. After a broker reconnect (and at start-up)
// every account with a revision is published again. A first verification
// publishes the current revision at once, so an old message for a reused
// name is replaced. Deleting an account cancels its pending publish and
// clears the retained message before the account record goes, with
// retries. Nothing goes to notification/ while it is switched off or its
// access rule is unsafe.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

const tick = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

module.exports = async (t, { app, broker, mail, fixtures, SRC }) => {
  const { Account, SITE_ORIGIN, PASSWORD } = fixtures;
  const notify = require(path.join(SRC, 'services', 'notify'));
  const bridge = require(path.join(SRC, 'services', 'bridge-notifications'));
  const brokerAcls = require(path.join(SRC, 'services', 'broker-acls'));
  const { alerts } = require(path.join(SRC, 'loaders', 'mqtt'));
  const savedNotify = Object.assign({}, notify.options);
  const savedBridge = Object.assign({}, bridge.options);
  const systemTopic = (username) => 'notification/' + username + '/system/devices';
  const since = () => broker.published.length;
  const publishedSince = (n, topic) => broker.published.slice(n).filter((p) => !topic || p.topic === topic);
  async function until(check, ms = 3000) {
    for (let waited = 0; waited < ms; waited += 10) {
      if (await check()) return true;
      await tick(10);
    }
    return false;
  }
  const body = (name) => ({
    friendlyName: name,
    description: 'Light',
    capabilities: ['PowerController'],
    displayCategories: ['LIGHT'],
    reportState: true,
    attributes: {},
  });

  await notify.whenIdle();
  await bridge.whenIdle();
  notify.options.debounceMs = 30;
  notify.options.maxWaitMs = 300;
  bridge.options.ratePerSecond = 1000;
  bridge.options.clearRetryMs = 20;
  try {
    await t.test('a burst of edits is one retained QoS 1 message with the revision, without Alexa or Google', async () => {
      const user = await fixtures.createUser();
      const agent = await fixtures.login(app, user);
      const n = since();
      for (const name of ['Burst A', 'Burst B', 'Burst C'])
        assert.equal((await agent.put('/devices').set('Origin', SITE_ORIGIN).send(body(name))).status, 201);
      await notify.whenIdle();
      const sent = publishedSince(n, systemTopic(user.username));
      assert.equal(sent.length, 1, 'one message for the burst');
      assert.deepEqual(sent[0].options, { qos: 1, retain: true });
      const payload = JSON.parse(sent[0].message);
      assert.deepEqual(Object.keys(payload).sort(), ['revision', 'schema', 'time', 'type']);
      assert.equal(payload.schema, 1);
      assert.equal(payload.type, 'devices.changed');
      assert.equal(payload.revision, 3);
      assert.ok(!Number.isNaN(Date.parse(payload.time)));
      const stored = await Account.findById(user._id).lean();
      assert.equal(stored.devicesRevisionPublished, 3);
      // Nothing else: no device data, and nothing on command/ or message/
      assert.ok(!sent[0].message.includes('Burst'));
      assert.equal(publishedSince(n).filter((p) => p.topic.includes(user.username)).length, 1);
    });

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

    await t.test('deleting an account cancels its pending publish and clears the retained message before the record goes', async () => {
      notify.options.debounceMs = 2000;
      notify.options.maxWaitMs = 5000;
      const user = await fixtures.createUser();
      const agent = await fixtures.login(app, user);
      assert.equal((await agent.put('/devices').set('Origin', SITE_ORIGIN).send(body('Pending'))).status, 201);
      const n = since();
      const deleteOne = Account.deleteOne;
      Account.deleteOne = function () {
        broker.published.push({ topic: '(account record removed)', message: '', options: {} });
        return deleteOne.apply(this, arguments);
      };
      try {
        const res = await agent.delete('/account/' + user._id).set('Origin', SITE_ORIGIN);
        assert.equal(res.status, 202);
      } finally {
        Account.deleteOne = deleteOne;
      }
      notify.options.debounceMs = 30;
      notify.options.maxWaitMs = 300;
      await notify.drainAsync();
      const order = publishedSince(n).filter((p) => p.topic === systemTopic(user.username) || p.topic === '(account record removed)');
      assert.equal(order[0].topic, systemTopic(user.username));
      assert.equal(order[0].message, '', 'an empty message clears it');
      assert.deepEqual(order[0].options, { qos: 1, retain: true });
      assert.equal(order[1].topic, '(account record removed)');
      // The pending publish never went, and nothing is published for the name
      assert.equal(publishedSince(n, systemTopic(user.username)).length, 1);
      await bridge.publishDevicesAsync({ _id: user._id, username: user.username, devicesRevision: 9 });
      assert.equal(publishedSince(n, systemTopic(user.username)).length, 1);
    });

    await t.test('a clear that fails is tried again, and given up once the name is taken again', async () => {
      const user = await fixtures.createUser();
      const topic = systemTopic(user.username);
      let attempts = 0;
      broker.publishError = (t2) => (t2 === topic && ++attempts <= 2 ? new Error('no ack') : null);
      try {
        const n = since();
        await require(path.join(SRC, 'services', 'account-deletion')).deleteAccountAsync(user);
        assert.ok(await until(() => publishedSince(n, topic).length === 1), 'cleared on the third try');
        assert.equal(attempts, 3);
        // Failing for good: tries stop when an account takes the name again
        const other = await fixtures.createUser();
        const otherTopic = systemTopic(other.username);
        let tries = 0;
        broker.publishError = (t2) => (t2 === otherTopic ? (tries++, new Error('no ack')) : null);
        await require(path.join(SRC, 'services', 'account-deletion')).deleteAccountAsync(other);
        await until(() => tries >= 2);
        await fixtures.createUser({ username: other.username });
        const at = tries;
        await tick(200);
        assert.ok(tries <= at + 1, 'no more tries once the name is in use');
      } finally {
        broker.publishError = () => null;
      }
    });

    await t.test('after a broker reconnect every account with a revision is published again, those behind first', async () => {
      await bridge.whenIdle();
      const behind = await fixtures.createUser();
      const current = await fixtures.createUser();
      const unverified = await fixtures.createUser({ isVerified: false });
      const unsafe = await fixtures.createUser();
      await Account.updateOne({ _id: behind._id }, { $set: { devicesRevision: 5, devicesRevisionPublished: 4 } });
      await Account.updateOne({ _id: current._id }, { $set: { devicesRevision: 2, devicesRevisionPublished: 2 } });
      await Account.updateOne({ _id: unverified._id }, { $set: { devicesRevision: 2 } });
      await Account.collection.updateOne({ _id: unsafe._id }, { $set: { username: unsafe.username + '/x', devicesRevision: 2 } });
      const n = since();
      broker.emit('connect');
      await bridge.whenIdle();
      const topics = publishedSince(n).map((p) => p.topic);
      const i = topics.indexOf(systemTopic(behind.username));
      const j = topics.indexOf(systemTopic(current.username));
      assert.ok(i > -1 && j > -1, 'both published');
      assert.ok(i < j, 'the account behind first');
      assert.equal(JSON.parse(publishedSince(n, systemTopic(current.username))[0].message).revision, 2);
      assert.ok(!topics.includes(systemTopic(unverified.username)), 'not an unverified account');
      assert.ok(!topics.some((x) => x.startsWith('notification/' + unsafe.username + '/')), 'not an unsafe name');
      assert.equal((await Account.findById(behind._id).lean()).devicesRevisionPublished, 5);
      await Account.deleteOne({ _id: unsafe._id });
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
          ...users.slice(0, 3).map((u) => bridge.publishDevicesAsync({ _id: u._id, username: u.username, devicesRevision: 1 })),
          ...users.slice(3).map((u) => bridge.clearAsync(u.username)),
        ]);
      } finally {
        broker.publishError = () => null;
        bridge.options.ratePerSecond = 1000;
      }
      assert.equal(at.length, 5);
      for (let k = 1; k < at.length; k++) assert.ok(at[k] - at[k - 1] >= 40, 'spaced: ' + (at[k] - at[k - 1]) + ' ms');
    });

    await t.test('with notification publishing switched off, or an unsafe access rule, nothing goes to notification/', async () => {
      const user = await fixtures.createUser();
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
          assert.equal(await bridge.publishDevicesAsync({ _id: user._id, username: user.username, devicesRevision: 1 }), 'skipped');
          await bridge.clearAsync(user.username);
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
  }
};
