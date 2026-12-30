'use strict';
// The notification topic (docs/decisions/0003-notification-topic.md): one
// read-only pattern notification/%u/#, written as exactly two documents in
// "acls", acc 1 (read) and acc 4 (subscribe), never 3 (read and write).
// go-auth matches acc by equality, so 1 alone refuses the subscription and
// 4 alone delivers nothing. Start-up never writes it (the migration does,
// after checking usernames) and reports any notification/ document that
// would let accounts publish there; the service then publishes nothing on
// notification/. Topic builders refuse a username that is not one safe
// topic level.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { SRC, fixtures }) => {
  const topics = require(path.join(SRC, 'services', 'mqtt-topics'));
  const brokerAcls = require(path.join(SRC, 'services', 'broker-acls'));
  const { createACL } = require(path.join(SRC, 'services', 'func-services'));
  const Acls = fixtures.model('acls');
  const PATTERN = 'notification/%u/#';

  await t.test('the pattern is read and subscribe only, as two access values', () => {
    assert.equal(topics.NOTIFICATION_PATTERN, PATTERN);
    const notification = topics.PATTERN_ACLS.filter((a) => a.topic === PATTERN);
    assert.deepEqual(notification.map((a) => a.acc).sort(), [1, 4]);
    // No pattern is read and write (3) any more (106-broker-access-narrow)
    for (const acl of topics.PATTERN_ACLS) assert.notEqual(acl.acc, 3, acl.topic);
    assert.deepEqual(
      [...new Set(topics.PATTERN_ACLS.filter((a) => a.topic !== PATTERN).map((a) => a.topic))],
      ['command/%u/#', 'state/%u/#', 'response/%u/#', 'message/%u/#', 'presence/%u/+', 'availability/%u/+']
    );
    // The account's topics document gains the entry after presence (and
    // before availability, added in 0.60)
    assert.deepEqual(topics.userTopics('ann').slice(-2), ['notification/ann/#', 'availability/ann/+']);
    // The web app does not subscribe to it: only the add-in reads it
    assert.ok(!topics.SUBSCRIPTIONS.some((s) => s.startsWith('notification/')));
  });

  await t.test('a username or level is one safe topic level, or nothing is built', () => {
    for (const ok of ['ann', 'bob.smith', 'user_1', 'a-b', 'Mixed9'])
      assert.equal(topics.isSafeLevel(ok), true, ok);
    for (const bad of ['', 'a/b', 'victim/user', 'a+', '+', '#', 'a#b', 'a\x00b', 'a\nb', 'a\x1bb', 'a\x7fb', '%u', 'a%c', null, undefined, 7, {}])
      assert.equal(topics.isSafeLevel(bad), false, JSON.stringify(bad));
    assert.equal(topics.notificationSystemTopic('ann', 'devices'), 'notification/ann/system/devices');
    assert.equal(topics.notificationUserTopic('ann', 7), 'notification/ann/user/7');
    assert.equal(topics.notificationUserTopic('ann', '42'), 'notification/ann/user/42');
    assert.equal(topics.notificationUserTopic('ann', undefined), 'notification/ann/user/account');
    assert.equal(topics.notificationUserTopic('ann', null), 'notification/ann/user/account');
    assert.equal(topics.notificationSystemTopic('victim/user', 'devices'), null);
    assert.equal(topics.notificationSystemTopic('a+', 'devices'), null);
    assert.equal(topics.notificationUserTopic('victim/system', 1), null);
    assert.equal(topics.notificationUserTopic('ann', 'x/y'), null);
    assert.equal(topics.notificationUserTopic('ann', '#'), null);
  });

  await t.test('createACL writes the access value asked for, looked up by topic and access', async () => {
    await Acls.deleteMany({ topic: 'test-acc/%u/#' });
    await createACL('test-acc/%u/#', 1);
    await createACL('test-acc/%u/#', 4);
    await createACL('test-acc/%u/#', 1);
    const docs = await Acls.find({ topic: 'test-acc/%u/#' }, { _id: 0, topic: 1, acc: 1 }).lean();
    assert.deepEqual(docs.map((d) => d.acc).sort(), [1, 4]);
    // Without an access value: read and write, as before
    await createACL('test-acc2/%u/#');
    assert.deepEqual((await Acls.find({ topic: 'test-acc2/%u/#' }).lean()).map((d) => d.acc), [3]);
    await Acls.deleteMany({ topic: { $in: ['test-acc/%u/#', 'test-acc2/%u/#'] } });
  });

  await t.test('start-up does not write the notification pattern and reports whether it is there', async () => {
    await Acls.deleteMany({ topic: PATTERN });
    const asked = [];
    const result = await brokerAcls.setupAsync({
      createACL: async (pattern, acc) => {
        asked.push(pattern);
        return { topic: pattern, acc };
      },
    });
    assert.equal(result.required, true);
    assert.equal(result.notification, 'missing');
    assert.ok(!asked.includes(PATTERN), 'not written at start-up');
    await Acls.insertMany([{ topic: PATTERN, acc: 1 }, { topic: PATTERN, acc: 4 }]);
    assert.equal((await brokerAcls.setupAsync({ createACL })).notification, 'present');
    assert.equal(brokerAcls.notificationState(), 'present');
  });

  await t.test('a notification/ document that lets accounts publish is reported and stops notification publishing', async () => {
    for (const acc of [2, 3]) {
      const extra = await Acls.create({ topic: 'notification/%u/system/+', acc });
      try {
        const result = await brokerAcls.setupAsync({ createACL });
        assert.equal(result.notification, 'unsafe', 'acc ' + acc);
        assert.equal(result.required, true, 'the required patterns are unaffected');
        assert.equal(brokerAcls.notificationState(), 'unsafe');
      } finally {
        await Acls.deleteOne({ _id: extra._id });
      }
    }
    // A wildcard first level with acc 2 or 3, in "acls" or in an account's
    // own list, would let accounts publish on notification/ too
    for (const doc of [{ topic: '#', acc: 3 }, { topic: '+/%u/#', acc: 2 }, { topic: '+/#', acc: 3 }]) {
      const extra = await Acls.create(doc);
      try {
        assert.equal((await brokerAcls.setupAsync({ createACL })).notification, 'unsafe', doc.topic);
      } finally {
        await Acls.deleteOne({ _id: extra._id });
      }
    }
    const user = await fixtures.createUser();
    const accounts = fixtures.Account.collection;
    try {
      await accounts.updateOne({ _id: user._id }, { $set: { acls: [{ topic: 'command/x/#', acc: 3 }] } });
      assert.equal((await brokerAcls.setupAsync({ createACL })).notification, 'present', 'another topic is fine');
      await accounts.updateOne({ _id: user._id }, { $set: { acls: [{ topic: 'notification/' + user.username + '/#', acc: 3 }] } });
      assert.equal((await brokerAcls.setupAsync({ createACL })).notification, 'unsafe', "an account's own rule");
    } finally {
      await accounts.updateOne({ _id: user._id }, { $unset: { acls: 1 } });
    }
    // Read-only wildcards are not a problem
    const reader = await Acls.create({ topic: '#', acc: 1 });
    try {
      assert.equal((await brokerAcls.setupAsync({ createACL })).notification, 'present');
    } finally {
      await Acls.deleteOne({ _id: reader._id });
    }
    // A check that cannot read the collection publishes nothing either
    const count = Acls.countDocuments;
    Acls.countDocuments = () => Promise.reject(new Error('read refused'));
    try {
      assert.equal((await brokerAcls.setupAsync({ createACL })).notification, 'failed');
    } finally {
      Acls.countDocuments = count;
    }
    assert.equal((await brokerAcls.setupAsync({ createACL })).notification, 'present');
  });
};
