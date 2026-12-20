'use strict';
// API clients (Node-RED, Alexa Lambda, Google) are not affected by the
// same-origin check, whatever Origin header they send. Held before the change
// too; kept so the exemption cannot regress.
const assert = require('assert/strict');
const request = require('supertest');

module.exports = async (t, { app, fixtures }) => {
  const { OTHER_ORIGIN } = fixtures;
  const user = await fixtures.createUser();

  await t.test('server-to-server API calls are unaffected', async () => {
    const res = await request(app)
      .get('/api/v1/devices')
      .set('Origin', OTHER_ORIGIN)
      .set('Authorization', fixtures.basicAuth(user));
    assert.equal(res.status, 200);
  });
};
