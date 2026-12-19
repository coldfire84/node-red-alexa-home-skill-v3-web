'use strict';
// What the Node-RED nodes use: device list and state with basic auth (web
// username/ password), commands and state over MQTT
const assert = require('assert/strict');
const request = require('supertest');

const tick = () => new Promise((resolve) => setTimeout(resolve, 50));

module.exports = async (t, { app, broker, fixtures }) => {
  const { Devices } = fixtures;
  const user = await fixtures.createUser();
  const light = await fixtures.createDevice(user, {
    friendlyName: 'Desk Light',
    capabilities: ['PowerController', 'BrightnessController'],
    state: { power: 'ON', brightness: 40, time: new Date().toISOString() },
  });

  await t.test('GET /api/v1/devices with basic auth lists devices (Node-RED config)', async () => {
    const res = await request(app).get('/api/v1/devices').set('Authorization', fixtures.basicAuth(user));
    assert.equal(res.status, 200);
    assert.equal(res.body.length, 1);
    assert.equal(res.body[0].endpointId, String(light.endpointId));
    assert.equal(res.body[0].friendlyName, 'Desk Light');
  });

  await t.test('GET /api/v1/getstate/:id returns Alexa properties', async () => {
    const res = await request(app)
      .get('/api/v1/getstate/' + light.endpointId)
      .set('Authorization', fixtures.basicAuth(user));
    assert.equal(res.status, 200);
    const names = res.body.map((p) => p.name).sort();
    assert.deepEqual(names, ['brightness', 'connectivity', 'powerState']);
  });

  await t.test('state published by Node-RED on state/<user>/<id> is stored', async () => {
    broker.emit(
      'message',
      'state/' + user.username + '/' + light.endpointId,
      Buffer.from(JSON.stringify({ messageId: 'state-1', payload: { state: { power: 'OFF' } } }))
    );
    for (let i = 0; i < 20; i++) {
      await tick();
      if ((await Devices.findById(light._id)).state.power === 'OFF') break;
    }
    assert.equal((await Devices.findById(light._id)).state.power, 'OFF');
  });
  await t.test('GET /api/v1/devices with a wrong password is 401 (run last: failed attempts delay the next login)', async () => {
    const res = await request(app).get('/api/v1/devices').set('Authorization', fixtures.basicAuth(user, 'Wrong-Password-1'));
    assert.equal(res.status, 401);
  });
};
