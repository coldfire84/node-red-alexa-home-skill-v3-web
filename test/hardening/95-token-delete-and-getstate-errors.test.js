'use strict';
// DELETE /tokens/:user_id removes the tokens of the account it loaded (by
// its own _id, not the id from the path), and GetState ends its response
// whatever its handler threw.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

module.exports = async (t, { app, fixtures, SRC }) => {
  const { SITE_ORIGIN, oauthModels, Devices } = fixtures;
  const logger = require(path.join(SRC, 'loaders', 'logger'));

  await t.test('token removal uses the loaded account id', async () => {
    const user = await fixtures.createUser();
    const agent = await fixtures.login(app, user);
    const seen = [];
    const saved = {};
    for (const name of ['GrantCode', 'AccessToken', 'RefreshToken']) {
      saved[name] = oauthModels[name].deleteMany;
      oauthModels[name].deleteMany = function (filter) {
        if (filter && filter.user !== undefined) seen.push([name, filter.user]);
        return saved[name].apply(this, arguments);
      };
    }
    let res;
    try {
      res = await agent.delete('/tokens/' + String(user._id).toUpperCase()).set('Origin', SITE_ORIGIN);
    } finally {
      for (const name of Object.keys(saved)) oauthModels[name].deleteMany = saved[name];
    }
    assert.equal(res.status, 202);
    assert.equal(seen.length, 3);
    for (const [name, id] of seen) {
      assert.equal(typeof id, 'object', name + ': the account id, not the path text');
      assert.ok(user._id.equals(id), name);
    }
  });

  await t.test('GetState answers 500 and logs when its handler throws something that is not an Error', async () => {
    const user = await fixtures.createUser();
    const device = await fixtures.createDevice(user);
    const findOne = Devices.findOne;
    const messages = [];
    const log = logger.log;
    logger.log = function (level, message) {
      messages.push(String(message));
      return log.apply(this, arguments);
    };
    Devices.findOne = function (filter) {
      if (filter && filter.username === user.username) return Promise.reject(null);
      return findOne.apply(this, arguments);
    };
    let res;
    try {
      res = await request(app).get('/api/v1/getstate/' + device.endpointId).set('Authorization', fixtures.basicAuth(user)).timeout(3000);
    } finally {
      Devices.findOne = findOne;
      logger.log = log;
    }
    assert.equal(res.status, 500);
    assert.equal(res.text, '');
    assert.ok(messages.some((m) => m.startsWith('[Alexa State API] Error getting state')), 'logged');
  });
};
