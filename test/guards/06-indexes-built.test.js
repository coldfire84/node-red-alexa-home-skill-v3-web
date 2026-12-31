'use strict';
// Every index the app declares is built by the server the tests run on.
// Mongoose builds a model's indexes in the background and only reports a
// failure to the model's init(); the services that build their own
// indexes catch and log a failure and carry on. A server version that
// refuses an index option (TTL, partial, collation, unique) would leave
// the index missing with no failing request, so this checks each one.
// Run it at a new version with test/prod-mongo.sh.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { SRC }) => {
  const mongoose = require(require.resolve('mongoose', { paths: [SRC] }));
  const db = mongoose.connection.db;
  const namesOf = async (collection) => (await db.collection(collection).indexes()).map((i) => i.name);

  await t.test('every model builds the indexes its schema declares', async () => {
    const names = mongoose.modelNames();
    assert.ok(names.length > 10, 'the app loaded its models');
    const missing = {};
    for (const name of names) {
      const Model = mongoose.model(name);
      // autoIndex: false models are built by their service (below)
      if (Model.schema.get('autoIndex') === false) continue;
      // Rejects when the server refused one of them
      await Model.init();
      const { toCreate } = await Model.diffIndexes();
      if (toCreate.length) missing[name] = toCreate.map((spec) => JSON.stringify(spec));
    }
    assert.deepEqual(missing, {}, 'declared indexes the server did not build');
  });

  await t.test('the services build their own indexes', async () => {
    const usage = require(path.join(SRC, 'services', 'usage'));
    const activity = require(path.join(SRC, 'services', 'activity'));
    const bridges = require(path.join(SRC, 'services', 'bridges'));
    assert.equal(await usage.ensureIndexAsync(), true, 'usage');
    assert.equal(await activity.ensureIndexAsync(), true, 'activity');
    assert.equal(await bridges.ensureIndexesAsync(), true, 'bridges');
    assert.ok((await namesOf('usagedays')).includes('usagedays_day_ttl'));
    assert.ok((await namesOf('accountdays')).includes('accountdays_d_ttl'));
    const b = await namesOf('bridges');
    for (const n of ['bridges_ttl', 'bridges_key', 'bridges_status', 'bridges_legacy', 'bridges_account']) assert.ok(b.includes(n), n);
  });

};
