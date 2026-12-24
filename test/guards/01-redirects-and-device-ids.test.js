'use strict';
// Protections that held before the hardening changes as well (the old login
// ?next= handler failed with a 500 instead of redirecting; the endpointId
// counter overwrote client values). Kept so they cannot regress.
const assert = require('assert/strict');
const request = require('supertest');

module.exports = async (t, { app, fixtures }) => {
  const { Devices, SITE_ORIGIN, PASSWORD } = fixtures;
  const user = await fixtures.createUser();
  const victim = await fixtures.createUser();
  const victimDevice = await fixtures.createDevice(victim);
  const agent = await fixtures.login(app, user);

  await t.test('login ?next= does not redirect to another site', async () => {
    const res = await request(app)
      .post('/login?next=//other-site.example/x')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .send({ username: user.username, password: PASSWORD });
    // Before the fix this request failed with a 500; it must never redirect off-site
    assert.ok(!/other-site/.test(res.headers.location || ''), res.headers.location);
  });

  await t.test('PUT /devices ignores a client-supplied endpointId', async () => {
    const res = await agent
      .put('/devices')
      .set('Origin', SITE_ORIGIN)
      .send({ friendlyName: 'Copycat', description: 'Switch', endpointId: victimDevice.endpointId, capabilities: ['PowerController'], displayCategories: ['SWITCH'] });
    assert.equal(res.status, 201);
    assert.notEqual(res.body.endpointId, victimDevice.endpointId);
    assert.equal(await Devices.countDocuments({ endpointId: victimDevice.endpointId }), 1);
  });
};
