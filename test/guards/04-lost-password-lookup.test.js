'use strict';
// A lost-password request for a real address still creates a reset
const assert = require('assert/strict');
const request = require('supertest');

module.exports = async (t, { app, fixtures, SRC }) => {
  const { SITE_ORIGIN } = fixtures;
  const mongoose = require(require.resolve('mongoose', { paths: [SRC] }));
  const lostPasswords = () => mongoose.connection.db.collection('lostpasswords').countDocuments();
  const user = await fixtures.createUser();

  await t.test('lost password for a real address still works', async () => {
    const before = await lostPasswords();
    const res = await request(app)
      .post('/lost-password')
      .set('Origin', SITE_ORIGIN)
      .send({ email: user.email });
    assert.equal(res.status, 202);
    await fixtures.mailSettled();
    assert.equal(await lostPasswords(), before + 1);
  });
};
