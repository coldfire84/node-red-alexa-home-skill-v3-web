'use strict';
// scripts/add-availability-topic.js gives topics documents saved before
// 0.60 the availability/<username>/+ entry, as an operator runs it: a dry
// run by default, --apply to write, counts only, the entry added at the
// end and nothing else in a document changed (the presence/ entry stays),
// and a second run changes nothing. It never writes to "acls": the web app
// writes the pattern at start-up. A document belongs to the account whose
// topics field refers to it; shared ones are left alone.
const assert = require('assert/strict');
const path = require('path');
const { tempDir, scriptDatabase, runScript } = require('../script-cli');

module.exports = async (t, { SRC }) => {
  const cwd = tempDir('availability-topic-');
  const SCRIPT = 'add-availability-topic.js';

  await t.test('mistakes in the arguments stop it before it connects', async () => {
    for (const args of [['--all'], ['--apply', '--apply'], ['--apply=1'], ['x']]) {
      const r = await runScript(SCRIPT, args, { cwd });
      assert.equal(r.status, 2, args.join(' '));
      assert.doesNotMatch(r.stdout + r.stderr, /Connecting to MongoDB/);
    }
    const r = await runScript(SCRIPT, [], { cwd, env: { PREVIEW_MODE: '1' } });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /refused in preview mode/);
  });

  const db = await scriptDatabase(SRC);
  try {
    const topics = db.db.collection('topics');
    const acls = db.db.collection('acls');
    // As production has them before 0.60: the six-entry lists (presence
    // and notification migrations applied), one already done, one with an
    // extra grant added by hand, the service account's list, one two
    // accounts share, an account whose document is gone, and a list whose
    // entries name someone else (ownership comes from the account)
    const six = (u) =>
      ['command/' + u + '/#', 'state/' + u + '/#', 'response/' + u + '/#', 'message/' + u + '/#', 'presence/' + u + '/+', 'notification/' + u + '/#'];
    const ACLS = [
      { topic: 'command/%u/#', acc: 3 },
      { topic: 'presence/%u/+', acc: 3 },
      { topic: 'notification/%u/#', acc: 1 },
      { topic: 'notification/%u/#', acc: 4 },
    ];
    await acls.insertMany(ACLS.map((a) => Object.assign({ __v: 0 }, a)));
    const docs = [
      { _id: 1, topics: six('alice'), __v: 0 },
      { _id: 2, topics: six('bob.smith').concat('custom/bob.smith/extra'), __v: 0 },
      { _id: 3, topics: six('carol').concat('availability/carol/+'), __v: 0 },
      { _id: 4, topics: six('service-account'), __v: 0 },
      { _id: 5, topics: six('dave'), __v: 0 },
      { _id: 7, topics: six('alice'), __v: 0 },
    ];
    await topics.insertMany(docs);
    const owners = [
      ['alice', 1],
      ['bob.smith', 2],
      ['carol', 3],
      ['service-account', 4],
      ['dave', 5],
      ['erin', 5],
      ['frank', 99],
      ['mallory', 7],
    ];
    await db.db.collection('accounts').insertMany(owners.map(([username, id]) => ({ username, topics: id })).concat({ username: 'no-topics' }));
    const all = () => topics.find({}).sort({ _id: 1 }).toArray();
    const aclDocs = () => acls.find({}, { projection: { _id: 0, __v: 0 } }).sort({ topic: 1, acc: 1 }).toArray();
    const aclsBefore = await aclDocs();
    const noNames = (r) => {
      for (const name of ['alice', 'bob.smith', 'carol', 'service-account', 'dave', 'mallory']) assert.ok(!(r.stdout + r.stderr).includes(name), 'counts only');
    };

    await t.test('a dry run counts and changes nothing', async () => {
      const before = await all();
      const r = await runScript(SCRIPT, [], { cwd, env: db.env });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /Dry run: nothing changed/);
      assert.match(r.stdout, /Availability pattern ACL \(written by the web app at start-up\): missing/);
      assert.match(r.stdout, /Accounts with a topics document: 8/);
      assert.match(r.stdout, /Availability entry to add: 4/);
      assert.match(r.stdout, /Already had it: 1/);
      assert.match(r.stdout, /Accounts sharing a topics document \(left alone\): 2/);
      assert.match(r.stdout, /Accounts whose topics document is missing: 1/);
      noNames(r);
      assert.deepEqual(await all(), before);
      assert.deepEqual(await aclDocs(), aclsBefore);
    });

    await t.test('--apply adds the entry at the end and changes nothing else, never "acls"; a second run changes nothing', async () => {
      const r = await runScript(SCRIPT, ['--apply'], { cwd, env: db.env });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /Availability entry added: 4/);
      noNames(r);
      const after = await all();
      assert.deepEqual(after, [
        Object.assign({}, docs[0], { topics: docs[0].topics.concat('availability/alice/+') }),
        Object.assign({}, docs[1], { topics: docs[1].topics.concat('availability/bob.smith/+') }),
        docs[2],
        Object.assign({}, docs[3], { topics: docs[3].topics.concat('availability/service-account/+') }),
        docs[4],
        Object.assign({}, docs[5], { topics: docs[5].topics.concat('availability/mallory/+') }),
      ]);
      // The presence/ entry stays (scripts/remove-presence-topic.js takes it
      // out later)
      assert.ok(after[0].topics.includes('presence/alice/+'));
      // No ACL document is written: the pattern is the web app's to write
      assert.deepEqual(await aclDocs(), aclsBefore);
      // Without the presence/ entry, the documents the web app saves now
      // are the same list in the same order, so verification and topic
      // reset still find them
      const { userTopics } = require(path.join(SRC, 'services', 'mqtt-topics'));
      assert.deepEqual(after[0].topics.filter((t) => !t.startsWith('presence/')), userTopics('alice'));

      const again = await runScript(SCRIPT, ['--apply'], { cwd, env: db.env });
      assert.equal(again.status, 0, again.stderr);
      assert.match(again.stdout, /Availability entry added: 0/);
      assert.match(again.stdout, /Already had it: 5/);
      assert.match(again.stdout, /Accounts sharing a topics document \(left alone\): 2/);
      assert.deepEqual(await all(), after);
    });

    await t.test('the report says when the web app has written the pattern', async () => {
      await acls.insertOne({ topic: 'availability/%u/+', acc: 2 });
      const r = await runScript(SCRIPT, [], { cwd, env: db.env });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /Availability pattern ACL \(written by the web app at start-up\): present/);
    });
  } finally {
    await db.stop();
  }
};
