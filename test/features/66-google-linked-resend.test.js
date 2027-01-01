'use strict';
// Sync devices to Alexa and Google, for every Google-linked account
// (services/admin-resend.js kind google-linked): every account whose
// active services include Google, with no activity window, is sent a
// Request Sync and nothing else, at the same pace, with failures kept for
// Retry failed. It is run once after a release that adds devices or
// traits for Google, so Google asks each account for its device list.
const assert = require('assert/strict');
const path = require('path');
const crypto = require('crypto');
const platformFakes = require('../platform-fakes');

const DAY = 24 * 60 * 60 * 1000;

module.exports = async (t, { app, fixtures, SRC }) => {
  const fakes = platformFakes(SRC);
  const homegraph = require(path.join(SRC, 'services', 'homegraph'));
  const lists = require(path.join(SRC, 'services', 'resend-device-lists'));
  const resend = require(path.join(SRC, 'services', 'admin-resend'));
  const ResendRun = require(path.join(SRC, 'models', 'resend-run'));
  const { Account, SITE_ORIGIN } = fixtures;
  const GOOGLE_TOKEN = 'https://accounts.google.com/o/oauth2/token';
  const REQUEST_SYNC = 'https://homegraph.googleapis.com/v1/devices:requestSync';
  const { privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });

  const admin = await fixtures.createUser();
  await Account.updateOne({ _id: admin._id }, { $set: { admin: true } });
  const agent = await fixtures.login(app, admin);
  const post = (url, body) => agent.post(url).set('Origin', SITE_ORIGIN).send(body || {});
  const linked = async (services, daysAgo) => {
    const user = await fixtures.createUser({ activeServices: services });
    await fixtures.createDevice(user, { state: { power: 'ON', time: new Date(Date.now() - daysAgo * DAY).toISOString() } });
    return user;
  };
  const realLinked = lists.googleLinkedAccountIdsAsync;

  await resend.whenDone();
  resend.resetForTests();
  await ResendRun.deleteMany({});
  fakes.install();
  homegraph.setServiceAccount({ client_email: 'sa@test.iam.gserviceaccount.test', private_key: privateKey });
  try {
    const dormant = await linked(['Google'], 60);
    const both = await linked(['Amazon', 'Google'], 1);
    const alexaOnly = await linked(['Amazon'], 1);

    await t.test('the selection: every account with Google active, used or not', async () => {
      const ids = await realLinked(100000);
      assert.ok(ids.includes(String(dormant._id)));
      assert.ok(ids.includes(String(both._id)));
      assert.ok(!ids.includes(String(alexaOnly._id)));
      assert.deepEqual(ids, [...ids].sort());
      assert.equal((await realLinked(1)).length, 2, 'at most one more than the cap is read');
    });

    // Only the accounts of this test
    lists.googleLinkedAccountIdsAsync = async () => [String(dormant._id), String(both._id)].sort();

    let failing = String(dormant._id);
    fakes.on(GOOGLE_TOKEN, { status: 200, data: { access_token: 'ya29.fake', expires_in: 3600 } });
    fakes.on(REQUEST_SYNC, (call) => (call.data.agentUserId === failing ? { status: 503, data: {} } : { status: 200, data: {} }));

    await t.test('a test run counts Google only, and the run sends Request Sync only', async () => {
      const dry = await post('/admin/resend/dry-run', { kind: 'google-linked' });
      assert.equal(dry.status, 200, dry.text);
      const p = dry.body.status.preview;
      assert.equal(p.kind, 'google-linked');
      assert.equal(p.figures.toSend, 2);
      assert.equal(p.figures.google, 2);
      assert.equal(p.figures.alexa, 0);
      fakes.calls.length = 0;
      const started = await post('/admin/resend/start', { previewId: p.id, toSend: p.figures.toSend });
      assert.equal(started.status, 200, started.text);
      await resend.whenDone();
      const status = (await agent.get('/admin/resend/status')).body.status;
      assert.equal(status.run.kind, 'google-linked');
      assert.equal(status.run.state, 'finished');
      assert.equal(status.run.counts.googleSent, 1);
      assert.equal(status.run.counts.alexaSent, 0);
      assert.equal(status.run.counts.failed, 1);
      assert.equal(status.run.failedAccounts, 1);
      const urls = fakes.calls.map((c) => c.url);
      const synced = new Set(fakes.calls.filter((c) => c.url === REQUEST_SYNC).map((c) => c.data.agentUserId));
      assert.deepEqual([...synced].sort(), [String(dormant._id), String(both._id)].sort());
      assert.ok(urls.every((u) => u === REQUEST_SYNC || u === GOOGLE_TOKEN), 'nothing sent to Alexa');
    });

    await t.test('Retry failed sends the failed account again', async () => {
      failing = null;
      const dry = await post('/admin/resend/dry-run', { kind: 'retry' });
      assert.equal(dry.status, 200, dry.text);
      const p = dry.body.status.preview;
      assert.equal(p.figures.toSend, 1);
      assert.equal(p.figures.google, 1);
      await post('/admin/resend/start', { previewId: p.id, toSend: p.figures.toSend });
      await resend.whenDone();
      const status = (await agent.get('/admin/resend/status')).body.status;
      assert.equal(status.run.counts.googleSent, 1);
      assert.equal(status.run.failedAccounts, 0);
    });

    await t.test('the page offers the Google-linked test run', async () => {
      const page = (await agent.get('/admin/resend')).text;
      assert.match(page, /data-dry-run="google-linked"/);
    });
  } finally {
    lists.googleLinkedAccountIdsAsync = realLinked;
    homegraph.setServiceAccount(null);
    fakes.restore();
    await resend.whenDone();
    resend.resetForTests();
    await ResendRun.deleteMany({});
  }
};
