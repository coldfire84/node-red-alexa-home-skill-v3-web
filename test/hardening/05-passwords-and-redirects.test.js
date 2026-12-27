'use strict';
// Password changes need the current password; redirects stay on this site;
// bad reset tokens get an answer
const assert = require('assert/strict');
const request = require('supertest');

module.exports = async (t, { app, fixtures }) => {
  const { SITE_ORIGIN, PASSWORD } = fixtures;
  const user = await fixtures.createUser();
  const agent = await fixtures.login(app, user);

  await t.test('change password without the current password is refused', async () => {
    const res = await agent
      .post('/change-password')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .send({ password: 'Unconfirmed-Password-1' });
    assert.equal(res.status, 400);
    await fixtures.login(app, user, PASSWORD);
  });

  await t.test('an unknown reset token gets a 400 answer', async () => {
    const res = await request(app)
      .post('/change-password')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .timeout(3000)
      .send({ token: 'no-such-token', password: 'Brand-New-Password-7' });
    assert.equal(res.status, 400);
  });

  await t.test('login ?next= to a page on this site still works', async () => {
    const res = await request(app)
      .post('/login?next=/my-account')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .send({ username: user.username, password: PASSWORD });
    assert.equal(res.headers.location, '/my-account');
  });

  await t.test('failed sign-in on the linking page does not redirect to another site', async () => {
    const res = await request(app)
      .post('/auth/finish')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .send({ username: user.username, password: 'Wrong-Password-1', auth_url: 'https://other-site.example/page' });
    assert.equal(res.status, 302);
    assert.ok(!/other-site/.test(res.headers.location), res.headers.location);
  });
  await t.test('a wrong current password is refused', async () => {
    const other = await fixtures.createUser();
    const otherAgent = await fixtures.login(app, other);
    const wrong = await otherAgent
      .post('/change-password')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .send({ currentPassword: 'Wrong-Password-1', password: 'Unconfirmed-Password-1' });
    assert.equal(wrong.status, 400);
  });
  await t.test('a password check during login throttling is told to wait', async () => {
    const other = await fixtures.createUser();
    const otherAgent = await fixtures.login(app, other);
    // Ten recent failures: passport-local-mongoose throttles for tens of seconds
    await fixtures.Account.updateOne({ _id: other._id }, { attempts: 10, last: new Date() });
    const retry = await otherAgent
      .post('/change-password')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .send({ currentPassword: PASSWORD, password: 'Unconfirmed-Password-1' });
    assert.equal(retry.status, 429);
    assert.match(retry.text, /wait/i);
  });
};
