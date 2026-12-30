'use strict';
// A signed-in session ends on its next request once its account is
// disabled (active false) or marked for deletion; the same for an OAuth
// bearer token. Other sessions carry on.
const assert = require('assert/strict');

module.exports = async (t, { app, fixtures }) => {
  const { Account } = fixtures;
  const signedIn = async (agent) => {
    const res = await agent.get('/my-account');
    return res.status === 200;
  };

  await t.test('an account marked for deletion is signed out', async () => {
    const u = await fixtures.createUser();
    const agent = await fixtures.login(app, u);
    assert.equal(await signedIn(agent), true);
    await Account.updateOne({ _id: u._id }, { $set: { deleting: { at: new Date(), reason: 'self' } } });
    assert.equal(await signedIn(agent), false);
  });

  await t.test('a disabled account is signed out', async () => {
    const u = await fixtures.createUser();
    const agent = await fixtures.login(app, u);
    assert.equal(await signedIn(agent), true);
    await Account.updateOne({ _id: u._id }, { $set: { active: false } });
    assert.equal(await signedIn(agent), false);
  });

  await t.test('other sessions are not affected', async () => {
    const a = await fixtures.createUser();
    const b = await fixtures.createUser();
    const agentA = await fixtures.login(app, a);
    const agentB = await fixtures.login(app, b);
    await Account.updateOne({ _id: a._id }, { $set: { deleting: { at: new Date(), reason: 'self' } } });
    assert.equal(await signedIn(agentA), false);
    assert.equal(await signedIn(agentB), true);
    assert.equal(await signedIn(agentB), true);
  });

  await t.test('a bearer token of an account marked for deletion is refused', async () => {
    const u = await fixtures.createUser();
    const token = await fixtures.bearerToken(u);
    const ok = await require('supertest')(app).get('/api/v1/devices').set('Authorization', 'Bearer ' + token);
    await Account.updateOne({ _id: u._id }, { $set: { deleting: { at: new Date(), reason: 'self' } } });
    const refused = await require('supertest')(app).get('/api/v1/devices').set('Authorization', 'Bearer ' + token);
    assert.equal(ok.status, 200);
    assert.equal(refused.status, 401);
  });
};
