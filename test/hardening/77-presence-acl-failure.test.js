'use strict';
// The availability ACL is optional at start-up (services/broker-acls.js): if
// it cannot be written the app logs it, shows it on the Admin statistics
// page and carries on. Commands, responses and state keep working. The
// app subscribes only after the ACLs are set up, and a subscription the
// broker refuses or that fails is tried again with a growing delay.
const assert = require('assert/strict');
const path = require('path');
const { EventEmitter } = require('events');
const request = require('supertest');

const tick = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

module.exports = async (t, { app, broker, fixtures, SRC }) => {
  const brokerAcls = require(path.join(SRC, 'services', 'broker-acls'));
  const mqttTopics = require(path.join(SRC, 'services', 'mqtt-topics'));
  const { createACL } = require(path.join(SRC, 'services', 'func-services'));
  const { createSubscriptions } = require(path.join(SRC, 'services', 'broker-subscriptions'));
  const Acls = require(path.join(SRC, 'models', 'acls'));

  await t.test('an availability ACL write failure: start-up goes on, the required ACLs are made', async () => {
    const written = [];
    const result = await brokerAcls.setupAsync({
      createACL: async (pattern, acc) => {
        if (pattern === mqttTopics.AVAILABILITY_PATTERN) throw new Error('write refused');
        written.push(pattern + ' ' + acc);
        return { topic: pattern };
      },
    });
    assert.equal(result.required, true);
    assert.equal(result.availability, 'failed');
    assert.deepEqual(written, ['command/%u/# 1', 'command/%u/# 4', 'state/%u/# 2', 'response/%u/# 2', 'message/%u/# 1', 'message/%u/# 4', 'presence/%u/+ 2', 'availability/platform 1', 'availability/platform 4']);
    assert.equal(brokerAcls.availabilityState(), 'failed');
    // A required one failing still stops start-up (unchanged)
    const required = await brokerAcls.setupAsync({ createACL: async (p) => (p.startsWith('state/') ? undefined : {}) });
    assert.equal(required.required, false);
  });

  await t.test('with the availability ACL write failing in the database: commands, responses and state work; Admin shows it', async () => {
    // The ACL collection refuses the availability pattern, as a broken write would
    await Acls.deleteOne({ topic: mqttTopics.AVAILABILITY_PATTERN });
    const save = Acls.prototype.save;
    Acls.prototype.save = function () {
      if (this.topic === mqttTopics.AVAILABILITY_PATTERN) return Promise.reject(new Error('write refused'));
      return save.apply(this, arguments);
    };
    try {
      const result = await brokerAcls.setupAsync({ createACL });
      assert.equal(result.required, true);
    assert.equal(result.availability, 'failed');
    } finally {
      Acls.prototype.save = save;
    }
    const user = await fixtures.createUser();
    const device = await fixtures.createDevice(user, { state: { power: 'OFF' } });
    const token = await fixtures.bearerToken(user);
    // A command goes to Node-RED, and its acknowledgement answers Alexa
    const messageId = 'acl-' + Date.now();
    const sent = broker.published.length;
    const command = request(app)
      .post('/api/v1/command2')
      .set('Authorization', 'Bearer ' + token)
      .send({
        directive: {
          header: { namespace: 'Alexa.PowerController', name: 'TurnOn', messageId, payloadVersion: '3', correlationToken: 'c' },
          endpoint: { endpointId: String(device.endpointId), scope: { type: 'BearerToken', token } },
          payload: {},
        },
      })
      .then((res) => res);
    let published;
    for (let i = 0; i < 100 && !published; i++) {
      await tick();
      published = broker.published.slice(sent).find((p) => p.topic === 'command/' + user.username + '/' + device.endpointId);
    }
    assert.ok(published, 'the command was published');
    broker.emit('message', 'response/' + user.username + '/' + device.endpointId, Buffer.from(JSON.stringify({ messageId, success: true })), {});
    assert.equal((await command).status, 200);
    // State from Node-RED is stored
    broker.emit('message', 'state/' + user.username + '/' + device.endpointId, Buffer.from(JSON.stringify({ payload: { state: { power: 'ON' } } })), {});
    let stored;
    for (let i = 0; i < 100 && (!stored || stored.power !== 'ON'); i++) {
      await tick();
      stored = (await fixtures.Devices.findOne({ _id: device._id }).lean()).state;
    }
    assert.equal(stored.power, 'ON');
    // The Admin statistics page says so
    const admin = await fixtures.login(app, await fixtures.createUser({ admin: true }));
    await require(path.join(SRC, 'services', 'admin-stats')).countAndSaveAsync();
    const page = await admin.get('/admin/analytics');
    assert.equal(page.status, 200);
    assert.match(page.text, /Availability ACL<\/th><td class="num">Not written: availability is not counted/);
    // Put the pattern back for later tests
    assert.ok(await createACL(mqttTopics.AVAILABILITY_PATTERN, 2));
  });

  await t.test('nothing is subscribed before the ACLs are set up; a connect before then subscribes at allow()', () => {
    const client = new EventEmitter();
    const asked = [];
    client.subscribe = (filter) => asked.push(filter);
    const subs = createSubscriptions(mqttTopics.SUBSCRIPTIONS, mqttTopics.qosOf, { gated: true });
    subs.subscribe(client);
    assert.deepEqual(asked, []);
    subs.allow();
    assert.deepEqual(asked, ['state/#', 'response/#', 'availability/+/+', 'availability/platform']);
  });

  await t.test('a refused or failed subscription is tried again, each delay double the last up to the limit', async () => {
    const client = new EventEmitter();
    const asked = [];
    client.subscribe = (filter, options, callback) => {
      asked.push({ filter, at: Date.now() });
      // response/# is refused twice, then granted; the others granted
      const refused = filter === 'response/#' && asked.filter((a) => a.filter === filter).length <= 2;
      callback(null, [{ topic: filter, qos: refused ? 128 : 0 }]);
    };
    const subs = createSubscriptions(mqttTopics.SUBSCRIPTIONS, mqttTopics.qosOf, { retry: { firstMs: 20, maxMs: 30 } });
    subs.subscribe(client);
    assert.equal(subs.state()['response/#'].state, 'refused');
    for (let i = 0; i < 50 && subs.state()['response/#'].state !== 'granted'; i++) await tick(10);
    assert.equal(subs.state()['response/#'].state, 'granted');
    const times = asked.filter((a) => a.filter === 'response/#').map((a) => a.at);
    assert.equal(times.length, 3);
    assert.ok(times[1] - times[0] >= 15, 'first delay');
    assert.ok(times[2] - times[1] >= 25, 'doubled, up to the limit');
    // The others were not asked again
    assert.equal(asked.filter((a) => a.filter === 'state/#').length, 1);
    // Retries stop when the connection closes
    client.subscribe = (filter, options, callback) => {
      asked.push({ filter });
      callback(new Error('closed'));
    };
    subs.subscribe(client);
    const count = asked.length;
    subs.disconnected();
    await tick(60);
    assert.equal(asked.length, count);
  });
};
