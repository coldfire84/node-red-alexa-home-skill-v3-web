'use strict';
// MQTT topics and ACL patterns come from one module (src/services/
// mqtt-topics.js): the pattern ACLs created at start-up, the topics document
// saved for an account, the subscriptions and the topics the app publishes
// to. The lists are the ones the broker has always had, plus presence
// (add-in 0.5 pre-releases before 0.60, no longer read), notification,
// which only the web app publishes, and availability (add-in 0.5 and
// later), which Node-RED publishes and the web app reads.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');

module.exports = async (t, { SRC, fixtures }) => {
  const topics = require(path.join(SRC, 'services', 'mqtt-topics'));
  const Acls = fixtures.model('acls');
  const Topics = fixtures.model('topics');

  await t.test('the lists are unchanged', async () => {
    assert.deepEqual(topics.USER_PATTERNS, ['command/%u/#', 'state/%u/#', 'response/%u/#', 'message/%u/#', 'presence/%u/+', 'notification/%u/#', 'availability/%u/+']);
    // Topics documents are matched by their whole list, in this order
    assert.deepEqual(topics.userTopics('ann'), ['command/ann/#', 'state/ann/#', 'response/ann/#', 'message/ann/#', 'presence/ann/+', 'notification/ann/#', 'availability/ann/+']);
    // presence/+/+ is no longer subscribed
    assert.deepEqual(topics.SUBSCRIPTIONS, ['state/#', 'response/#', 'availability/+/+', 'availability/platform']);
    assert.equal(topics.AVAILABILITY_SUBSCRIPTION, 'availability/+/+');
    // Every subscription at QoS 0: at QoS 1 the broker's per-client queue
    // cut the retained availability replay past 120 installs
    // (test/broker/availability.js)
    assert.deepEqual(topics.SUBSCRIPTIONS.map(topics.qosOf), [0, 0, 0, 0]);
    assert.equal(topics.commandTopic('ann', 7), 'command/ann/7');
    assert.equal(topics.messageTopic('ann', '7'), 'message/ann/7');
  });

  await t.test('start-up created one ACL for each pattern and access value, except notification (the migration writes it)', async () => {
    for (const { topic, acc } of topics.PATTERN_ACLS.filter((a) => a.topic !== topics.NOTIFICATION_PATTERN))
      assert.equal(await Acls.countDocuments({ topic, acc }), 1, topic + ' acc ' + acc);
    for (const pattern of topics.USER_PATTERNS.filter((p) => p !== topics.NOTIFICATION_PATTERN))
      assert.equal(await Acls.countDocuments({ topic: pattern, acc: 3 }), 0, pattern + ' never read and write');
  });

  await t.test("the service account's topics document is the module's list", async () => {
    const service = await fixtures.Account.findOne({ username: process.env.MQTT_USER });
    const doc = await Topics.findById(service.topics);
    assert.deepEqual([...doc.topics], topics.userTopics(service.username));
  });

  await t.test('no other source file writes the lists out', async () => {
    const files = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== 'staging' && entry.name !== 'interfaces') walk(full);
        } else if (entry.name.endsWith('.js')) files.push(full);
      }
    };
    walk(SRC);
    const mine = path.join(SRC, 'services', 'mqtt-topics.js');
    const found = files
      .filter((f) => f !== mine)
      .filter((f) => /'(command|state|response|message|presence|notification|availability)\/(%u\/#|%u\/\+|\+\/\+|' \+)/.test(fs.readFileSync(f, 'utf8')))
      .map((f) => path.relative(SRC, f));
    assert.deepEqual(found, []);
  });
};
