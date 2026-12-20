'use strict';
// Password hashes, salts and MQTT passwords never reach the browser
const assert = require('assert/strict');

const FIELDS = /"(hash|salt|mqttPass|password)"\s*:/;

module.exports = async (t, { app, fixtures }) => {
  const { Account, SITE_ORIGIN } = fixtures;
  const user = await fixtures.createUser();
  const stored = await Account.findByUsername(user.username, true);
  const agent = await fixtures.login(app, user);
  const service = await Account.findOne({ username: process.env.MQTT_USER });
  const admin = await fixtures.login(app, service, process.env.MQTT_PASSWORD);

  await t.test('My Account page', async () => {
    const res = await agent.get('/my-account');
    assert.doesNotMatch(res.text, FIELDS);
    assert.ok(!res.text.includes(stored.mqttPass));
  });

  await t.test('account update response', async () => {
    const res = await agent
      .post('/account/' + user._id)
      .set('Origin', SITE_ORIGIN)
      .send({ email: user.email, country: 'GB' });
    assert.equal(res.status, 201);
    for (const field of ['hash', 'salt', 'mqttPass', 'password']) assert.equal(res.body[field], undefined, field);
  });

  await t.test('admin users page', async () => {
    const res = await admin.get('/admin/users');
    assert.equal(res.status, 200);
    assert.doesNotMatch(res.text, FIELDS);
    assert.ok(!res.text.includes(stored.hash));
  });
};
