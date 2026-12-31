'use strict';
// Admin, Data requests (routes/admin-data-requests.js, services/
// data-requests.js): superuser only, JSON from the page with the session's
// CSRF token in the header; find by username or address in any letter
// case; download the data; delete with the username typed again. The
// deletion is the one My Account and the unused-account task make: all
// three leave the same end state. Nothing logs a username or address, and
// the request record holds the account's internal ID and no other detail
// of the person.
const assert = require('assert/strict');
const path = require('path');
const { Writable } = require('stream');
const request = require('supertest');

module.exports = async (t, { app, broker, fixtures, SRC }) => {
  const { Account, Devices, oauthModels, SITE_ORIGIN } = fixtures;
  const AlexaAuth = fixtures.model('alexa-auth');
  const Topics = fixtures.model('topics');
  const VerifyEmail = fixtures.model('verifyEmail');
  const LostPassword = fixtures.model('lostPassword');
  const AdminAudit = fixtures.model('admin-audit');
  const DeletedAccount = fixtures.model('deleted-account');
  const sessions = require(path.join(SRC, 'services', 'sessions'));
  const nodeRedClients = require(path.join(SRC, 'services', 'node-red-clients'));
  const accountDeletion = require(path.join(SRC, 'services', 'account-deletion'));
  const dataRequests = require(path.join(SRC, 'services', 'data-requests'));
  const winston = require(require.resolve('winston', { paths: [SRC] }));
  const logger = require(path.join(SRC, 'loaders', 'logger'));
  const tick = () => new Promise((resolve) => setTimeout(resolve, 10));

  const admin = await fixtures.createUser({ admin: true });
  const adminAgent = await fixtures.login(app, admin);
  const pageRes = await adminAgent.get('/admin/data-requests');
  const csrf = (/data-csrf="([^"]+)"/.exec(pageRes.text) || [])[1];
  const call = (route, body, agent = adminAgent, token = csrf) => {
    let req = agent.post('/admin/data-requests/' + route).set('Origin', SITE_ORIGIN);
    if (token) req = req.set('X-CSRF-Token', token);
    return req.send(body);
  };

  // An account with something in every store the deletion empties
  let installCount = 0;
  async function seed() {
    const u = await fixtures.createUser();
    await fixtures.createDevice(u);
    await fixtures.createDevice(u);
    await fixtures.bearerToken(u);
    const google = await fixtures.createApplication('oauth-redirect.googleusercontent.com');
    await oauthModels.RefreshToken.create({ user: u._id, application: google._id });
    const lwa = await AlexaAuth.AlexaAuthGrantCode.create({ code: 'lwa-dr-' + u._id, user: u._id, region: 'EU' });
    await AlexaAuth.AlexaAuthAccessToken.create({ token: 'lwa-dr-a-' + u._id, user: u._id, grant: lwa._id });
    await AlexaAuth.AlexaAuthRefreshToken.create({ token: 'lwa-dr-r-' + u._id, user: u._id });
    await VerifyEmail.create({ user: u._id, token: 'verify-dr-' + u._id, email: u.email });
    await LostPassword.create({ user: u._id });
    const topics = await Topics.create({ topics: ['command/' + u.username + '/#'] });
    await Account.updateOne({ _id: u._id }, { $set: { topics: topics._id } });
    const agent = await fixtures.login(app, u);
    installCount += 1;
    const install = 'install-' + installCount;
    broker.emit(
      'message',
      'availability/' + u.username + '/' + install,
      Buffer.from(JSON.stringify({ schema: 1, status: 'online', version: '0.5.2' })),
      { retain: true }
    );
    return { account: await Account.findById(u._id), agent, install };
  }

  async function endState({ account, install }) {
    const id = account._id;
    const user = { user: id };
    const topic = 'availability/' + account.username + '/' + install;
    return {
      account: await Account.countDocuments({ _id: id }),
      devices: await Devices.countDocuments({ username: account.username }),
      grantCodes: await oauthModels.GrantCode.countDocuments(user),
      accessTokens: await oauthModels.AccessToken.countDocuments(user),
      refreshTokens: await oauthModels.RefreshToken.countDocuments(user),
      alexaGrants: await AlexaAuth.AlexaAuthGrantCode.countDocuments(user),
      alexaAccess: await AlexaAuth.AlexaAuthAccessToken.countDocuments(user),
      alexaRefresh: await AlexaAuth.AlexaAuthRefreshToken.countDocuments(user),
      verifyLinks: await VerifyEmail.countDocuments(user),
      resetLinks: await LostPassword.countDocuments(user),
      topics: await Topics.countDocuments({ _id: account.topics }),
      sessions: await sessions.countForUsernameAsync(account.username),
      retainedInstalls: nodeRedClients.installTopics(account.username).length,
      availabilityCleared: broker.published.some((p) => p.topic === topic && p.message === '' && p.options.retain === true),
      deletionRecorded: Boolean(await DeletedAccount.exists({ _id: id })),
    };
  }

  await t.test('signed out: to sign-in; not a superuser: 403', async () => {
    const out = await request(app).get('/admin/data-requests');
    assert.equal(out.status, 302);
    const { agent } = await seed();
    assert.equal((await agent.get('/admin/data-requests')).status, 403);
    assert.equal((await call('find', { query: 'x' }, agent)).status, 403);
  });

  await t.test('the page is under Admin, with the menu link, and not cached', async () => {
    assert.equal(pageRes.status, 200);
    assert.match(pageRes.text, /<h1>Data requests<\/h1>/);
    assert.match(pageRes.text, /href="\/admin\/data-requests"/);
    assert.equal(pageRes.headers['cache-control'], 'no-store');
    assert.ok(csrf && csrf.length > 20);
  });

  await t.test('actions need JSON, an origin and the CSRF token in the header', async () => {
    const u = await fixtures.createUser();
    // Only the tokens this test sets
    adminAgent.csrf = false;
    const noToken = await call('find', { query: u.username }, adminAgent, null);
    assert.equal(noToken.status, 403);
    const bodyToken = await call('find', { query: u.username, _csrf: csrf }, adminAgent, null);
    assert.equal(bodyToken.status, 403);
    const wrong = await call('find', { query: u.username }, adminAgent, csrf.slice(0, -2) + 'xx');
    assert.equal(wrong.status, 403);
    const form = await adminAgent
      .post('/admin/data-requests/find')
      .set('Origin', SITE_ORIGIN)
      .set('X-CSRF-Token', csrf)
      .type('form')
      .send({ query: u.username });
    assert.equal(form.status, 415);
    const noOrigin = await adminAgent.post('/admin/data-requests/find').set('X-CSRF-Token', csrf).send({ query: u.username });
    assert.equal(noOrigin.status, 403);
    const other = await adminAgent
      .post('/admin/data-requests/delete')
      .set('Origin', fixtures.OTHER_ORIGIN)
      .set('X-CSRF-Token', csrf)
      .send({ id: String(u._id), username: u.username, email: u.email });
    assert.equal(other.status, 403);
    assert.ok(await Account.exists({ _id: u._id }));
    adminAgent.csrf = undefined;
  });

  await t.test('find by username or email address in any letter case', async () => {
    const u = await fixtures.createUser();
    for (const query of [u.username.toUpperCase(), ' ' + u.email.toUpperCase() + ' ']) {
      const res = await call('find', { query });
      assert.equal(res.status, 200);
      assert.equal(res.body.matches.length, 1, query);
      assert.equal(res.body.matches[0].id, String(u._id));
      assert.equal(res.headers['cache-control'], 'no-store');
    }
    const none = await call('find', { query: 'nobody-' + Date.now() + '@example.test' });
    assert.deepEqual(none.body, { matches: [], more: false });
    assert.equal((await call('find', { query: '' })).status, 400);
    assert.equal((await call('find', { query: { $ne: null } })).status, 400);
    assert.equal((await call('find', { query: 'x'.repeat(255) })).status, 400);
  });

  await t.test('the account page lists what is held, with counts', async () => {
    const s = await seed();
    const res = await call('detail', { id: String(s.account._id) });
    assert.equal(res.status, 200);
    const count = (name) => res.body.holds.find((h) => h.name === name).count;
    assert.equal(count('devices'), 2);
    assert.equal(count('sessions'), 1);
    assert.equal(count('availability'), 1);
    assert.equal(count('alexaEvents'), 1);
    assert.ok(res.body.kept.some((k) => k.label === 'Database backups'));
    assert.equal(res.body.account.protected, null);
    assert.equal((await call('detail', { id: 'not-an-id' })).status, 404);
  });

  await t.test('download: one JSON file, no address in its name, no secrets, a record with no details', async () => {
    const s = await seed();
    const stored = await Account.collection.findOne({ _id: s.account._id });
    const res = await call('export', { id: String(s.account._id), email: s.account.email }).buffer(true).parse((r, cb) => {
      let text = '';
      r.on('data', (c) => (text += c));
      r.on('end', () => cb(null, text));
    });
    assert.equal(res.status, 200);
    assert.match(res.headers['content-disposition'], /^attachment; filename="data-export-\d{8}-\d{4}Z\.json"$/);
    assert.ok(!res.headers['content-disposition'].includes(s.account.username));
    assert.equal(res.headers['cache-control'], 'no-store');
    const data = JSON.parse(res.body);
    assert.equal(data.account.email, s.account.email);
    assert.equal(data.linkedServices.alexaEvents.region, 'EU');
    assert.equal(data.devices.length, 2);
    for (const secret of [stored.hash, stored.salt, stored.mqttPass, 'lwa-dr-a-'])
      assert.ok(!res.body.includes(secret));
    const audit = await AdminAudit.findOne({ subject: 'data-request', action: 'export' }).sort({ at: -1 }).lean();
    assert.equal(audit.by, admin.username);
    assert.equal(audit.outcome, 'done');
    assert.equal(audit.accountId, String(s.account._id));
    // The account's internal ID, and nothing else about the person
    const text = JSON.stringify(audit);
    assert.ok(!text.includes(s.account.username) && !text.includes(s.account.email));
    assert.deepEqual(Object.keys(audit).sort(), ['_id', 'accountId', 'action', 'at', 'by', 'byId', 'outcome', 'subject']);
    assert.equal(audit.byId, String(admin._id), "the admin's own account id");
  });

  await t.test('admin and service accounts are refused', async () => {
    const other = await fixtures.createUser({ superuser: true });
    assert.equal((await call('export', { id: String(other._id), email: other.email })).status, 403);
    assert.equal((await call('delete', { id: String(other._id), username: other.username, email: other.email })).status, 403);
    assert.ok(await Account.exists({ _id: other._id }));
    const service = await Account.findOne({ username: process.env.MQTT_USER }).lean();
    if (service) assert.equal((await call('export', { id: String(service._id), email: service.email })).status, 403);
    assert.equal(dataRequests.protectedReason({ username: process.env.MQTT_USER.toUpperCase(), superuser: false }), 'service');
    const detail = await call('detail', { id: String(other._id) });
    assert.equal(detail.body.account.protected, 'admin');
  });

  await t.test('delete needs the username typed exactly', async () => {
    const u = await fixtures.createUser();
    for (const username of [undefined, '', u.username.toUpperCase(), u.username + ' ']) {
      const res = await call('delete', { id: String(u._id), username, email: u.email });
      assert.equal(res.status, 400);
    }
    assert.ok(await Account.exists({ _id: u._id }));
  });

  await t.test('My Account, the unused-account task and Data requests leave the same end state', async () => {
    const self = await seed();
    const job = await seed();
    const adminCase = await seed();
    const before = await endState(adminCase);
    assert.equal(before.devices, 2);
    assert.equal(before.sessions, 1);
    assert.equal(before.retainedInstalls, 1);

    const own = await fixtures.deleteAccount(self.agent, self.account._id);
    assert.equal(own.status, 202);

    const at = new Date();
    assert.equal(await accountDeletion.markAsync(job.account, { reason: 'inactive', at }), true);
    assert.equal(await accountDeletion.finishAsync(job.account, at), true);

    const res = await call('delete', { id: String(adminCase.account._id), username: adminCase.account.username, email: adminCase.account.email });
    assert.equal(res.status, 200);
    assert.equal(res.body.removed.find((h) => h.name === 'devices').count, 2);
    await tick();

    const states = [await endState(self), await endState(job), await endState(adminCase)];
    const expected = {
      account: 0,
      devices: 0,
      grantCodes: 0,
      accessTokens: 0,
      refreshTokens: 0,
      alexaGrants: 0,
      alexaAccess: 0,
      alexaRefresh: 0,
      verifyLinks: 0,
      resetLinks: 0,
      topics: 0,
      sessions: 0,
      retainedInstalls: 0,
      availabilityCleared: true,
      deletionRecorded: true,
    };
    assert.deepEqual(states[0], expected, 'My Account');
    assert.deepEqual(states[1], expected, 'unused-account task');
    assert.deepEqual(states[2], expected, 'Data requests');
    const reasons = await DeletedAccount.find({ _id: { $in: [self, job, adminCase].map((c) => c.account._id) } }).lean();
    assert.deepEqual(reasons.map((r) => r.reason).sort(), ['admin', 'inactive', 'self']);
    // The deleted account's browser session no longer signs in
    const after = await adminCase.agent.get('/devices');
    assert.equal(after.status, 302);
    const audit = await AdminAudit.findOne({ subject: 'data-request', action: 'delete' }).sort({ at: -1 }).lean();
    assert.equal(audit.outcome, 'done');
    assert.equal(audit.accountId, String(adminCase.account._id));
    assert.ok(!JSON.stringify(audit).includes(adminCase.account.username));
    assert.ok(!JSON.stringify(audit).includes(adminCase.account.email));
    assert.ok(res.body.recent.some((r) => r.action === 'delete'));
  });

  await t.test('an account being deleted: no download or sign-in, and the deletion can be finished', async () => {
    const s = await seed();
    const at = new Date(Date.now() - 60000);
    await Account.updateOne({ _id: s.account._id }, { $set: { deleting: { at, reason: 'self' } } });
    const detail = await call('detail', { id: String(s.account._id) });
    assert.equal(detail.body.account.status, 'deleting');
    assert.equal((await call('export', { id: String(s.account._id), email: s.account.email })).status, 409);
    const signIn = await request(app).post('/login').set('Origin', SITE_ORIGIN).type('form').send({ username: s.account.username, password: fixtures.PASSWORD });
    assert.equal(signIn.headers.location, '/login');
    const res = await call('delete', { id: String(s.account._id), username: s.account.username, email: s.account.email });
    assert.equal(res.status, 200);
    assert.equal(await Account.exists({ _id: s.account._id }), null);
    const record = await DeletedAccount.findById(s.account._id).lean();
    assert.equal(record.reason, 'self', 'the first reason stays');
    assert.equal((await call('delete', { id: String(s.account._id), username: s.account.username, email: s.account.email })).status, 404);
  });

  await t.test('an address changed since the page was shown: no download or deletion', async () => {
    const s = await seed();
    const id = String(s.account._id);
    assert.equal((await call('export', { id, email: 'other@example.test' })).status, 409);
    assert.equal((await call('export', { id })).status, 409);
    const del = await call('delete', { id, username: s.account.username, email: 'other@example.test' });
    assert.equal(del.status, 409);
    assert.ok(await Account.exists({ _id: s.account._id }));
  });

  await t.test('the request record is written first; without it nothing happens', async () => {
    const s = await seed();
    const create = AdminAudit.create;
    AdminAudit.create = async () => {
      throw new Error('write refused');
    };
    try {
      const res = await call('delete', { id: String(s.account._id), username: s.account.username, email: s.account.email });
      assert.equal(res.status, 500);
      assert.ok(await Account.exists({ _id: s.account._id }));
      assert.equal((await call('export', { id: String(s.account._id), email: s.account.email })).status, 500);
    } finally {
      AdminAudit.create = create;
    }
  });

  await t.test('a session store failure stops the deletion before the account goes', async () => {
    const s = await seed();
    const original = sessions.removeForUsernameAsync;
    sessions.removeForUsernameAsync = async () => {
      throw new Error('store down');
    };
    try {
      const res = await call('delete', { id: String(s.account._id), username: s.account.username, email: s.account.email });
      assert.equal(res.status, 500);
      const left = await Account.findById(s.account._id).lean();
      assert.ok(left && left.deleting && left.deleting.at, 'still there, marked');
    } finally {
      sessions.removeForUsernameAsync = original;
    }
    const finish = await call('delete', { id: String(s.account._id), username: s.account.username, email: s.account.email });
    assert.equal(finish.status, 200);
    assert.equal(await sessions.countForUsernameAsync(s.account.username), 0);
    const records = await AdminAudit.find({ subject: 'data-request', action: 'delete' }).sort({ at: -1 }).limit(2).lean();
    assert.deepEqual(records.map((r) => r.outcome), ['done', 'failed']);
  });

  await t.test('the broker is asked again for the account\'s retained availability messages', async () => {
    const s = await seed();
    broker.subscribed.length = 0;
    await call('delete', { id: String(s.account._id), username: s.account.username, email: s.account.email });
    assert.ok(broker.subscribed.includes('availability/' + s.account.username + '/+'));
  });

  await t.test('the find form never puts the query in a URL', () => {
    assert.match(pageRes.text, /<form id="dr-find"[^>]*method="post"/);
    assert.doesNotMatch(pageRes.text, /name="query"/);
  });

  await t.test('My Account says deleting removes all the data, in one line linking the notice', async () => {
    const { agent } = await seed();
    const page = await agent.get('/my-account');
    assert.equal(page.status, 200);
    assert.match(page.text, /This deletes your account, your devices and all your other data straight away/);
    assert.equal((page.text.match(/<section class="account-card account-delete"[\s\S]*?<\/section>/)[0].match(/<p>/g) || []).length, 1);
    // Section 7 of the notice is "How long we keep it" (pages/privacy.ejs
    // numbers the sections); this fails if the sections move
    assert.match(page.text, /href="\/privacy#section-7"/);
    const notice = await request(app).get('/privacy');
    assert.match(notice.text, /<h2 id="section-7">How long we keep it<\/h2>/);
  });

  await t.test('no username, address or exported value in the logs', async () => {
    const lines = [];
    const capture = new winston.transports.Stream({
      level: 'silly',
      format: winston.format.simple(),
      stream: new Writable({
        write(chunk, encoding, done) {
          lines.push(chunk.toString());
          done();
        },
      }),
    });
    logger.add(capture);
    try {
      // Seeded first: signing in logs the name it was given (debug)
      const s = await seed();
      const own = await seed();
      lines.length = 0;
      await call('find', { query: s.account.email });
      await call('detail', { id: String(s.account._id) });
      await call('export', { id: String(s.account._id), email: s.account.email });
      await call('delete', { id: String(s.account._id), username: s.account.username, email: s.account.email });
      const ownDeleted = await fixtures.deleteAccount(own.agent, own.account._id);
      assert.equal(ownDeleted.status, 202);
      await tick();
      const text = lines.join('\n');
      for (const value of [s.account.username, s.account.email, own.account.username, own.account.email])
        assert.ok(!text.includes(value), 'found in the logs');
    } finally {
      logger.remove(capture);
    }
  });
};
