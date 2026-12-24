'use strict';
// Google Home QUERY reports each device's state for the traits it has only
const assert = require('assert/strict');
const request = require('supertest');

module.exports = async (t, { app, fixtures }) => {
  const user = await fixtures.createUser();
  const token = await fixtures.bearerToken(user);
  const lamp = await fixtures.createDevice(user, {
    friendlyName: 'Hall Lamp',
    capabilities: ['PowerController'],
    state: { power: 'ON', volume: 30, mute: false, time: new Date().toISOString() },
  });
  const speaker = await fixtures.createDevice(user, {
    friendlyName: 'Kitchen Speaker',
    capabilities: ['Speaker'],
    displayCategories: ['SPEAKER'],
    state: { volume: 30, mute: false, time: new Date().toISOString() },
  });

  const query = async (device) => {
    const res = await request(app)
      .post('/api/ghome/action')
      .set('Authorization', 'Bearer ' + token)
      .send({
        requestId: 'q-' + device.endpointId,
        inputs: [{ intent: 'action.devices.QUERY', payload: { devices: [{ id: String(device.endpointId) }] } }],
      });
    assert.equal(res.status, 200);
    return res.body.payload.devices[String(device.endpointId)];
  };

  await t.test('a device without the Volume trait reports no volume or mute', async () => {
    const state = await query(lamp);
    assert.equal(state.on, true);
    assert.equal('currentVolume' in state, false);
    assert.equal('isMuted' in state, false);
  });

  await t.test('a device with the Volume trait reports its volume and mute', async () => {
    const state = await query(speaker);
    assert.equal(state.currentVolume, 30);
    assert.equal(state.isMuted, false);
  });
};
