'use strict';
// GetState has a budget of failed authentications for each address, ahead
// of authentication, and a budget for each account across its devices,
// ahead of the limit for each device (loaders/limiter.js).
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
  const HOUR = 60 * 60 * 1000;
  const stubs = { address: limiters.getStateAddressLimiter, account: limiters.getStateAccountLimiter };
  const restore = () => {
    limiters.getStateAddressLimiter = stubs.address;
    limiters.getStateAccountLimiter = stubs.account;
  };
  const getState = (auth, id) => request(app).get('/api/v1/getstate/' + id).set('Authorization', auth).timeout(3000);

  await t.test('the real module has both budgets', async () => {
    assert.equal(typeof real.getStateAddressLimiter, 'function');
    assert.equal(typeof real.getStateAccountLimiter, 'function');
    assert.ok(real.ASSISTANT_LIMITS.getStatePerAccount >= real.GETSTATE_LIMIT);
  });

  await t.test('failed authentications use up the address budget before any lookup', async () => {
    const user = await fixtures.createUser();
    const device = await fixtures.createDevice(user);
    limiters.getStateAddressLimiter = real.failedAuthLimiter(3, HOUR);
    try {
      for (let i = 0; i < 3; i++) assert.equal((await getState(fixtures.basicAuth(user, 'Wrong-Password-1'), device.endpointId)).status, 401);
      assert.equal((await getState(fixtures.basicAuth(user), device.endpointId)).status, 429);
    } finally {
      restore();
    }
  });

  await t.test('authenticated requests do not count toward the address budget', async () => {
    const user = await fixtures.createUser();
    const device = await fixtures.createDevice(user);
    limiters.getStateAddressLimiter = real.failedAuthLimiter(2, HOUR);
    limiters.getStateAccountLimiter = real.accountLimiter('test', 100);
    try {
      for (let i = 0; i < 4; i++) assert.equal((await getState(fixtures.basicAuth(user), device.endpointId)).status, 200);
    } finally {
      restore();
    }
  });

  await t.test('an account has one budget across its devices', async () => {
    const user = await fixtures.createUser();
    const other = await fixtures.createUser();
    const devices = [];
    for (let i = 0; i < 4; i++) devices.push(await fixtures.createDevice(user));
    const theirs = await fixtures.createDevice(other);
    limiters.getStateAccountLimiter = real.accountLimiter('test', 3);
    try {
      for (let i = 0; i < 3; i++) assert.equal((await getState(fixtures.basicAuth(user), devices[i].endpointId)).status, 200);
      assert.equal((await getState(fixtures.basicAuth(user), devices[3].endpointId)).status, 429);
      assert.equal((await getState(fixtures.basicAuth(other), theirs.endpointId)).status, 200);
    } finally {
      restore();
    }
  });
};
