'use strict';
// User-supplied text embedded in pages cannot break out of its context
const assert = require('assert/strict');

const PAYLOAD = '</script><script>window.ran=1</script>';

module.exports = async (t, { app, fixtures }) => {
  const { Account } = fixtures;
  const user = await fixtures.createUser();
  // Stored values as any user could set them (the email pattern allows < and >)
  await Account.updateOne({ _id: user._id }, { $set: { email: 'x' + PAYLOAD + '@example.test' } });
  await fixtures.createDevice(user, { friendlyName: 'Lamp' + PAYLOAD, description: PAYLOAD });
  const agent = await fixtures.login(app, user);
  const service = await Account.findOne({ username: process.env.MQTT_USER });
  const admin = await fixtures.login(app, service, process.env.MQTT_PASSWORD);

  for (const [who, page] of [
    ['user', '/devices'],
    ['user', '/my-account'],
    ['admin', '/admin/users'],
    ['admin', '/admin/user-devices'],
  ]) {
    await t.test(page + ' escapes stored text', async () => {
      const res = await (who === 'admin' ? admin : agent).get(page);
      assert.equal(res.status, 200);
      assert.ok(!res.text.includes(PAYLOAD), 'raw payload found in ' + page);
    });
  }

  await t.test('email value attribute on My Account is quoted', async () => {
    const res = await agent.get('/my-account');
    assert.match(res.text, /id="email" value="/);
  });
};
