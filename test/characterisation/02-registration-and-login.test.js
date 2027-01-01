'use strict';
// Register, verify by email token, log in and out, recover a lost password.
// From 0.60 sign-up answers the same for an address that has an account
// (201, and that address is emailed instead), and a taken username gets
// 409 with its own message instead of the general failure: deliberate
// changes (test/hardening/109-email-enumeration.test.js), so these two cases
// fail on earlier revisions.
const assert = require('assert/strict');
const request = require('supertest');

module.exports = async (t, { app, mail, fixtures }) => {
  // The sign-up form of earlier releases, kept behind the flag
  // email-first-sign-up (63-email-first-sign-up tests the new one)
  const legacyForm = require('../flags');
  legacyForm.set('email-first-sign-up', 'off');
  const { Account, SITE_ORIGIN, PASSWORD } = fixtures;
  const username = 'newuser' + Date.now().toString(36).slice(-5);
  const email = username + '@example.test';

  await t.test('register creates an unverified account and sends a verification email', async () => {
    const res = await request(app)
      .post('/new-user')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .send({ username, email, country: 'gb', password: PASSWORD });
    assert.equal(res.status, 201);
    await fixtures.mailSettled();
    const account = await Account.findOne({ username });
    assert.ok(account);
    assert.equal(account.email, email);
    assert.equal(account.country, 'GB');
    assert.equal(account.region, 'Europe');
    assert.equal(account.isVerified, false);
    assert.equal(mail.at(-1).to, email);
  });

  await t.test('register with an address in use creates nothing and answers as for a new one', async () => {
    const res = await request(app)
      .post('/new-user')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .send({ username: username + 'x', email, country: 'GB', password: PASSWORD });
    assert.equal(res.status, 201);
    await fixtures.mailSettled();
    assert.equal(await Account.countDocuments({ username: username + 'x' }), 0);
    assert.equal(await Account.countDocuments({ email }), 1);
  });

  await t.test('register rejects an existing username with 409', async () => {
    const res = await request(app)
      .post('/new-user')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .send({ username, email: 'other-' + email, country: 'GB', password: PASSWORD });
    assert.equal(res.status, 409);
    assert.equal(res.text, 'This username is taken. Choose another one.');
    assert.equal(await Account.countDocuments({ username }), 1);
  });

  await t.test('a new account is stored with its creation date', async () => {
    const stored = await Account.collection.findOne({ username });
    assert.ok(stored.created instanceof Date);
    assert.ok(Date.now() - stored.created.getTime() < 60 * 60 * 1000);
  });

  await t.test('register rejects a weak password with 400', async () => {
    const res = await request(app)
      .post('/new-user')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .send({ username: username + 'y', email: 'y' + email, country: 'GB', password: 'short' });
    assert.equal(res.status, 400);
  });

  await t.test('an unverified account cannot log in', async () => {
    const res = await request(app)
      .post('/login')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .send({ username, password: PASSWORD });
    assert.equal(res.headers.location, '/login');
  });

  await t.test('verifying with the emailed token sets the MQTT password and topics', async () => {
    const token = mail.filter((m) => m.to === email && /^Verify/.test(m.subject)).at(-1).token;
    const res = await request(app).post('/verify').set('Origin', SITE_ORIGIN).type('form').send({ token });
    assert.equal(res.status, 202);
    const account = await Account.findOne({ username });
    assert.equal(account.isVerified, true);
    assert.match(account.mqttPass, /^PBKDF2\$sha256\$901\$/);
    assert.ok(account.topics);
  });

  await t.test('login with the right password goes to /devices', async () => {
    const res = await request(app)
      .post('/login')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .send({ username, password: PASSWORD });
    assert.equal(res.status, 302);
    assert.equal(res.headers.location, '/devices');
  });

  await t.test('login by email address also works', async () => {
    const res = await request(app)
      .post('/login')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .send({ username: email, password: PASSWORD });
    assert.equal(res.headers.location, '/devices');
  });

  await t.test('logout ends the session', async () => {
    const account = await Account.findOne({ username });
    const agent = await fixtures.login(app, account);
    assert.equal((await agent.get('/devices')).status, 200);
    // GET /logout signs out on older revisions; since sign-out became a
    // POST it shows a page whose button posts the form
    const page = await agent.get('/logout');
    const form = /<form method="post" action="\/logout">[\s\S]*?name="_csrf" value="([^"]+)"/.exec(page.text || '');
    if (form) {
      await agent.post('/logout').set('Origin', SITE_ORIGIN).type('form').send({ _csrf: form[1] });
    }
    assert.equal((await agent.get('/devices')).status, 302);
  });

  await t.test('lost password: emailed token resets the password and keeps MQTT in step', async () => {
    const res = await request(app).post('/lost-password').set('Origin', SITE_ORIGIN).type('form').send({ email });
    assert.equal(res.status, 202);
    await fixtures.mailSettled();
    const token = mail.at(-1).token;
    const newPassword = 'Brand-New-Password-7';
    const change = await request(app)
      .post('/change-password')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .send({ token, email, password: newPassword });
    assert.equal(change.status, 202);
    const account = await Account.findByUsername(username, true);
    assert.equal(account.mqttPass, 'PBKDF2$sha256$901$' + account.salt + '$' + account.hash);
    await fixtures.login(app, account, newPassword);
  });
  await t.test('login with the wrong password returns to /login (run last: failed attempts delay the next login)', async () => {
    const res = await request(app)
      .post('/login')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .send({ username, password: 'Wrong-Password-99' });
    assert.equal(res.headers.location, '/login');
  });
  legacyForm.reset();
};
