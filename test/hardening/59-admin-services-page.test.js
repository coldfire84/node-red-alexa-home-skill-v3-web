'use strict';
// The OAuth services admin page (/admin/services): the clients Alexa and
// Google use to link accounts. The page shows each client's secret masked,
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

  await t.test('the table shows the secret masked, and the full secret only where the edit dialog reads it', async () => {
    const res = await admin.get('/admin/services');
    assert.equal(res.status, 200);
    assert.match(res.text, /<h1>OAuth services<\/h1>/);
    assert.ok(res.text.includes(client.title));
    const secret = client.oauth_secret;
    assert.ok(secret.length > 8);
    assert.ok(res.text.includes('•••• ' + secret.slice(-4)), 'masked: last four characters');
    // Before, the page printed the secret in the table and in an inline
    // script; now only the Edit button carries it, for the edit dialog
    assert.equal(res.text.split(secret).length - 1, 1, 'the full secret appears once');
    assert.match(res.text, new RegExp('data-secret="' + secret + '"'));
    assert.match(res.text, /<ul class="caps" translate="no"><li>services-page\.example\.test<\/li><\/ul>/);
    assert.match(res.text, /<span class="chip">Set<\/span>/);
  });

  await t.test('no inline handlers, styles or scripts; behaviour comes from a site script', async () => {
    const res = await admin.get('/admin/services');
    const body = res.text.slice(res.text.indexOf('id="admin-services"'), res.text.indexOf('<footer'));
    assert.doesNotMatch(body, /\son[a-z]+=|style="|<script(?![^>]*\ssrc=)/);
    assert.match(res.text, /<script src="\/static\/js\/admin-services\.js"><\/script>/);
    const js = await admin.get('/static/js/admin-services.js');
    assert.equal(js.status, 200);
    for (const call of ["'/admin/services', 'PUT'", "'/admin/service/' + encodeURIComponent(id), 'POST'", "'DELETE'"]) {
      assert.ok(js.text.includes(call), call);
    }
  });

  await t.test('add, edit and delete work as before', async () => {
    const added = await admin.put('/admin/services').set('Origin', SITE_ORIGIN).send({ title: 'Page Test Client', oauth_secret: 'page-test-secret-0001', domains: ['a.example.test'] });
    assert.equal(added.status, 201);
    const id = added.body._id;
    const edited = await admin.post('/admin/service/' + id).set('Origin', SITE_ORIGIN).send({ title: 'Page Test Client 2', oauth_secret: 'page-test-secret-0002', domains: ['a.example.test', 'b.example.test'] });
    assert.equal(edited.status, 201);
    let stored;
    for (let i = 0; i < 20; i++) {
      stored = await oauthModels.Application.findById(id);
      if (stored.title === 'Page Test Client 2') break;
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.equal(stored.title, 'Page Test Client 2');
    assert.deepEqual([...stored.domains], ['a.example.test', 'b.example.test']);
    const page = await admin.get('/admin/services');
    assert.ok(page.text.includes('•••• 0002'));
    assert.equal((await admin.delete('/admin/service/' + id).set('Origin', SITE_ORIGIN)).status, 200);
    assert.equal(await oauthModels.Application.findById(id), null);
  });

  await t.test('other users cannot open it', async () => {
    const member = await fixtures.createUser();
    const agent = await fixtures.login(app, member);
    const res = await agent.get('/admin/services');
    assert.notEqual(res.status, 200);
    assert.ok(!(res.text || '').includes(client.oauth_secret));
  });
};
