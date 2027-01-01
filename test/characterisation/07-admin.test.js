'use strict';
// Superuser (service account) administration pages and actions
const assert = require('assert/strict');

module.exports = async (t, { app, fixtures }) => {
  const { Account, SITE_ORIGIN } = fixtures;
  const service = await Account.findOne({ username: process.env.MQTT_USER });
  const member = await fixtures.createUser();
  await fixtures.createDevice(member, { friendlyName: 'Member Lamp' });
  const admin = await fixtures.login(app, service, process.env.MQTT_PASSWORD);

  await t.test('the service account is a superuser', async () => {
    assert.equal(service.superuser, true);
  });

  await t.test('users page lists accounts with device counts', async () => {
    const res = await admin.get('/admin/users');
    assert.equal(res.status, 200);
    assert.match(res.text, new RegExp(member.username));
    const row = res.text.slice(res.text.indexOf('>' + member.username + '<'));
    assert.match(row.slice(0, row.indexOf('</tr>')), /<td class="n opt">1<\/td>/, 'one device');
  });

  await t.test('user devices and services pages render', async () => {
    const devices = await admin.get('/admin/user-devices');
    assert.equal(devices.status, 200);
    assert.match(devices.text, /Member Lamp/);
    assert.equal((await admin.get('/admin/services')).status, 200);
  });

  await t.test('an admin can update another user\'s country, never their address', async () => {
    const res = await admin
      .post('/account/' + member._id)
      .set('Origin', SITE_ORIGIN)
      .send({ username: member.username, email: member.email, country: 'GB' });
    assert.equal(res.status, 201);
    assert.equal((await Account.findById(member._id)).country, 'GB');
    // The address is where a password reset goes: only its owner changes it
    const refused = await admin
      .post('/account/' + member._id)
      .set('Origin', SITE_ORIGIN)
      .send({ username: member.username, email: 'admin-set-' + member.email, country: 'GB' });
    assert.equal(refused.status, 403);
    assert.equal((await Account.findById(member._id)).email, member.email);
  });

  await t.test('disable and re-enable an account', async () => {
    assert.equal((await admin.post('/admin/user/' + member._id + '/false').set('Origin', SITE_ORIGIN)).status, 200);
    assert.equal((await Account.findById(member._id)).active, false);
    assert.equal((await admin.post('/admin/user/' + member._id + '/true').set('Origin', SITE_ORIGIN)).status, 200);
    assert.equal((await Account.findById(member._id)).active, true);
  });

  await t.test('ordinary users cannot open admin pages', async () => {
    const agent = await fixtures.login(app, await fixtures.createUser());
    const res = await agent.get('/admin/users');
    assert.equal(res.status, 403);
  });
};
