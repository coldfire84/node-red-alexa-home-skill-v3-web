'use strict';
// Browser requests that change state must come from this site
const assert = require('assert/strict');
const request = require('supertest');

module.exports = async (t, { app, fixtures }) => {
  const { Account, Devices, SITE_ORIGIN, OTHER_ORIGIN, PASSWORD } = fixtures;
  const user = await fixtures.createUser();
  const agent = await fixtures.login(app, user);

  await t.test('account update from another site is refused', async () => {
    const res = await agent
      .post('/account/' + user._id)
      .set('Origin', OTHER_ORIGIN)
      .send({ email: 'other@example.test', country: 'GB' });
    assert.equal(res.status, 403);
    assert.equal((await Account.findById(user._id)).email, user.email);
  });

  await t.test('password change from another site is refused', async () => {
    const res = await agent
      .post('/change-password')
      .set('Origin', OTHER_ORIGIN)
      .type('form')
      .send({ currentPassword: PASSWORD, password: 'Other-Chosen-Password-1' });
    assert.equal(res.status, 403);
  });

  await t.test('device creation from another site (Referer only) is refused', async () => {
    const res = await agent
      .put('/devices')
      .set('Referer', OTHER_ORIGIN + '/page')
      .send({ friendlyName: 'Other Device', capabilities: ['PowerController'], displayCategories: ['SWITCH'] });
    assert.equal(res.status, 403);
    assert.equal(await Devices.countDocuments({ friendlyName: 'Other Device' }), 0);
  });

  await t.test('opaque (null) origin is refused', async () => {
    const res = await agent.delete('/account/' + user._id).set('Origin', 'null');
    assert.equal(res.status, 403);
    assert.ok(await Account.findById(user._id));
  });

  await t.test('session cookie is HttpOnly and SameSite=Lax', async () => {
    const res = await request(app)
      .post('/login')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .send({ username: user.username, password: PASSWORD });
    const cookie = res.headers['set-cookie'].join(';');
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Lax/i);
  });
};
