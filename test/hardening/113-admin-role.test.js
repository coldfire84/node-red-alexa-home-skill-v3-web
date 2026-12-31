'use strict';
// The admin role (services/admin-role.js, docs/operations/admin-role.md).
// The Admin pages are for admin accounts (admin true, set by
// scripts/grant-admin.js) and, until the first admin signs in, for the
// service account. A superuser flag on any other account gives nothing.
// Admin and service accounts have no devices, links or broker password,
// and are refused by the device pages, the device APIs and account
// linking. Ordinary accounts are not affected.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

const ALEXA_REDIRECT = 'https://pitangui.amazon.com/api/skill/link/M2AAAAAAAAAAAA';
const NEW_PASSWORD = 'Another-Horse-42';

const ADMIN_PAGES = [
  '/admin/users',
  '/admin/analytics',
  '/admin/services',
  '/admin/user-devices',
  '/admin/resend',
  '/admin/tasks',
  '/admin/data-requests',
];

function formFields(html) {
  const form = /<form action="\/auth\/finish" method="post">([\s\S]*?)<\/form>/.exec(html);
  assert.ok(form, 'the sign-in form');
  const fields = {};
  for (const m of form[1].matchAll(/<input\b[^>]*>/g)) {
    const name = /\sname="([^"]*)"/.exec(m[0]);
    const value = /\svalue="([^"]*)"/.exec(m[0]);
    if (name) fields[name[1]] = value ? value[1].replace(/&amp;/g, '&') : '';
  }
  return fields;
}

