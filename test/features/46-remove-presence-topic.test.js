'use strict';
// scripts/remove-presence-topic.js takes the retired presence topic out of
// the broker's records, as an operator runs it: a dry run by default,
// --apply removes the presence/<username>/+ entry from each topics document
// and deletes the presence/%u/+ pattern documents, counts only, nothing
// else changed, and a second run changes nothing. --rollback --apply puts
// both back where 0.61 has them. A document belongs to the account whose
// topics field refers to it; shared ones are left alone.
const assert = require('assert/strict');
const path = require('path');
const { tempDir, scriptDatabase, runScript } = require('../script-cli');

module.exports = async (t, { SRC }) => {
  const SCRIPT = 'remove-presence-topic.js';
  const cwd = tempDir('remove-presence-');

  await t.test('mistakes in the arguments stop it before it connects', async () => {
    for (const args of [['--all'], ['--apply', '--apply'], ['--rollback=1'], ['x']]) {
      const r = await runScript(SCRIPT, args, { cwd });
      assert.equal(r.status, 2, args.join(' '));
      assert.doesNotMatch(r.stdout + r.stderr, /Connecting to MongoDB/);
    }
    const r = await runScript(SCRIPT, ['--apply'], { cwd, env: { PREVIEW_MODE: '1' } });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /refused in preview mode/);
  });

  const db = await scriptDatabase(SRC);
  try {
    const topics = db.db.collection('topics');
    const acls = db.db.collection('acls');
    // As 0.61 leaves them: the narrow pattern documents with presence acc 2,
    // an acc 3 presence document a narrowing never removed, an extra grant
    // added by hand, and topics documents with the 0.61 list
    const list061 = (u) => ['command/' + u + '/#', 'state/' + u + '/#', 'response/' + u + '/#', 'message/' + u + '/#', 'presence/' + u + '/+', 'notification/' + u + '/#', 'availability/' + u + '/+'];
    const otherAcls = [
      { _id: 101, topic: 'command/%u/#', acc: 1, __v: 0 },
      { _id: 102, topic: 'command/%u/#', acc: 4, __v: 0 },
      { _id: 103, topic: 'state/%u/#', acc: 2, __v: 0 },
      { _id: 104, topic: 'availability/%u/+', acc: 2, __v: 0 },
      { _id: 105, topic: 'custom/%u/extra', acc: 2, __v: 0 },
    ];
    await acls.insertMany(otherAcls.concat([
      { _id: 106, topic: 'presence/%u/+', acc: 2, __v: 0 },
      { _id: 107, topic: 'presence/%u/+', acc: 3, __v: 0 },
    ]));
    // alice and the service account: the 0.61 list; bob.smith: an extra
    // entry after it; carol: the 0.62 list already; dave and erin share one;
    // frank's is gone; mallory's names someone else's presence entry too
    // (ownership comes from the account, not the entries); 8: no account
    // refers to it
    const docs = [
      { _id: 1, topics: list061('alice'), __v: 0 },
      { _id: 2, topics: list061('bob.smith').concat('custom/bob.smith/extra'), __v: 0 },
      { _id: 3, topics: list061('carol').filter((e) => !e.startsWith('presence/')), __v: 0 },
      { _id: 4, topics: list061('service-account'), __v: 0 },
      { _id: 5, topics: list061('dave'), __v: 0 },
      { _id: 7, topics: ['command/mallory/#', 'presence/alice/+', 'presence/mallory/+'], __v: 0 },
      { _id: 8, topics: list061('nobody'), __v: 0 },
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
    const allAcls = () => acls.find({}).sort({ _id: 1 }).toArray();
    const without = (doc, entry) => Object.assign({}, doc, { topics: doc.topics.filter((e) => e !== entry) });
    const noNames = (r) => {
      for (const name of ['alice', 'bob.smith', 'carol', 'service-account', 'dave', 'erin', 'mallory']) assert.ok(!(r.stdout + r.stderr).includes(name), 'counts only');
    };

    await t.test('a dry run counts and changes nothing', async () => {
      const before = await all();
      const beforeAcls = await allAcls();
      const r = await runScript(SCRIPT, [], { cwd, env: db.env });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /Dry run: nothing changed/);
      assert.match(r.stdout, /Presence pattern documents in acls before the run: 2/);
      assert.match(r.stdout, /Presence pattern documents to delete: 2/);
      assert.match(r.stdout, /Accounts with a topics document: 8/);
      assert.match(r.stdout, /Presence entry to remove: 4/);
      assert.match(r.stdout, /Already without it: 1/);
      assert.match(r.stdout, /Accounts sharing a topics document \(left alone\): 2/);
      assert.match(r.stdout, /Accounts whose topics document is missing: 1/);
      noNames(r);
      assert.deepEqual(await all(), before);
      assert.deepEqual(await allAcls(), beforeAcls);
    });

    let removed;
    await t.test('--apply removes the entry and the pattern and changes nothing else; a second run changes nothing', async () => {
      const r = await runScript(SCRIPT, ['--apply'], { cwd, env: db.env });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /Run \(--apply\)/);
      assert.match(r.stdout, /Presence pattern documents deleted: 2/);
      assert.match(r.stdout, /Presence entry removed: 4/);
      noNames(r);
      removed = await all();
      assert.deepEqual(removed, [
        without(docs[0], 'presence/alice/+'),
        without(docs[1], 'presence/bob.smith/+'),
        docs[2],
        without(docs[3], 'presence/service-account/+'),
        docs[4],
        without(docs[5], 'presence/mallory/+'),
        docs[6],
      ]);
      assert.deepEqual(await allAcls(), otherAcls, 'only the presence pattern documents went');
      // The list the web app saves now, so verification and topic reset
      // find the document again
      const { userTopics } = require(path.join(SRC, 'services', 'mqtt-topics'));
      assert.deepEqual(removed[0].topics, userTopics('alice'));

      const again = await runScript(SCRIPT, ['--apply'], { cwd, env: db.env });
      assert.equal(again.status, 0, again.stderr);
      assert.match(again.stdout, /Presence pattern documents deleted: 0/);
      assert.match(again.stdout, /Presence entry removed: 0/);
      assert.match(again.stdout, /Already without it: 5/);
      assert.deepEqual(await all(), removed);
      assert.deepEqual(await allAcls(), otherAcls);
    });

    await t.test('--rollback --apply puts the entry back where 0.61 lists it and writes the pattern with acc 2', async () => {
      const dry = await runScript(SCRIPT, ['--rollback'], { cwd, env: db.env });
      assert.equal(dry.status, 0, dry.stderr);
      assert.match(dry.stdout, /Rollback dry run: nothing changed/);
      assert.match(dry.stdout, /Presence pattern documents to write: 1/);
      assert.match(dry.stdout, /Presence entry to put back: 5/);
      assert.deepEqual(await all(), removed);
      assert.deepEqual(await allAcls(), otherAcls);

      const r = await runScript(SCRIPT, ['--rollback', '--apply'], { cwd, env: db.env });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /Rollback \(--rollback --apply\)/);
      assert.match(r.stdout, /Presence pattern documents written: 1/);
      assert.match(r.stdout, /Presence entry put back: 5/);
      noNames(r);
      const back = await all();
      // Each list as before the removal; carol's, which never had it, now
      // matches the 0.61 list too
      assert.deepEqual(back, [docs[0], docs[1], Object.assign({}, docs[2], { topics: list061('carol') }), docs[3], docs[4], docs[5], docs[6]]);
      const pattern = await acls.find({ topic: 'presence/%u/+' }, { projection: { _id: 0 } }).toArray();
      assert.deepEqual(pattern, [{ topic: 'presence/%u/+', acc: 2 }]);
      assert.equal(await acls.countDocuments({}), otherAcls.length + 1, 'the other ACLs are untouched');

      const again = await runScript(SCRIPT, ['--rollback', '--apply'], { cwd, env: db.env });
      assert.equal(again.status, 0, again.stderr);
      assert.match(again.stdout, /Presence pattern documents written: 0/);
      assert.match(again.stdout, /Presence entry put back: 0/);
      assert.match(again.stdout, /Already had it: 5/);
      assert.deepEqual(await all(), back);
    });
  } finally {
    await db.stop();
  }
};
