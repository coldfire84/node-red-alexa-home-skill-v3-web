'use strict';
const testFlags = require('../flags');
// Bridge records (services/bridges.js): one record per Node-RED bridge,
// written on a change of status; since kept on a reconnect of the same
// run; offline only from an empty message; the 30-second window; the cap
// of 20; unknown (never offline) after a reconnect for bridges not in the
// replay; the older add-in record; fences, export and erasure; the daily
// tidy; nothing without RECORD_BRIDGES=1.
const assert = require('assert/strict');
const path = require('path');

const A = '0f8e2a4c-1b3d-4e5f-8a9b-0c1d2e3f4a5b';
const B = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const RUN1 = '44444444-4444-4444-8444-444444444444';
const RUN2 = '55555555-5555-4555-8555-555555555555';
const DAY = 24 * 60 * 60 * 1000;
const uuid = (n) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');

module.exports = async (t, { fixtures, SRC }) => {
  const bridgesModule = require(path.join(SRC, 'services', 'bridges'));
  const { createBridges, runHash, KEEP_MS } = bridgesModule;
  const mongoose = require(require.resolve('mongoose', { paths: [SRC] }));
  const collection = () => mongoose.connection.collection('bridges');
  const online = (extra) =>
    Buffer.from(
      JSON.stringify(
        Object.assign(
          {
            status: 'online',
            schema: 1,
            version: '0.5.2',
            runId: RUN1,
            devices: ['1', '2', '3'],
          },
          extra
        )
      )
    );
  const empty = Buffer.alloc(0);
  const topic = (user, id) => 'availability/' + user.username + '/' + id;
  const stored = (user, id) =>
    collection().findOne({ username: user.username, bridgeId: id });

  // A recorder with its own clock; the window and pacing made short
  function setup(options = {}) {
    const s = { time: Date.parse('2027-01-10T12:00:00Z') };
    const b = createBridges(
      Object.assign(
        {
          enabled: () => true,
          now: () => s.time,
          windowMs: 0,
          perSecond: 1000,
          incident: () => false,
        },
        options
      )
    );
    s.b = b;
    s.send = async (tp, message, packet = {}) => {
      b.handle(tp, message, packet);
      await b.settledAsync();
    };
    return s;
  }

  await t.test('off by default: nothing is written', async () => {
    const user = await fixtures.createUser();
    testFlags.set('notice-recording', 'off');
    try {
      const b = createBridges({ windowMs: 0 });
      b.handle(topic(user, A), online(), {});
      await b.settledAsync();
      assert.equal(b.summary().enabled, false);
      assert.equal(await stored(user, A), null);
    } finally {
      testFlags.reset();
    }
  });

  await t.test(
    'online: version, a device count (never the ids), a run hash, since and an open period',
    async () => {
      const user = await fixtures.createUser();
      const s = setup();
      await s.send(topic(user, A), online());
      const doc = await stored(user, A);
      assert.equal(doc.status, 'online');
      assert.equal(doc.version, '0.5.2');
      assert.equal(doc.devices, 3);
      assert.equal(doc.run, runHash(RUN1));
      assert.notEqual(doc.run, RUN1);
      assert.equal(String(doc.accountId), String(user._id));
      assert.equal(doc.since.getTime(), s.time);
      assert.equal(doc.firstSeen.getTime(), s.time);
      assert.equal(doc.expireAt.getTime(), s.time + KEEP_MS);
      assert.deepEqual(
        doc.history.map((p) => [p.on.getTime(), p.off]),
        [[s.time, null]]
      );
      assert.ok(!JSON.stringify(doc).includes('"1","2"'), 'no device ids');
    }
  );

  await t.test(
    'the client ID form of the topic level is the same bridge',
    async () => {
      const user = await fixtures.createUser();
      const s = setup();
      await s.send(topic(user, user.username + '-nrash-' + A), online());
      assert.equal((await stored(user, A)).status, 'online');
      // Another account's client ID on this account's topic is not read
      await s.send(topic(user, 'someone-nrash-' + B), online());
      assert.equal(await stored(user, B), null);
    }
  );

  await t.test(
    'the same run keeps since; a new run starts a new period',
    async () => {
      const user = await fixtures.createUser();
      const s = setup();
      const first = s.time;
      await s.send(topic(user, A), online());
      s.time += 60000;
      await s.send(topic(user, A), online({ devices: ['1'] }), {
        retain: true,
      });
      let doc = await stored(user, A);
      assert.equal(doc.since.getTime(), first);
      assert.equal(doc.devices, 1);
      assert.equal(doc.history.length, 1);
      s.time += 60000;
      await s.send(topic(user, A), online({ runId: RUN2 }));
      doc = await stored(user, A);
      assert.equal(doc.since.getTime(), s.time);
      assert.deepEqual(
        doc.history.map((p) => [p.on.getTime(), p.off && p.off.getTime()]),
        [
          [first, s.time],
          [s.time, null],
        ]
      );
    }
  );

  await t.test(
    'an empty message sets offline and closes the period; history keeps 30 days',
    async () => {
      const user = await fixtures.createUser();
      const s = setup();
      const start = s.time;
      await s.send(topic(user, A), online());
      s.time += 3600000;
      await s.send(topic(user, A), empty);
      let doc = await stored(user, A);
      assert.equal(doc.status, 'offline');
      assert.equal(doc.since.getTime(), s.time);
      assert.equal(doc.expireAt.getTime(), s.time + KEEP_MS);
      assert.deepEqual(
        doc.history.map((p) => [p.on.getTime(), p.off.getTime()]),
        [[start, s.time]]
      );
      // A second empty message changes nothing
      const offAt = s.time;
      s.time += 1000;
      await s.send(topic(user, A), empty);
      assert.equal((await stored(user, A)).since.getTime(), offAt);
      // 31 days later the old period is gone
      s.time += 31 * DAY;
      await s.send(topic(user, A), online());
      doc = await stored(user, A);
      assert.deepEqual(
        doc.history.map((p) => p.off),
        [null]
      );
    }
  );

  await t.test('at most 60 periods are kept', async () => {
    const user = await fixtures.createUser();
    const s = setup();
    for (let i = 0; i < 70; i += 1) {
      s.time += 60000;
      await s.send(topic(user, A), online());
      s.time += 60000;
      await s.send(topic(user, A), empty);
    }
    assert.equal((await stored(user, A)).history.length, 60);
  });

  await t.test(
    'within 30 seconds of a write, the latest change is held and written once',
    async () => {
      const user = await fixtures.createUser();
      const b = createBridges({
        enabled: () => true,
        windowMs: 150,
        perSecond: 1000,
        incident: () => false,
      });
      b.handle(topic(user, A), online(), {});
      await b.settledAsync();
      const written = b.stats.written;
      b.handle(topic(user, A), empty, {});
      b.handle(topic(user, A), online({ runId: RUN2 }), {});
      b.handle(topic(user, A), empty, {});
      assert.equal((await stored(user, A)).status, 'online', 'held');
      await b.settledAsync();
      assert.equal(b.stats.written, written + 1);
      assert.equal((await stored(user, A)).status, 'offline');
    }
  );

  await t.test(
    'an empty message during a duplicate-bridge incident is ignored',
    async () => {
      const user = await fixtures.createUser();
      const s = setup({ incident: () => true });
      await s.send(topic(user, A), online());
      await s.send(topic(user, A), empty);
      assert.equal((await stored(user, A)).status, 'online');
    }
  );

  await t.test(
    'at most 20 bridges per account; the older add-in record does not count',
    async () => {
      const user = await fixtures.createUser();
      const s = setup();
      await s.b.noteLegacyAsync(user.username, new Date(s.time));
      for (let i = 1; i <= 21; i += 1)
        await s.send(topic(user, uuid(i)), online());
      assert.equal(
        await collection().countDocuments({
          username: user.username,
          bridgeId: { $ne: 'legacy' },
        }),
        20
      );
      assert.equal(s.b.stats.refusedCap, 1);
      // A known bridge still writes
      await s.send(topic(user, uuid(1)), empty);
      assert.equal((await stored(user, uuid(1))).status, 'offline');
    }
  );

  await t.test(
    'one account holds at most 20 bridges in the queue; others keep their place',
    async () => {
      const user = await fixtures.createUser();
      const other = await fixtures.createUser();
      const s = setup();
      s.b.handle(topic(other, A), online(), {});
      for (let i = 1; i <= 25; i += 1)
        s.b.handle(topic(user, uuid(100 + i)), online(), {});
      assert.equal(s.b.stats.refusedCap, 5);
      await s.b.settledAsync();
      assert.equal((await stored(other, A)).status, 'online');
      assert.equal(
        await collection().countDocuments({ username: user.username }),
        20
      );
    }
  );

  await t.test('a missing TTL index stops recording', async () => {
    const user = await fixtures.createUser();
    const s = setup({
      collection: () => ({
        createIndex: async () => {
          throw new Error('no');
        },
      }),
    });
    assert.equal(await s.b.ensureIndexesAsync(), false);
    s.b.handle(topic(user, A), online(), {});
    assert.equal(s.b.summary().pending || 0, 0);
  });

  await t.test(
    'nothing for an unknown username, the service account or a superuser',
    async () => {
      const s = setup();
      await s.send('availability/nobody-here/' + A, online());
      await s.send('availability/service-account/' + A, online());
      const admin = await fixtures.createUser({ superuser: true });
      await s.send(topic(admin, A), online());
      assert.equal(
        await collection().countDocuments({
          username: { $in: ['nobody-here', 'service-account', admin.username] },
        }),
        0
      );
    }
  );

  await t.test(
    'after a reconnect, bridges not in the replay become unknown, never offline',
    async () => {
      const user = await fixtures.createUser();
      const s = setup({ subscriptionState: () => null });
      s.b.connected();
      await s.send(topic(user, A), online());
      await s.send(topic(user, B), online());
      const lost = s.time + 1000;
      s.time = lost;
      s.b.disconnected();
      s.time += 60000;
      s.b.connected();
      await s.send(topic(user, A), online(), { retain: true });
      s.time += 120000;
      assert.ok((await s.b.reconcileAsync()) >= 1);
      await s.b.settledAsync();
      const a = await stored(user, A);
      const b = await stored(user, B);
      assert.equal(a.status, 'online');
      assert.equal(b.status, 'unknown');
      assert.equal(b.sinceApprox, true);
      assert.equal(b.since.getTime(), lost);
      // The next online message clears it
      await s.send(topic(user, B), online());
      assert.equal((await stored(user, B)).status, 'online');
      assert.equal((await stored(user, B)).sinceApprox, false);
      s.b.stop();
    }
  );

  await t.test('the check waits for the availability grant', async () => {
    const s = setup({
      subscriptionState: () => ({ 'availability/+/+': { state: 'pending' } }),
    });
    assert.equal(await s.b.reconcileAsync(), 0);
    s.b.stop();
  });

  await t.test(
    'early answers load every record, so a bridge stored as online waits for the replay',
    async () => {
      const user = await fixtures.createUser();
      const s = setup();
      await s.send(topic(user, A), online());
      await s.send(topic(user, B), online());
      await s.send(topic(user, B), empty);
      await s.b.noteLegacyAsync(user.username, new Date(s.time));
      const mine = (await s.b.loadAsync()).filter(
        (r) => r.username === user.username
      );
      assert.deepEqual(
        mine.map((r) => r.bridgeId).sort(),
        [A, B, 'legacy'].sort()
      );
      const legacy = await stored(user, 'legacy');
      assert.equal(legacy.lastTrafficAt.getTime(), s.time);
      assert.equal(legacy.expireAt.getTime(), s.time + KEEP_MS);
      const records = s.b.recordsForFastAnswers();
      assert.equal(records.enabled(), true);
    }
  );

  await t.test(
    "a reused username never shows the old account's bridges",
    async () => {
      const user = await fixtures.createUser();
      const s = setup();
      await s.send(topic(user, A), online());
      await collection().updateOne(
        { username: user.username, bridgeId: A },
        { $set: { accountId: new mongoose.Types.ObjectId() } }
      );
      assert.deepEqual(await s.b.forAccountAsync(user), []);
    }
  );

  await t.test(
    'a fenced account: what is held is dropped and nothing new is written',
    async () => {
      const user = await fixtures.createUser();
      const b = createBridges({
        enabled: () => true,
        windowMs: 60000,
        perSecond: 1000,
        incident: () => false,
      });
      b.handle(topic(user, A), online(), {});
      await b.settledAsync();
      b.handle(topic(user, A), empty, {});
      b.forgetAccount(user);
      b.handle(topic(user, B), online(), {});
      await b.settledAsync(300);
      assert.equal((await stored(user, A)).status, 'online');
      assert.equal(await stored(user, B), null);
      assert.equal(b.summary().held, 0);
      b.stop();
    }
  );

  await t.test(
    'export includes the bridges; deletion removes them and a late message writes nothing',
    async () => {
      testFlags.set('notice-recording', 'on');
      try {
        const user = await fixtures.createUser();
        const b = bridgesModule;
        b.handle(topic(user, A), online(), {});
        await b.settledAsync();
        await b.noteLegacyAsync(user.username, new Date());
        const { exportAccountAsync } = require(
          path.join(SRC, 'services', 'account-export')
        );
        const data = await exportAccountAsync({ username: user.username });
        assert.equal(data.bridges.length, 2);
        const row = data.bridges.find((r) => r.bridge === A);
        assert.equal(row.status, 'online');
        assert.equal(row.devices, 3);
        assert.equal(row.addInVersion, '0.5.2');
        assert.ok(data.bridges.some((r) => r.bridge === 'older add-in'));
        assert.ok(!JSON.stringify(data.bridges).includes(RUN1), 'no run id');
        const registry = require(path.join(SRC, 'services', 'personal-data'));
        const counts = await registry.countsAsync(user);
        assert.equal(counts.find((c) => c.name === 'bridges').count, 2);
        const { deleteAccountAsync } = require(
          path.join(SRC, 'services', 'account-deletion')
        );
        assert.equal(await deleteAccountAsync(user, { reason: 'self' }), true);
        assert.equal(
          await collection().countDocuments({ username: user.username }),
          0
        );
        b.handle(topic(user, B), online(), {});
        await b.settledAsync();
        assert.equal(
          await collection().countDocuments({ username: user.username }),
          0
        );
      } finally {
        testFlags.reset();
      }
    }
  );

  await t.test(
    'daily: online bridges are kept 90 days more; records of deleted accounts go',
    async () => {
      const user = await fixtures.createUser();
      const s = setup({
        accounts: Object.assign({}, createBridges().settings.accounts, {
          deletedIdBatches: async function* () {
            yield [user._id];
          },
        }),
      });
      await s.send(topic(user, A), online());
      s.time += 10 * DAY;
      const result = await s.b.dailyAsync();
      assert.ok(result.removed >= 1);
      assert.equal(await stored(user, A), null);
      const other = await fixtures.createUser();
      const s2 = setup({
        accounts: Object.assign({}, createBridges().settings.accounts, {
          deletedIdBatches: async function* () {},
        }),
      });
      await s2.send(topic(other, A), online());
      s2.time += 10 * DAY;
      // Not while the web cannot see the broker
      const before = (await stored(other, A)).expireAt.getTime();
      await s2.b.dailyAsync();
      assert.equal((await stored(other, A)).expireAt.getTime(), before);
      s2.b.connected();
      // Nor before the replay after the connect is checked
      await s2.b.dailyAsync();
      assert.equal((await stored(other, A)).expireAt.getTime(), before);
      await s2.send(topic(other, A), online());
      await s2.b.reconcileAsync();
      await s2.b.dailyAsync();
      s2.b.stop();
      assert.equal(
        (await stored(other, A)).expireAt.getTime(),
        s2.time + KEEP_MS
      );
    }
  );

  await t.test(
    'daily: online periods older than 30 days go from records not written since',
    async () => {
      const user = await fixtures.createUser();
      const s = setup({
        accounts: Object.assign({}, createBridges().settings.accounts, {
          deletedIdBatches: async function* () {},
        }),
      });
      await s.send(topic(user, A), online());
      const at = s.time;
      await collection().updateOne(
        { username: user.username, bridgeId: A },
        {
          $set: {
            status: 'offline',
            history: [
              { on: new Date(at - 70 * DAY), off: new Date(at - 60 * DAY) },
              { on: new Date(at - 5 * DAY), off: new Date(at - 4 * DAY) },
            ],
          },
        }
      );
      const read = await s.b.forAccountAsync(user);
      assert.equal(read[0].history.length, 1);
      const result = await s.b.dailyAsync();
      assert.ok(result.trimmed >= 1);
      const doc = await stored(user, A);
      assert.equal(doc.history.length, 1);
      assert.equal(doc.history[0].off.getTime(), at - 4 * DAY);
    }
  );

  await t.test(
    'indexes: the key is unique and expireAt is a TTL index',
    async () => {
      const s = setup();
      assert.equal(await s.b.ensureIndexesAsync(), true);
      const indexes = await collection().indexes();
      const key = indexes.find((i) => i.name === 'bridges_key');
      const ttl = indexes.find((i) => i.name === 'bridges_ttl');
      assert.equal(key.unique, true);
      assert.equal(ttl.expireAfterSeconds, 0);
    }
  );
  await t.test(
    'Service analytics counts the stored records: online, offline over 24 hours, unknown and by version',
    async () => {
      const s = setup();
      await collection().deleteMany({});
      assert.equal(
        await createBridges({ enabled: () => false }).fleetAsync(),
        null
      );
      const at = s.time;
      const rec = (i, o) =>
        Object.assign(
          { username: 'fleet' + i, bridgeId: A, expireAt: new Date(at + DAY) },
          o
        );
      await collection().insertMany([
        rec(1, {
          status: 'online',
          version: '0.5.2',
          since: new Date(at - 3 * DAY),
        }),
        rec(2, {
          status: 'online',
          version: '0.5.2',
          since: new Date(at - DAY),
        }),
        rec(3, { status: 'online', version: '0.5.0', since: new Date(at) }),
        rec(4, {
          status: 'offline',
          version: '0.5.2',
          since: new Date(at - 2 * DAY),
        }),
        rec(5, {
          status: 'offline',
          version: '0.5.2',
          since: new Date(at - 60 * 1000),
        }),
        rec(6, {
          status: 'unknown',
          version: '0.5.2',
          since: new Date(at - 5 * DAY),
        }),
        {
          username: 'fleet7',
          bridgeId: 'legacy',
          status: 'unknown',
          expireAt: new Date(at + DAY),
        },
      ]);
      const fleet = await s.b.fleetAsync();
      assert.deepEqual(fleet, {
        total: 7,
        online: 3,
        offline: 2,
        offline24h: 1,
        unknown: 2,
        legacy: 1,
        versions: [
          { version: '0.5.2', bridges: 2 },
          { version: '0.5.0', bridges: 1 },
        ],
      });
      await collection().deleteMany({});
    }
  );
  await t.test(
    'early answers load the newest records when there are more than the limit, and exactly the limit in full',
    async () => {
      const mongoose = require(require.resolve('mongoose', { paths: [SRC] }));
      const name = 'bridges_load_' + Date.now();
      const collection = mongoose.connection.collection(name);
      const at = (d) =>
        new Date(Date.parse('2027-01-10T00:00:00Z') + d * 86400000);
      const docs = [1, 2, 3, 4].map((d) => ({
        username: 'load-' + d,
        bridgeId: 'b' + d,
        status: 'online',
        since: at(d),
        expireAt: at(d + 90),
      }));
      await collection.insertMany(docs.slice(0, 3));
      const s = setup({ collection: () => collection, loadMax: 3 });
      assert.equal(
        (await s.b.loadAsync()).length,
        3,
        'exactly the limit: all of them'
      );
      await collection.insertOne(docs[3]);
      const list = await s.b.loadAsync();
      assert.deepEqual(list.map((r) => r.username).sort(), [
        'load-2',
        'load-3',
        'load-4',
      ]);
      // Marked incomplete: early answers keep the rules that need every
      // record off (fast-answers.js)
      assert.equal(list.incomplete, true);
      // Again: the same, with no error
      assert.equal((await s.b.loadAsync()).length, 3);
      await collection.drop();
    }
  );

  await t.test('a load at start-up, before the database is connected, waits for the connection', async () => {
    // A connection of its own, not yet connected: its collections only
    // buffer, and find() gives nothing to read (the start-up order)
    const late = mongoose.createConnection();
    try {
      const b = createBridges({
        enabled: () => true,
        collection: () => late.collection('bridges'),
        connected: () => bridgesModule.whenConnected(late),
      });
      let settled = false;
      const loading = b.loadAsync().then((list) => { settled = true; return list; });
      await new Promise((resolve) => setTimeout(resolve, 50));
      assert.equal(settled, false, 'waiting, not failed');
      await collection().insertOne({ username: 'late-db', bridgeId: A, status: 'online', since: new Date(), expireAt: new Date(Date.now() + DAY) });
      // The database connects late
      // (the test run's own server: its address as the app connected)
      await late.openUri(mongoose.connection._connectionString, { dbName: mongoose.connection.name });
      const list = await loading;
      assert.deepEqual(list.map((r) => r.username), ['late-db']);
    } finally {
      await collection().deleteMany({ username: 'late-db' });
      await late.close();
    }
  });

  await t.test('whenConnected: at once when connected, else on the connected event', async () => {
    await bridgesModule.whenConnected(mongoose.connection);
    const { EventEmitter } = require('events');
    const conn = new EventEmitter();
    conn.readyState = 0;
    let done = false;
    const waiting = bridgesModule.whenConnected(conn).then(() => { done = true; });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(done, false);
    conn.readyState = 1;
    conn.emit('connected');
    await waiting;
    assert.equal(conn.listenerCount('connected') + conn.listenerCount('open'), 0, 'listeners removed');
  });
};
