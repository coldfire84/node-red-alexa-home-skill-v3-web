'use strict';
// Clients cannot choose server-assigned device fields or another owner
const assert = require('assert/strict');
const request = require('supertest');

module.exports = async (t, { app, fixtures }) => {
  const { Devices, SITE_ORIGIN } = fixtures;
  const user = await fixtures.createUser();
  const victim = await fixtures.createUser();
  const victimDevice = await fixtures.createDevice(victim);
  const agent = await fixtures.login(app, user);

  await t.test('POST /api/v1/devices only writes the token owner\'s devices', async () => {
    const own = await fixtures.createDevice(user);
    const token = await fixtures.bearerToken(user);
    const res = await request(app)
      .post('/api/v1/devices')
      .set('Authorization', 'Bearer ' + token)
      .timeout(3000)
      .send([{ endpointId: own.endpointId, friendlyName: 'Renamed', username: victim.username, capabilities: [] }]);
    assert.equal(res.status, 202);
    assert.equal(await Devices.countDocuments({ username: victim.username, friendlyName: 'Renamed' }), 0);
    const after = await Devices.findById(own._id);
    assert.equal(after.username, user.username);
    assert.equal(after.friendlyName, 'Renamed');
  });
  await t.test('POST /api/v1/devices refuses an endpointId owned by another user', async () => {
    const token = await fixtures.bearerToken(user);
    const res = await request(app)
      .post('/api/v1/devices')
      .set('Authorization', 'Bearer ' + token)
      .timeout(3000)
      .send([{ endpointId: victimDevice.endpointId, friendlyName: 'Copy' }]);
    assert.equal(res.status, 400);
    assert.equal(await Devices.countDocuments({ endpointId: victimDevice.endpointId }), 1);
  });
  for (const [label, body] of [
    ['a non-numeric endpointId', [{ endpointId: 'not-a-number', friendlyName: 'Bad' }]],
    ['a null element', [null]],
    ['no endpointId', [{ friendlyName: 'No id' }]],
    ['an unused endpointId', [{ endpointId: 999999001, friendlyName: 'Future' }]],
  ]) {
    await t.test('POST /api/v1/devices with ' + label + ' gets 400 (no crash)', async () => {
      const token = await fixtures.bearerToken(user);
      const res = await request(app)
        .post('/api/v1/devices')
        .set('Authorization', 'Bearer ' + token)
        .timeout(3000)
        .send(body);
      assert.equal(res.status, 400);
    });
  }
};
