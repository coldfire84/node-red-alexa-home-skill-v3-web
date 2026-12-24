'use strict';
// Behaviour the dependency upgrades must keep: stored data written by the
// earlier libraries (passwords, counters), robots.txt, query filters and
// requests without a body
const assert = require('assert/strict');
const request = require('supertest');

// Written by passport-local-mongoose 7 with the account options (12-byte
// salt, 24-byte key, 901 iterations, SHA-256, base64) for this password
const OLD_PASSWORD = 'Stored-By-Old-Release-7';
const OLD_SALT = 'eI/OsdCg65NYlgfb';
const OLD_HASH = '4ebqtfKt53+GVak3Mc2dHVIXroVHR5Bz';

module.exports = async (t, { app, fixtures }) => {
  const { Account, Devices, oauthModels, model, SITE_ORIGIN } = fixtures;
  const counters = () => Account.db.collection('counters');

  await t.test(
    'an account whose password an earlier release stored can sign in',
    async () => {
      const username = 'olduser' + Date.now().toString(36);
      await Account.collection.insertOne({
        username,
        email: username + '@example.test',
        country: 'GB',
        region: 'Europe',
        salt: OLD_SALT,
        hash: OLD_HASH,
        password: 'PBKDF2$sha256$901$' + OLD_SALT + '$' + OLD_HASH,
        mqttPass: 'PBKDF2$sha256$901$' + OLD_SALT + '$' + OLD_HASH,
        superuser: false,
        active: true,
        isVerified: true,
        attempts: 0,
        last: new Date(0),
      });
      const res = await request(app)
        .post('/login')
        .set('Origin', SITE_ORIGIN)
        .type('form')
        .send({ username, password: OLD_PASSWORD });
      assert.equal(res.status, 302);
      assert.notEqual(res.headers.location, '/login');
      const wrong = await request(app)
        .post('/login')
        .set('Origin', SITE_ORIGIN)
        .type('form')
        .send({ username, password: OLD_PASSWORD + 'x' });
      assert.equal(wrong.headers.location, '/login');
    }
  );

  await t.test(
    'new devices, applications and topics continue the stored counters',
    async () => {
      const user = await fixtures.createUser();
      // Counter documents as stored: { id, reference_value: null, seq }
      const next = async (id) => {
        const doc = await counters().findOne({ id, reference_value: null });
        assert.ok(doc, 'counter ' + id + ' exists');
        await counters().updateOne(
          { _id: doc._id },
          { $set: { seq: doc.seq + 1000 } }
        );
        return doc.seq + 1001;
      };
      await fixtures.createDevice(user); // the counter exists from here on
      const endpointId = await next('endpointId');
      assert.equal((await fixtures.createDevice(user)).endpointId, endpointId);
      await fixtures.createApplication();
      const oauthId = await next('oauth_id');
      assert.equal((await fixtures.createApplication()).oauth_id, oauthId);
      const Topics = model('topics');
      await Topics.create({ topics: ['command/x/#'] });
      const topicsId = await next('_id');
      assert.equal(
        (await Topics.create({ topics: ['command/y/#'] }))._id,
        topicsId
      );
      // An existing document keeps its number when saved again
      const device = await Devices.findOne({ endpointId });
      device.friendlyName = 'Renamed';
      await device.save();
      assert.equal((await Devices.findById(device._id)).endpointId, endpointId);
      assert.equal(await counters().countDocuments({ id: 'endpointId' }), 1);
    }
  );

  await t.test(
    'a query filter on a field not in the schema is ignored',
    async () => {
      // Mongoose 6 behaviour (strictQuery), kept explicitly in later versions
      const all = await Account.countDocuments({});
      assert.equal(await Account.countDocuments({ notInSchema: 'x' }), all);
      assert.equal(
        await oauthModels.Application.countDocuments({ notInSchema: 1 }),
        await oauthModels.Application.countDocuments({})
      );
    }
  );

  await t.test('robots.txt lists the crawl delay and the sitemap', async () => {
    const res = await request(app).get('/robots.txt');
    assert.equal(res.status, 200);
    assert.match(res.headers['content-type'], /^text\/plain/);
    assert.equal(
      res.text,
      'User-agent: *\nCrawl-delay: 5\nSitemap: https://red.example.test/sitemap.xml'
    );
  });

  await t.test(
    'a form post without a body is answered like an empty form',
    async () => {
      const res = await request(app)
        .post('/lost-password')
        .set('Origin', SITE_ORIGIN);
      assert.equal(res.status, 400);
      const json = await request(app)
        .post('/lost-password')
        .set('Origin', SITE_ORIGIN)
        .set('Content-Type', 'text/plain')
        .send('email=someone@example.test');
      assert.equal(json.status, 400);
    }
  );
};
