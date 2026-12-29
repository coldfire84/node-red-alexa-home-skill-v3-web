'use strict';
// GetState has the limit for each device only. Alexa sends these requests
// from Amazon's shared addresses, so no limit by address applies before
// authentication, and no budget for the whole account applies after it:
// a large setup reads every device many times an hour.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

module.exports = async (t, { app, fixtures, SRC }) => {
  const limiterFile = require.resolve(path.join(SRC, 'loaders', 'limiter'));
  const limiters = require(limiterFile);
  // The real module (the runner replaces it with pass-through limiters)
  const saved = require.cache[limiterFile];
  delete require.cache[limiterFile];
  let real;
  try {
    real = require(limiterFile);
  } finally {
    require.cache[limiterFile] = saved;
  }
  const getState = (auth, id) => request(app).get('/api/v1/getstate/' + id).set('Authorization', auth).timeout(3000);

  await t.test('the real module has the limit for each device and no other GetState budget', async () => {
    assert.equal(typeof real.getStateLimiter, 'function');
    assert.equal(real.getStateAddressLimiter, undefined);
    assert.equal(real.getStateAccountLimiter, undefined);
    assert.equal(real.ASSISTANT_LIMITS.getStatePerAccount, undefined);
  });

  await t.test('GetState does not pass through an address or account budget', async () => {
    const user = await fixtures.createUser();
    const device = await fixtures.createDevice(user);
    const refuse = (req, res) => res.status(429).send();
    const before = { address: limiters.getStateAddressLimiter, account: limiters.getStateAccountLimiter };
    limiters.getStateAddressLimiter = refuse;
    limiters.getStateAccountLimiter = refuse;
    try {
      for (let i = 0; i < 3; i++) assert.equal((await getState(fixtures.basicAuth(user), device.endpointId)).status, 200);
    } finally {
      limiters.getStateAddressLimiter = before.address;
      limiters.getStateAccountLimiter = before.account;
    }
  });
};
