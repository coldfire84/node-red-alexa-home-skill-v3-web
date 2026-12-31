'use strict';
// Broker access for accounts, narrowed (docs/operations/broker-acls-0.60.md):
// accounts may only read and subscribe on command/ and message/ (acc 1 and
// 4), and only publish on state/, response/ and availability/ (acc 2).
// presence/ is retired: start-up no longer writes it, and a document still
// there is reported as 'retired', not 'wide'. Start-up
// writes these documents beside any older read-and-write (acc 3) ones, so
// nothing changes until scripts/narrow-broker-acls.js removes those. It
// reports 'narrow', 'retired' or 'wide', and counts superusers with an MQTT password
// other than the service account; the Admin statistics page shows both.
// Refresh analytics checks the access again, so the page is current once
// a script has removed the documents, without a restart.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { app, SRC, fixtures }) => {
  const topics = require(path.join(SRC, 'services', 'mqtt-topics'));
  const brokerAcls = require(path.join(SRC, 'services', 'broker-acls'));
  const { createACL } = require(path.join(SRC, 'services', 'func-services'));
  const Acls = fixtures.model('acls');
  const NARROW = [
    { topic: 'command/%u/#', acc: 1 },
    { topic: 'command/%u/#', acc: 4 },
    { topic: 'state/%u/#', acc: 2 },
    { topic: 'response/%u/#', acc: 2 },
    { topic: 'message/%u/#', acc: 1 },
    { topic: 'message/%u/#', acc: 4 },
    { topic: 'availability/%u/+', acc: 2 },
  ];
  const WIDE = ['command/%u/#', 'state/%u/#', 'response/%u/#', 'message/%u/#'];

  await t.test('the table: read only on command/ and message/, write only on state/, response/ and availability/', () => {
    const byTopic = topics.PATTERN_ACLS.filter((a) => a.topic !== topics.NOTIFICATION_PATTERN);
    assert.deepEqual(byTopic, NARROW);
    assert.ok(!topics.PATTERN_ACLS.some((a) => a.acc === 3), 'never read and write');
    // The older documents the migration removes; availability never had one
    assert.deepEqual(topics.WIDE_PATTERN_ACLS, WIDE.map((topic) => ({ topic, acc: 3 })));
    assert.ok(!topics.WIDE_PATTERN_ACLS.some((a) => a.topic.startsWith('availability/')));
  });

  await t.test('start-up writes the narrow documents, availability last and optional, never presence and never acc 3', async () => {
    const asked = [];
    const result = await brokerAcls.setupAsync({
      createACL: async (pattern, acc) => {
        asked.push({ topic: pattern, acc });
        return { topic: pattern, acc };
      },
    });
    assert.equal(result.required, true);
    assert.equal(result.availability, 'created');
    // Then availability/platform for every account, read only
    assert.deepEqual(asked, NARROW.concat([
      { topic: 'availability/platform', acc: 1 },
      { topic: 'availability/platform', acc: 4 },
    ]));
  });

  await t.test('start-up leaves older acc 3 documents where they are, and reports wide until they go', async () => {
    await Acls.insertMany(WIDE.map((topic) => ({ topic, acc: 3 })));
    try {
      const result = await brokerAcls.setupAsync({ createACL });
      assert.equal(result.access, 'wide');
      assert.equal(brokerAcls.accessState(), 'wide');
      for (const topic of WIDE) assert.equal(await Acls.countDocuments({ topic, acc: 3 }), 1, topic);
      for (const doc of NARROW) assert.equal(await Acls.countDocuments(doc), 1, doc.topic + ' ' + doc.acc);
    } finally {
      await Acls.deleteMany({ topic: { $in: WIDE }, acc: 3 });
    }
    assert.equal((await brokerAcls.setupAsync({ createACL })).access, 'narrow');
    assert.equal(brokerAcls.accessState(), 'narrow');
  });

  await t.test('any document or own rule that lets accounts publish commands or read state is wide', async () => {
    for (const doc of [
      { topic: 'command/%u/#', acc: 2 },
      { topic: 'message/%u/+', acc: 3 },
      { topic: 'state/%u/#', acc: 3 },
      { topic: 'availability/%u/+', acc: 3 },
      { topic: '#', acc: 2 },
      { topic: '+/%u/#', acc: 3 },
    ]) {
      const extra = await Acls.create(doc);
      try {
        assert.equal((await brokerAcls.setupAsync({ createACL })).access, 'wide', doc.topic + ' ' + doc.acc);
      } finally {
        await Acls.deleteOne({ _id: extra._id });
      }
    }
    const user = await fixtures.createUser();
    const accounts = fixtures.Account.collection;
    try {
      await accounts.updateOne({ _id: user._id }, { $set: { acls: [{ topic: 'state/' + user.username + '/#', acc: 1 }] } });
      assert.equal((await brokerAcls.setupAsync({ createACL })).access, 'narrow', 'reading is not reading state for others');
      await accounts.updateOne({ _id: user._id }, { $set: { acls: [{ topic: 'command/' + user.username + '/#', acc: 3 }] } });
      assert.equal((await brokerAcls.setupAsync({ createACL })).access, 'wide', "an account's own rule");
    } finally {
      await accounts.updateOne({ _id: user._id }, { $unset: { acls: 1 } });
    }
    const find = Acls.find;
    Acls.find = () => ({ lean: () => ({ exec: () => Promise.reject(new Error('read refused')) }) });
    try {
      assert.equal((await brokerAcls.setupAsync({ createACL })).access, 'failed');
    } finally {
      Acls.find = find;
    }
    assert.equal((await brokerAcls.setupAsync({ createACL })).access, 'narrow');
  });

  await t.test('a presence/ document left by older releases is reported as retired, not wide, and shown on Admin', async () => {
    const docs = await Acls.insertMany([
      { topic: 'presence/%u/+', acc: 2 },
      { topic: 'presence/%u/+', acc: 3 },
    ]);
    try {
      assert.equal((await brokerAcls.setupAsync({ createACL })).access, 'retired');
      assert.equal(brokerAcls.accessState(), 'retired');
      const session = await fixtures.login(app, await fixtures.createUser({ admin: true }));
      await require(path.join(SRC, 'services', 'admin-stats')).countAndSaveAsync();
      const page = await session.get('/admin/analytics');
      assert.match(page.text, /Broker access for accounts<\/th><td class="num">Narrow \(retired presence ACL left: run scripts\/remove-presence-topic.js\)/);
      // A wide document still counts as wide
      const extra = await Acls.create({ topic: 'command/%u/#', acc: 3 });
      try {
        assert.equal((await brokerAcls.setupAsync({ createACL })).access, 'wide');
      } finally {
        await Acls.deleteOne({ _id: extra._id });
      }
    } finally {
      await Acls.deleteMany({ _id: { $in: docs.map((d) => d._id) } });
    }
    assert.equal((await brokerAcls.setupAsync({ createACL })).access, 'narrow');
  });

  await t.test('Refresh analytics checks the access again: retired, then narrow once the presence/ document is gone', async () => {
    const adminStats = require(path.join(SRC, 'services', 'admin-stats'));
    const doc = await Acls.create({ topic: 'presence/%u/+', acc: 2 });
    let removed = false;
    // An admin account for this test only: later files count the admins
    // (alert emails go to each)
    const admin = await fixtures.createUser({ admin: true });
    try {
      assert.equal((await brokerAcls.setupAsync({ createACL })).access, 'retired');
      const session = await fixtures.login(app, admin);
      await adminStats.countAndSaveAsync();
      assert.match((await session.get('/admin/analytics')).text, /Broker access for accounts<\/th><td class="num">Narrow \(retired presence ACL left/);
      // scripts/remove-presence-topic.js --apply, while the app runs
      await Acls.deleteOne({ _id: doc._id });
      removed = true;
      assert.equal(brokerAcls.accessState(), 'retired', 'unchanged until a refresh');
      await adminStats.countAndSaveAsync();
      assert.equal(brokerAcls.accessState(), 'narrow');
      const page = await session.get('/admin/analytics');
      assert.match(page.text, /Broker access for accounts<\/th><td class="num">Narrow<\/td>/);
      // And a wide document added later shows at the next refresh
      const extra = await Acls.create({ topic: 'command/%u/#', acc: 3 });
      try {
        await adminStats.countAndSaveAsync();
        assert.equal(brokerAcls.accessState(), 'wide');
      } finally {
        await Acls.deleteOne({ _id: extra._id });
      }
      assert.equal(await brokerAcls.recheckAccessAsync(), 'narrow');
    } finally {
      if (!removed) await Acls.deleteOne({ _id: doc._id });
      await fixtures.Account.deleteOne({ _id: admin._id });
    }
  });

  await t.test('superusers with an MQTT password, other than the service account, are counted and shown on Admin', async () => {
    const before = (await brokerAcls.setupAsync({ createACL })).superusers;
    const admin = await fixtures.createUser({ superuser: true });
    await fixtures.Account.updateOne({ _id: admin._id }, { $set: { password: 'PBKDF2$sha256$901$x$y' } });
    try {
      const result = await brokerAcls.setupAsync({ createACL });
      assert.equal(result.superusers, before + 1);
      assert.equal(brokerAcls.superuserCount(), before + 1);
      // A superuser other than the service account is not an admin: an
      // admin account reads the page
      const session = await fixtures.login(app, await fixtures.createUser({ admin: true }));
      await require(path.join(SRC, 'services', 'admin-stats')).countAndSaveAsync();
      const page = await session.get('/admin/analytics');
      assert.equal(page.status, 200);
      assert.match(page.text, /Broker access for accounts<\/th><td class="num">Narrow/);
      assert.match(page.text, new RegExp('Superusers with an MQTT password, other than the service account</th><td class="num">' + (before + 1) + '<'));
    } finally {
      await fixtures.Account.updateOne({ _id: admin._id }, { $set: { superuser: false } });
      await brokerAcls.setupAsync({ createACL });
    }
  });

  // A stand-in for the accounts collection: n accounts with write entries,
  // the last one wide when wide is true; records what was read
  function fakeAccounts(n, { wide = false, onRead = () => {} } = {}) {
    const seen = { read: 0, options: null, closed: false };
    return {
      seen,
      find(query, options) {
        seen.options = options;
        let i = 0;
        return {
          [Symbol.asyncIterator]() {
            return {
              next: async () => {
                if (i >= n) return { done: true };
                i += 1;
                seen.read += 1;
                onRead(i);
                const username = 'qa-' + i;
                const topic = wide && i === n ? 'command/#' : 'state/' + username + '/#';
                return { done: false, value: { username, acls: [{ topic, acc: 2 }] } };
              },
              return: async () => ({ done: true }),
            };
          },
          close: async () => {
            seen.closed = true;
          },
        };
      },
      countDocuments: async () => 0,
    };
  }

  await t.test('the access check reads accounts in batches and finds a wide entry after the first batch', async () => {
    assert.equal((await brokerAcls.setupAsync({ createACL })).access, 'narrow');
    const accounts = fakeAccounts(1000, { wide: true });
    assert.equal(await brokerAcls.recheckAccessAsync({ accounts }), 'wide');
    assert.equal(accounts.seen.read, 1000);
    assert.ok(accounts.seen.options.batchSize > 0 && accounts.seen.options.batchSize < 1000, 'a batch size');
    assert.ok(accounts.seen.options.maxTimeMS > 0, 'a server time limit');
    assert.equal(await brokerAcls.recheckAccessAsync(), 'narrow');
  });

  await t.test("the access check stops with Refresh analytics' stop signal and leaves the state as it was", async () => {
    assert.equal((await brokerAcls.setupAsync({ createACL })).access, 'narrow');
    const controller = new AbortController();
    const accounts = fakeAccounts(5000, { wide: true, onRead: (i) => { if (i === 300) controller.abort('stopping'); } });
    await assert.rejects(brokerAcls.recheckAccessAsync({ accounts, signal: controller.signal }), { name: 'CountStopped' });
    assert.ok(accounts.seen.read < 5000, 'stopped early: ' + accounts.seen.read + ' read');
    assert.equal(brokerAcls.accessState(), 'narrow', 'unchanged');
    // Stopped before it starts: nothing is read
    const before = fakeAccounts(10);
    await assert.rejects(brokerAcls.recheckAccessAsync({ accounts: before, signal: AbortSignal.abort('stopping') }), { name: 'CountStopped' });
    assert.equal(before.seen.read, 0);
  });

  await t.test('the ACL reads stop with the signal too, and a stopped check never sets the state', async () => {
    assert.equal((await brokerAcls.setupAsync({ createACL })).access, 'narrow');
    // The first read (the write entries) is slow: stopped while it runs
    const slow = new AbortController();
    let late;
    const slowAcls = {
      find: () => ({ lean: () => ({ exec: () => new Promise((resolve) => { late = setTimeout(() => resolve([]), 2000); }) }) }),
      countDocuments: async () => 0,
    };
    const started = Date.now();
    setTimeout(() => slow.abort('stopping'), 20);
    try {
      await assert.rejects(brokerAcls.recheckAccessAsync({ Acls: slowAcls, accounts: fakeAccounts(0), signal: slow.signal }), { name: 'CountStopped' });
    } finally {
      clearTimeout(late);
    }
    assert.ok(Date.now() - started < 1800, 'stopped without waiting for the read (only the bounded settle wait): ' + (Date.now() - started) + ' ms');
    assert.equal(brokerAcls.accessState(), 'narrow', 'unchanged');
    // The retired presence/ count finishes just as the task is stopped:
    // its answer is not used
    const stop = new AbortController();
    const countingAcls = {
      find: () => ({ lean: () => ({ exec: async () => [] }) }),
      countDocuments: async () => {
        stop.abort('stopping');
        return 1;
      },
    };
    await assert.rejects(brokerAcls.recheckAccessAsync({ Acls: countingAcls, accounts: fakeAccounts(0), signal: stop.signal }), { name: 'CountStopped' });
    assert.equal(brokerAcls.accessState(), 'narrow', 'not retired: the stopped check set nothing');
  });
};
