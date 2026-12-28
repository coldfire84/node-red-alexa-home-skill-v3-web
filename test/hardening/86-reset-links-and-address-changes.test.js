'use strict';
// Password reset links and changes of email address. A reset link is
// bound to the account and its emailRevision: once a change of address is
// started or verified, the account's links are removed and an older link
// resets nothing (the revision is checked in the same write as the new
// password). A reset that lands between the current-password check and
// the save of an address change stops that save (passwordRevision). An
// edit that read the account before a changed address was verified cannot
// bring back the address that verification replaced.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

module.exports = async (t, { app, mail, fixtures, SRC }) => {
  const { SITE_ORIGIN, PASSWORD } = fixtures;
  const Account = require(path.join(SRC, 'models', 'account'));
  const LostPassword = require(path.join(SRC, 'models', 'lostPassword'));
  const emailChange = require(path.join(SRC, 'services', 'email-change'));
  const NEW_PASSWORD = 'Another-Horse-77';
  let n = 0;
  const unique = (name) => name + '-' + ++n + '-' + Date.now().toString(36) + '@new.example';
  const save = (agent, account, email, extra = {}) =>
    agent
      .post('/account/' + account._id)
      .set('Origin', SITE_ORIGIN)
      .send(Object.assign({ email, country: 'GB', currentPassword: PASSWORD }, extra));
  const verify = (token) => request(app).post('/verify').set('Origin', SITE_ORIGIN).type('form').send({ token });
  const linkTo = (address, since) => {
    const found = mail.slice(since).filter((m) => m.to === address && /^Verify/.test(m.subject));
    return found.length ? found[found.length - 1].text : undefined;
  };
  const askReset = (email) => request(app).post('/lost-password').set('Origin', SITE_ORIGIN).type('form').send({ email });
  const useReset = (uuid) =>
    request(app).post('/change-password').set('Origin', SITE_ORIGIN).send({ token: uuid, password: NEW_PASSWORD });
  const passwordStill = async (user, password) => {
    const res = await request(app).post('/login').set('Origin', SITE_ORIGIN).type('form').send({ username: user.username, password });
    return res.status === 302 && !/\/login$/.test(res.headers.location);
  };

  await t.test('starting an address change removes reset links; an older link resets nothing', async () => {
    const user = await fixtures.createUser();
    assert.equal((await askReset(user.email)).status, 202);
    const link = await LostPassword.findOne({ user: user._id }).lean();
    assert.equal(link.revision, 0);
    const agent = await fixtures.login(app, user);
    assert.equal((await save(agent, user, unique('moved'))).status, 201);
    assert.equal(await LostPassword.countDocuments({ user: user._id }), 0, 'links removed');
    // A link of the old revision, as one made at the same moment would be
    await LostPassword.create({ uuid: link.uuid, user: user._id, revision: 0 });
    const used = await useReset(link.uuid);
    assert.equal(used.status, 400);
    assert.ok(await passwordStill(user, PASSWORD), 'the password did not change');
    const account = await Account.findById(user._id).lean();
    assert.ok(account.emailChange, 'the change is still pending');
  });

  await t.test('verifying a changed address removes reset links sent to the old one', async () => {
    const user = await fixtures.createUser();
    const agent = await fixtures.login(app, user);
    const to = unique('verified');
    const since = mail.length;
    assert.equal((await save(agent, user, to)).status, 201);
    // While the change is pending the link goes to the last verified address
    assert.equal((await askReset(user.email)).status, 202);
    const link = await LostPassword.findOne({ user: user._id }).lean();
    assert.equal((await verify(linkTo(to, since))).status, 202);
    const account = await Account.findById(user._id).lean();
    assert.equal(account.email, to);
    assert.equal(account.emailRevision, 2, 'verification raises emailRevision');
    assert.equal(await LostPassword.countDocuments({ user: user._id }), 0, 'links removed');
    await LostPassword.create({ uuid: link.uuid, user: user._id, revision: link.revision });
    assert.equal((await useReset(link.uuid)).status, 400);
    assert.ok(await passwordStill(user, PASSWORD));
    assert.equal((await Account.findById(user._id).lean()).email, to);
  });

  await t.test('a reset between the password check and the save stops the address change', async () => {
    const user = await fixtures.createUser();
    const agent = await fixtures.login(app, user);
    const authenticate = Account.authenticate;
    let reset = false;
    Account.authenticate = function () {
      const check = authenticate.apply(this, arguments);
      return (username, password, cb) =>
        check(username, password, async (err, found, info) => {
          if (found && !reset && username === user.username) {
            reset = true;
            await askReset(user.email);
            const link = await LostPassword.findOne({ user: user._id }).lean();
            const used = await useReset(link.uuid);
            assert.equal(used.status, 202);
          }
          cb(err, found, info);
        });
    };
    let res;
    try {
      res = await save(agent, user, unique('raced'));
    } finally {
      Account.authenticate = authenticate;
    }
    assert.ok(reset, 'the reset ran');
    assert.equal(res.status, 409);
    const account = await Account.findById(user._id).lean();
    assert.equal(account.email, user.email);
    assert.equal(account.isVerified, true);
    assert.equal(account.emailChange, undefined);
    assert.equal(account.passwordRevision, 1);
  });

  await t.test('a password change raises passwordRevision', async () => {
    const user = await fixtures.createUser();
    const agent = await fixtures.login(app, user);
    const res = await agent.post('/change-password').set('Origin', SITE_ORIGIN).send({ currentPassword: PASSWORD, password: NEW_PASSWORD });
    assert.equal(res.status, 202);
    assert.equal((await Account.findById(user._id).lean()).passwordRevision, 1);
    assert.ok(await passwordStill(user, NEW_PASSWORD));
    const withHash = await Account.findByUsername(user.username, true);
    assert.equal(withHash.mqttPass, 'PBKDF2$sha256$901$' + withHash.salt + '$' + withHash.hash);
  });

  await t.test('an edit that read the account before a verification cannot restore the replaced address', async () => {
    const user = await fixtures.createUser();
    const agent = await fixtures.login(app, user);
    const to = unique('promoted');
    const since = mail.length;
    assert.equal((await save(agent, user, to)).status, 201);
    // Read while the change is pending (previous: the first address)
    const stale = await Account.findById(user._id);
    assert.equal(stale.emailChange.previous, user.email);
    assert.equal((await verify(linkTo(to, since))).status, 202);
    const saved = await emailChange.saveChange(stale, unique('late'), new Date());
    assert.equal(saved, null);
    const account = await Account.findById(user._id).lean();
    assert.equal(account.email, to);
    assert.equal(account.isVerified, true);
    assert.equal(account.emailChange, undefined, 'the replaced address is not restored');
  });
};
