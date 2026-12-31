'use strict';
// scripts/add-notification-topic.js writes the notification pattern for
// existing accounts, as an operator runs it: a dry run by default, --apply
// to write, --rollback to see the way back and --rollback --apply to take
// it, counts only (no usernames), and a second run changes nothing. It
// writes exactly two documents, acc 1 and acc 4, and refuses --apply while
// any username is not one safe topic level or any notification/ document
// would let accounts publish. The way back clears the retained messages
// first and deletes the documents only once that worked.
const assert = require('assert/strict');
const path = require('path');
const { tempDir, scriptDatabase, runScript } = require('../script-cli');

module.exports = async (t, { SRC }) => {
  const cwd = tempDir('notification-topic-');
  const SCRIPT = 'add-notification-topic.js';
  const PATTERN = 'notification/%u/#';

  await t.test('mistakes in the arguments stop it before it connects', async () => {
    for (const args of [['--all'], ['--apply', '--apply'], ['--apply=1'], ['--rollback=1'], ['x']]) {
      const r = await runScript(SCRIPT, args, { cwd });
      assert.equal(r.status, 2, args.join(' '));
    }
    const r = await runScript(SCRIPT, [], { cwd, env: { PREVIEW_MODE: '1' } });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /refused in preview mode/);
  });

  const db = await scriptDatabase(SRC);
  try {
    const topics = db.db.collection('topics');
    const acls = db.db.collection('acls');
    const accounts = db.db.collection('accounts');
    await acls.insertMany(['command/%u/#', 'state/%u/#', 'response/%u/#', 'message/%u/#', 'presence/%u/+'].map((topic) => ({ topic, acc: 3, __v: 0 })));
    const five = (u) => ['command', 'state', 'response', 'message'].map((k) => k + '/' + u + '/#').concat('presence/' + u + '/+');
    const docs = [
      { _id: 1, topics: five('alice'), __v: 0 },
      { _id: 2, topics: five('bob.smith').concat('custom/bob.smith/extra'), __v: 0 },
      { _id: 3, topics: five('carol').concat('notification/carol/#'), __v: 0 },
      { _id: 4, topics: five('service-account'), __v: 0 },
      { _id: 5, topics: [], __v: 0 },
    ];
    await topics.insertMany(docs);
    await accounts.insertMany([
      { username: 'alice', topics: 1, isVerified: true, superuser: false },
      { username: 'bob.smith', topics: 2, isVerified: true },
      { username: 'carol', topics: 3, isVerified: true },
      { username: 'service-account', topics: 4, isVerified: true, superuser: true, password: 'PBKDF2$x' },
      { username: 'dave', topics: 5, isVerified: true },
      { username: 'erin', topics: 5, isVerified: true },
      { username: 'frank', topics: 99, isVerified: true },
      { username: 'admin-person', isVerified: true, superuser: true, password: 'PBKDF2$y' },
      { username: 'no-topics' },
    ]);
    const env = Object.assign({ MQTT_USER: 'service-account' }, db.env);
    const all = () => topics.find({}).sort({ _id: 1 }).toArray();
    const names = ['alice', 'bob.smith', 'carol', 'service-account', 'dave', 'erin', 'frank', 'admin-person', 'victim'];
    const noNames = (r) => {
      for (const name of names) assert.ok(!(r.stdout + r.stderr).includes(name), 'counts only: ' + name);
    };
    const patternDocs = () => acls.find({ topic: PATTERN }, { projection: { _id: 0, topic: 1, acc: 1 } }).sort({ acc: 1 }).toArray();

    await t.test('a dry run counts and changes nothing', async () => {
      const before = await all();
      const r = await runScript(SCRIPT, [], { cwd, env });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /Dry run: nothing changed/);
      assert.match(r.stdout, /Notification pattern \(read, acc 1\): missing/);
      assert.match(r.stdout, /Notification pattern \(subscribe, acc 4\): missing/);
      assert.match(r.stdout, /Notification documents that let accounts publish \(acc 2 or 3\): 0/);
      assert.match(r.stdout, /Accounts whose own ACL lets them publish on notification\/: 0/);
      assert.match(r.stdout, /Usernames that are not one safe topic level: 0/);
      assert.match(r.stdout, /Superuser accounts with an MQTT password, other than the service account: 1/);
      assert.match(r.stdout, /Notification entry to add: 3/);
      assert.match(r.stdout, /Already had it: 1/);
      assert.match(r.stdout, /Accounts sharing a topics document \(left alone\): 2/);
      assert.match(r.stdout, /Accounts whose topics document is missing: 1/);
      noNames(r);
      assert.deepEqual(await all(), before);
      assert.deepEqual(await patternDocs(), []);
    });

    await t.test('--apply writes the two documents and the entries, nothing else; a second run changes nothing', async () => {
      const r = await runScript(SCRIPT, ['--apply'], { cwd, env });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /Notification pattern \(read, acc 1\): created/);
      assert.match(r.stdout, /Notification pattern \(subscribe, acc 4\): created/);
      assert.match(r.stdout, /Notification entry added: 3/);
      noNames(r);
      assert.deepEqual(await patternDocs(), [{ topic: PATTERN, acc: 1 }, { topic: PATTERN, acc: 4 }]);
      assert.equal(await acls.countDocuments({}), 7, 'the other documents are untouched');
      // Runs that overlap cannot write a document twice: a unique index
      const index = (await acls.indexes()).find((i) => i.name === 'notification_pattern_unique');
      assert.ok(index && index.unique, 'unique index');
      assert.deepEqual(index.key, { topic: 1, acc: 1 });
      await assert.rejects(acls.insertOne({ topic: PATTERN, acc: 1 }), (e) => e.code === 11000);
      // Only for the pattern: other duplicates are not refused
      const other = await acls.insertMany([{ topic: 'other/%u/#', acc: 3 }, { topic: 'other/%u/#', acc: 3 }]);
      await acls.deleteMany({ _id: { $in: Object.values(other.insertedIds) } });
      const after = await all();
      assert.deepEqual(after, [
        Object.assign({}, docs[0], { topics: docs[0].topics.concat('notification/alice/#') }),
        Object.assign({}, docs[1], { topics: docs[1].topics.concat('notification/bob.smith/#') }),
        docs[2],
        Object.assign({}, docs[3], { topics: docs[3].topics.concat('notification/service-account/#') }),
        docs[4],
      ]);
      // The same list, in the same order, as the web app saves now (once
      // the availability migration has added its entry after notification,
      // and scripts/remove-presence-topic.js has taken presence/ out)
      const { userTopics } = require(path.join(SRC, 'services', 'mqtt-topics'));
      assert.deepEqual(after[0].topics.filter((t) => !t.startsWith('presence/')), userTopics('alice').filter((t) => !t.startsWith('availability/')));
      const again = await runScript(SCRIPT, ['--apply'], { cwd, env });
      assert.equal(again.status, 0, again.stderr);
      assert.match(again.stdout, /Notification pattern \(read, acc 1\): present/);
      assert.match(again.stdout, /Notification entry added: 0/);
      assert.match(again.stdout, /Already had it: 4/);
      assert.deepEqual(await all(), after);
      assert.deepEqual(await patternDocs(), [{ topic: PATTERN, acc: 1 }, { topic: PATTERN, acc: 4 }]);
    });

    await t.test('duplicate pattern documents left by earlier runs are reported, and removed before the index on --apply', async () => {
      await acls.dropIndex('notification_pattern_unique');
      await acls.insertMany([{ topic: PATTERN, acc: 1 }, { topic: PATTERN, acc: 1 }, { topic: PATTERN, acc: 4 }]);
      const before = await all();
      const dry = await runScript(SCRIPT, [], { cwd, env });
      assert.equal(dry.status, 0, dry.stderr);
      assert.match(dry.stdout, /Duplicate notification pattern documents: 3/);
      assert.equal(await acls.countDocuments({ topic: PATTERN }), 5, 'a dry run removes nothing');
      const r = await runScript(SCRIPT, ['--apply'], { cwd, env });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /Duplicate notification pattern documents removed: 3/);
      assert.deepEqual(await patternDocs(), [{ topic: PATTERN, acc: 1 }, { topic: PATTERN, acc: 4 }]);
      assert.ok((await acls.indexes()).some((i) => i.name === 'notification_pattern_unique' && i.unique));
      assert.deepEqual(await all(), before);
      const again = await runScript(SCRIPT, [], { cwd, env });
      assert.match(again.stdout, /Duplicate notification pattern documents: 0/);
    });

    await t.test('--apply is refused while a username is not one safe topic level', async () => {
      for (const bad of ['victim/user', 'victim+', 'victim#', '', 'vic\x00tim']) {
        const extra = await accounts.insertOne({ username: bad, topics: 50, isVerified: true });
        try {
          const dry = await runScript(SCRIPT, [], { cwd, env });
          assert.equal(dry.status, 0, dry.stderr);
          assert.match(dry.stdout, /Usernames that are not one safe topic level: 1/);
          const r = await runScript(SCRIPT, ['--apply'], { cwd, env });
          assert.equal(r.status, 1, JSON.stringify(bad));
          assert.match(r.stderr, /refused/);
          noNames(r);
        } finally {
          await accounts.deleteOne({ _id: extra.insertedId });
        }
      }
    });

    await t.test('--apply is refused while a notification/ document lets accounts publish', async () => {
      for (const [topic, acc] of [['notification/%u/system/+', 2], ['notification/%u/system/+', 3], ['#', 3], ['+/%u/#', 2]]) {
        const extra = await acls.insertOne({ topic, acc });
        try {
          const before = await all();
          const r = await runScript(SCRIPT, ['--apply'], { cwd, env });
          assert.equal(r.status, 1, topic + ' acc ' + acc);
          assert.match(r.stdout + r.stderr, /Notification documents that let accounts publish \(acc 2 or 3\): 1|refused/);
          assert.deepEqual(await all(), before);
        } finally {
          await acls.deleteOne({ _id: extra.insertedId });
        }
      }
      // Or an account's own ACL does
      await accounts.updateOne({ username: 'alice' }, { $set: { acls: [{ topic: 'notification/alice/#', acc: 3 }] } });
      try {
        const before = await all();
        const dry = await runScript(SCRIPT, [], { cwd, env });
        assert.match(dry.stdout, /Accounts whose own ACL lets them publish on notification\/: 1/);
        const r = await runScript(SCRIPT, ['--apply'], { cwd, env });
        assert.equal(r.status, 1);
        assert.match(r.stderr, /refused/);
        noNames(r);
        assert.deepEqual(await all(), before);
      } finally {
        await accounts.updateOne({ username: 'alice' }, { $unset: { acls: 1 } });
      }
    });

    await t.test('the way back: a dry run, then the retained messages are cleared before the documents go', async () => {
      const dry = await runScript(SCRIPT, ['--rollback'], { cwd, env });
      assert.equal(dry.status, 0, dry.stderr);
      assert.match(dry.stdout, /Rollback dry run: nothing changed/);
      assert.match(dry.stdout, /Notification documents to delete: 2/);
      assert.match(dry.stdout, /Retained messages to clear: \d+/);
      noNames(dry);
      // The broker cannot be reached: nothing is deleted
      const before = await all();
      const failed = await runScript(SCRIPT, ['--rollback', '--apply'], { cwd, env: Object.assign({ MQTT_URL: 'mqtt://127.0.0.1:9' }, env) });
      assert.equal(failed.status, 1);
      noNames(failed);
      assert.equal((await patternDocs()).length, 2);
      assert.deepEqual(await all(), before);
      // In process, with a broker that takes every clear. Other documents
      // on notification/ are counted and left alone
      const stray = await acls.insertOne({ topic: 'notification/%u/system/+', acc: 2 });
      const custom = await acls.insertOne({ topic: 'notification/%u/custom', acc: 1 });
      const dryOthers = await runScript(SCRIPT, ['--rollback'], { cwd, env });
      assert.match(dryOthers.stdout, /Notification documents to delete: 2/);
      assert.match(dryOthers.stdout, /Other notification\/ documents \(left alone\): 2/);
      const migration = require(path.join(SRC, '..', 'scripts', SCRIPT));
      const order = [];
      const counts = await migration.rollbackAsync(db.db, {
        apply: true,
        clear: async (username) => {
          order.push(username);
          assert.equal((await patternDocs()).length, 2, 'documents still there while clearing');
        },
      });
      assert.ok(order.includes('alice') && order.includes('carol'));
      assert.ok(!order.includes(''), 'never an unsafe name');
      assert.equal(counts.patternDocs, 2);
      assert.equal(counts.otherDocs, 2);
      assert.deepEqual(await patternDocs(), []);
      assert.equal(await acls.countDocuments({ topic: /^notification\// }), 2);
      assert.equal(await acls.countDocuments({ _id: { $in: [stray.insertedId, custom.insertedId] } }), 2, 'never other topics');
      assert.deepEqual(await all(), docs.map((d) => (d._id === 3 ? Object.assign({}, d, { topics: five('carol') }) : d)));
      // Running it again changes nothing
      const again = await migration.rollbackAsync(db.db, { apply: true, clear: async () => {} });
      assert.equal(again.patternDocs, 0);
      assert.equal(again.removed, 0);
    });
  } finally {
    await db.stop();
  }
};
