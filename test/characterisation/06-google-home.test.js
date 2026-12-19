'use strict';
// Google Home: SYNC with a bearer token (fulfillment URL /api/ghome/action)
const assert = require('assert/strict');
const request = require('supertest');

module.exports = async (t, { app, fixtures }) => {
  const user = await fixtures.createUser();
  const lamp = await fixtures.createDevice(user, { friendlyName: 'Bedroom Lamp' });
  const token = await fixtures.bearerToken(user);

  await t.test('action.devices.SYNC returns the user\'s devices', async () => {
    const res = await request(app)
      .post('/api/ghome/action')
      .set('Authorization', 'Bearer ' + token)
      .send({ requestId: 'r1', inputs: [{ intent: 'action.devices.SYNC' }] });
    assert.equal(res.status, 200);
    assert.equal(res.body.requestId, 'r1');
    const ids = res.body.payload.devices.map((d) => d.id);
    assert.deepEqual(ids, [String(lamp.endpointId)]);
  });

  await t.test('SYNC without a token is 401', async () => {
    const res = await request(app).post('/api/ghome/action').send({ requestId: 'r2', inputs: [{ intent: 'action.devices.SYNC' }] });
    assert.equal(res.status, 401);
  });
};
