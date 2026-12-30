'use strict';
// Sign-up refuses a username that is not one safe MQTT topic level. The
// broker puts the username into every account's topics (command/<name>/#
// and so on), so a name with "/" would reach another account's levels and
// "+" or "#" would be read as wildcards (test/broker/README.md).
const assert = require('assert/strict');
const request = require('supertest');

module.exports = async (t, { app, fixtures }) => {
  const { Account, SITE_ORIGIN, PASSWORD } = fixtures;
  const names = [
    'alice/x',
    'mal+ory',
    'h#sh',
    'per%cent',
    'Alice',
    'abc',
    '/alice',
    'alice/',
  ];
  for (const username of names) {
    await t.test(
      'sign-up refuses the username ' + JSON.stringify(username),
      async () => {
        const res = await request(app)
          .post('/new-user')
          .set('Origin', SITE_ORIGIN)
          .type('form')
          .send({
            username,
            email: 'level' + names.indexOf(username) + '@example.test',
            country: 'GB',
            password: PASSWORD,
          });
        assert.equal(res.status, 400);
        assert.equal(
          await Account.countDocuments({
            username: { $in: [username, username.toLowerCase()] },
          }),
          0
        );
      }
    );
  }
};
