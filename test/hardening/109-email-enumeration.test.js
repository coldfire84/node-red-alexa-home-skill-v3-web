'use strict';
// Sign-up, lost password and verification resend no longer tell whether an
// address has an account. Each route gives one answer whatever the account
// state, never sooner than a fixed time after the request, and does the
// mail work after it has answered. Checks that do not depend on the
// address (password, address format, country, username) come before the
// address is looked up, so their answers cannot depend on it either.
//
// Mail: a new address gets the verification email; an address that has an
// account gets "you already have an account" (with a link to set a
// password when the account is not verified, so whoever verifies it also
// sets its password); lost password for an address two accounts share
// gets a note with the support contact. Per address: one email of each
// kind per 15 minutes and five of all kinds a UTC day, keyed by an HMAC of
// the address, never the address itself. The new "already have an account"
// email also has a site-wide hourly cap (all mail also has an hourly
// ceiling: 108-mail-ceiling).
const assert = require('assert/strict');
const crypto = require('crypto');
const path = require('path');
const request = require('supertest');

module.exports = async (t, { app, mail, fixtures, SRC }) => {
  // The sign-up form of earlier releases, kept behind the flag
  // email-first-sign-up (63-email-first-sign-up tests the new one)
  const legacyForm = require('../flags');
  legacyForm.set('email-first-sign-up', 'off');
  const { SITE_ORIGIN } = fixtures;
  const accountMail = require(path.join(SRC, 'services', 'account-mail'));
  const emailChange = require(path.join(SRC, 'services', 'email-change'));
  const mongoose = require(require.resolve('mongoose', { paths: [SRC] }));
  const admissions = () => mongoose.connection.db.collection('mailadmissions');
  const PASSWORD = 'Test-Password-123';
  const FLOOR = accountMail.settings.floorMs;
  const tag = Date.now().toString(36).slice(-5);
  let n = 0;
  const fresh = () => 'enum' + tag + (++n) + '@example.test';
  const name = () => 'enum' + tag + (++n);
  const post = async (route, body) => {
    const start = Date.now();
    const res = await request(app).post(route).set('Origin', SITE_ORIGIN).type('form').send(body);
    return { status: res.status, text: res.text, ms: Date.now() - start };
  };
  const signUp = (email, extra = {}) => post('/new-user', Object.assign({ username: name(), email, country: 'GB', password: PASSWORD }, extra));
  // The answer with the address taken out
  const shape = (r, email) => r.status + ' ' + r.text.split(email).join('<address>');
  const mailTo = async (address) => {
    await accountMail.whenIdle();
    return mail.filter((m) => String(m.to).toLowerCase() === address.toLowerCase());
  };
  const clearLimits = () => admissions().deleteMany({});

  const verified = await fixtures.createUser();
  const unverified = await fixtures.createUser({ isVerified: false });
  // Two accounts on one address: one has it, the other is changing away
  // from it (a rare race between two changes)
  const shared = 'shared' + tag + '@example.test';
  await fixtures.createUser({ email: shared });
  const sharedB = await fixtures.createUser();
  await fixtures.Account.updateOne({ _id: sharedB._id }, { $set: { emailChange: { previous: shared, at: new Date() } } });

  await t.test('sign-up: one answer for a new address, a verified account, an unverified one, and an address being changed away from', async () => {
    await clearLimits();
    const cases = [fresh(), verified.email, unverified.email.toUpperCase(), shared];
    const answers = [];
    for (const email of cases) {
      const r = await signUp(email);
      assert.ok(r.ms >= FLOOR - 5, 'floor: ' + r.ms);
      answers.push(shape(r, email));
    }
    assert.equal(answers[0].split(' ')[0], '201', answers[0]);
    for (const a of answers) assert.equal(a, answers[0]);
  });

  await t.test('sign-up: the mail sent for each case', async () => {
    await clearLimits();
    const email = fresh();
    await signUp(email);
    const sent = await mailTo(email);
    assert.equal(sent.length, 1);
    assert.match(sent[0].subject, /^Verify/, 'the verification email');
    assert.ok(sent[0].token, 'with its link');
    // A verified account: "already have an account", to the stored address
    const before = mail.length;
    await signUp(verified.email.toUpperCase());
    await accountMail.whenIdle();
    const ex = mail.slice(before);
    assert.equal(ex.length, 1);
    assert.equal(ex[0].to, verified.email, 'the stored address, not the typed one');
    assert.match(ex[0].subject, /already have/i);
    assert.ok(ex[0].text.includes(verified.username));
    assert.match(ex[0].text, /\/lost-password/);
    assert.doesNotMatch(ex[0].text, /\/change-password\//);
    // An unverified account: a link to set its password, never a
    // verification link
    const before2 = mail.length;
    const tokens = await mongoose.connection.db.collection('verifyemails').countDocuments({ user: unverified._id });
    await signUp(unverified.email);
    await accountMail.whenIdle();
    const un = mail.slice(before2);
    assert.equal(un.length, 1);
    assert.match(un[0].subject, /already have/i);
    const link = /\/change-password\/([A-Za-z0-9_-]{43})/.exec(un[0].text);
    assert.ok(link, 'a reset link');
    const linkTokens = require(path.join(SRC, 'services', 'link-tokens'));
    assert.ok(await mongoose.connection.db.collection('lostpasswords').findOne({ uuid: linkTokens.hashOf(link[1]), user: unverified._id }));
    assert.equal(await mongoose.connection.db.collection('verifyemails').countDocuments({ user: unverified._id }), tokens, 'no verification link');
    // No account was created for any of them
    assert.equal(await fixtures.Account.countDocuments({ email: verified.email }), 1);
  });

  await t.test('sign-up: a taken username or a bad country answers the same, whatever the address', async () => {
    await clearLimits();
    const taken = { username: verified.username };
    const known = await signUp(unverified.email, taken);
    const unknown = await signUp(fresh(), taken);
    assert.equal(known.status, 409);
    assert.equal(shape(known, unverified.email), shape(unknown, 'x'));
    assert.doesNotMatch(known.text, /email/i);
    const badKnown = await signUp(verified.email, { country: 'ZZ' });
    const badUnknown = await signUp(fresh(), { country: 'ZZ' });
    assert.equal(badKnown.status, badUnknown.status);
    assert.equal(badKnown.text, badUnknown.text);
    assert.notEqual(badKnown.status, 201);
    for (const r of [known, unknown, badKnown, badUnknown]) assert.ok(r.ms >= FLOOR - 5, 'floor: ' + r.ms);
    await accountMail.whenIdle();
  });

  await t.test('sign-up with an address that has an account holds the username for a day, as a new account would take it', async () => {
    await clearLimits();
    const holds = () => mongoose.connection.db.collection('usernameholds');
    // A new address: the username is then taken
    const newName = name();
    assert.equal((await signUp(fresh(), { username: newName })).status, 201);
    const afterNew = await signUp(fresh(), { username: newName });
    // An address with an account: the same 201, and the username is then
    // taken just the same, so trying it again does not tell them apart
    const heldName = name();
    assert.equal((await signUp(verified.email, { username: heldName })).status, 201);
    const afterHeld = await signUp(fresh(), { username: heldName });
    assert.equal(afterNew.status, 409);
    assert.equal(shape(afterHeld, 'x'), shape(afterNew, 'x'));
    assert.equal(await fixtures.Account.countDocuments({ username: heldName }), 0, 'no account made');
    // The hold keeps the username only, never the address, for a day
    const doc = await holds().findOne({ username: heldName });
    assert.ok(doc, 'a hold');
    assert.ok(!JSON.stringify(doc).includes(verified.email.split('@')[0]), 'no address stored');
    assert.deepEqual(Object.keys(doc).sort(), ['_id', 'at', 'username']);
    assert.ok((await holds().indexes()).some((i) => i.expireAfterSeconds === 86400), 'removed after a day');
    // The address owner's own account is not affected: it still signs in,
    // and a hold on its own username changes nothing for it
    assert.equal((await signUp(verified.email, { username: verified.username })).status, 409);
    const agent = await fixtures.login(app, verified);
    assert.equal((await agent.get('/my-account')).status, 200);
    await accountMail.whenIdle();
  });

  await t.test('sign-up: a field that is not text is refused the same, whatever the address (JSON)', async () => {
    await clearLimits();
    const json = async (body) => {
      const start = Date.now();
      const res = await request(app).post('/new-user').set('Origin', SITE_ORIGIN).send(body);
      return { status: res.status, text: res.text, ms: Date.now() - start };
    };
    const base = (email) => ({ username: name(), email, country: 'GB', password: PASSWORD });
    for (const [field, value] of [['country', ['GB']], ['password', [PASSWORD]], ['username', [name()]], ['country', { a: 'GB' }], ['password', 12345678]]) {
      const known = await json(Object.assign(base(verified.email), { [field]: value }));
      const unknown = await json(Object.assign(base(fresh()), { [field]: value }));
      assert.equal(known.status, 400, field + ' ' + JSON.stringify(value) + ': ' + known.status);
      assert.equal(unknown.status, 400, field + ' ' + JSON.stringify(value) + ': ' + unknown.status);
      assert.equal(known.text, unknown.text, field);
      for (const r of [known, unknown]) assert.ok(r.ms >= FLOOR - 5, 'floor: ' + r.ms);
    }
    const arrayEmail = await json(base([fresh()]));
    assert.equal(arrayEmail.status, 400);
    await accountMail.whenIdle();
  });

  await t.test('sign-up: losing a race for the same address answers the same 201', async () => {
    await clearLimits();
    const email = fresh();
    const register = fixtures.Account.register;
    fixtures.Account.register = async function (account) {
      fixtures.Account.register = register;
      // Another request saved an account with the address first
      await fixtures.createUser({ email: account.email });
      const e = new Error('E11000 duplicate key error');
      e.code = 11000;
      throw e;
    };
    try {
      const r = await signUp(email);
      const plain = await signUp(fresh());
      assert.equal(r.status, 201);
      assert.equal(shape(r, email), shape(plain, plain.text.match(/\S+@example\.test/)[0]));
    } finally {
      fixtures.Account.register = register;
    }
    await accountMail.whenIdle();
  });

  await t.test('lost password: one answer for unknown, verified, unverified and shared addresses', async () => {
    await clearLimits();
    const before = mail.length;
    const cases = [fresh(), verified.email, unverified.email, shared];
    const answers = [];
    for (const email of cases) {
      const r = await post('/lost-password', { email });
      assert.ok(r.ms >= FLOOR - 5, 'floor: ' + r.ms);
      answers.push(shape(r, email));
    }
    assert.equal(answers[0].split(' ')[0], '202');
    for (const a of answers) assert.equal(a, answers[0]);
    await accountMail.whenIdle();
    const sent = mail.slice(before);
    assert.equal(sent.filter((m) => m.to === cases[0]).length, 0, 'never an address with no account');
    assert.equal(sent.filter((m) => m.to === verified.email).length, 1);
    assert.equal(sent.filter((m) => m.to === unverified.email).length, 1);
    const help = sent.filter((m) => m.to === shared);
    assert.equal(help.length, 1);
    assert.ok(help[0].text.includes(emailChange.supportEmail()), 'the support contact');
    assert.doesNotMatch(help[0].text, /change-password/);
    // A malformed address is refused, as it reveals nothing
    assert.equal((await post('/lost-password', { email: 'not-an-address' })).status, 400);
  });

  await t.test('verification resend: one answer; only an unverified account gets mail', async () => {
    await clearLimits();
    const before = mail.length;
    const cases = [fresh(), verified.email, unverified.email];
    const answers = [];
    for (const email of cases) {
      const r = await post('/verify-resend', { email });
      assert.ok(r.ms >= FLOOR - 5, 'floor: ' + r.ms);
      answers.push(shape(r, email));
    }
    assert.equal(answers[0].split(' ')[0], '202');
    for (const a of answers) assert.equal(a, answers[0]);
    await accountMail.whenIdle();
    const sent = mail.slice(before);
    assert.deepEqual(sent.map((m) => m.to), [unverified.email]);
    assert.ok(sent[0].token, 'a verification link');
  });

  await t.test('per address: one of each kind per 15 minutes, five of all kinds a day, keyed by an HMAC', async () => {
    await clearLimits();
    const before = mail.length;
    const limited = accountMail.stats.limited;
    await post('/lost-password', { email: verified.email });
    await accountMail.whenIdle();
    await post('/lost-password', { email: verified.email });
    await accountMail.whenIdle();
    assert.equal(mail.slice(before).length, 1, 'one reset email per 15 minutes');
    assert.equal(accountMail.stats.limited, limited + 1);
    const docs = await admissions().find({}).toArray();
    assert.equal(docs.length, 1);
    const plain = crypto.createHash('sha256').update(verified.email.toLowerCase()).digest('hex');
    for (const d of docs) {
      assert.ok(!JSON.stringify(d).includes(verified.email), 'no address stored');
      assert.ok(!d._id.startsWith(plain), 'not a bare hash');
      assert.ok(d._id.startsWith(accountMail.keyOf(verified.email) + '|'), 'the key and the day');
    }
    assert.ok((await admissions().indexes()).some((i) => i.expireAfterSeconds === 2 * 86400), 'removed after 2 days');
    // Four more today, of other kinds and earlier: the day's five are used
    await clearLimits();
    const now = new Date();
    const hourAgo = new Date(now.getTime() - 60 * 60 * 1000);
    await admissions().insertOne({
      _id: accountMail.keyOf(unverified.email) + '|' + now.toISOString().slice(0, 10),
      count: 4,
      signups: 0,
      last: { verify: hourAgo, 'signup-existing': hourAgo },
      at: hourAgo,
    });
    const b2 = mail.length;
    await post('/lost-password', { email: unverified.email });
    await post('/verify-resend', { email: unverified.email });
    await accountMail.whenIdle();
    assert.equal(mail.slice(b2).length, 1, 'the fifth goes, the sixth does not');
    assert.equal(accountMail.stats.limited, limited + 2);
  });

  await t.test('an email that fails for good, or is not needed, does not use up the address limits', async () => {
    await clearLimits();
    const before = mail.length;
    try {
      // A refusal the server gives before the message (not a recipient
      // refusal, which suppresses the address)
      mail.respond = (m) => (m.to === verified.email ? { outcome: 'refused', code: 554 } : { outcome: 'sent' });
      await post('/lost-password', { email: verified.email });
      await accountMail.whenIdle();
      assert.equal((await admissions().findOne({})).count, 0, 'refused: released');
      // A send that may have gone (no answer from the server) is counted,
      // and is tried again later
      await clearLimits();
      mail.respond = (m) => (m.to === verified.email ? { outcome: 'unavailable' } : { outcome: 'sent' });
      await post('/lost-password', { email: verified.email });
      await accountMail.whenIdle();
      assert.equal((await admissions().findOne({})).count, 1, 'unavailable: kept');
    } finally {
      mail.respond = () => ({ outcome: 'sent' });
      await fixtures.model('mail-message').deleteMany({ kind: 'reset', state: 'queued' });
      await clearLimits();
    }
    // Once mail goes again the person can retry at once
    await post('/lost-password', { email: verified.email });
    await accountMail.whenIdle();
    assert.equal(mail.slice(before).filter((m) => m.to === verified.email).length, 1);
  });

  await t.test('the "already have an account" email has a site-wide hourly cap', async () => {
    await clearLimits();
    const saved = accountMail.settings.existsPerHour;
    accountMail.settings.existsPerHour = 1;
    accountMail.resetSiteCount();
    try {
      const before = mail.length;
      await signUp(verified.email);
      await signUp(unverified.email);
      const other = await fixtures.createUser();
      await signUp(other.email);
      await accountMail.whenIdle();
      assert.equal(mail.slice(before).filter((m) => /already have/i.test(m.subject)).length, 1);
    } finally {
      accountMail.settings.existsPerHour = saved;
      accountMail.resetSiteCount();
    }
  });

  await t.test('the Admin statistics page counts the emails, and those not sent', async () => {
    const admin = await fixtures.login(app, await fixtures.createUser({ admin: true }));
    await require(path.join(SRC, 'services', 'admin-stats')).countAndSaveAsync();
    const page = await admin.get('/admin/analytics');
    assert.equal(page.status, 200);
    assert.match(page.text, new RegExp('Not sent: a limit per address or the site\'s hourly cap</th><td class="num">' + accountMail.stats.limited + '<'));
    // All mail by lane: sent and held back by the hourly ceiling
    const lanes = require(path.join(SRC, 'services', 'mail-budget')).shared().stats.lanes;
    assert.match(page.text, new RegExp('Account emails held back by the hourly limit</th><td class="num">' + lanes.account.refused + '<'));
    assert.match(page.text, new RegExp('Service emails held back by the hourly limit</th><td class="num">' + lanes.operational.refused + '<'));
    assert.match(page.text, /Account emails sent<\/th><td class="num">\d+</);
    assert.match(page.text, /Service emails sent<\/th><td class="num">\d+</);
  });

  legacyForm.reset();
};
