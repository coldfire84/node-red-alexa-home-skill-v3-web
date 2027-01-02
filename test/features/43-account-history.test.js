'use strict';
const testFlags = require('../flags');
// Account history (services/activity.js): each figure counted per account
// and day, usernames resolved at the write, superusers, disabled and
// unknown accounts dropped, the hourly write as unordered bulk upserts in
// batches, retries that never count twice, failures kept for 3 hours then
// dropped and the day marked, the memory bound, a stop without the final
// write marking the days, the deletion fences (in memory and durable) and
// the check after a write, the 30-day TTL index, running totals added once
// per day, off by default; through the app: commands, state updates, state
// queries, device list requests; the registry, export and erasure.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const HOUR = 60 * 60 * 1000;

module.exports = async (t, { app, broker, fixtures, SRC }) => {
  const activity = require(path.join(SRC, 'services', 'activity'));
  const mongoose = require(require.resolve('mongoose', { paths: [SRC] }));
  const Account = require(path.join(SRC, 'models', 'account'));
  const DeletedAccount = require(path.join(SRC, 'models', 'deleted-account'));
  const db = mongoose.connection;
  let n = 0;

  // An account history of its own: its own collections and clock
  function isolated(options = {}) {
    n += 1;
    const clock = { now: new Date('2026-03-01T10:15:00Z') };
    const names = { days: 'accountdays_t' + n, state: 'activitystate_t' + n, usage: 'usagedays_t' + n };
    const writes = [];
    const real = () => db.collection(names.days);
    const collection = () => {
      const c = real();
      return new Proxy(c, {
        get(target, prop) {
          if (prop === 'bulkWrite')
            return async (ops, opts) => {
              writes.push(ops.length);
              if (options.failWrite) return options.failWrite(ops, () => target.bulkWrite(ops, opts));
              return target.bulkWrite(ops, opts);
            };
          const v = target[prop];
          return typeof v === 'function' ? v.bind(target) : v;
        },
      });
    };
    const a = activity.createActivity(
      Object.assign(
        {
          enabled: () => true,
          now: () => clock.now,
          collection,
          stateCollection: () => db.collection(names.state),
          usageCollection: () => db.collection(names.usage),
        },
        options.settings || {}
      )
    );
    return { a, clock, names, writes, days: () => real().find({}).sort({ _id: 1 }).toArray(), gaps: () => db.collection(names.usage).find({}).toArray() };
  }
  const strip = (doc) => {
    const copy = Object.assign({}, doc);
    delete copy.fl;
    return copy;
  };

  await t.test('each figure is counted per account and day, and written in one bulk write', async () => {
    const { a, writes, days } = isolated();
    const user = await fixtures.createUser();
    const me = { id: String(user._id), username: user.username };
    a.command(me, 'alexa', 'success');
    a.command(me, 'alexa', 'success');
    a.command(me, 'google', 'timeout');
    a.command(me, 'google', 'invalidValue');
    a.command(me, 'google', 'challenge');
    a.command(me, 'alexa', 'bridgeOffline');
    a.command(me, 'alexa', 'made-up');
    a.stateUpdate(user.username);
    a.stateUpdate(user.username);
    a.stateReport(me, 'alexa');
    a.stateReport({ username: user.username }, 'google');
    a.query(me, 'alexa');
    a.query(me, 'google');
    a.discovery(me, 'alexa');
    a.deviceList(me);
    a.deviceChange(me, 'google');
    a.timed(me, 'alexa', { totalMs: 220, cohort: 'r', parts: { service: 20, node_red: 200, relay: 150 } });
    a.timed(me, 'google', { totalMs: 2500, cohort: null, parts: {} });
    await a.flushAsync();
    assert.deepEqual(writes, [1], 'one bulk write with one upsert: both maps go to one document');
    const [doc] = await days();
    assert.equal(doc._id, String(user._id) + ':2026-03-01');
    assert.equal(String(doc.a), String(user._id));
    assert.deepEqual(doc.d, new Date('2026-03-01T00:00:00Z'));
    assert.equal(doc.fl.length, 1);
    assert.deepEqual(strip(doc), {
      _id: String(user._id) + ':2026-03-01',
      a: user._id,
      d: new Date('2026-03-01T00:00:00Z'),
      c: { a: { ok: 2, bridgeOffline: 1 }, g: { timeout: 1, refused: 2 } },
      su: 2,
      sr: { a: 1, g: 1 },
      q: { a: 1, g: 1 },
      disc: { a: 1 },
      dl: 1,
      dn: { g: 1 },
      l: {
        a: { t: { le300: 1 }, avg: { r: { n: 1, total: 220, service: 20, node_red: 200, relay: 150 } } },
        g: { t: { inf: 1 } },
      },
    });
    assert.deepEqual(a.pending(), { byId: {}, byName: {}, retries: 0 }, 'nothing left in memory');
    // Counts only: nothing that names the account or a device
    assert.ok(!JSON.stringify(doc).includes(user.username));
  });

  await t.test('usernames are resolved at the write; unknown, superuser and disabled accounts are dropped', async () => {
    const { a, days } = isolated();
    const active = await fixtures.createUser();
    const admin = await fixtures.createUser({ superuser: true });
    const disabled = await fixtures.createUser({ active: false });
    for (const u of [active, admin, disabled]) a.stateUpdate(u.username);
    a.stateUpdate('nobody-with-this-name');
    a.stateUpdate(process.env.MQTT_USER);
    assert.deepEqual(Object.keys(a.pending().byName).sort(), [active.username, admin.username, disabled.username, 'nobody-with-this-name'].sort());
    await a.flushAsync();
    const docs = await days();
    assert.deepEqual(docs.map((d) => d._id), [String(active._id) + ':2026-03-01']);
    // Counted by id for an account that is not counted: removed after the write
    const b = isolated();
    b.a.command({ id: String(admin._id) }, 'alexa', 'success');
    await b.a.flushAsync();
    assert.deepEqual(await b.days(), []);
    assert.equal(b.a.stats.removedAfter, 1);
  });

  await t.test('counts go to the UTC day of the event, and a write sends batches', async () => {
    const { a, clock, writes, days } = isolated({ settings: { batch: 2 } });
    const users = [await fixtures.createUser(), await fixtures.createUser(), await fixtures.createUser()];
    clock.now = new Date('2026-03-01T23:59:59Z');
    for (const u of users) a.command({ id: String(u._id) }, 'alexa', 'success');
    clock.now = new Date('2026-03-02T00:00:01Z');
    a.command({ id: String(users[0]._id) }, 'alexa', 'timeout');
    await a.flushAsync();
    assert.deepEqual(writes, [2, 2], '4 upserts in batches of 2');
    const docs = await days();
    assert.equal(docs.length, 4);
    assert.deepEqual(docs.filter((d) => d._id.startsWith(String(users[0]._id))).map((d) => [d._id.split(':')[1], d.c.a]), [
      ['2026-03-01', { ok: 1 }],
      ['2026-03-02', { timeout: 1 }],
    ]);
  });

  await t.test('a retried write that had already landed is not counted twice', async () => {
    let once = true;
    const { a, days } = isolated({
      failWrite: async (ops, write) => {
        if (!once) return write();
        once = false;
        // Applied, but the answer is lost
        await write();
        const e = new Error('connection reset');
        e.name = 'MongoNetworkError';
        throw e;
      },
    });
    const user = await fixtures.createUser();
    a.command({ id: String(user._id) }, 'alexa', 'success');
    await a.flushAsync();
    assert.equal(a.pending().retries, 1, 'kept to try again');
    a.command({ id: String(user._id) }, 'alexa', 'success');
    await a.flushAsync();
    assert.equal(a.pending().retries, 0);
    const [doc] = await days();
    assert.equal(doc.c.a.ok, 2, 'the first count once, and the new one');
    assert.equal(doc.fl.length, 2);
  });

  await t.test('only the operations reported as failed are retried', () => {
    const e = { writeErrors: [{ index: 0, code: 11000 }, { index: 2, code: 91 }] };
    assert.deepEqual(activity.failedIndexes(e, 3), [2], 'a duplicate key means already applied');
    assert.deepEqual(activity.failedIndexes(new Error('down'), 3), [0, 1, 2], 'no detail: all of them');
    assert.deepEqual(activity.failedIndexes({ writeErrors: { index: 1, code: 6 } }, 3), [1]);
    assert.deepEqual(activity.failedIndexes({ writeErrors: [] }, 2), [0, 1], 'an empty list confirms nothing');
  });

  await t.test('a write that keeps failing is kept for 3 hours, then dropped and the day marked', async () => {
    const { a, clock, gaps, days } = isolated({
      failWrite: async () => {
        throw new Error('down');
      },
    });
    const user = await fixtures.createUser();
    a.command({ id: String(user._id) }, 'alexa', 'success');
    await a.flushAsync();
    clock.now = new Date(clock.now.getTime() + 2 * HOUR);
    await a.flushAsync();
    assert.equal(a.pending().retries, 1, 'still kept after 2 hours');
    clock.now = new Date(clock.now.getTime() + HOUR + 1000);
    await a.flushAsync();
    assert.equal(a.pending().retries, 0, 'dropped after 3 hours');
    assert.equal(a.stats.dropped, 1);
    const [gap] = await gaps();
    assert.equal(gap._id, '2026-03-01');
    assert.equal(gap.gaps.dropped, 1);
    assert.deepEqual(await days(), []);
  });

  await t.test('memory is bounded: past the cap new accounts wait for the next write, and the day is marked', async () => {
    const { a, gaps } = isolated({ settings: { maxEntries: 3 } });
    const users = [];
    for (let i = 0; i < 4; i += 1) users.push(await fixtures.createUser());
    for (const u of users) a.command({ id: String(u._id) }, 'alexa', 'success');
    a.command({ id: String(users[0]._id) }, 'alexa', 'success');
    assert.equal(a.size(), 3);
    assert.equal(a.pending().byId[String(users[0]._id)]['2026-03-01']['c.a.ok'], 2, 'accounts already held are still counted');
    assert.equal(a.pending().byId[String(users[3]._id)], undefined);
    await a.flushAsync();
    assert.equal(a.stats.capped, 1);
    assert.equal((await gaps())[0].gaps.capped, 1);
    // After the write there is room again
    a.command({ id: String(users[3]._id) }, 'alexa', 'success');
    assert.equal(a.size(), 1);
    // Memory per account stays small: one map of fields per day
    const big = isolated({ settings: { maxEntries: 200000 } });
    for (let i = 0; i < 20000; i += 1) big.a.command({ id: 'f'.repeat(16) + String(i).padStart(8, '0') }, 'google', 'success');
    assert.equal(big.a.size(), 20000);
  });

  await t.test('the hourly write is scheduled for the next full hour; SIGTERM writes what is held', async () => {
    const { a, clock, days, names } = isolated();
    const user = await fixtures.createUser();
    await a.startAsync();
    try {
      assert.equal(a.nextFlushAt(), new Date('2026-03-01T11:00:01Z').getTime());
      a.command({ id: String(user._id) }, 'google', 'success');
    } finally {
      await a.stopAsync();
    }
    assert.equal(a.nextFlushAt(), null);
    assert.equal((await days()).length, 1, 'written on stop');
    const state = await db.collection(names.state).findOne({ _id: 'activity' });
    assert.equal(state.open, false, 'a clean stop is recorded');
    void clock;
  });

  await t.test('a start after a stop without the final write marks the days since the last write', async () => {
    const first = isolated();
    first.clock.now = new Date('2026-03-01T10:00:00Z');
    await first.a.startAsync();
    // The process dies: no stop. A new one starts two days later on the
    // same state and usage collections
    const second = activity.createActivity({
      enabled: () => true,
      now: () => new Date('2026-03-03T08:00:00Z'),
      collection: () => db.collection(first.names.days),
      stateCollection: () => db.collection(first.names.state),
      usageCollection: () => db.collection(first.names.usage),
    });
    await second.startAsync();
    try {
      const marked = (await first.gaps()).map((g) => [g._id, g.gaps.uncleanStop]).sort();
      assert.deepEqual(marked, [
        ['2026-03-01', 1],
        ['2026-03-02', 1],
        ['2026-03-03', 1],
      ]);
      assert.equal(second.size(), 0, 'counts held in memory before the crash are gone');
    } finally {
      await second.stopAsync();
      await first.a.stopAsync();
    }
    // After a clean stop, a start marks nothing
    const third = activity.createActivity({
      enabled: () => true,
      now: () => new Date('2026-03-04T08:00:00Z'),
      collection: () => db.collection(first.names.days),
      stateCollection: () => db.collection(first.names.state),
      usageCollection: () => db.collection(first.names.usage),
    });
    await third.startAsync();
    await third.stopAsync();
    assert.equal((await first.gaps()).length, 3);
  });

  await t.test('a deletion fences the account: in memory, by the deletion record, and after the write', async () => {
    const { a, days } = isolated();
    const gone = await fixtures.createUser();
    const kept = await fixtures.createUser();
    a.command({ id: String(gone._id) }, 'alexa', 'success');
    a.stateUpdate(gone.username);
    a.command({ id: String(kept._id) }, 'alexa', 'success');
    a.forgetAccount(gone);
    a.command({ id: String(gone._id) }, 'alexa', 'success');
    a.stateUpdate(gone.username);
    assert.equal(a.pending().byId[String(gone._id)], undefined);
    assert.equal(a.pending().byName[gone.username], undefined);
    await a.flushAsync();
    assert.deepEqual((await days()).map((d) => d._id), [String(kept._id) + ':2026-03-01']);
    // The durable record: another process (or after a restart) never
    // writes for a deleted account
    const b = isolated();
    const restored = await fixtures.createUser();
    await DeletedAccount.create({ _id: restored._id, at: new Date(), reason: 'self' });
    b.a.command({ id: String(restored._id) }, 'alexa', 'success');
    await b.a.flushAsync();
    assert.deepEqual(await b.days(), []);
    // Deleted between the lookup and the write: removed after it
    const c = isolated({ settings: { deletedAsync: async () => new Set() } });
    const late = await fixtures.createUser();
    c.a.command({ id: String(late._id) }, 'alexa', 'success');
    await Account.updateOne({ _id: late._id }, { $set: { deleting: { at: new Date(), reason: 'self' } } });
    await c.a.flushAsync();
    assert.deepEqual(await c.days(), []);
    // idleAsync waits for a write under way, at most its bound
    assert.equal(await c.a.idleAsync(10), true);
  });

  await t.test('one write of 10,000 accounts finishes within its time budget', async () => {
    const { a, days, writes } = isolated({
      settings: {
        accounts: {
          findByNamesAsync: async () => [],
          // Every account exists and is counted
          findByIdsAsync: async (ids) => ids.map((id) => ({ _id: id })),
          bulkAsync: async () => {},
        },
        deletedAsync: async () => new Set(),
      },
    });
    for (let i = 0; i < 10000; i += 1) {
      const id = 'e'.repeat(16) + String(i).padStart(8, '0');
      a.command({ id }, 'alexa', 'success');
      a.add({ id }, 'su', 3);
    }
    const started = Date.now();
    await a.flushAsync();
    const ms = Date.now() - started;
    assert.equal(writes.length, 10, '10 batches of 1,000');
    assert.equal((await days()).length, 10000);
    assert.ok(ms < 30000, 'took ' + ms + ' ms');
  });

  await t.test('an account disabled later keeps the days already written', async () => {
    const { a, days } = isolated();
    const user = await fixtures.createUser();
    a.command({ id: String(user._id) }, 'alexa', 'success');
    await a.flushAsync();
    await Account.updateOne({ _id: user._id }, { $set: { active: false } });
    a.command({ id: String(user._id) }, 'alexa', 'success');
    await a.flushAsync();
    const [doc] = await days();
    assert.equal(doc.c.a.ok, 1, 'the new count is not written, the old one stays');
  });

  await t.test('a stop whose final write fails marks the day, and the next start marks from the earliest unwritten count', async () => {
    const { a, gaps, names } = isolated({
      failWrite: async () => {
        throw new Error('down');
      },
    });
    const user = await fixtures.createUser();
    await a.startAsync();
    a.command({ id: String(user._id) }, 'alexa', 'success');
    await a.flushAsync();
    const state = await db.collection(names.state).findOne({ _id: 'activity' });
    assert.deepEqual(state.lastFlushAt, new Date('2026-03-01T10:15:00Z'));
    await a.stopAsync();
    assert.equal((await gaps())[0].gaps.dropped, 1);
    assert.equal(a.pending().retries, 0);
  });

  await t.test('running totals do not pass a failed update or a day still to be written', async () => {
    let fail = true;
    const { a, clock, names } = isolated({
      settings: {
        accounts: Object.assign({}, activity.settings.accounts, {
          bulkAsync: async (ops) => {
            if (fail) throw new Error('down');
            return activity.settings.accounts.bulkAsync(ops);
          },
        }),
      },
    });
    const user = await fixtures.createUser();
    clock.now = new Date('2026-03-01T10:00:00Z');
    a.command({ id: String(user._id) }, 'alexa', 'success');
    await a.flushAsync();
    assert.deepEqual(await a.addLifetimeAsync('2026-03-01'), []);
    assert.notEqual((await db.collection(names.state).findOne({ _id: 'activity' })).lifetimeThrough, '2026-03-01');
    fail = false;
    assert.deepEqual(await a.addLifetimeAsync('2026-03-01'), ['2026-03-01']);
    assert.equal((await Account.findById(user._id).lean()).lifetime.commands, 1);
  });

  await t.test('counts held after a failed account lookup are capped, kept a day at most, and hold back the running totals', async () => {
    let down = true;
    const { a, clock, names, days, gaps } = isolated({
      settings: {
        maxEntries: 2,
        accounts: Object.assign({}, activity.settings.accounts, {
          findByNamesAsync: async (list) => {
            if (down) throw new Error('down');
            return activity.settings.accounts.findByNamesAsync(list);
          },
        }),
      },
    });
    const user = await fixtures.createUser();
    clock.now = new Date('2026-03-01T10:00:00Z');
    a.stateUpdate(user.username);
    await a.flushAsync();
    assert.equal(Object.keys(a.pending().byName).length, 1, 'kept for the next write');
    // A day still held: the running totals wait for it
    assert.deepEqual(await a.addLifetimeAsync('2026-03-01'), []);
    // Two more accounts arrive: the cap keeps the total at 2
    a.stateUpdate('other-' + n);
    a.stateUpdate('third-' + n);
    await a.flushAsync();
    assert.ok(Object.keys(a.pending().byName).length <= 2);
    // Past a day after their own day they are dropped and the day marked
    clock.now = new Date('2026-03-03T10:00:00Z');
    await a.flushAsync();
    assert.equal(Object.keys(a.pending().byName).length, 0);
    assert.ok((await gaps()).some((g) => g._id === '2026-03-01' && g.gaps.dropped >= 1));
    down = false;
    assert.deepEqual(await days(), []);
    await db.collection(names.state).deleteMany({});
  });

  await t.test('nothing is written until the TTL index exists; the counts wait for it', async () => {
    let broken = true;
    const { a, clock, gaps } = isolated({
      settings: {
        collection: () => {
          const c = db.collection('accountdays_ttl_' + n);
          return new Proxy(c, {
            get(target, prop) {
              if (prop === 'createIndex' && broken)
                return async () => {
                  throw new Error('not allowed');
                };
              const v = target[prop];
              return typeof v === 'function' ? v.bind(target) : v;
            },
          });
        },
      },
    });
    const user = await fixtures.createUser();
    a.command({ id: String(user._id) }, 'alexa', 'success');
    await a.flushAsync();
    assert.equal((await db.collection('accountdays_ttl_' + n).find({}).toArray()).length, 0);
    assert.equal(Object.keys(a.pending().byId).length, 1);
    // Held for the index at most a day after their own day
    const before = clock.now;
    clock.now = new Date(before.getTime() + 2 * 864e5);
    await a.flushAsync();
    assert.equal(Object.keys(a.pending().byId).length, 0);
    assert.ok((await gaps()).some((g) => g.gaps && g.gaps.dropped >= 1));
    clock.now = before;
    a.command({ id: String(user._id) }, 'alexa', 'success');
    broken = false;
    await a.flushAsync();
    assert.equal((await db.collection('accountdays_ttl_' + n).find({}).toArray()).length, 1);
  });

  await t.test('the TTL index removes days after 30 days', async () => {
    const { a, names } = isolated();
    assert.equal(await a.ensureIndexAsync(), true);
    const indexes = await db.collection(names.days).indexes();
    const ttl = indexes.find((i) => i.name === activity.TTL_INDEX);
    assert.deepEqual(ttl.key, { d: 1 });
    assert.equal(ttl.expireAfterSeconds, 30 * 24 * 60 * 60);
  });

  await t.test('running totals add each day once, in order, and a rerun adds nothing', async () => {
    const { a, clock } = isolated({
      settings: {
        accounts: Object.assign({}, activity.settings.accounts),
      },
    });
    const user = await fixtures.createUser();
    const me = { id: String(user._id) };
    clock.now = new Date('2026-03-01T10:00:00Z');
    a.command(me, 'alexa', 'success');
    a.command(me, 'google', 'timeout');
    a.stateUpdate(user.username);
    clock.now = new Date('2026-03-02T10:00:00Z');
    a.command(me, 'alexa', 'success');
    // Before 04:00 UTC nothing is added
    clock.now = new Date('2026-03-03T03:00:00Z');
    await a.flushAsync();
    assert.equal((await Account.findById(user._id).lean()).lifetime, undefined);
    assert.deepEqual(await a.addLifetimeAsync('2026-03-01'), ['2026-03-01']);
    let life = (await Account.findById(user._id).lean()).lifetime;
    assert.deepEqual(life, { commands: 2, stateUpdates: 1, through: new Date('2026-03-01T00:00:00Z'), since: new Date('2026-03-01T00:00:00Z') });
    // The same day again: nothing
    assert.deepEqual(await a.addLifetimeAsync('2026-03-01'), []);
    // Due after 04:00: the next day, once
    clock.now = new Date('2026-03-03T04:30:00Z');
    await a.flushAsync();
    await a.flushAsync();
    life = (await Account.findById(user._id).lean()).lifetime;
    assert.equal(life.commands, 3);
    assert.deepEqual(life.through, new Date('2026-03-02T00:00:00Z'));
    assert.deepEqual(life.since, new Date('2026-03-01T00:00:00Z'));
  });

  await t.test('off by default: nothing is counted until the flag notice-recording is on', async () => {
    assert.equal(activity.enabledFromEnv(), false);
    try {
      testFlags.set('notice-recording', 'on');
      assert.equal(activity.enabledFromEnv(), true);
    } finally {
      testFlags.reset();
    }
    const off = activity.createActivity({ enabled: () => false });
    off.command({ id: 'aaaaaaaaaaaaaaaaaaaaaaaa' }, 'alexa', 'success');
    off.stateUpdate('someone');
    assert.equal(off.size(), 0);
    // The hourly write starts whatever the flag says, so recording can
    // start at its date with no restart; it writes nothing while off
    await off.startAsync();
    assert.ok(off.nextFlushAt() > Date.now(), 'the hourly write is scheduled');
    await off.flushAsync();
    assert.equal(off.size(), 0);
    await off.stopAsync();
    assert.equal(off.nextFlushAt(), null, 'stopped');
  });

  await t.test('the registry lists the new stores and the in-memory figures with no personal data', () => {
    const registry = require(path.join(SRC, 'services', 'personal-data'));
    const by = Object.fromEntries(registry.STORES.map((s) => [s.name, s]));
    assert.deepEqual(by.activity.collections, ['accountdays']);
    assert.equal(by.activity.stage, 'records');
    assert.deepEqual(by.activity.exported, ['activity']);
    assert.equal(by.activityPending.stage, 'before');
    assert.equal(by.recentCommands.stage, 'before');
    assert.deepEqual(by.recentCommands.exported, ['recentCommands']);
    assert.match(by.account.holds, /running totals/);
    assert.ok(registry.NO_PERSONAL_DATA.some((n) => n.collection === 'activitystate'));
    assert.deepEqual(registry.NO_PERSONAL_DATA_IN_MEMORY.map((n) => n.name), ['metrics', 'runtime']);
  });

  // Through the app, with account history switched on -------------------
  const saved = activity.settings.enabled;
  activity.settings.enabled = () => true;
  try {
    const send = (topic, payload) => broker.emit('message', topic, Buffer.from(JSON.stringify(payload)), { retain: false });
    const user = await fixtures.createUser();
    const lamp = await fixtures.createDevice(user);
    const token = await fixtures.bearerToken(user);
    const mine = () => activity.pending().byId[String(user._id)] || {};
    const today = () => mine()[activity.dayOf(new Date())] || {};
    const published = () => broker.published.filter((p) => p.topic === 'command/' + user.username + '/' + lamp.endpointId);

    await t.test('through the app: a command, its time, a state update, a state query and a device list request', async () => {
      const before = published().length;
      const pending = request(app)
        .post('/api/v1/command2')
        .set('Authorization', 'Bearer ' + token)
        .send({ directive: { header: { namespace: 'Alexa.PowerController', name: 'TurnOn', payloadVersion: '3', messageId: 'hist-1', correlationToken: 'c' }, endpoint: { scope: { type: 'BearerToken', token }, endpointId: String(lamp.endpointId), cookie: {} }, payload: {} } })
        .then((r) => r);
      while (published().length === before) await tick();
      send('response/' + user.username + '/' + lamp.endpointId, { messageId: 'hist-1', success: true });
      assert.equal((await pending).status, 200);
      await tick(20);
      assert.equal(today()['c.a.ok'], 1);
      assert.equal(Object.keys(today()).filter((k) => k.startsWith('l.a.t.')).length, 1);
      send('state/' + user.username + '/' + lamp.endpointId, { payload: { state: { power: 'ON' } } });
      assert.equal(activity.pending().byName[user.username][activity.dayOf(new Date())].su, 1);
      await request(app).get('/api/v1/getstate/' + lamp.endpointId).set('Authorization', 'Bearer ' + token);
      assert.equal(today()['q.a'], 1);
      await request(app).get('/api/v1/devices').auth(user.username, 'Correct-Horse-42');
      assert.equal(today().dl, 1);
    });

    await t.test('the export writes the held counts first and has one row per day; erasure removes them all', async () => {
      const { exportAccountAsync } = require(path.join(SRC, 'services', 'account-export'));
      const data = await exportAccountAsync({ id: String(user._id) });
      assert.equal(data.activity.length, 1);
      assert.equal(data.activity[0].day, activity.dayOf(new Date()));
      assert.equal(data.activity[0].commands.alexa.ok, 1);
      assert.equal(data.activity[0].stateUpdates, 1);
      assert.equal(data.activity[0].deviceListRequests, 1);
      assert.equal(typeof data.about.activity, 'string');
      assert.deepEqual(data.lifetime, { since: null, through: null, commands: 0, stateUpdates: 0 });
      assert.equal(activity.size(), 0, 'written before the export read it');
      // Counted again, then the account is deleted
      activity.command({ id: String(user._id) }, 'alexa', 'success');
      activity.stateUpdate(user.username);
      const personalData = require(path.join(SRC, 'services', 'personal-data'));
      const counts = await personalData.countsAsync(user);
      assert.equal(counts.find((c) => c.name === 'activity').count, 1);
      const { deleteAccountAsync } = require(path.join(SRC, 'services', 'account-deletion'));
      assert.equal(await deleteAccountAsync(user, { reason: 'admin' }), true);
      assert.equal(activity.pending().byId[String(user._id)], undefined);
      assert.equal(activity.pending().byName[user.username], undefined);
      assert.equal(await db.collection('accountdays').countDocuments({ _id: activity.rangeOf(user._id) }), 0);
      // Fenced: a late count is refused
      activity.command({ id: String(user._id) }, 'alexa', 'success');
      assert.equal(activity.pending().byId[String(user._id)], undefined);
    });
  } finally {
    activity.settings.enabled = saved;
  }
};
