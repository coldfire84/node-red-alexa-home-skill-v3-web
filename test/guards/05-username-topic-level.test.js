'use strict';
// Sign-up refuses a username that is not one safe MQTT topic level. The
// broker puts the username into every account's topics (command/<name>/#
// and so on), so a name with "/" would reach another account's levels and
// "+" or "#" would be read as wildcards (test/broker/README.md). A valid
// name sent the same way is accepted, so each refusal is the username
// rule's, which also has its own message.
const assert = require('assert/strict');
const request = require('supertest');

module.exports = async (t, { app, fixtures }) => {
  // The sign-up form of earlier releases, kept behind the flag
  // email-first-sign-up (63-email-first-sign-up tests the new one)
  const legacyForm = require('../flags');
  legacyForm.set('email-first-sign-up', 'off');
  const { Account, SITE_ORIGIN, PASSWORD } = fixtures;
  const FORMAT = 'The username is not in the right format.';
  const signUp = (username, n) =>
    request(app)
      .post('/new-user')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .send({
        username,
        email: 'level' + n + '-' + Date.now().toString(36) + '@example.test',
        country: 'GB',
        password: PASSWORD,
      });

  const valid = 'level' + Date.now().toString(36).slice(-6);
  await t.test(
    'sign-up accepts the username ' + JSON.stringify(valid),
    async () => {
      const res = await signUp(valid, 0);
      assert.equal(res.status, 201);
      assert.equal(await Account.countDocuments({ username: valid }), 1);
    }
  );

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
  for (const [i, username] of names.entries()) {
    await t.test(
      'sign-up refuses the username ' + JSON.stringify(username),
      async () => {
        const res = await signUp(username, i + 1);
        assert.equal(res.status, 400);
        assert.ok(res.text.includes(FORMAT), res.text.slice(0, 200));
        assert.equal(
          await Account.countDocuments({
            username: { $in: [username, username.toLowerCase()] },
          }),
          0
        );
      }
    );
  }
  legacyForm.reset();
};
