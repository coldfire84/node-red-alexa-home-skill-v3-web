'use strict';
// No two accounts can hold the same address, current or last verified,
// even when their changes are checked at the same moment: each account
// that changes its address or signs up lists the addresses it holds in
// addresses, under one unique index that ignores case.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

module.exports = async (t, { app, mail, fixtures, SRC }) => {
  // The sign-up form of earlier releases, kept behind the flag
  // email-first-sign-up (63-email-first-sign-up tests the new one)
  const legacyForm = require('../flags');
  legacyForm.set('email-first-sign-up', 'off');
  const { SITE_ORIGIN, PASSWORD } = fixtures;
  const Account = require(path.join(SRC, 'models', 'account'));
  let n = 0;
  const unique = (name) => name + '-' + ++n + '-' + Date.now().toString(36) + '@new.example';
  const save = (agent, account, email) =>
    agent
      .post('/account/' + account._id)
      .set('Origin', SITE_ORIGIN)
      .send({ email, country: 'GB', currentPassword: PASSWORD })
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
  // The check that the address is free passes, as it would for a request
  // checked at the same moment as another account's change
  async function withCheckPassing(fn) {
    const exists = Account.exists;
    Account.exists = function (filter) {
      if (filter && filter.$or && filter._id) return { collation: async () => null };
      return exists.apply(this, arguments);
    };
    try {
      return await fn();
    } finally {
      Account.exists = exists;
    }
  }
  // Built by scripts/backfill-addresses.js --apply in a release, never at
  // start-up (services/address-index.js)
  const addressIndex = require(path.join(SRC, 'services', 'address-index'));
  if (!(await addressIndex.findIndexAsync(Account.db.db))) await addressIndex.buildIndexAsync(Account.db.db);

  await t.test('an address another account is changing from cannot be taken', async () => {
    const holder = await fixtures.createUser();
    const holderAgent = await fixtures.login(app, holder);
    assert.equal((await save(holderAgent, holder, unique('moving'))).status, 201);
    const other = await fixtures.createUser();
    const agent = await fixtures.login(app, other);
    const res = await withCheckPassing(() => save(agent, other, holder.email.toUpperCase()));
    assert.equal(res.status, 400);
    assert.equal(res.text, 'This email address cannot be used.');
    assert.equal((await Account.findById(other._id).lean()).email, other.email);
  });

  await t.test('two accounts changing to one address: only the first gets it', async () => {
    const to = unique('wanted');
    const first = await fixtures.createUser();
    const second = await fixtures.createUser();
    const a = await fixtures.login(app, first);
    const b = await fixtures.login(app, second);
    const one = await withCheckPassing(() => save(a, first, to));
    const two = await withCheckPassing(() => save(b, second, to));
    assert.equal(one.status, 201);
    assert.equal(two.status, 400);
    assert.equal((await Account.findById(second._id).lean()).email, second.email);
  });

  await t.test('once the new address is verified, the old one is free', async () => {
    const holder = await fixtures.createUser();
    const agent = await fixtures.login(app, holder);
    const to = unique('Verified');
    const since = mail.length;
    assert.equal((await save(agent, holder, to)).status, 201);
    assert.deepEqual((await Account.findById(holder._id).lean()).addresses.sort(), [holder.email, to.toLowerCase()].sort());
    assert.equal((await verify(linkTo(to, since))).status, 202);
    assert.deepEqual((await Account.findById(holder._id).lean()).addresses, [to.toLowerCase()]);
    const other = await fixtures.createUser();
    const b = await fixtures.login(app, other);
    assert.equal((await save(b, other, holder.email)).status, 201);
  });

  await t.test('a new account holds its address, in lower case', async () => {
    const email = unique('Signup').replace('@new', '@New');
    const username = 'res' + Date.now().toString(36).slice(-8);
    const res = await request(app)
      .post('/new-user')
      .set('Origin', SITE_ORIGIN)
      .send({ username, email, country: 'GB', password: PASSWORD });
    assert.equal(res.status, 201);
    assert.deepEqual((await Account.findOne({ username }).lean()).addresses, [email.toLowerCase()]);
    const other = await fixtures.createUser();
    const agent = await fixtures.login(app, other);
    const taken = await withCheckPassing(() => save(agent, other, email));
    assert.equal(taken.status, 400);
  });
  legacyForm.reset();
};
