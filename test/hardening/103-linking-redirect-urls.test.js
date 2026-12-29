'use strict';
// Account linking starts only for a redirect URL registered for the client.
// Each client has an exact list of redirect URLs, kept on Admin, Services:
// a redirect_uri must be one of them, character for character. A client
// whose list is still empty falls back to its redirect hosts, https only,
// and every such start is logged so the list can be filled in.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

const VENDOR = 'https://layla.amazon.com/api/skill/link/M2REDIRECTTEST';

module.exports = async (t, { app, fixtures, SRC }) => {
  const { Account, SITE_ORIGIN } = fixtures;
  const oauthModels = require(path.join(SRC, 'models', 'oauth'));
  const logger = require(path.join(SRC, 'loaders', 'logger'));
  const start = (application, redirect) =>
    request(app).get(
      '/auth/start?client_id=' +
        application.oauth_id +
        '&response_type=code&scope=access_devices&state=s1&redirect_uri=' +
        encodeURIComponent(redirect)
    );
  async function logged(fn) {
    const lines = [];
    const real = logger.log;
    logger.log = function (level, message, ...rest) {
      lines.push(level + ' ' + message);
      return real.call(this, level, message, ...rest);
    };
    try {
      return { result: await fn(), lines };
    } finally {
      logger.log = real;
    }
  }

  await t.test('with a list, only a listed URL starts linking, exactly as written', async () => {
    const application = await fixtures.createApplication('layla.amazon.com', [
      VENDOR,
      'https://pitangui.amazon.com/api/skill/link/M2REDIRECTTEST',
    ]);
    assert.equal((await start(application, VENDOR)).status, 200);
    assert.equal((await start(application, 'https://pitangui.amazon.com/api/skill/link/M2REDIRECTTEST')).status, 200);
    for (const redirect of [
      'https://layla.amazon.com/api/skill/link/OTHER',
      'https://layla.amazon.com/some/other/path',
      VENDOR + '/',
      VENDOR + '?x=1',
      'http://layla.amazon.com/api/skill/link/M2REDIRECTTEST',
      'https://LAYLA.amazon.com/api/skill/link/M2REDIRECTTEST',
      'https://layla.amazon.com:443/api/skill/link/M2REDIRECTTEST',
    ]) {
      const res = await start(application, redirect);
      assert.equal(res.status, 400, redirect);
      assert.equal(res.headers.location, undefined, redirect);
    }
  });

  await t.test('with an empty list, an https address on a redirect host starts and is logged', async () => {
    const application = await fixtures.createApplication('layla.amazon.com');
    const { result, lines } = await logged(() => start(application, VENDOR));
    assert.equal(result.status, 200);
    const warnings = lines.filter((l) => l.startsWith('warn') && /host only/.test(l));
    assert.equal(warnings.length, 1, 'one warning per start: ' + lines.join(' | '));
    assert.ok(warnings[0].includes(application.title), 'names the client');
  });

  await t.test('with an empty list, http and other schemes are refused', async () => {
    const application = await fixtures.createApplication('layla.amazon.com');
    for (const redirect of ['http://layla.amazon.com/api/skill/link/M2REDIRECTTEST', 'ftp://layla.amazon.com/x']) {
      const res = await start(application, redirect);
      assert.equal(res.status, 400, redirect);
      assert.equal(res.headers.location, undefined, redirect);
    }
  });

  const service = await Account.findOne({ username: process.env.MQTT_USER });
  const admin = await fixtures.login(app, service, process.env.MQTT_PASSWORD);
  const stored = async (id) => (await oauthModels.Application.findById(id).lean()) || {};

  await t.test('Admin, Services edits the list; the redirect hosts stay as they are', async () => {
    const application = await fixtures.createApplication('layla.amazon.com');
    const res = await admin
      .post('/admin/service/' + application._id)
      .set('Origin', SITE_ORIGIN)
      .send({ title: application.title, redirect_uris: ['  ' + VENDOR + '  ', '', VENDOR, 'https://alexa.amazon.co.jp/api/skill/link/M2REDIRECTTEST'] });
    assert.equal(res.status, 201);
    const doc = await stored(application._id);
    assert.deepEqual(doc.redirect_uris, [VENDOR, 'https://alexa.amazon.co.jp/api/skill/link/M2REDIRECTTEST']);
    assert.deepEqual(doc.domains, ['layla.amazon.com'], 'domains unchanged when not sent');
    assert.equal(doc.oauth_secret, application.oauth_secret);
    assert.equal((await start(application, VENDOR)).status, 200);
    assert.equal((await start(application, 'https://layla.amazon.com/api/skill/link/OTHER')).status, 400);
    // Emptying the list goes back to the host match
    const cleared = await admin.post('/admin/service/' + application._id).set('Origin', SITE_ORIGIN).send({ title: application.title, redirect_uris: [] });
    assert.equal(cleared.status, 201);
    assert.deepEqual((await stored(application._id)).redirect_uris, []);
    assert.equal((await start(application, 'https://layla.amazon.com/api/skill/link/OTHER')).status, 200);
  });

  await t.test('an entry with capitals in the host or the default port is refused, not rewritten', async () => {
    const application = await fixtures.createApplication('layla.amazon.com', [VENDOR]);
    for (const [bad, hint] of [
      ['https://Layla.Amazon.COM/api/skill/link/M2Case', /lower case/],
      ['https://layla.amazon.com:443/api/skill/link/M2Case', /:443/],
      ['https://layla.amazon.com:443', /:443/],
      ['https://layla.amazon.com:/api/skill/link/M2Case', /port/],
    ]) {
      const res = await admin.post('/admin/service/' + application._id).set('Origin', SITE_ORIGIN).send({ title: application.title, redirect_uris: [bad] });
      assert.equal(res.status, 400, bad);
      assert.ok(res.text.includes(bad), 'names the entry: ' + bad);
      assert.match(res.text, hint, bad);
      assert.deepEqual((await stored(application._id)).redirect_uris, [VENDOR], 'nothing saved: ' + bad);
    }
    const kept = ['https://layla.amazon.com/api/skill/link/M2Case', 'https://a.example.test:8443/Cb?x=Y'];
    const res = await admin.post('/admin/service/' + application._id).set('Origin', SITE_ORIGIN).send({ title: application.title, redirect_uris: kept });
    assert.equal(res.status, 201);
    assert.deepEqual((await stored(application._id)).redirect_uris, kept, 'stored exactly as entered');
    assert.equal((await start(application, 'https://layla.amazon.com/api/skill/link/M2Case')).status, 200);
  });

  await t.test('entries must be absolute https URLs with no fragment, wildcard or spaces', async () => {
    const application = await fixtures.createApplication('layla.amazon.com', [VENDOR]);
    for (const bad of [
      'http://layla.amazon.com/api/skill/link/X',
      '/api/skill/link/X',
      'layla.amazon.com/api/skill/link/X',
      'https://layla.amazon.com/api/skill/link/X#frag',
      'https://*.amazon.com/api/skill/link/X',
      'https://layla.amazon.com/api/skill/link/*',
      'https://layla.amazon.com/api/skill link/X',
      'https://user:pw@layla.amazon.com/x',
      'HTTPS://layla.amazon.com/x',
      'javascript:alert(1)',
    ]) {
      const res = await admin.post('/admin/service/' + application._id).set('Origin', SITE_ORIGIN).send({ title: application.title, redirect_uris: [VENDOR, bad] });
      assert.equal(res.status, 400, bad);
      assert.ok(res.text.includes(bad.trim()), 'names the entry: ' + bad);
      assert.deepEqual((await stored(application._id)).redirect_uris, [VENDOR], 'nothing saved: ' + bad);
    }
    const created = await admin.put('/admin/services').set('Origin', SITE_ORIGIN).send({ title: 'Bad Redirect Client', domains: ['a.example.test'], redirect_uris: ['http://a.example.test/cb'] });
    assert.equal(created.status, 400);
    assert.equal(await oauthModels.Application.countDocuments({ title: 'Bad Redirect Client' }), 0);
    const good = await admin.put('/admin/services').set('Origin', SITE_ORIGIN).send({ title: 'Good Redirect Client', domains: ['a.example.test'], redirect_uris: ['https://a.example.test/cb'] });
    assert.equal(good.status, 201);
    assert.deepEqual((await stored(good.body._id)).redirect_uris, ['https://a.example.test/cb']);
    await oauthModels.Application.deleteOne({ _id: good.body._id });
  });

  await t.test('only a superuser can change the list', async () => {
    const application = await fixtures.createApplication('layla.amazon.com', [VENDOR]);
    const member = await fixtures.login(app, await fixtures.createUser());
    const res = await member.post('/admin/service/' + application._id).set('Origin', SITE_ORIGIN).send({ title: application.title, redirect_uris: ['https://evil.example/cb'] });
    assert.notEqual(res.status, 201);
    assert.deepEqual((await stored(application._id)).redirect_uris, [VENDOR]);
  });

  await t.test('the Services page shows each list, and says when a client matches by host only', async () => {
    const listed = await fixtures.createApplication('listed.example.test', ['https://listed.example.test/cb/1']);
    const hostOnly = await fixtures.createApplication('host-only.example.test');
    const page = await admin.get('/admin/services');
    assert.equal(page.status, 200);
    assert.match(page.text, /<th scope="col">Redirect URLs<\/th>/);
    assert.ok(page.text.includes('<li>https://listed.example.test/cb/1</li>'));
    const row = (title) => page.text.slice(page.text.indexOf('>' + title + '<'), page.text.indexOf('</tr>', page.text.indexOf('>' + title + '<')));
    assert.match(row(hostOnly.title), /<span class="chip chip-review">Host match only<\/span>/);
    assert.doesNotMatch(row(listed.title), /Host match only/);
    assert.match(page.text, /<textarea class="form-control font-monospace" id="redirectUris"/);
    const js = (await admin.get('/static/js/admin-services.js')).text;
    assert.match(js, /redirect_uris: field\('redirectUris'\)\.value\.split\('\\n'\)/);
  });
};
