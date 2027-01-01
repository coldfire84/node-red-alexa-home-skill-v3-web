'use strict';
// New usernames and email addresses must be unique ignoring case. The app
// checks this, and partial unique indexes (scripts/create-account-indexes.js)
// stop simultaneous requests creating duplicates. Existing accounts, including
// duplicates and case variants, keep working and are never changed.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

module.exports = async (t, { app, fixtures, SRC }) => {
  // The sign-up form of earlier releases, kept behind the flag
  // email-first-sign-up (63-email-first-sign-up tests the new one)
  const legacyForm = require('../flags');
  legacyForm.set('email-first-sign-up', 'off');
  const { Account, SITE_ORIGIN, PASSWORD } = fixtures;
  // Both added by this change: loaded inside each test, so each test fails
  // on revisions without them
  const script = () => require(path.join(SRC, '..', 'scripts', 'create-account-indexes.js'));
  const indexService = () => require(path.join(SRC, 'services', 'account-indexes.js'));
  const db = Account.db.db;
  const accounts = db.collection('accounts');
  const createIndexes = (options = {}) =>
    script().createAccountIndexes(db, Object.assign({ log: () => {} }, options));
  const suffix = Date.now().toString(36).slice(-5);
  const register = (username, email) =>
    request(app)
      .post('/new-user')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .send({ username, email, country: 'GB', password: PASSWORD });
  const countAccounts = (filter) => accounts.countDocuments(filter, { collation: { locale: 'en', strength: 2 } });
  // Count the requests that reached the unique indexes (lost a race)
  const logger = require(path.join(SRC, 'loaders', 'logger'));
  const realLog = logger.log;
  let refusedByIndex = 0;
  logger.log = function (level, message, ...rest) {
    if (typeof message === 'string' && message.includes('refused by a unique account index')) refusedByIndex += 1;
    return realLog.call(this, level, message, ...rest);
  };

  // Indexes as production has them (neither unique)
  await fixtures.productionAccountIndexes();

  // Existing accounts as found in production, inserted directly with old
  // creation dates: duplicate and case-variant usernames and email addresses,
  // and accounts with no creation date. All use PASSWORD.
  const template = await accounts.findOne({ _id: (await fixtures.createUser())._id });
  const old = new Date('2019-06-01T00:00:00Z');
  const legacy = {};
  for (const [key, username, email, created] of [
    ['dupA', 'legacydup' + suffix, 'dup-a-' + suffix + '@legacy.test', old],
    ['dupB', 'legacydup' + suffix, 'dup-b-' + suffix + '@legacy.test', old],
    ['caseUpper', 'LegacyCase' + suffix, 'Shared-' + suffix + '@Legacy.test', old],
    ['caseLower', 'legacycase' + suffix, 'shared-' + suffix + '@legacy.test', old],
    ['sameEmailA', 'legacysame1' + suffix, 'same-' + suffix + '@legacy.test', old],
    ['sameEmailB', 'legacysame2' + suffix, 'same-' + suffix + '@legacy.test', old],
    ['mixedOnly', 'Mixed' + suffix, 'Mixed-' + suffix + '@Legacy.test', old],
    ['undatedA', 'Undated' + suffix, 'Undated-' + suffix + '@legacy.test', undefined],
    ['undatedB', 'undated' + suffix, 'undated-' + suffix + '@legacy.test', undefined],
  ]) {
    const doc = Object.assign({}, template, { username, email, created });
    delete doc._id;
    if (!created) delete doc.created;
    const { insertedId } = await accounts.insertOne(doc);
    // Sign in with whatever identifies the account uniquely today
    const login = key === 'dupA' || key === 'dupB' ? email : username;
    legacy[key] = { _id: insertedId, username, email, login };
  }
  const legacyIds = Object.values(legacy).map((l) => l._id);
  const snapshot = () => accounts.find({}).sort({ _id: 1 }).toArray();

  await t.test('registration refuses a username that differs only by case from an existing one', async () => {
    const res = await register('mixed' + suffix, 'mixed-new-' + suffix + '@example.test');
    assert.equal(res.status, 409);
    assert.equal(res.text, 'This username is taken. Choose another one.');
    assert.equal(await countAccounts({ username: 'mixed' + suffix }), 1);
  });

  await t.test('registration with an email address that differs only by case from an existing one creates nothing', async () => {
    // The same answer as for a new address (109-email-enumeration)
    const res = await register('newcase' + suffix, 'MIXED-' + suffix + '@legacy.TEST');
    assert.equal(res.status, 201);
    await fixtures.mailSettled();
    assert.equal(await accounts.countDocuments({ username: 'newcase' + suffix }), 0);
  });

  await t.test('the index script creates both indexes without changing or failing on existing duplicates', async () => {
    const before = await snapshot();
    const start = new Date();
    const result = await createIndexes();
    assert.equal(result.status, 'created');
    assert.deepEqual(result.created.sort(), ['accounts_email_ci_unique_new', 'accounts_username_ci_unique_new']);
    assert.ok(result.cutoff >= start);
    assert.deepEqual(await snapshot(), before);
    const indexes = await accounts.indexes();
    for (const [name, field] of [
      ['accounts_username_ci_unique_new', 'username'],
      ['accounts_email_ci_unique_new', 'email'],
    ]) {
      const index = indexes.find((i) => i.name === name);
      assert.ok(index, name);
      assert.deepEqual(index.key, { [field]: 1 });
      assert.equal(index.unique, true);
      assert.equal(index.collation.locale, 'en');
      assert.equal(index.collation.strength, 2);
      assert.deepEqual(index.partialFilterExpression, { created: { $gte: result.cutoff } });
    }
    // The production indexes are left as they were
    assert.ok(indexes.find((i) => i.name === 'username_1' && !i.unique));
    assert.ok(indexes.find((i) => i.name === 'email_1' && !i.unique));
  });

  await t.test('running the index script again reports the existing cutoff and changes nothing', async () => {
    const first = await createIndexes();
    const before = await accounts.indexes();
    const lines = [];
    const again = await createIndexes({ log: (line) => lines.push(line), now: new Date(Date.now() + 60000) });
    assert.equal(again.status, 'present');
    assert.equal(+again.cutoff, +first.cutoff);
    assert.deepEqual(again.created, []);
    assert.deepEqual(await accounts.indexes(), before);
    assert.match(lines.join('\n'), new RegExp(first.cutoff.toISOString().replace(/\./g, '\\.')));
  });

  await t.test('the start-up check reports the indexes without changing anything', async () => {
    await createIndexes();
    const messages = [];
    await indexService().logAccountIndexStatus(db, { log: (level, message) => messages.push([level, message]) });
    assert.equal(messages.length, 1);
    assert.equal(messages[0][0], 'info');
    assert.match(messages[0][1], /accounts_username_ci_unique_new present .*accounts_email_ci_unique_new present/);
    const missing = [];
    await indexService().logAccountIndexStatus(Account.db.client.db('no-accounts-' + suffix), { log: (level, message) => missing.push([level, message]) });
    assert.equal(missing[0][0], 'warn');
    assert.match(missing[0][1], /missing/);
  });

  await t.test('two identical registrations at the same time create one account', async () => {
    await createIndexes();
    const username = 'race1' + suffix;
    const email = username + '@example.test';
    const responses = await Promise.all([register(username, email), register(username, email)]);
    // The second answers as the checks now would: the username is taken
    // (409), or, if it lost at the indexes, as for an address in use (201)
    assert.equal(responses.filter((r) => r.status === 201).length >= 1, true);
    for (const r of responses) assert.ok([201, 409].includes(r.status), String(r.status));
    await fixtures.mailSettled();
    assert.equal(await countAccounts({ username }), 1);
  });

  await t.test('simultaneous registrations of one username with different email addresses create one account', async () => {
    await createIndexes();
    const username = 'race2' + suffix;
    const responses = await Promise.all([
      register(username, 'race2-a-' + suffix + '@example.test'),
      register(username, 'race2-b-' + suffix + '@example.test'),
    ]);
    assert.deepEqual(responses.map((r) => r.status).sort(), [201, 409]);
    assert.equal(responses.find((r) => r.status === 409).text, 'This username is taken. Choose another one.');
    await fixtures.mailSettled();
    assert.equal(await countAccounts({ username }), 1);
  });

  await t.test('simultaneous registrations with email addresses differing only by case create one account', async () => {
    await createIndexes();
    const email = 'race3-' + suffix + '@example.test';
    const responses = await Promise.all([register('race3a' + suffix, email), register('race3b' + suffix, email.toUpperCase())]);
    // The loser answers as for an address in use: the same 201
    assert.deepEqual(responses.map((r) => r.status), [201, 201]);
    assert.equal(responses[0].text.replace(email, '').replace(email.toUpperCase(), ''), responses[1].text.replace(email.toUpperCase(), '').replace(email, ''));
    await fixtures.mailSettled();
    assert.equal(await countAccounts({ email }), 1);
  });

  await t.test('the races above were settled by the unique indexes', async () => {
    // Both requests passed the app's own checks, so the indexes refused one
    assert.ok(refusedByIndex >= 1, 'no request reached the unique indexes');
  });

  await t.test('an email change to another account\'s address in different case is refused', async () => {
    const owner = await fixtures.createUser();
    const other = await fixtures.createUser();
    const agent = await fixtures.login(app, owner);
    const res = await agent
      .post('/account/' + owner._id)
      .set('Origin', SITE_ORIGIN)
      .send({ email: other.email.toUpperCase(), country: 'GB', currentPassword: fixtures.PASSWORD });
    assert.equal(res.status, 400);
    assert.equal(res.text, 'This email address cannot be used.');
    assert.equal((await Account.findById(owner._id)).email, owner.email);
  });

  await t.test('with the indexes in place, changing the case of your own email address works', async () => {
    await createIndexes();
    const owner = await fixtures.createUser();
    const agent = await fixtures.login(app, owner);
    const res = await agent
      .post('/account/' + owner._id)
      .set('Origin', SITE_ORIGIN)
      .send({ email: owner.email.toUpperCase(), country: 'GB', currentPassword: fixtures.PASSWORD });
    assert.equal(res.status, 201);
    const saved = await Account.findById(owner._id);
    assert.equal(saved.email, owner.email.toUpperCase());
    // Another case may be another mailbox: it is verified again
    assert.equal(saved.isVerified, false);
  });

  await t.test('simultaneous changes to the same new email address: one succeeds, the other is refused', async () => {
    await createIndexes();
    const first = await fixtures.createUser();
    const second = await fixtures.createUser();
    const [firstAgent, secondAgent] = await Promise.all([fixtures.login(app, first), fixtures.login(app, second)]);
    const email = 'race4-' + suffix + '@example.test';
    const responses = await Promise.all([
      firstAgent.post('/account/' + first._id).set('Origin', SITE_ORIGIN).send({ email, country: 'GB', currentPassword: fixtures.PASSWORD }),
      secondAgent.post('/account/' + second._id).set('Origin', SITE_ORIGIN).send({ email: email.toUpperCase(), country: 'GB', currentPassword: fixtures.PASSWORD }),
    ]);
    assert.deepEqual(responses.map((r) => r.status).sort(), [201, 400]);
    assert.equal(responses.find((r) => r.status === 400).text, 'This email address cannot be used.');
    assert.equal(await countAccounts({ email }), 1);
  });

  await t.test('existing accounts keep logging in (web, basic and bearer) with the indexes in place', async () => {
    await createIndexes();
    for (const [key, entry] of Object.entries(legacy)) {
      const account = await Account.findById(entry._id);
      await fixtures.login(app, { username: entry.login });
      const basic = await request(app)
        .get('/api/v1/devices')
        .set('Authorization', fixtures.basicAuth({ username: entry.login }));
      assert.equal(basic.status, 200, key + ' basic');
      const bearer = await request(app)
        .get('/api/v1/devices')
        .set('Authorization', 'Bearer ' + (await fixtures.bearerToken(account)));
      assert.equal(bearer.status, 200, key + ' bearer');
    }
  });

  await t.test('existing accounts, duplicates included, can still save their account page with the indexes in place', async () => {
    await createIndexes();
    for (const [key, entry] of Object.entries(legacy)) {
      // Sessions store the username, so dupB's session has always resolved to
      // dupA (the first account with that username): save as the session user
      const agent = await fixtures.login(app, { username: entry.login });
      const session = await Account.findByUsername((await Account.findByUsername(entry.login)).username);
      const res = await agent
        .post('/account/' + session._id)
        .set('Origin', SITE_ORIGIN)
        .send({ email: session.email, country: 'fr' });
      assert.equal(res.status, 201, key);
      assert.equal((await Account.findById(session._id)).country, 'FR', key);
    }
  });

  await t.test('existing accounts without a creation date are not given one when they log in or save', async () => {
    await createIndexes();
    for (const key of ['undatedA', 'undatedB']) {
      const entry = legacy[key];
      const agent = await fixtures.login(app, { username: entry.login });
      await request(app).get('/api/v1/devices').set('Authorization', fixtures.basicAuth({ username: entry.login }));
      const res = await agent
        .post('/account/' + entry._id)
        .set('Origin', SITE_ORIGIN)
        .send({ email: entry.email, country: 'de' });
      assert.equal(res.status, 201, key);
      const stored = await accounts.findOne({ _id: entry._id });
      assert.equal(stored.country, 'DE');
      assert.equal('created' in stored, false, key + ' was given a creation date');
    }
  });

  await t.test('existing accounts keep their usernames and email addresses', async () => {
    await createIndexes();
    const stored = await accounts.find({ _id: { $in: legacyIds } }).toArray();
    for (const entry of Object.values(legacy)) {
      const doc = stored.find((d) => String(d._id) === String(entry._id));
      assert.equal(doc.username, entry.username);
      assert.equal(doc.email, entry.email);
    }
  });

  // The dry run, on a separate database with clashes after the cutoff
  await t.test('the dry run reports accounts after the cutoff that already clash, by id only, and creates nothing', async () => {
    const dryDb = Account.db.client.db('dry-run-' + suffix);
    const dry = dryDb.collection('accounts');
    try {
      const cutoff = new Date('2020-01-01T00:00:00Z');
      const after = new Date('2021-01-01T00:00:00Z');
      const seed = [
        // Before the cutoff: duplicates that must be ignored
        { username: 'oldclash' + suffix, email: 'old-' + suffix + '@private.test', created: old },
        { username: 'OldClash' + suffix, email: 'OLD-' + suffix + '@private.test', created: old },
        { username: 'nodate' + suffix, email: 'nodate-' + suffix + '@private.test' },
        { username: 'NoDate' + suffix, email: 'nodate-' + suffix + '@private.test' },
        // After the cutoff: one username clash, one email clash, one clean
        { username: 'newclash' + suffix, email: 'one-' + suffix + '@private.test', created: after },
        { username: 'NewClash' + suffix, email: 'two-' + suffix + '@private.test', created: after },
        { username: 'mailone' + suffix, email: 'Same-' + suffix + '@private.test', created: after },
        { username: 'mailtwo' + suffix, email: 'same-' + suffix + '@PRIVATE.test', created: after },
        { username: 'clean' + suffix, email: 'clean-' + suffix + '@private.test', created: after },
      ];
      const { insertedIds } = await dry.insertMany(seed);
      const ids = Object.values(insertedIds).map(String);
      const lines = [];
      const result = await script().createAccountIndexes(dryDb, { dryRun: true, now: cutoff, log: (line) => lines.push(line) });
      assert.equal(result.status, 'dry-run');
      assert.deepEqual(result.clashes.username.map((g) => g.sort()), [[ids[4], ids[5]].sort()]);
      assert.deepEqual(result.clashes.email.map((g) => g.sort()), [[ids[6], ids[7]].sort()]);
      const output = lines.join('\n');
      for (const id of ids.slice(4, 8)) assert.ok(output.includes(id), 'id ' + id + ' reported');
      assert.ok(!output.includes(ids[8]), 'clean account not reported');
      assert.ok(!output.includes('@'), 'no email addresses in the output');
      for (const doc of seed) {
        assert.ok(!output.toLowerCase().includes(doc.username.toLowerCase()), 'no usernames in the output');
        assert.ok(!output.toLowerCase().includes(doc.email.split('@')[0].toLowerCase()), 'no email addresses in the output');
      }
      assert.deepEqual((await dry.indexes()).map((i) => i.name), ['_id_']);
      // A real run with the same cutoff refuses, and changes nothing
      const real = await script().createAccountIndexes(dryDb, { now: cutoff, log: () => {} });
      assert.equal(real.status, 'clash');
      assert.deepEqual((await dry.indexes()).map((i) => i.name), ['_id_']);
      // Once the clashes are resolved it succeeds; older duplicates don't matter
      await dry.deleteMany({ _id: { $in: [insertedIds[5], insertedIds[7]] } });
      const fixed = await script().createAccountIndexes(dryDb, { now: cutoff, log: () => {} });
      assert.equal(fixed.status, 'created');
      assert.equal(await dry.countDocuments(), seed.length - 2);
    } finally {
      await dryDb.dropDatabase();
    }
  });

  await t.test('if building the indexes fails part-way, neither index is kept and a re-run works', async () => {
    const raceDb = Account.db.client.db('index-race-' + suffix);
    const accounts = raceDb.collection('accounts');
    try {
      const cutoff = new Date('2020-01-01T00:00:00Z');
      const after = new Date('2021-01-01T00:00:00Z');
      await accounts.insertOne({ username: 'raceone' + suffix, email: 'race-' + suffix + '@private.test', created: after });
      // An account that clashes arrives after the check, just before the build
      let arrived = false;
      const db = {
        collection: (name) => {
          const real = raceDb.collection(name);
          return new Proxy(real, {
            get(target, prop) {
              if ((prop === 'createIndexes' || prop === 'createIndex') && !arrived) {
                return async (...args) => {
                  arrived = true;
                  await target.insertOne({ username: 'racetwo' + suffix, email: 'RACE-' + suffix + '@private.test', created: after });
                  return target[prop](...args);
                };
              }
              const value = target[prop];
              return typeof value === 'function' ? value.bind(target) : value;
            },
          });
        },
      };
      await assert.rejects(script().createAccountIndexes(db, { now: cutoff, log: () => {} }), /E11000/);
      assert.deepEqual((await accounts.indexes()).map((i) => i.name), ['_id_']);
      // Once the clash is resolved, running it again creates both
      await accounts.deleteOne({ username: 'racetwo' + suffix });
      const again = await script().createAccountIndexes(raceDb, { now: cutoff, log: () => {} });
      assert.equal(again.status, 'created');
      assert.equal((await accounts.indexes()).length, 3);
    } finally {
      await raceDb.dropDatabase();
    }
  });

  logger.log = realLog;
  legacyForm.reset();
};
