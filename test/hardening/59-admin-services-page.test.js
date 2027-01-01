'use strict';
// The OAuth services admin page (/admin/services): the clients Alexa and
// Google use to link accounts. The page never sends a client's secret to the
// browser (its last four characters at most), an edit with an empty secret
// keeps the stored one,
// keeps no inline handlers or styles, and adds, edits and deletes through
// the same requests as before. Synthetic clients only.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { app, fixtures, SRC }) => {
  const { Account, SITE_ORIGIN } = fixtures;
  const oauthModels = require(path.join(SRC, 'models', 'oauth'));
  const service = await Account.findOne({ username: process.env.MQTT_USER });
  const admin = await fixtures.login(app, service, process.env.MQTT_PASSWORD);
  const client = await fixtures.createApplication('services-page.example.test');

  await t.test('the page shows the secret masked and never sends the full secret', async () => {
    const res = await admin.get('/admin/services');
    assert.equal(res.status, 200);
    assert.match(res.text, /<h1>OAuth services<\/h1>/);
    assert.ok(res.text.includes(client.title));
    const secret = client.oauth_secret;
    assert.ok(secret.length > 8);
    assert.ok(res.text.includes('•••• ' + secret.slice(-4)), 'masked: last four characters');
    assert.ok(!res.text.includes(secret), 'the full secret is nowhere in the page');
    assert.ok(!res.text.includes(secret.slice(0, -4)), 'nor any part of it beyond the last four characters');
    assert.match(res.text, new RegExp('data-secret-set="yes" data-secret-end="' + secret.slice(-4) + '"'));
    assert.match(res.text, /<input class="form-control font-monospace" id="secret" type="text"[^>]*>/);
    assert.doesNotMatch(res.text, /id="secret"[^>]*value=/);
    assert.match(res.text, /<dt>Redirect domains<\/dt><dd translate="no">services-page\.example\.test<\/dd>/);
    assert.match(res.text, /<span class="sp ok">Secret set<\/span>/);
    // The settings sit in a closed section
    assert.match(res.text, /<details class="svc-settings">\s*<summary>Settings<\/summary>/);
  });

  await t.test('no inline handlers, styles or scripts; behaviour comes from a site script', async () => {
    const res = await admin.get('/admin/services');
    const body = res.text.slice(res.text.indexOf('id="admin-services"'), res.text.indexOf('<footer'));
    assert.doesNotMatch(body, /\son[a-z]+=|style="|<script(?![^>]*\ssrc=)/);
    assert.match(res.text, /<script src="\/static\/js\/admin-services\.js(?:\?v=[0-9a-f]{12})?"><\/script>/);
    const js = await admin.get('/static/js/admin-services.js');
    assert.equal(js.status, 200);
    for (const call of ["'/admin/services', 'PUT'", "'/admin/service/' + encodeURIComponent(id), 'POST'", "'DELETE'"]) {
      assert.ok(js.text.includes(call), call);
    }
  });

  async function stored(id, check) {
    let doc;
    for (let i = 0; i < 40; i++) {
      doc = await oauthModels.Application.findById(id);
      if (check(doc)) break;
      await new Promise((r) => setTimeout(r, 25));
    }
    return doc;
  }

  await t.test('add, edit and delete; an empty secret on edit keeps the stored one, a new one replaces it', async () => {
    const added = await admin.put('/admin/services').set('Origin', SITE_ORIGIN).send({ title: 'Page Test Client', oauth_secret: 'page-test-secret-0001', domains: ['a.example.test'] });
    assert.equal(added.status, 201);
    const id = added.body._id;
    // Neither save reply carries the secret: set and last four only
    const noSecret = (reply, secret, end) => {
      assert.ok(!JSON.stringify(reply.body).includes(secret), 'the reply carries no secret');
      assert.ok(!reply.text.includes(secret));
      assert.equal(reply.body.oauth_secret, undefined);
      assert.equal(reply.body.secret_set, true);
      assert.equal(reply.body.secret_end, end);
    };
    noSecret(added, 'page-test-secret-0001', '0001');
    assert.equal(added.body.title, 'Page Test Client');
    assert.equal((await oauthModels.Application.findById(id)).oauth_secret, 'page-test-secret-0001');

    // Empty secret: keeps the stored one, other fields change
    let res = await admin.post('/admin/service/' + id).set('Origin', SITE_ORIGIN).send({ title: 'Page Test Client 2', oauth_secret: '', domains: ['a.example.test', 'b.example.test'] });
    assert.equal(res.status, 201);
    noSecret(res, 'page-test-secret-0001', '0001');
    assert.equal(res.body.title, 'Page Test Client 2');
    let doc = await stored(id, (d) => d.title === 'Page Test Client 2');
    assert.equal(doc.title, 'Page Test Client 2');
    assert.deepEqual([...doc.domains], ['a.example.test', 'b.example.test']);
    assert.equal(doc.oauth_secret, 'page-test-secret-0001');

    // Missing secret (what the page sends for an empty field): also kept
    res = await admin.post('/admin/service/' + id).set('Origin', SITE_ORIGIN).send({ title: 'Page Test Client 3', domains: ['a.example.test'] });
    assert.equal(res.status, 201);
    doc = await stored(id, (d) => d.title === 'Page Test Client 3');
    assert.equal(doc.oauth_secret, 'page-test-secret-0001');

    // A new secret replaces it
    res = await admin.post('/admin/service/' + id).set('Origin', SITE_ORIGIN).send({ title: 'Page Test Client 3', oauth_secret: 'page-test-secret-0002', domains: ['a.example.test'] });
    assert.equal(res.status, 201);
    noSecret(res, 'page-test-secret-0002', '0002');
    assert.ok(!res.text.includes('page-test-secret-0001'));
    doc = await stored(id, (d) => d.oauth_secret === 'page-test-secret-0002');
    assert.equal(doc.oauth_secret, 'page-test-secret-0002');

    const page = await admin.get('/admin/services');
    assert.ok(page.text.includes('•••• 0002'));
    assert.ok(!page.text.includes('page-test-secret-0002'));
    assert.equal((await admin.delete('/admin/service/' + id).set('Origin', SITE_ORIGIN)).status, 200);
    assert.equal(await oauthModels.Application.findById(id), null);
  });

  await t.test('a reply for a short secret carries no characters of it', async () => {
    const added = await admin.put('/admin/services').set('Origin', SITE_ORIGIN).send({ title: 'Short Secret Client', oauth_secret: 'short-wxyz', domains: [] });
    assert.equal(added.status, 201);
    // Letters outside hex, so a generated id cannot contain them by chance
    assert.ok(!added.text.includes('short-wxyz') && !added.text.includes('wxyz'));
    assert.deepEqual([added.body.secret_set, added.body.secret_end], [true, '']);
    await oauthModels.Application.deleteOne({ _id: added.body._id });
  });

  await t.test('the edit script leaves out an empty secret and starts the field empty', async () => {
    const js = (await admin.get('/static/js/admin-services.js')).text;
    assert.match(js, /field\('secret'\)\.value = '';/);
    assert.match(js, /delete service\.oauth_secret/);
    assert.match(js, /Leave the field empty to keep the current secret \(ending ' \+ end \+ '\)\./);
    assert.doesNotMatch(js, /data-secret['"]/);
  });

  await t.test('other users cannot open it', async () => {
    const member = await fixtures.createUser();
    const agent = await fixtures.login(app, member);
    const res = await agent.get('/admin/services');
    assert.notEqual(res.status, 200);
    assert.ok(!(res.text || '').includes(client.oauth_secret));
  });
};
