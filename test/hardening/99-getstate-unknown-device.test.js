'use strict';
// GET /api/v1/getstate/:dev_id answers 404 for a device the account does
// not have (an unknown endpointId, another account's device, or an id that
// is not a number), and 500 only when the lookup fails. Alexa users see no
// change: the Alexa skill's Lambda answers BRIDGE_UNREACHABLE for any
// status other than 200 (axios rejects every non-2xx status, and its catch
// builds that reply), so 404 reaches Alexa as 500 did. A device the account
// has but cannot report on (state reporting off, or no state yet) keeps
// its 500.
const assert = require('assert/strict');
const request = require('supertest');

module.exports = async (t, { app, fixtures }) => {
  const { Devices } = fixtures;
  const user = await fixtures.createUser();
  const other = await fixtures.createUser();
  const mine = await fixtures.createDevice(user);
  const theirs = await fixtures.createDevice(other);
  const get = (id, who = user) =>
    request(app).get('/api/v1/getstate/' + id).set('Authorization', fixtures.basicAuth(who)).timeout(3000);

  await t.test('a device of the account is answered with its state', async () => {
    assert.equal((await get(mine.endpointId)).status, 200);
  });

  await t.test('an unknown device is 404', async () => {
    const unknown = Math.max(mine.endpointId, theirs.endpointId) + 1000;
    assert.equal((await get(unknown)).status, 404);
  });

  await t.test("another account's device is 404, as if it did not exist", async () => {
    assert.equal((await get(theirs.endpointId)).status, 404);
    assert.equal((await get(theirs.endpointId, other)).status, 200);
  });

  await t.test('an id that is not a device number is 404 and is not looked up', async () => {
    const findOne = Devices.findOne;
    let lookups = 0;
    Devices.findOne = function () {
      lookups++;
      return findOne.apply(this, arguments);
    };
    try {
      for (const id of ['not-a-number', mine.endpointId + '.0', '%20' + mine.endpointId])
        assert.equal((await get(id)).status, 404, id);
    } finally {
      Devices.findOne = findOne;
    }
    assert.equal(lookups, 0);
  });

  await t.test('a failed lookup is still 500', async () => {
    const findOne = Devices.findOne;
    Devices.findOne = () => Promise.reject(new Error('lookup failed'));
    try {
      assert.equal((await get(mine.endpointId)).status, 500);
    } finally {
      Devices.findOne = findOne;
    }
  });

};
