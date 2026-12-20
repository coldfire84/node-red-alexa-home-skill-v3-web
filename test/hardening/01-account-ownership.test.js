'use strict';
// Account updates apply only to the signed-in user's own account
const assert = require('assert/strict');

module.exports = async (t, { app, fixtures }) => {
  const { Account, SITE_ORIGIN } = fixtures;
  const owner = await fixtures.createUser();
  const other = await fixtures.createUser();
  const agent = await fixtures.login(app, owner);

  await t.test('updating another user\'s account id is refused, even with own username in the body', async () => {
    const res = await agent
      .post('/account/' + other._id)
      .set('Origin', SITE_ORIGIN)
      .send({ username: owner.username, email: 'taken-over@example.test', country: 'GB' });
    assert.equal(res.status, 401);
    assert.equal((await Account.findById(other._id)).email, other.email);
  });

  await t.test('an email address used by another account is refused', async () => {
    const res = await agent
      .post('/account/' + owner._id)
      .set('Origin', SITE_ORIGIN)
      .send({ email: other.email, country: 'GB' });
    assert.equal(res.status, 400);
    assert.equal((await Account.findById(owner._id)).email, owner.email);
  });

  await t.test('a malformed email address is refused', async () => {
    const res = await agent
      .post('/account/' + owner._id)
      .set('Origin', SITE_ORIGIN)
      .send({ email: 'not-an-email', country: 'GB' });
    assert.equal(res.status, 400);
  });
};
