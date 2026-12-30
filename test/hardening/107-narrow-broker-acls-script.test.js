'use strict';
// scripts/narrow-broker-acls.js removes the read-and-write (acc 3) pattern
// documents once the narrow ones are there (docs/operations/
// broker-acls-0.60.md): a dry run by default, --apply to narrow,
// --rollback to see the way back and --rollback --apply to take it. Counts
// only (no usernames or topics). The narrow documents are written before
// any acc 3 document is deleted, and the way back writes acc 3 before it
// deletes the narrow ones, so accounts never lose access on the way. After
// the broker's ACL cache has had time to expire, retained messages are
// handled: command/ and message/ are overwritten with {}, never an empty
// message, because add-in 0.4 stops on an empty message there. Retained
// state/ and response/ are left as they are, since Node-RED may publish a
// newer one while the script runs; --clear-state clears them, for a
// coordinated maintenance window only. Running either twice changes
// nothing more. availability/ (new in 0.60, never acc 3) gets its narrow
// document like the others, and the way back leaves it.
const assert = require('assert/strict');
const path = require('path');
const { tempDir, scriptDatabase, runScript } = require('../script-cli');

module.exports = async (t, { SRC }) => {
  const cwd = tempDir('narrow-acls-');
  const SCRIPT = 'narrow-broker-acls.js';
  const WIDE = ['command/%u/#', 'state/%u/#', 'response/%u/#', 'message/%u/#', 'presence/%u/+'];
  const NARROW = [
    ['command/%u/#', 1],
    ['command/%u/#', 4],
    ['state/%u/#', 2],
    ['response/%u/#', 2],
    ['message/%u/#', 1],
    ['message/%u/#', 4],
    ['presence/%u/+', 2],
    ['availability/%u/+', 2],
  ];

  await t.test('mistakes in the arguments stop it before it connects', async () => {
    for (const args of [['--all'], ['--apply', '--apply'], ['--apply=1'], ['--rollback=1'], ['x'], ['--clear-state=1'], ['--rollback', '--clear-state']]) {
      const r = await runScript(SCRIPT, args, { cwd });
      assert.equal(r.status, 2, args.join(' '));
    }
    const r = await runScript(SCRIPT, [], { cwd, env: { PREVIEW_MODE: '1' } });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /refused in preview mode/);
  });

  const db = await scriptDatabase(SRC);
  try {
    const acls = db.db.collection('acls');
    const accounts = db.db.collection('accounts');
    // As production has it before 0.60, plus the narrow documents 0.60's
    // start-up adds, and the notification pattern
    await acls.insertMany(WIDE.map((topic) => ({ topic, acc: 3, __v: 0 })));
    await acls.insertMany([
      { topic: 'command/%u/#', acc: 1 },
      { topic: 'state/%u/#', acc: 2 },
      { topic: 'notification/%u/#', acc: 1 },
      { topic: 'notification/%u/#', acc: 4 },
    ]);
    await accounts.insertMany([
      { username: 'service-account', superuser: true, password: 'PBKDF2$x', isVerified: true },
      { username: 'alice', isVerified: true, password: 'PBKDF2$a' },
      { username: 'bob.smith', isVerified: true, acls: [{ topic: 'command/bob.smith/#', acc: 3 }] },
      { username: 'carol', isVerified: true, acls: [{ topic: 'state/carol/#', acc: 1 }] },
      { username: 'admin-person', superuser: true, password: 'PBKDF2$y' },
      { username: 'victim/user' },
    ]);
    const env = Object.assign({ MQTT_USER: 'service-account', MQTT_URL: 'mqtt://127.0.0.1:9' }, db.env);
    const names = ['alice', 'bob.smith', 'carol', 'service-account', 'admin-person', 'victim'];
    const noNames = (r) => {
      for (const name of names) assert.ok(!(r.stdout + r.stderr).includes(name), 'counts only: ' + name);
    };
    const all = () => acls.find({}, { projection: { _id: 0, topic: 1, acc: 1 } }).sort({ topic: 1, acc: 1 }).toArray();
    const migration = require(path.join(SRC, '..', 'scripts', SCRIPT));
    // The order of writes to "acls"
    const recorded = [];
    const watched = {
      collection(name) {
        const c = db.db.collection(name);
        if (name !== 'acls') return c;
        return new Proxy(c, {
          get(target, prop) {
            const v = target[prop];
            if (typeof v !== 'function') return v;
            return (...args) => {
              if (/^(update|delete|insert)/.test(String(prop))) recorded.push({ op: String(prop), filter: args[0] });
              return v.apply(target, args);
            };
          },
        });
      },
    };
    // A broker holding retained messages, and the clears it was given
    const retained = new Map([
      ['command/alice/1', '{"directive":{}}'],
      ['command/alice/2', '{}'],
      ['message/alice/1', '{"severity":"warn"}'],
      ['state/alice/1', '{"payload":{}}'],
      ['response/alice/1', '{"success":true}'],
    ]);
    const cleared = [];
    const fakeBroker = {
      async scanAsync() {
        return [...retained.entries()].map(([topic, payload]) => ({ topic, payload: Buffer.from(payload) }));
      },
      async clearAsync(topic, payload) {
        cleared.push({ topic, payload, at: Date.now() });
        if (payload === '') retained.delete(topic);
        else retained.set(topic, payload);
      },
    };

    await t.test('a dry run counts, without a broker too, and changes nothing', async () => {
      const before = await all();
      const r = await runScript(SCRIPT, [], { cwd, env });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /Dry run: nothing changed/);
      assert.match(r.stdout, /Read and write pattern documents \(acc 3\): 5/);
      assert.match(r.stdout, /Narrow pattern documents missing: 6/);
      assert.match(r.stdout, /Other documents that give accounts wider access: 0/);
      assert.match(r.stdout, /Accounts with their own ACL list: 2/);
      assert.match(r.stdout, /Of those, giving wider access \(narrowing does not change them\): 1/);
      assert.match(r.stdout, /Usernames that are not one safe topic level: 1/);
      assert.match(r.stdout, /Superuser accounts with an MQTT password, other than the service account: 1/);
      assert.match(r.stdout, /Retained messages: not counted \(the broker could not be reached\)/);
      noNames(r);
      assert.deepEqual(await all(), before);
    });

    await t.test('--apply without the broker is refused and changes nothing', async () => {
      const before = await all();
      const r = await runScript(SCRIPT, ['--apply'], { cwd, env });
      assert.equal(r.status, 1);
      assert.match(r.stderr, /Nothing was changed/);
      noNames(r);
      assert.deepEqual(await all(), before);
      await assert.rejects(migration.narrowAsync(db.db, { apply: true, serviceUser: 'service-account', broker: null, waitAsync: async () => {} }), /Nothing was changed/);
      assert.deepEqual(await all(), before);
    });

    await t.test('--apply is refused while the service account is not a superuser', async () => {
      const before = await all();
      await assert.rejects(
        migration.narrowAsync(db.db, { apply: true, serviceUser: 'alice', broker: fakeBroker, waitAsync: async () => {} }),
        /not a superuser/
      );
      assert.deepEqual(await all(), before);
      assert.equal(cleared.length, 0);
    });

    await t.test('the dry run with a broker counts retained messages by kind, never their topics', async () => {
      const counts = await migration.narrowAsync(db.db, { apply: false, serviceUser: 'service-account', broker: fakeBroker });
      assert.deepEqual(counts.retained, { command: 1, message: 1, state: 1, response: 1, neutral: 1, kept: 2 });
      const text = migration.report(counts, false);
      assert.match(text, /Retained command\/ messages: 1/);
      assert.match(text, /Retained command\/ and message\/ messages already \{\}: 1/);
      assert.ok(!/alice/.test(text));
      assert.equal(cleared.length, 0);
    });

    await t.test('--apply: narrow documents first, then acc 3 deleted, then the wait, then the retained messages', async () => {
      recorded.length = 0;
      let atWait;
      const counts = await migration.narrowAsync(watched, {
        apply: true,
        serviceUser: 'service-account',
        broker: fakeBroker,
        waitAsync: async () => {
          atWait = { docs: await all(), cleared: cleared.length };
        },
      });
      assert.equal(counts.narrowAdded, 6);
      assert.equal(counts.wideDeleted, 5);
      // Every narrow write comes before the first delete
      const firstDelete = recorded.findIndex((r) => r.op.startsWith('delete'));
      const lastUpsert = recorded.map((r) => r.op).lastIndexOf('updateOne');
      assert.ok(firstDelete > lastUpsert, JSON.stringify(recorded.map((r) => r.op)));
      // At the wait: narrow, nothing cleared yet
      assert.equal(atWait.cleared, 0);
      assert.ok(!atWait.docs.some((d) => d.acc === 3));
      // The retained messages: {} on command/ and message/, none twice, at
      // most 50 a second; state/ and response/ left as they are
      assert.deepEqual(
        cleared.map((c) => [c.topic, c.payload]).sort(),
        [['command/alice/1', '{}'], ['message/alice/1', '{}']]
      );
      assert.ok(!cleared.some((c) => c.topic.startsWith('command/') && c.payload === ''), 'never empty on command/');
      assert.ok(cleared.at(-1).at - cleared[0].at >= 15, 'paced');
      assert.equal(counts.cleared, 0);
      assert.equal(counts.overwritten, 2);
      assert.ok(retained.has('state/alice/1') && retained.has('response/alice/1'), 'state/ and response/ kept');
      assert.deepEqual(await all(), [
        { topic: 'availability/%u/+', acc: 2 },
        { topic: 'command/%u/#', acc: 1 },
        { topic: 'command/%u/#', acc: 4 },
        { topic: 'message/%u/#', acc: 1 },
        { topic: 'message/%u/#', acc: 4 },
        { topic: 'notification/%u/#', acc: 1 },
        { topic: 'notification/%u/#', acc: 4 },
        { topic: 'presence/%u/+', acc: 2 },
        { topic: 'response/%u/#', acc: 2 },
        { topic: 'state/%u/#', acc: 2 },
      ]);
      const text = migration.report(counts, true);
      assert.match(text, /Read and write pattern documents deleted: 5/);
      assert.match(text, /Retained state\/ and response\/ messages left as they are: 2/);
      assert.match(text, /warning: 1 account\(s\) keep wider access through their own ACL list/i);
      assert.match(text, /warning: 1 superuser account\(s\)/i);
    });

    await t.test('--clear-state also clears retained state/ and response/ with an empty message', async () => {
      cleared.length = 0;
      const counts = await migration.narrowAsync(db.db, { apply: true, clearState: true, serviceUser: 'service-account', broker: fakeBroker, waitAsync: async () => {} });
      assert.deepEqual(cleared.map((c) => [c.topic, c.payload]).sort(), [['response/alice/1', ''], ['state/alice/1', '']]);
      assert.equal(counts.cleared, 2);
      assert.equal(counts.overwritten, 0);
    });

    await t.test('a second --apply changes nothing', async () => {
      const before = await all();
      cleared.length = 0;
      const counts = await migration.narrowAsync(db.db, { apply: true, serviceUser: 'service-account', broker: fakeBroker, waitAsync: async () => {} });
      assert.equal(counts.narrowAdded, 0);
      assert.equal(counts.wideDeleted, 0);
      assert.equal(counts.cleared + counts.overwritten, 0);
      assert.equal(cleared.length, 0);
      assert.deepEqual(await all(), before);
      const dry = await runScript(SCRIPT, [], { cwd, env });
      assert.match(dry.stdout, /Read and write pattern documents \(acc 3\): 0/);
      assert.match(dry.stdout, /Narrow pattern documents missing: 0/);
    });

    await t.test('the way back: acc 3 written before the narrow documents go; notification and availability untouched; twice is safe', async () => {
      const dry = await runScript(SCRIPT, ['--rollback'], { cwd, env });
      assert.equal(dry.status, 0, dry.stderr);
      assert.match(dry.stdout, /Rollback dry run: nothing changed/);
      assert.match(dry.stdout, /Read and write pattern documents to add: 5/);
      assert.match(dry.stdout, /Narrow pattern documents to delete: 7/);
      noNames(dry);
      recorded.length = 0;
      const counts = await migration.rollbackAsync(watched, { apply: true });
      assert.equal(counts.wideAdded, 5);
      assert.equal(counts.narrowDeleted, 7);
      const firstDelete = recorded.findIndex((r) => r.op.startsWith('delete'));
      const lastUpsert = recorded.map((r) => r.op).lastIndexOf('updateOne');
      assert.ok(firstDelete > lastUpsert, JSON.stringify(recorded.map((r) => r.op)));
      assert.deepEqual(await all(), [
        { topic: 'availability/%u/+', acc: 2 },
        { topic: 'command/%u/#', acc: 3 },
        { topic: 'message/%u/#', acc: 3 },
        { topic: 'notification/%u/#', acc: 1 },
        { topic: 'notification/%u/#', acc: 4 },
        { topic: 'presence/%u/+', acc: 3 },
        { topic: 'response/%u/#', acc: 3 },
        { topic: 'state/%u/#', acc: 3 },
      ]);
      const again = await runScript(SCRIPT, ['--rollback', '--apply'], { cwd, env });
      assert.equal(again.status, 0, again.stderr);
      assert.match(again.stdout, /Read and write pattern documents added: 0/);
      assert.match(again.stdout, /Narrow pattern documents deleted: 0/);
      noNames(again);
      assert.equal(await acls.countDocuments({}), 8);
    });

    await t.test('apply and rollback take one lock: a second run is refused while it is held, and a stale lock is taken over', async () => {
      const locks = db.db.collection('scriptlocks');
      const opts = { apply: true, serviceUser: 'service-account', broker: fakeBroker };
      // While an apply runs (here, during its wait), a rollback and a
      // second apply are refused and change nothing
      let during;
      await migration.narrowAsync(db.db, Object.assign({}, opts, {
        waitAsync: async () => {
          const before = await all();
          during = {
            held: await locks.countDocuments({}),
            rollback: await migration.rollbackAsync(db.db, { apply: true }).then(() => 'ran', (e) => e.message),
            apply: await migration.narrowAsync(db.db, Object.assign({}, opts, { waitAsync: async () => {} })).then(() => 'ran', (e) => e.message),
            unchanged: JSON.stringify(await all()) === JSON.stringify(before),
          };
        },
      }));
      assert.equal(during.held, 1);
      assert.match(during.rollback, /another .* is running.*Nothing was changed/);
      assert.match(during.apply, /another .* is running.*Nothing was changed/);
      assert.ok(during.unchanged);
      assert.equal(await locks.countDocuments({}), 0, 'released at the end');
      // A dry run does not need the lock
      await locks.insertOne({ _id: 'narrow-broker-acls', at: new Date(), holder: 'x' });
      await migration.narrowAsync(db.db, { apply: false, serviceUser: 'service-account', broker: fakeBroker });
      await migration.rollbackAsync(db.db, { apply: false });
      await assert.rejects(migration.rollbackAsync(db.db, { apply: true }), /another .* is running/);
      // A lock left by a run that died is taken over once it is stale
      await locks.updateOne({ _id: 'narrow-broker-acls' }, { $set: { at: new Date(Date.now() - 2 * 60 * 60 * 1000) } });
      await migration.narrowAsync(db.db, Object.assign({}, opts, { waitAsync: async () => {} }));
      assert.equal(await locks.countDocuments({}), 0);
      // Released after a refusal too
      await assert.rejects(migration.narrowAsync(db.db, Object.assign({}, opts, { broker: null, waitAsync: async () => {} })), /Nothing was changed/);
      assert.equal(await locks.countDocuments({}), 0);
    });

    await t.test('a run that no longer owns the lock stops before its next change', async () => {
      const locks = db.db.collection('scriptlocks');
      const LOCK = 'narrow-broker-acls';
      const takeOver = () => locks.updateOne({ _id: LOCK }, { $set: { holder: 'another-run', at: new Date() } });
      const opts = { apply: true, serviceUser: 'service-account', broker: fakeBroker };
      const wideLeft = () => acls.countDocuments({ acc: 3 });

      // Taken over between the narrow writes and the acc 3 delete (a
      // stalled run whose lease ran out): the delete is not made
      await migration.rollbackAsync(db.db, { apply: true });
      await acls.deleteMany({ acc: { $in: [1, 2, 4] }, topic: { $not: /^notification/ } });
      let tookOver = false;
      const stalled = {
        collection(name) {
          const c = db.db.collection(name);
          if (name !== 'acls') return c;
          return new Proxy(c, {
            get(target, prop) {
              const v = target[prop];
              if (typeof v !== 'function') return v;
              // Cursors as they are
              if (prop === 'find') return v.bind(target);
              return async (...args) => {
                const result = await v.apply(target, args);
                if (prop === 'updateOne' && !tookOver) {
                  tookOver = true;
                  await takeOver();
                }
                return result;
              };
            },
          });
        },
      };
      await assert.rejects(migration.narrowAsync(stalled, Object.assign({}, opts, { waitAsync: async () => {} })), /no longer holds the lock/);
      assert.equal(await wideLeft(), 5, 'the acc 3 documents were not deleted');
      assert.equal((await locks.findOne({ _id: LOCK })).holder, 'another-run', 'the new holder keeps its lock');
      await locks.deleteMany({});

      // Taken over during the wait: no retained message is touched
      cleared.length = 0;
      retained.set('command/alice/3', '{"directive":{"a":1}}');
      await assert.rejects(migration.narrowAsync(db.db, Object.assign({}, opts, { waitAsync: takeOver })), /no longer holds the lock/);
      assert.equal(cleared.length, 0);
      await locks.deleteMany({});

      // Its own lease ran out (nobody took it yet): it stops too
      await migration.rollbackAsync(db.db, { apply: true });
      await assert.rejects(
        migration.narrowAsync(db.db, Object.assign({}, opts, { waitAsync: () => locks.updateOne({ _id: LOCK }, { $set: { at: new Date(Date.now() - 2 * 60 * 60 * 1000) } }) })),
        /no longer holds the lock/
      );
      assert.equal(cleared.length, 0);
      await locks.deleteMany({});

      // Taken over between clear batches: renewing does not win it back
      retained.set('command/alice/4', '{"directive":{"b":1}}');
      retained.set('command/alice/5', '{"directive":{"c":1}}');
      const broker = {
        scanAsync: () => fakeBroker.scanAsync(),
        async clearAsync(topic, payload) {
          await fakeBroker.clearAsync(topic, payload);
          await takeOver();
        },
      };
      await assert.rejects(migration.narrowAsync(db.db, Object.assign({}, opts, { broker, lockCheckEvery: 1, waitAsync: async () => {} })), /no longer holds the lock/);
      assert.equal(cleared.length, 1, 'stopped after the first batch');
      assert.equal((await locks.findOne({ _id: LOCK })).holder, 'another-run');
      await locks.deleteMany({});

      // A rollback taken over before its delete leaves the narrow documents
      await migration.narrowAsync(db.db, Object.assign({}, opts, { waitAsync: async () => {} }));
      tookOver = false;
      const narrowBefore = await acls.countDocuments({ acc: { $in: [1, 2, 4] } });
      await assert.rejects(migration.rollbackAsync(stalled, { apply: true }), /no longer holds the lock/);
      assert.equal(await acls.countDocuments({ acc: { $in: [1, 2, 4] } }), narrowBefore);
      await locks.deleteMany({});
    });

    await t.test('taking over a stale lock is logged, without the holder id', async () => {
      const locks = db.db.collection('scriptlocks');
      await locks.insertOne({ _id: 'narrow-broker-acls', at: new Date(Date.now() - 2 * 60 * 60 * 1000), holder: 'deadbeefdeadbeef' });
      const lines = [];
      await migration.rollbackAsync(db.db, { apply: true, log: (l) => lines.push(l) });
      assert.equal(lines.length, 1, lines.join('\n'));
      assert.match(lines[0], /took over a stale lock.*120 minutes/i);
      assert.ok(!lines[0].includes('deadbeef'));
      const quiet = [];
      await migration.rollbackAsync(db.db, { apply: true, log: (l) => quiet.push(l) });
      assert.equal(quiet.length, 0, 'a free lock is not logged');
      await migration.narrowAsync(db.db, { apply: true, serviceUser: 'service-account', broker: fakeBroker, waitAsync: async () => {} });
    });

    await t.test('copies of a document are not written twice', async () => {
      await migration.narrowAsync(db.db, { apply: true, serviceUser: 'service-account', broker: fakeBroker, waitAsync: async () => {} });
      await migration.narrowAsync(db.db, { apply: true, serviceUser: 'service-account', broker: fakeBroker, waitAsync: async () => {} });
      for (const [topic, acc] of NARROW) assert.equal(await acls.countDocuments({ topic, acc }), 1, topic + ' ' + acc);
    });
  } finally {
    await db.stop();
  }
};
