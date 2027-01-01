'use strict';
// Email address fields accept only email addresses written as text
const assert = require('assert/strict');
const request = require('supertest');

module.exports = async (t, { app, fixtures, SRC }) => {
  // The sign-up form of earlier releases, kept behind the flag
  // email-first-sign-up (63-email-first-sign-up tests the new one)
  const legacyForm = require('../flags');
  legacyForm.set('email-first-sign-up', 'off');
  const { SITE_ORIGIN } = fixtures;
  const mongoose = require(require.resolve('mongoose', { paths: [SRC] }));
  const lostPasswords = () => mongoose.connection.db.collection('lostpasswords').countDocuments();

  await t.test('lost password with an email field that is not text gets the not-found answer and creates no reset', async () => {
    const before = await lostPasswords();
    const res = await request(app)
      .post('/lost-password')
      .set('Origin', SITE_ORIGIN)
      .send({ email: { $ne: null } });
    assert.equal(res.status, 400);
    assert.equal(await lostPasswords(), before);
  });

  await t.test('resending verification with an email field that is not text is refused', async () => {
    const res = await request(app)
      .post('/verify-resend')
      .set('Origin', SITE_ORIGIN)
      .send({ email: { $gt: '' } });
    assert.equal(res.status, 400);
    assert.match(res.text, /The email address is not in the right format/);
  });


  await t.test('registration refuses addresses with mail-header characters or over 254 characters', async () => {
    const base = { username: 'mailcheck' + Date.now().toString().slice(-6), country: 'GB', password: fixtures.PASSWORD };
    for (const email of ['Name <someone@example.test>', 'a@example.test, b@example.test', 'x'.repeat(250) + '@example.test']) {
      const res = await request(app)
        .post('/new-user')
        .set('Origin', SITE_ORIGIN)
        .send(Object.assign({ email }, base));
      assert.equal(res.status, 400, email.slice(0, 30));
      assert.match(res.text, /The email address is not in the right format/);
    }
  });
  legacyForm.reset();
};
