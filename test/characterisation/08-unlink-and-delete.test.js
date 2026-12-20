'use strict';
// Unlinking (delete OAuth tokens) and deleting an account
const assert = require('assert/strict');
const request = require('supertest');

module.exports = async (t, { app, fixtures }) => {
  const { Account, Devices, oauthModels, SITE_ORIGIN } = fixtures;

  await t.test('unlink removes the user\'s OAuth tokens', async () => {
    const user = await fixtures.createUser();
    const token = await fixtures.bearerToken(user);
    const agent = await fixtures.login(app, user);
    const res = await agent.delete('/tokens/' + user._id).set('Origin', SITE_ORIGIN);
    assert.equal(res.status, 202);
    assert.equal(await oauthModels.AccessToken.countDocuments({ user: user._id }), 0);
    assert.equal((await request(app).get('/api/v1/devices').set('Authorization', 'Bearer ' + token)).status, 401);
  });

  await t.test('users cannot delete another user\'s account', async () => {
    const victim = await fixtures.createUser();
    const agent = await fixtures.login(app, await fixtures.createUser());
    const res = await agent.delete('/account/' + victim._id).set('Origin', SITE_ORIGIN);
    assert.equal(res.status, 401);
    assert.ok(await Account.findById(victim._id));
  });

  await t.test('delete own account removes account, devices and tokens', async () => {
    const user = await fixtures.createUser();
    await fixtures.createDevice(user);
    await fixtures.bearerToken(user);
    const agent = await fixtures.login(app, user);
    const res = await agent.delete('/account/' + user._id).set('Origin', SITE_ORIGIN);
    assert.equal(res.status, 202);
    assert.equal(await Account.findById(user._id), null);
    assert.equal(await Devices.countDocuments({ username: user.username }), 0);
    assert.equal(await oauthModels.AccessToken.countDocuments({ user: user._id }), 0);
  });
};
