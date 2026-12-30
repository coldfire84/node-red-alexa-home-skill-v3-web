'use strict';
// The service's own availability message, availability/platform
// (services/mqtt-topics.js): every account may read and subscribe (one
// common document each for acc 1 and acc 4, no %u, written at start-up
// with the optional ones), and none may publish it. No topics document
// lists it, and no account's availability/%u/+ pattern reaches it: it has
// two levels, so an account named "platform" gets
// availability/platform/<installId> only. The access check reports as wide
// any document in "acls", or entry in an account's own list, that lets
// accounts publish it or another account's availability topic.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { app, SRC, fixtures }) => {
  const topics = require(path.join(SRC, 'services', 'mqtt-topics'));
  const brokerAcls = require(path.join(SRC, 'services', 'broker-acls'));
  const { createACL } = require(path.join(SRC, 'services', 'func-services'));
  const Acls = fixtures.model('acls');

  await t.test('availability/platform is read and subscribe for every account, never write', () => {
    assert.equal(topics.PLATFORM_AVAILABILITY, 'availability/platform');
    assert.deepEqual(topics.COMMON_ACLS, [
      { topic: 'availability/platform', acc: 1 },
      { topic: 'availability/platform', acc: 4 },
    ]);
    // Not a per-account pattern, nor in any topics document
    assert.ok(!topics.PATTERN_ACLS.some((a) => a.topic === 'availability/platform'));
    assert.ok(!topics.userTopics('ann').some((t) => t.startsWith('availability/platform')));
    // A user named "platform" gets three levels, never the platform topic
    assert.deepEqual(topics.userTopics('platform').filter((t) => t.startsWith('availability/')), ['availability/platform/+']);
    assert.equal(topics.AVAILABILITY_PATTERN, 'availability/%u/+');
  });

  await t.test('start-up wrote the two documents, and the access stays narrow with them', async () => {
    for (const { topic, acc } of topics.COMMON_ACLS) assert.equal(await Acls.countDocuments({ topic, acc }), 1, topic + ' ' + acc);
    assert.equal(await Acls.countDocuments({ topic: /^availability\//, acc: { $in: [2, 3] }, $nor: [{ topic: 'availability/%u/+', acc: 2 }] }), 0);
    const result = await brokerAcls.setupAsync({ createACL });
    assert.equal(result.availability, 'created');
    assert.equal(result.access, 'narrow');
  });

  await t.test('a document letting accounts publish availability/platform or another account\'s availability is wide', async () => {
    for (const doc of [
      { topic: 'availability/platform', acc: 2 },
      { topic: 'availability/platform', acc: 3 },
      { topic: 'availability/+', acc: 2 },
      { topic: 'availability/#', acc: 2 },
      { topic: 'availability/+/+', acc: 2 },
      { topic: 'availability/alice/+', acc: 2 },
      { topic: 'availability/%u/+', acc: 3 },
      { topic: '+/platform', acc: 2 },
      // Under availability/%u, but a user named platform reaches the
      // platform's topic (a/# matches a)
      { topic: 'availability/%u/#', acc: 2 },
      { topic: 'availability/%u', acc: 2 },
      // Placeholders at the first level: a username can be "availability"
      { topic: '%u/#', acc: 2 },
      { topic: '%u/+/+', acc: 2 },
      { topic: '%c/#', acc: 2 },
      // Placeholders in forms the check does not model: reported
      { topic: 'availability/%u/+/+', acc: 2 },
      { topic: 'availability/%u/%c', acc: 2 },
      { topic: 'availability/x%u/+', acc: 2 },
      { topic: 'state/%u-x/#', acc: 2 },
      { topic: 'state/%c/#', acc: 2 },
    ]) {
      const extra = await Acls.create(doc);
      try {
        assert.equal((await brokerAcls.setupAsync({ createACL })).access, 'wide', doc.topic + ' ' + doc.acc);
      } finally {
        await Acls.deleteOne({ _id: extra._id });
      }
    }
    // Reading it is not wide; only the exact shipped write pattern is
    // exempt, and other kinds' write patterns stay narrow
    for (const doc of [
      { topic: 'availability/platform', acc: 4 },
      { topic: 'availability/%u/+', acc: 2 },
      { topic: 'state/%u/#', acc: 2 },
    ]) {
      const extra = await Acls.create(doc);
      try {
        assert.equal((await brokerAcls.setupAsync({ createACL })).access, 'narrow', doc.topic + ' ' + doc.acc);
      } finally {
        await Acls.deleteOne({ _id: extra._id });
      }
    }
  });

  await t.test("an account's own list: its own availability topic is narrow, the platform's or another account's is wide", async () => {
    const user = await fixtures.createUser();
    const accounts = fixtures.Account.collection;
    const own = (acls) => accounts.updateOne({ _id: user._id }, { $set: { acls } });
    try {
      await own([{ topic: 'availability/' + user.username + '/+', acc: 2 }]);
      assert.equal((await brokerAcls.setupAsync({ createACL })).access, 'narrow', 'its own topic');
      await own([{ topic: 'availability/platform', acc: 1 }]);
      assert.equal((await brokerAcls.setupAsync({ createACL })).access, 'narrow', 'reading the platform');
      for (const acls of [
        [{ topic: 'availability/platform', acc: 2 }],
        [{ topic: 'availability/someone-else/+', acc: 2 }],
        [{ topic: 'availability/+/+', acc: 2 }],
        [{ topic: 'state/' + user.username + '/#', acc: 2 }, { topic: 'availability/platform', acc: 3 }],
        [{ topic: 'availability/#', acc: 2 }],
        [{ topic: '+/+', acc: 2 }],
        [{ topic: '#', acc: 2 }],
      ]) {
        await own(acls);
        assert.equal((await brokerAcls.setupAsync({ createACL })).access, 'wide', JSON.stringify(acls));
      }
      // An own list that is not an array, or entries without a topic, are
      // not read as wide (nor do they break the check)
      await own('not a list');
      assert.equal((await brokerAcls.setupAsync({ createACL })).access, 'narrow');
      await own([{ acc: 2 }]);
      assert.equal((await brokerAcls.setupAsync({ createACL })).access, 'narrow');
    } finally {
      await accounts.updateOne({ _id: user._id }, { $unset: { acls: 1 } });
    }
    assert.equal((await brokerAcls.setupAsync({ createACL })).access, 'narrow');
  });

  await t.test('topic filter matching decides; an account named platform cannot reach the platform topic through its own list', async () => {
    assert.equal(topics.filterMatches('availability/platform/#', 'availability/platform'), true);
    assert.equal(topics.filterMatches('availability/platform/+', 'availability/platform'), false);
    assert.equal(topics.filterMatches('availability/+', 'availability/platform'), true);
    assert.equal(topics.filterMatches('+/+/+', 'availability/platform'), false);
    // Own lists of an account named platform
    assert.equal(topics.isWideAcl({ topic: 'availability/platform/+', acc: 2 }, 'platform'), false, 'its own installs');
    assert.equal(topics.isWideAcl({ topic: 'availability/platform/#', acc: 2 }, 'platform'), true, 'reaches availability/platform');
    // Own lists are matched literally (go-auth substitutes nothing there)
    assert.equal(topics.isWideAcl({ topic: 'availability/%u/#', acc: 2 }, 'platform'), true, 'a literal %u level is another name');
    assert.equal(topics.isWideAcl({ topic: 'availability/%u/+', acc: 2 }, 'alice'), true, 'not the own topic of alice');
    assert.equal(topics.isWideAcl({ topic: 'state/%u/#', acc: 2 }, 'alice'), false);
    assert.equal(topics.isWideAcl({ topic: 'availability/platform', acc: 2 }, 'platform'), true);
    assert.equal(topics.isWideAcl({ topic: '%u/#', acc: 2 }, 'availability'), false, 'the literal %u/ tree, not availability/');
    assert.equal(topics.isWideAcl({ topic: 'availability/#', acc: 2 }, 'availability'), true);
    // The shipped write pattern is exempt in "acls" only at acc 2
    assert.equal(topics.isWideAcl({ topic: 'availability/%u/+', acc: 2 }), false);
    assert.equal(topics.isWideAcl({ topic: 'availability/%u/+', acc: 3 }), true);
    // Both stores through the start-up check: an account named platform
    const accounts = fixtures.Account.collection;
    const platform = await fixtures.createUser({ username: 'platform' }).catch(() => null);
    const owner = platform || (await fixtures.createUser());
    const name = platform ? 'platform' : owner.username;
    try {
      await accounts.updateOne({ _id: owner._id }, { $set: { username: 'platform', acls: [{ topic: 'availability/platform/#', acc: 2 }] } });
      assert.equal((await brokerAcls.setupAsync({ createACL })).access, 'wide', 'own list of platform');
      await accounts.updateOne({ _id: owner._id }, { $set: { acls: [{ topic: 'availability/platform/+', acc: 2 }] } });
      assert.equal((await brokerAcls.setupAsync({ createACL })).access, 'narrow');
    } finally {
      await accounts.updateOne({ _id: owner._id }, { $set: { username: name }, $unset: { acls: 1 } });
    }
  });

  await t.test('the narrowing script counts the same documents and own lists as wide', async () => {
    const path = require('path');
    const narrow = require(path.join(SRC, '..', 'scripts', 'narrow-broker-acls.js'));
    const db = fixtures.Account.db.db;
    const user = await fixtures.createUser();
    const accounts = fixtures.Account.collection;
    const extra = await Acls.create({ topic: '%u/#', acc: 2 });
    try {
      await accounts.updateOne({ _id: user._id }, { $set: { acls: [{ topic: 'availability/platform', acc: 2 }] } });
      let counts = await narrow.narrowAsync(db, { apply: false, serviceUser: process.env.MQTT_USER, broker: null });
      assert.equal(counts.otherWide, 1);
      assert.equal(counts.ownWide, 1);
      await accounts.updateOne({ _id: user._id }, { $set: { acls: [{ topic: 'availability/' + user.username + '/+', acc: 2 }] } });
      await Acls.deleteOne({ _id: extra._id });
      counts = await narrow.narrowAsync(db, { apply: false, serviceUser: process.env.MQTT_USER, broker: null });
      assert.equal(counts.otherWide, 0);
      assert.equal(counts.ownWide, 0);
    } finally {
      await Acls.deleteOne({ _id: extra._id });
      await accounts.updateOne({ _id: user._id }, { $unset: { acls: 1 } });
    }
  });
};
