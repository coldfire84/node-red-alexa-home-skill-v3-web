'use strict';
// POST /admin/toggle-topics/:username (Reset MQTT topics on the users page)
// answers once the account's topics are set, and 404 for an account that
// does not exist, without saving topics for it.
const assert = require('assert/strict');

module.exports = async (t, { app, fixtures }) => {
  const { Account, SITE_ORIGIN, model } = fixtures;
  const Topics = model('topics');
  const service = await Account.findOne({ username: process.env.MQTT_USER });
  const admin = await fixtures.login(app, service, process.env.MQTT_PASSWORD);

  await t.test('answers 200 and points the account at its topics', async () => {
    const member = await fixtures.createUser();
    const res = await admin
      .post('/admin/toggle-topics/' + member.username)
      .set('Origin', SITE_ORIGIN)
      .timeout(5000);
    assert.equal(res.status, 200);
    const account = await Account.findById(member._id);
    const topics = await Topics.findById(account.topics);
    assert.ok(topics, 'topics document set');
    assert.ok(topics.topics.includes('command/' + member.username + '/#'));
  });

  await t.test('answers 404 for a missing account and saves no topics', async () => {
    const before = await Topics.countDocuments();
    const res = await admin
      .post('/admin/toggle-topics/no-such-user-' + Date.now())
      .set('Origin', SITE_ORIGIN)
      .timeout(5000);
    assert.equal(res.status, 404);
    assert.equal(await Topics.countDocuments(), before);
  });

  await t.test('an ordinary user is refused', async () => {
    const member = await fixtures.createUser();
    const agent = await fixtures.login(app, member);
    const res = await agent
      .post('/admin/toggle-topics/' + member.username)
      .set('Origin', SITE_ORIGIN)
      .redirects(0)
      .timeout(5000);
    assert.equal(res.status, 403);
  });
};
