'use strict';
// Password reset links and changes of email address. A reset link is
// bound to the account and its emailRevision, checked in the same write as
// the new password. Starting or replacing a change keeps the links sent to
// the last verified address working (a reset cancels the change); once a
// new address is verified, the links made before are removed and an older
// link resets nothing, while a link made after is kept. A link made before
// links held a revision works only while no change is pending and the
// revision is still the first one. A reset that lands between the current-password check and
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
      .send(Object.assign({ email, country: 'GB', currentPassword: PASSWORD }, extra))
      // The link is made and sent from the mail queue, after the answer
      .then(async (res) => {
        await fixtures.mailSettled();
        return res;
      });
  const verify = (token) => request(app).post('/verify').set('Origin', SITE_ORIGIN).type('form').send({ token });
  const linkTo = (address, since) => {
    const found = mail.slice(since).filter((m) => m.to === address && /^Verify/.test(m.subject));
    return found.length ? found[found.length - 1].token : undefined;
  };
  // The link is made after the answer (services/account-mail.js)
  const askReset = async (email) => {
    const res = await request(app).post('/lost-password').set('Origin', SITE_ORIGIN).type('form').send({ email });
    await fixtures.mailSettled();
    return res;
  };
  // The code in the last reset link emailed to address (only its hash is
  // stored: services/link-tokens.js)
  const resetCode = (address) => {
    const found = mail.filter((m) => m.to === address && /\/change-password\//.test(m.text)).at(-1);
    return found && found.token;
  };
  const useReset = (uuid) =>
    request(app).post('/change-password').set('Origin', SITE_ORIGIN).send({ token: uuid, password: NEW_PASSWORD });
  const passwordStill = async (user, password) => {
    const res = await request(app).post('/login').set('Origin', SITE_ORIGIN).type('form').send({ username: user.username, password });
    return res.status === 302 && !/\/login$/.test(res.headers.location);
  };

  await t.test('starting and replacing an address change keep reset links to the verified address', async () => {
    const user = await fixtures.createUser();
    assert.equal((await askReset(user.email)).status, 202);
    const link = await LostPassword.findOne({ user: user._id }).lean();
    assert.equal(link.revision, 0);
    const agent = await fixtures.login(app, user);
    assert.equal((await save(agent, user, unique('moved'))).status, 201);
    assert.equal((await save(agent, user, unique('moved-again'))).status, 201);
    assert.equal((await Account.findById(user._id).lean()).emailRevision || 0, 0, 'no revision raised');
    assert.equal(await LostPassword.countDocuments({ user: user._id }), 1, 'the link is kept');
    const used = await useReset(resetCode(user.email));
    assert.equal(used.status, 202);
    assert.ok(await passwordStill(user, NEW_PASSWORD));
    const account = await Account.findById(user._id).lean();
    assert.equal(account.emailChange, undefined, 'the reset cancelled the change');
    assert.equal(account.email, user.email);
    assert.equal(account.isVerified, true);
  });

  await t.test('a link made before links held a revision works only with no change pending and the first revision', async () => {
    const uuid = () => require('crypto').randomBytes(21).toString('hex');
    // A link from before 0.62, with no password revision: refused
    const old = await fixtures.createUser();
    const before062 = await LostPassword.create({ uuid: uuid(), user: old._id });
    assert.equal((await useReset(before062.uuid)).status, 400);
    assert.ok(await passwordStill(old, PASSWORD));
    // No change: it works
    const plain = await fixtures.createUser();
    const a = await LostPassword.create({ uuid: uuid(), user: plain._id, passwordRevision: 0 });
    assert.equal(a.revision, undefined);
    assert.equal((await useReset(a.uuid)).status, 202);
    // A change pending: refused
    const pending = await fixtures.createUser();
    const agent = await fixtures.login(app, pending);
    assert.equal((await save(agent, pending, unique('pending'))).status, 201);
    const b = await LostPassword.create({ uuid: uuid(), user: pending._id, passwordRevision: 0 });
    assert.equal((await useReset(b.uuid)).status, 400);
    assert.ok(await passwordStill(pending, PASSWORD));
    // A revision raised since (a verified change): refused
    const moved = await fixtures.createUser();
    await Account.collection.updateOne({ _id: moved._id }, { $set: { emailRevision: 1 } });
    const c = await LostPassword.create({ uuid: uuid(), user: moved._id, passwordRevision: 0 });
    assert.equal((await useReset(c.uuid)).status, 400);
    assert.ok(await passwordStill(moved, PASSWORD));
  });

  await t.test('verification keeps a reset link made after it, and a reset removes them all', async () => {
    const user = await fixtures.createUser();
    const agent = await fixtures.login(app, user);
    const to = unique('kept');
    const since = mail.length;
    assert.equal((await save(agent, user, to)).status, 201);
    // A link asked for just before the cleanup that follows the write
    const deleteMany = LostPassword.deleteMany;
    const late = [];
    LostPassword.deleteMany = async function (filter) {
      if (filter && String(filter.user) === String(user._id)) {
        const now = await Account.findById(user._id).lean();
        late.push(await LostPassword.create({ user: user._id, revision: emailChange.revisionOf(now), passwordRevision: emailChange.passwordRevisionOf(now), createdDate: new Date(Date.now() + 1000) }));
      }
      return deleteMany.apply(this, arguments);
    };
    try {
      assert.equal((await verify(linkTo(to, since))).status, 202);
      assert.equal(late.length, 1);
      assert.equal(await LostPassword.countDocuments({ _id: late[0]._id }), 1, 'kept after verification');
      assert.equal((await useReset(late[0].uuid)).status, 202);
      assert.equal(late.length, 2);
      assert.equal(await LostPassword.countDocuments({ _id: late[1]._id }), 0, 'removed by the reset');
    } finally {
      LostPassword.deleteMany = deleteMany;
    }
  });

  await t.test('a reset link made while a reset is written cannot reset the password again', async () => {
    const user = await fixtures.createUser();
    assert.equal((await askReset(user.email)).status, 202);
    const link = await LostPassword.findOne({ user: user._id }).lean();
    // Another link, made after the reset started and before its write
    const findOneAndUpdate = Account.findOneAndUpdate;
    let late;
    Account.findOneAndUpdate = function () {
      const args = arguments;
      const query = findOneAndUpdate.apply(this, args);
      const lean = query.lean.bind(query);
      query.lean = function () {
        const result = lean.apply(null, arguments);
        return (async () => {
          if (!late) {
            const now = await Account.findById(user._id).lean();
            late = await LostPassword.create({ user: user._id, revision: emailChange.revisionOf(now), passwordRevision: emailChange.passwordRevisionOf(now) });
          }
          return result;
        })();
      };
      return query;
    };
    try {
      assert.equal((await useReset(resetCode(user.email))).status, 202);
    } finally {
      Account.findOneAndUpdate = findOneAndUpdate;
    }
    assert.ok(late, 'the late link was made');
    assert.ok(late.createdDate > link.createdDate);
    assert.equal(await LostPassword.countDocuments({ user: user._id }), 0, 'every link removed');
    const again = await request(app).post('/change-password').set('Origin', SITE_ORIGIN).send({ token: late.uuid, password: 'Third-Horse-88' });
    assert.equal(again.status, 400);
    assert.ok(await passwordStill(user, NEW_PASSWORD));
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
    assert.equal(account.emailRevision, 1, 'verification raises emailRevision');
    assert.equal(await LostPassword.countDocuments({ user: user._id }), 0, 'links removed');
    await LostPassword.create({ uuid: link.uuid, user: user._id, revision: link.revision, passwordRevision: link.passwordRevision });
    assert.equal((await useReset(resetCode(user.email))).status, 400);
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
            const used = await useReset(resetCode(user.email));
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
