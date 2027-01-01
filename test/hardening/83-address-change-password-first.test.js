'use strict';
// Changing the email address checks the current password before anything
// else is said about the new address: an address in use gets the same
// answer as any other while the password is wrong, and a wrong password
// does not use up one of the account's 3 changes a day.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { app, fixtures, SRC }) => {
  const { SITE_ORIGIN, PASSWORD } = fixtures;
  const Account = require(path.join(SRC, 'models', 'account'));
  const limiterFile = require.resolve(path.join(SRC, 'loaders', 'limiter'));
  const limiters = require(limiterFile);
  const WRONG = 'Not-The-Password-1';
  let n = 0;
  const unique = (name) => name + '-' + ++n + '-' + Date.now().toString(36) + '@new.example';
  const save = (agent, account, email, extra = {}) =>
    agent
      .post('/account/' + account._id)
      .set('Origin', SITE_ORIGIN)
      .send(Object.assign({ email, country: 'GB', currentPassword: PASSWORD }, extra))
      // The link is made and sent from the mail queue, after the answer
      .then(async (res) => {
        await fixtures.mailSettled();
        return res;
      });
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  await t.test('an address in use is not reported without the current password', async () => {
    const taken = await fixtures.createUser();
    const user = await fixtures.createUser();
    const agent = await fixtures.login(app, user);
    const wrong = await save(agent, user, taken.email, { currentPassword: WRONG });
    assert.equal(wrong.status, 400);
    assert.equal(wrong.text, 'The current password is not right.');
    const missing = await save(agent, user, taken.email, { currentPassword: undefined });
    assert.equal(missing.status, 400);
    assert.equal(missing.text, 'Enter your current password.');
    await sleep(1000);
    const right = await save(agent, user, taken.email);
    assert.equal(right.status, 400);
    assert.equal(right.text, 'This email address cannot be used.');
    assert.equal((await Account.findById(user._id)).email, user.email);
  });

  await t.test('a wrong password does not count toward the 3 changes a day', async () => {
    const saved = require.cache[limiterFile];
    delete require.cache[limiterFile];
    let real;
    try {
      real = require(limiterFile);
    } finally {
      require.cache[limiterFile] = saved;
    }
    const stub = limiters.emailChangeAccountLimiter;
    limiters.emailChangeAccountLimiter = real.emailChangeAccountLimiter;
    try {
      const user = await fixtures.createUser();
      const agent = await fixtures.login(app, user);
      for (let i = 0; i < 3; i++) {
        const res = await save(agent, user, unique('wrong'), { currentPassword: WRONG });
        assert.notEqual(res.status, 201);
        await sleep(1000);
      }
      for (let i = 0; i < 3; i++) assert.equal((await save(agent, user, unique('right'))).status, 201);
      assert.equal((await save(agent, user, unique('right'))).status, 429);
    } finally {
      limiters.emailChangeAccountLimiter = stub;
    }
  });
};