module.exports = async (t, { app, fixtures, SRC }) => {
  const { Account, SITE_ORIGIN, PASSWORD, oauthModels } = fixtures;
  const adminRole = require(path.join(SRC, 'services', 'admin-role'));
  const LostPassword = require(path.join(SRC, 'models', 'lostPassword'));
  const service = await Account.findOne({ username: process.env.MQTT_USER }).lean();
  const SERVICE_PASSWORD = process.env.MQTT_PASSWORD;
  const settings = () => Account.db.collection('settings');

  const signIn = (account, password = PASSWORD) =>
    request(app).post('/login').set('Origin', SITE_ORIGIN).type('form').send({ username: account.username, password });
  const agentFor = async (account, password = PASSWORD) => {
    const agent = fixtures.withAdminToken(request.agent(app));
    const res = await agent.post('/login').set('Origin', SITE_ORIGIN).type('form').send({ username: account.username, password });
    return { agent, res };
  };
  const html = (agent, url) => agent.get(url).set('Accept', 'text/html');
  const brokerFields = async (id) => {
    const a = await Account.findById(id).select('password mqttPass superuser').lean();
    return { password: a.password, mqttPass: a.mqttPass, superuser: a.superuser === true };
  };
  const alexa = await fixtures.createApplication('pitangui.amazon.com', [ALEXA_REDIRECT]);
  const startUrl =
    '/auth/start?client_id=' + alexa.oauth_id + '&response_type=code&scope=access_devices&state=s1&redirect_uri=' + encodeURIComponent(ALEXA_REDIRECT);
  const exchange = (fields) =>
    request(app)
      .post('/auth/exchange')
      .type('form')
      .send(Object.assign({ client_id: String(alexa.oauth_id), client_secret: alexa.oauth_secret }, fields));
  // The consent page, then the sign-in on it: the finish answer
  const finishAs = async (account) => {
    const browser = request.agent(app);
    const page = await browser.get(startUrl);
    assert.equal(page.status, 200);
    return browser
      .post('/auth/finish')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .send(Object.assign(formFields(page.text), { username: account.username, password: PASSWORD }));
  };

  const ordinary = await fixtures.createUser();
  const legacy = await fixtures.createUser();
  await Account.updateOne({ _id: legacy._id }, { $set: { superuser: true } });

  // Before any admin has signed in (just after the deploy)
  const before = await agentFor(service, SERVICE_PASSWORD);

  await t.test('before an admin signs in, the service account signs in to Admin, Service analytics', async () => {
    assert.equal(before.res.status, 302);
    assert.equal(before.res.headers.location, '/admin/analytics');
    for (const url of ADMIN_PAGES) assert.equal((await html(before.agent, url)).status, 200, url);
    assert.equal(await settings().countDocuments({ _id: 'admin-cutover' }), 0, 'still open');
  });

  await t.test('the service account has no devices and no device APIs', async () => {
    const page = await html(before.agent, '/devices');
    assert.equal(page.status, 403);
    assert.match(page.text, /Admin and service accounts cannot have devices or link to Alexa or Google\./);
    assert.equal((await before.agent.put('/devices').set('Origin', SITE_ORIGIN).send({})).status, 403);
    const basic = await request(app).get('/api/v1/devices').set('Authorization', fixtures.basicAuth(service, SERVICE_PASSWORD));
    assert.equal(basic.status, 401);
  });

  await t.test('ordinary and legacy superuser accounts are refused on every Admin page', async () => {
    for (const account of [ordinary, legacy]) {
      const { agent, res } = await agentFor(account);
      assert.equal(res.headers.location, '/devices', 'they land on My Devices');
      for (const url of ADMIN_PAGES) assert.equal((await html(agent, url)).status, 403, url);
      assert.equal((await agent.post('/admin/user/' + ordinary._id + '/false').set('Origin', SITE_ORIGIN)).status, 403);
      // A legacy superuser keeps its own devices
      assert.equal((await html(agent, '/devices')).status, 200);
    }
    assert.equal((await Account.findById(ordinary._id).lean()).active, true, 'nothing changed');
  });

  const admin = await fixtures.createUser({ admin: true });
  let asAdmin;

  await t.test('an admin account has no broker password and lands on Admin, Service analytics; its sign-in ends the cutover', async () => {
    assert.deepEqual(await brokerFields(admin._id), { password: '', mqttPass: '', superuser: false });
    const signedIn = await agentFor(admin);
    asAdmin = signedIn.agent;
    assert.equal(signedIn.res.headers.location, '/admin/analytics');
    const ended = await settings().findOne({ _id: 'admin-cutover' });
    assert.ok(ended && ended.endedAt instanceof Date, 'the end is stored');
    for (const url of ADMIN_PAGES) assert.equal((await html(asAdmin, url)).status, 200, url);
  });

  await t.test('after the cutover the service account cannot sign in, and its open session ends', async () => {
    const res = await before.agent.get('/admin/users').set('Accept', 'text/html');
    assert.notEqual(res.status, 200);
    assert.equal((await html(before.agent, '/my-account')).status, 302, 'signed out');
    const again = await signIn(service, SERVICE_PASSWORD);
    assert.equal(again.status, 302);
    assert.match(again.headers.location, /\/login$/);
    // Ending the cutover again changes nothing
    const first = (await settings().findOne({ _id: 'admin-cutover' })).endedAt.getTime();
    await adminRole.endCutoverAsync('test');
    assert.equal((await settings().findOne({ _id: 'admin-cutover' })).endedAt.getTime(), first);
    assert.equal(await settings().countDocuments({ _id: 'admin-cutover' }), 1);
  });

  await t.test('an admin account is refused on My Devices, the device changes and the device APIs; an ordinary one is not', async () => {
    assert.equal((await html(asAdmin, '/devices')).status, 403);
    assert.equal((await asAdmin.put('/devices').set('Origin', SITE_ORIGIN).send({})).status, 403);
    assert.equal((await asAdmin.post('/device/' + '0'.repeat(24)).set('Origin', SITE_ORIGIN).send({})).status, 403);
    const adminToken = await fixtures.bearerToken(admin);
    assert.equal((await request(app).get('/api/v1/devices').set('Authorization', 'Bearer ' + adminToken)).status, 401);
    assert.equal((await request(app).get('/api/v1/devices').set('Authorization', fixtures.basicAuth(admin))).status, 401);
    const userToken = await fixtures.bearerToken(ordinary);
    assert.equal((await request(app).get('/api/v1/devices').set('Authorization', 'Bearer ' + userToken)).status, 200);
    assert.equal((await request(app).get('/api/v1/devices').set('Authorization', fixtures.basicAuth(ordinary))).status, 200);
  });

  await t.test('an admin account cannot link to Alexa or Google; an ordinary one can', async () => {
    const start = await asAdmin.get(startUrl);
    assert.equal(start.status, 403);
    assert.doesNotMatch(start.text, /action="\/auth\/finish"/);
    const codes = await oauthModels.GrantCode.countDocuments({ user: admin._id });
    const refused = await finishAs(admin);
    assert.equal(refused.status, 403);
    assert.equal(await oauthModels.GrantCode.countDocuments({ user: admin._id }), codes, 'no code');
    const linked = await finishAs(ordinary);
    assert.equal(linked.status, 302);
    const code = new URL(linked.headers.location).searchParams.get('code');
    assert.ok(code);
    // An account that became an admin after its code was issued: no tokens
    await Account.updateOne({ _id: ordinary._id }, { $set: { admin: true } });
    try {
      const res = await exchange({ grant_type: 'authorization_code', code, redirect_uri: ALEXA_REDIRECT });
      assert.equal(res.status, 400);
      assert.equal(res.body.error, 'invalid_grant');
    } finally {
      await Account.updateOne({ _id: ordinary._id }, { $unset: { admin: '' } });
    }
    const again = await finishAs(ordinary);
    const ok = await exchange({ grant_type: 'authorization_code', code: new URL(again.headers.location).searchParams.get('code'), redirect_uri: ALEXA_REDIRECT });
    assert.equal(ok.status, 200);
    await Account.updateOne({ _id: ordinary._id }, { $set: { admin: true } });
    try {
      const refresh = await exchange({ grant_type: 'refresh_token', refresh_token: ok.body.refresh_token });
      assert.equal(refresh.status, 400);
      assert.equal(refresh.body.error, 'invalid_grant');
    } finally {
      await Account.updateOne({ _id: ordinary._id }, { $unset: { admin: '' } });
    }
    const refreshed = await exchange({ grant_type: 'refresh_token', refresh_token: ok.body.refresh_token });
    assert.equal(refreshed.status, 200);
  });

  await t.test('a password change or reset writes no broker password for an admin account; an ordinary one gets one', async () => {
    const changed = await asAdmin.post('/change-password').set('Origin', SITE_ORIGIN).send({ currentPassword: PASSWORD, password: NEW_PASSWORD });
    assert.equal(changed.status, 202);
    assert.deepEqual(await brokerFields(admin._id), { password: '', mqttPass: '', superuser: false });
    // The signed-in change keeps this session
    assert.equal((await asAdmin.get('/admin/users')).status, 200);
    const revisionOf = async (id) => (await Account.findById(id).lean()).passwordRevision || 0;
    const link = await LostPassword.create({ uuid: require('crypto').randomBytes(21).toString('hex'), user: admin._id, passwordRevision: await revisionOf(admin._id) });
    const reset = await request(app).post('/change-password').set('Origin', SITE_ORIGIN).send({ token: link.uuid, password: PASSWORD });
    assert.equal(reset.status, 202);
    assert.deepEqual(await brokerFields(admin._id), { password: '', mqttPass: '', superuser: false });
    // A reset ends the admin's sessions: sign in again
    assert.equal((await asAdmin.get('/admin/users')).status, 302);
    asAdmin = (await agentFor(admin)).agent;
    const user = await fixtures.createUser();
    const userLink = await LostPassword.create({ uuid: require('crypto').randomBytes(21).toString('hex'), user: user._id, passwordRevision: 0 });
    assert.equal((await request(app).post('/change-password').set('Origin', SITE_ORIGIN).send({ token: userLink.uuid, password: NEW_PASSWORD })).status, 202);
    const fields = await brokerFields(user._id);
    assert.match(fields.mqttPass, /^PBKDF2\$sha256\$901\$/);
    assert.equal(fields.password, fields.mqttPass);
  });

  await t.test('enabling an admin account on Admin gives it no broker password; neither an admin nor the service account can be disabled there', async () => {
    const other = await fixtures.createUser({ admin: true });
    assert.equal((await asAdmin.post('/admin/user/' + other._id + '/false').set('Origin', SITE_ORIGIN)).status, 400);
    assert.equal((await asAdmin.post('/admin/user/' + admin._id + '/false').set('Origin', SITE_ORIGIN)).status, 400, 'not itself');
    assert.equal((await Account.findById(admin._id).lean()).active, true);
    await Account.updateOne({ _id: other._id }, { $set: { active: false } });
    assert.equal((await asAdmin.post('/admin/user/' + other._id + '/true').set('Origin', SITE_ORIGIN)).status, 200);
    assert.deepEqual(await brokerFields(other._id), { password: '', mqttPass: '', superuser: false });
    assert.equal((await asAdmin.post('/admin/user/' + service._id + '/false').set('Origin', SITE_ORIGIN)).status, 400);
    assert.equal((await Account.findById(service._id).lean()).active, true);
  });

  await t.test('start-up gives admin accounts back an empty broker password and no superuser flag; nothing else changes', async () => {
    const rolledBack = await fixtures.createUser({ admin: true });
    await Account.updateOne({ _id: rolledBack._id }, { $set: { superuser: true, password: 'PBKDF2$sha256$901$a$b', mqttPass: 'PBKDF2$sha256$901$a$b' } });
    const serviceBefore = await brokerFields(service._id);
    const legacyBefore = await brokerFields(legacy._id);
    const ordinaryBefore = await brokerFields(ordinary._id);
    await adminRole.cleanAdminAccountsAsync();
    assert.deepEqual(await brokerFields(rolledBack._id), { password: '', mqttPass: '', superuser: false });
    assert.deepEqual(await brokerFields(service._id), serviceBefore, 'the service account keeps its broker login');
    assert.deepEqual(await brokerFields(legacy._id), legacyBefore);
    assert.deepEqual(await brokerFields(ordinary._id), ordinaryBefore);
    assert.equal((await Account.findById(service._id).lean()).type, 'service');
  });

  await t.test('an admin cannot change the service account or a superuser; it can change an ordinary account', async () => {
    const token = await fixtures.csrfToken(asAdmin);
    const save = (id, email) =>
      asAdmin.post('/account/' + id).set('Origin', SITE_ORIGIN).set('X-CSRF-Token', token).send({ email, country: 'GB' });
    for (const target of [service, legacy]) {
      const before = await Account.findById(target._id).lean();
      const res = await save(target._id, 'taken-' + Date.now() + '@new.example');
      assert.equal(res.status, 403);
      const after = await Account.findById(target._id).lean();
      assert.equal(after.email, before.email, 'address unchanged');
      assert.equal(after.emailChange, before.emailChange);
    }
    const plain = await fixtures.createUser();
    const res = await save(plain._id, plain.email);
    assert.equal(res.status, 201);
  });

  await t.test('the service account gets no password reset link, even with a verified address', async () => {
    const address = 'svc-' + Date.now() + '@new.example';
    await Account.updateOne({ _id: service._id }, { $set: { email: address, isVerified: true } });
    try {
      const res = await request(app).post('/lost-password').set('Origin', SITE_ORIGIN).type('form').send({ email: address });
      assert.equal(res.status, 202);
      await fixtures.mailSettled();
      assert.equal(await LostPassword.countDocuments({ user: service._id }), 0);
      // An ordinary account still gets one
      const user = await fixtures.createUser();
      await request(app).post('/lost-password').set('Origin', SITE_ORIGIN).type('form').send({ email: user.email });
      await fixtures.mailSettled();
      assert.equal(await LostPassword.countDocuments({ user: user._id }), 1);
    } finally {
      await Account.updateOne({ _id: service._id }, { $set: { email: service.email || '' } });
    }
  });

  await t.test('an admin account with the superuser flag as well is not an admin', async () => {
    const both = await fixtures.createUser({ admin: true });
    await Account.updateOne({ _id: both._id }, { $set: { superuser: true } });
    const { agent } = await agentFor(both);
    assert.equal((await html(agent, '/admin/users')).status, 403);
    assert.equal((await html(agent, '/devices')).status, 403, 'and still has no devices');
    await Account.deleteOne({ _id: both._id });
  });

  await t.test('the role checks', async () => {
    assert.equal(adminRole.isAdmin({ admin: true, username: 'x' }), true);
    assert.equal(adminRole.isAdmin({ admin: true, superuser: true, username: 'x' }), false);
    assert.equal(adminRole.isAdmin({ superuser: true, username: 'x' }), false);
    assert.equal(adminRole.isAdmin({ admin: true, type: 'service', username: 'x' }), false);
    assert.equal(adminRole.isAdmin(Object.assign({}, service)), false, 'the cutover has ended');
    assert.equal(adminRole.isAdmin(null), false);
    assert.equal(adminRole.isOperator({ username: 'x' }), false);
    assert.equal(adminRole.isOperator({ superuser: true, username: 'x' }), false);
    assert.equal(adminRole.isOperator({ type: 'service', username: 'x' }), true);
    assert.equal(adminRole.isOperator({ username: process.env.MQTT_USER }), true);
  });
};
