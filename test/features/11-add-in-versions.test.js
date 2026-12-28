'use strict';
// The add-in version group each account last reported in a presence message
// (services/add-in-versions.js): off unless RECORD_ADDIN_VERSIONS=1; one
// guarded update per readable online message, never awaited; only a fixed
// group is stored, never the version as sent; counted on the statistics
// page and included in the account export.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { app, broker, fixtures, SRC }) => {
  const { createAddInVersions, WRITE_INTERVAL_MS } = require(path.join(SRC, 'services', 'add-in-versions'));
  const { Account } = fixtures;
  const INSTALL = '0f8e2a4c-1b3d-4e5f-8a9b-0c1d2e3f4a5b';
  let clock = new Date('2027-01-10T12:00:00Z');
  const presence = (extra) => Buffer.from(JSON.stringify(Object.assign({ status: 'online', schema: 1, version: '0.5.2' }, extra)));
  const stored = async (user) => {
    const doc = await Account.findById(user._id).lean();
    return { addInVersion: doc.addInVersion, lastPresenceAt: doc.lastPresenceAt };
  };
  // Writes are not awaited by handle(): wait until the counters move
  async function settled(recorder, total) {
    for (let i = 0; i < 100; i++) {
      const s = recorder.summary();
      if (s.written + s.skipped + s.failed >= total) return s;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error('write did not settle');
  }

  await t.test('off by default: nothing is stored', async () => {
    const user = await fixtures.createUser();
    const before = process.env.RECORD_ADDIN_VERSIONS;
    delete process.env.RECORD_ADDIN_VERSIONS;
    try {
      const recorder = createAddInVersions();
      recorder.handle('presence/' + user.username + '/' + INSTALL, presence(), {});
      assert.equal(recorder.summary().enabled, false);
      await new Promise((resolve) => setTimeout(resolve, 20));
      assert.deepEqual(await stored(user), { addInVersion: undefined, lastPresenceAt: undefined });
    } finally {
      if (before !== undefined) process.env.RECORD_ADDIN_VERSIONS = before;
    }
  });

  await t.test('on: the version group and when; at most hourly unless the group changes', async () => {
    const user = await fixtures.createUser();
    const recorder = createAddInVersions({ enabled: () => true, now: () => clock });
    const topic = 'presence/' + user.username + '/' + INSTALL;
    recorder.handle(topic, presence({ version: '0.5.2-secret-text' }), {});
    await settled(recorder, 1);
    assert.deepEqual(await stored(user), { addInVersion: 'pre-release', lastPresenceAt: clock });
    // The same group again within the hour: no write
    const first = clock;
    clock = new Date(first.getTime() + 60000);
    recorder.handle(topic, presence({ version: '0.5.3-other' }), { retain: true });
    await settled(recorder, 2);
    assert.equal(recorder.summary().skipped, 1);
    assert.deepEqual(await stored(user), { addInVersion: 'pre-release', lastPresenceAt: first });
    // A new group: written at once
    recorder.handle(topic, presence({ version: '0.5.3' }), {});
    await settled(recorder, 3);
    assert.deepEqual(await stored(user), { addInVersion: '0.5.x', lastPresenceAt: clock });
    // The same group after the hour: written
    clock = new Date(clock.getTime() + WRITE_INTERVAL_MS);
    recorder.handle(topic, presence(), {});
    await settled(recorder, 4);
    assert.deepEqual(await stored(user), { addInVersion: '0.5.x', lastPresenceAt: clock });
    // The version as sent is never stored
    const raw = JSON.stringify(await Account.findById(user._id).lean());
    assert.ok(!raw.includes('secret-text') && !raw.includes('0.5.3'));
  });

  await t.test('offline, unreadable and other clients store nothing; an error is logged, not thrown', async () => {
    const user = await fixtures.createUser();
    const recorder = createAddInVersions({ enabled: () => true, now: () => clock });
    const topic = 'presence/' + user.username + '/' + INSTALL;
    for (const payload of [Buffer.alloc(0), Buffer.from('not json'), presence({ schema: 2 }), presence({ extra: 1 }), presence({ type: 'other-client' }), presence({ version: '<b>' })]) {
      recorder.handle(topic, payload, {});
    }
    recorder.handle('state/' + user.username + '/1', Buffer.from('{}'), {});
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepEqual(recorder.summary(), { enabled: true, written: 0, skipped: 0, failed: 0 });
    assert.deepEqual(await stored(user), { addInVersion: undefined, lastPresenceAt: undefined });

    const logger = require(path.join(SRC, 'loaders', 'logger'));
    const lines = [];
    const log = logger.log;
    logger.log = (level, message) => lines.push([level, message]);
    try {
      const failing = createAddInVersions({
        enabled: () => true,
        Account: () => ({ updateOne: () => Promise.reject(Object.assign(new Error(user.username), { name: 'MongoServerError' })) }),
      });
      assert.doesNotThrow(() => failing.handle(topic, presence(), {}));
      await settled(failing, 1);
      assert.equal(failing.summary().failed, 1);
    } finally {
      logger.log = log;
    }
    assert.deepEqual(lines, [['warn', '[Presence] Could not record the add-in version: MongoServerError']]);
  });

  await t.test('through the broker; in the export; counted on the statistics page', async () => {
    const before = process.env.RECORD_ADDIN_VERSIONS;
    process.env.RECORD_ADDIN_VERSIONS = '1';
    const user = await fixtures.createUser();
    try {
      broker.emit('message', 'presence/' + user.username + '/nrash-' + INSTALL, presence({ version: '0.5.9' }), {});
      for (let i = 0; i < 100 && !(await stored(user)).addInVersion; i++) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      assert.equal((await stored(user)).addInVersion, '0.5.x');
    } finally {
      if (before === undefined) delete process.env.RECORD_ADDIN_VERSIONS;
      else process.env.RECORD_ADDIN_VERSIONS = before;
    }
    const { exportAccountAsync } = require(path.join(SRC, 'services', 'account-export'));
    const data = await exportAccountAsync({ username: user.username });
    assert.equal(data.account.addInVersion, '0.5.x');
    assert.equal(typeof data.account.lastAddInPresence, 'string');

    const adminStats = require(path.join(SRC, 'services', 'admin-stats'));
    adminStats.clearCache();
    const stats = await adminStats.getAsync();
    const versions = stats.accounts.addInVersions;
    assert.deepEqual(versions.map((v) => v.version), ['0.5.x', 'later', 'pre-release', 'unknown']);
    assert.ok(versions.find((v) => v.version === '0.5.x').accounts >= 1);
    // A value outside the fixed list counts as unknown
    const odd = await fixtures.createUser();
    await Account.collection.updateOne({ _id: odd._id }, { $set: { addInVersion: 'injected-text', lastPresenceAt: new Date() } });
    adminStats.clearCache();
    const again = (await adminStats.getAsync()).accounts.addInVersions;
    assert.equal(again.find((v) => v.version === 'unknown').accounts, versions.find((v) => v.version === 'unknown').accounts + 1);

    const service = await Account.findOne({ username: process.env.MQTT_USER });
    const admin = await fixtures.login(app, service, process.env.MQTT_PASSWORD);
    const res = await admin.get('/admin/stats');
    assert.equal(res.status, 200);
    assert.match(res.text, /<caption>Accounts by add-in version, last 30 days<\/caption>/);
    assert.doesNotMatch(res.text, /injected-text/);
    assert.doesNotMatch(res.text, new RegExp(user.username));
  });
};
