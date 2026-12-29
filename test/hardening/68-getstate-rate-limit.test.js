'use strict';
// GET /api/v1/getstate/:dev_id (state in the Alexa app, and Node-RED's
// state lookups): the limit of 250 an hour applies after authentication,
// to one device of one account. Requests that fail authentication never
// count, and one account never uses up another's. An id that is not a
// device number is answered 404, as an unknown device is; a failure in the
// handler is answered 500.
//
// The test runner stubs the rate limiters, so these checks load the real
// limiter (src/loaders/limiter.js) and a fresh copy of the Alexa routes on a
// small app; the runner's stubs are put back.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

const tick = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

module.exports = async (t, { app, broker, SRC, fixtures }) => {
  const fromSrc = (id) => require(require.resolve(id, { paths: [SRC] }));
  const express = fromSrc('express');
  const passport = fromSrc('passport');
  const files = ['loaders/limiter', 'routes/alexa'].map((f) => require.resolve(path.join(SRC, f)));

  function realRoutes() {
    const saved = files.map((f) => require.cache[f]);
    try {
      files.forEach((f) => delete require.cache[f]);
      const limiter = require(files[0]);
      const small = express();
      small.use(passport.initialize());
      small.use('/api/v1', require(files[1]));
      return { app: small, limit: limiter.GETSTATE_LIMIT };
    } finally {
      files.forEach((f, i) => {
        if (saved[i]) require.cache[f] = saved[i];
        else delete require.cache[f];
      });
    }
  }
  const getState = (server, id, token) => {
    const req = request(server).get('/api/v1/getstate/' + id);
    return token ? req.set('Authorization', 'Bearer ' + token) : req;
  };
  async function statuses(n, send) {
    const seen = {};
    for (let i = 0; i < n; i++) {
      const s = (await send(i)).status;
      seen[s] = (seen[s] || 0) + 1;
    }
    return seen;
  }

  await t.test('requests that fail authentication never use up the limit', async () => {
    const { app: server, limit } = realRoutes();
    const user = await fixtures.createUser();
    const device = await fixtures.createDevice(user);
    const token = await fixtures.bearerToken(user);
    const seen = await statuses(limit + 5, () => getState(server, device.endpointId, 'not-a-token'));
    assert.deepEqual(seen, { 401: limit + 5 });
    assert.equal((await getState(server, device.endpointId, token)).status, 200);
  });

  await t.test('each account and device has its own limit', async () => {
    const { app: server, limit } = realRoutes();
    const user = await fixtures.createUser();
    const busy = await fixtures.createDevice(user);
    const quiet = await fixtures.createDevice(user);
    const token = await fixtures.bearerToken(user);
    const other = await fixtures.createUser();
    const otherToken = await fixtures.bearerToken(other);
    const seen = await statuses(limit, () => getState(server, busy.endpointId, token));
    assert.deepEqual(seen, { 200: limit });
    const over = await getState(server, busy.endpointId, token);
    assert.equal(over.status, 429);
    // One alert to Node-RED for that device, named, for the whole window
    assert.equal((await getState(server, busy.endpointId, token)).status, 429);
    const topic = 'message/' + user.username + '/' + busy.endpointId;
    let sent = [];
    for (let i = 0; i < 50 && !sent.length; i++) {
      await tick();
      sent = broker.published.filter((p) => p.topic === topic);
    }
    await tick(50);
    sent = broker.published.filter((p) => p.topic === topic);
    assert.equal(sent.length, 1, 'one alert');
    const alert = JSON.parse(sent[0].message);
    assert.equal(alert.severity, 'warn');
    assert.ok(alert.message.startsWith('[' + busy.friendlyName + '] '), alert.message);
    assert.match(alert.message, /\/help\/troubleshoot\/limits/);
    // Another device of the same account is not affected
    assert.equal((await getState(server, quiet.endpointId, token)).status, 200);
    // Nor is another account asking for the same id (not its device: 500,
    // as before, but not refused by the limit)
    assert.notEqual((await getState(server, busy.endpointId, otherToken)).status, 429);
  });

  await t.test('one count per device however its id is written ("7" and "007"); the alert uses the plain id', async () => {
    const { app: server, limit } = realRoutes();
    const user = await fixtures.createUser();
    const device = await fixtures.createDevice(user);
    const token = await fixtures.bearerToken(user);
    const padded = String(device.endpointId).padStart(16, '0');
    const seen = await statuses(limit, (i) => getState(server, i % 2 ? padded : device.endpointId, token));
    assert.deepEqual(seen, { 200: limit });
    assert.equal((await getState(server, padded, token)).status, 429);
    assert.equal((await getState(server, device.endpointId, token)).status, 429);
    await tick(100);
    const sent = broker.published.filter((p) => p.topic.startsWith('message/' + user.username + '/'));
    assert.deepEqual(sent.map((p) => p.topic), ['message/' + user.username + '/' + device.endpointId]);
  });

  await t.test('every all-digit spelling of an id is that id; others are refused', async () => {
    const files0 = require.resolve(path.join(SRC, 'loaders/limiter'));
    const saved = require.cache[files0];
    let endpointIdOf;
    try {
      delete require.cache[files0];
      endpointIdOf = require(files0).endpointIdOf;
    } finally {
      require.cache[files0] = saved;
    }
    for (const [raw, id] of [
      ['7', 7],
      ['007', 7],
      ['0000000000000007', 7],
      ['00000000000000000007', 7],
      ['0', 0],
      ['000', 0],
      ['123456789012345', 123456789012345],
      ['000123456789012345', 123456789012345],
      ['000000000000000000007', null],
      ['1234567890123456', null],
      ['7a', null],
      ['-7', null],
      [' 7', null],
      ['', null],
      [undefined, null],
    ])
      assert.equal(endpointIdOf(raw), id, JSON.stringify(raw));
  });

  await t.test('an id that is not a number is answered 404, as an unknown device is', async () => {
    const { app: server } = realRoutes();
    const user = await fixtures.createUser();
    const token = await fixtures.bearerToken(user);
    assert.equal((await getState(server, 'not-a-number', token)).status, 404);
  });

  await t.test('the lookup reads the id as the limit does: a spelling the limit does not count is not looked up', async () => {
    const { app: server } = realRoutes();
    const user = await fixtures.createUser();
    const device = await fixtures.createDevice(user);
    const token = await fixtures.bearerToken(user);
    assert.equal((await getState(server, device.endpointId, token)).status, 200);
    // MongoDB would read each of these as the device's number; the limit
    // counts them as "invalid", so they must not reach the device
    for (const spelling of ['%20' + device.endpointId, device.endpointId + '.0', device.endpointId + '%20'])
      assert.equal((await getState(server, spelling, token)).status, 404, spelling);
  });

  await t.test('a failure in the handler is answered with 500', async () => {
    const user = await fixtures.createUser();
    const device = await fixtures.createDevice(user);
    const token = await fixtures.bearerToken(user);
    const findOne = fixtures.Devices.findOne;
    fixtures.Devices.findOne = () => Promise.reject(new Error('lookup failed'));
    let res;
    try {
      res = await request(app)
        .get('/api/v1/getstate/' + device.endpointId)
        .set('Authorization', 'Bearer ' + token)
        .timeout(5000);
    } finally {
      fixtures.Devices.findOne = findOne;
    }
    assert.equal(res.status, 500);
  });
};
