'use strict';
// scripts/add-presence-topic.js gives topics documents saved before presence
// the presence/<username>/+ entry, as an operator runs it: a dry run by
// default, --apply to write, counts only, nothing else in a document
// changed, and a second run changes nothing. A document belongs to the
// account whose topics field refers to it; shared ones are left alone.
const assert = require('assert/strict');
const { tempDir, scriptDatabase, runScript } = require('../script-cli');

module.exports = async (t, { SRC }) => {
  const cwd = tempDir('presence-topic-');

  await t.test('mistakes in the arguments stop it before it connects', async () => {
    for (const args of [['--all'], ['--apply', '--apply'], ['--apply=1'], ['x']]) {
      const r = await runScript('add-presence-topic.js', args, { cwd });
      assert.equal(r.status, 2, args.join(' '));
      assert.doesNotMatch(r.stdout + r.stderr, /Connecting to MongoDB/);
    }
    const r = await runScript('add-presence-topic.js', [], { cwd, env: { PREVIEW_MODE: '1' } });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /refused in preview mode/);
  });

  const db = await scriptDatabase(SRC);
  try {
    const topics = db.db.collection('topics');
    const acls = db.db.collection('acls');
    // As production has them: numbered documents (__v from Mongoose), the
    // four pattern ACLs, an extra grant added by hand, one already done, the
    // service account's list, one two accounts share, one no account refers
    // to, an account whose document is gone, and a list whose entries name
    // someone else (ownership comes from the account, not the entries)
    await acls.insertMany(['command', 'state', 'response', 'message'].map((kind) => ({ topic: kind + '/%u/#', acc: 3, __v: 0 })));
    const docs = [
      { _id: 1, topics: ['command/alice/#', 'state/alice/#', 'response/alice/#', 'message/alice/#'], __v: 0 },
      { _id: 2, topics: ['command/bob.smith/#', 'state/bob.smith/#', 'response/bob.smith/#', 'message/bob.smith/#', 'custom/bob.smith/extra'], __v: 0 },
      { _id: 3, topics: ['command/carol/#', 'state/carol/#', 'response/carol/#', 'message/carol/#', 'presence/carol/+'], __v: 0 },
      { _id: 4, topics: ['command/service-account/#', 'state/service-account/#', 'response/service-account/#', 'message/service-account/#'], __v: 0 },
      { _id: 5, topics: [], __v: 0 },
      { _id: 6, __v: 0 },
      { _id: 7, topics: ['command/alice/#', 'state/alice/#'], __v: 0 },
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
    const noNames = (r) => {
      for (const name of ['alice', 'bob.smith', 'carol', 'service-account', 'dave', 'mallory']) assert.ok(!(r.stdout + r.stderr).includes(name), 'counts only');
    };

    await t.test('a dry run counts and changes nothing', async () => {
      const before = await all();
      const r = await runScript('add-presence-topic.js', [], { cwd, env: db.env });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /Dry run: nothing changed/);
      assert.match(r.stdout, /Presence pattern ACL: missing/);
      assert.match(r.stdout, /Accounts with a topics document: 8/);
      assert.match(r.stdout, /Presence entry to add: 4/);
      assert.match(r.stdout, /Already had it: 1/);
      assert.match(r.stdout, /Accounts sharing a topics document \(left alone\): 2/);
      assert.match(r.stdout, /Accounts whose topics document is missing: 1/);
      noNames(r);
      assert.deepEqual(await all(), before);
      assert.equal(await acls.countDocuments({ topic: 'presence/%u/+' }), 0);
    });

    await t.test('--apply adds the entry at the end and changes nothing else; a second run changes nothing', async () => {
      const r = await runScript('add-presence-topic.js', ['--apply'], { cwd, env: db.env });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /Presence pattern ACL: created/);
      assert.match(r.stdout, /Presence entry added: 4/);
      noNames(r);
      const after = await all();
      assert.deepEqual(after, [
        Object.assign({}, docs[0], { topics: docs[0].topics.concat('presence/alice/+') }),
        Object.assign({}, docs[1], { topics: docs[1].topics.concat('presence/bob.smith/+') }),
        docs[2],
        Object.assign({}, docs[3], { topics: docs[3].topics.concat('presence/service-account/+') }),
        docs[4],
        docs[5],
        Object.assign({}, docs[6], { topics: docs[6].topics.concat('presence/mallory/+') }),
      ]);
      const pattern = await acls.findOne({ topic: 'presence/%u/+' }, { projection: { _id: 0 } });
      assert.deepEqual(pattern, { topic: 'presence/%u/+', acc: 3 });
      assert.equal(await acls.countDocuments({}), 5, 'the other ACLs are untouched');
      // The documents the web app saves now are the same list in the same
      // order, so verification and topic reset still find them (once the
      // notification and availability migrations have added their entries
      // after presence)
      const { userTopics } = require(require('path').join(SRC, 'services', 'mqtt-topics'));
      assert.deepEqual(after[0].topics, userTopics('alice').filter((t) => !t.startsWith('notification/') && !t.startsWith('availability/')));

      const again = await runScript('add-presence-topic.js', ['--apply'], { cwd, env: db.env });
      assert.equal(again.status, 0, again.stderr);
      assert.match(again.stdout, /Presence pattern ACL: present/);
      assert.match(again.stdout, /Presence entry added: 0/);
      assert.match(again.stdout, /Already had it: 5/);
      assert.match(again.stdout, /Accounts sharing a topics document \(left alone\): 2/);
      assert.deepEqual(await all(), after);
    });
  } finally {
    await db.stop();
  }
};
