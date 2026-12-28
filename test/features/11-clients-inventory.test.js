'use strict';
// The clients inventory (services/clients.js): one record per account and
// Node-RED install (add-in 0.5 and later), from presence messages; written
// off the command path, bounded per account, marked offline when gone,
// removed with the account, in the account export, and counted (counts
// only) on the admin statistics page.
const assert = require('assert/strict');
const path = require('path');

const DAY_MS = 24 * 60 * 60 * 1000;

module.exports = async (t, { app, broker, fixtures, SRC }) => {
  const clientsModule = require(path.join(SRC, 'services', 'clients'));
  const { createClients, MAX_PER_ACCOUNT, STALE_AFTER_CONNECT_MS } = clientsModule;
  const Client = fixtures.model('client');
  const { Account } = fixtures;
  let clock = new Date('2027-01-10T12:00:00Z');
  const tick = (ms) => (clock = new Date(clock.getTime() + ms));

  // Install IDs: lower-case UUIDs
  let n = 0;
  const install = () => {
    n += 1;
    return '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
  };
  const online = (extra) => Buffer.from(JSON.stringify(Object.assign({ status: 'online', schema: 1, type: 'node-red', version: '0.5.0', devices: ['1', '2'] }, extra)));

  function inventory(options) {
    return createClients(Object.assign({ now: () => clock }, options));
  }
  async function send(inv, user, id, payload, packet = {}) {
    inv.handle('presence/' + user.username + '/' + id, payload, packet);
    await inv.idle();
  }
  const record = (user, id) => Client.findOne({ accountId: user._id, installId: id }).lean();

  await t.test('an online message creates the record; nothing is written on the handler call itself', async () => {
    const user = await fixtures.createUser();
    const id = install();
    const inv = inventory();
    inv.handle('presence/' + user.username + '/' + id, online(), {});
    assert.equal(inv.summary().waiting, 1, 'queued, not written yet');
    assert.equal(await record(user, id), null);
    await inv.idle();
    const doc = await record(user, id);
    assert.equal(doc.user, user.username);
    assert.equal(doc.type, 'node-red');
    assert.equal(doc.version, '0.5.0');
    assert.equal(doc.schema, 1);
    assert.equal(doc.reportedStatus, 'online');
    assert.equal(doc.inventoryStatus, 'valid');
    assert.deepEqual(doc.devices, ['1', '2']);
    assert.equal(doc.observedFrom, 'live');
    assert.equal(doc.lastLiveAt.getTime(), clock.getTime());
    assert.equal(doc.lastChangeAt.getTime(), clock.getTime());
    assert.equal(doc.offlineAt, undefined);
    assert.equal(doc.expireAt, undefined);
    assert.equal(inv.summary().created, 1);
  });

  await t.test('retained, offline, back online, unreadable: each as the record says', async () => {
    const user = await fixtures.createUser();
    const id = install();
    const inv = inventory();
    await send(inv, user, id, online());
    const first = clock;
    // A retained replay of the same: not live, nothing changed
    tick(60000);
    await send(inv, user, id, online(), { retain: true });
    let doc = await record(user, id);
    assert.equal(doc.observedFrom, 'retained');
    assert.equal(doc.lastLiveAt.getTime(), first.getTime());
    assert.equal(doc.lastChangeAt.getTime(), first.getTime());
    // A deploy: a new list
    tick(60000);
    await send(inv, user, id, online({ devices: ['1', '2', '3'] }));
    doc = await record(user, id);
    assert.deepEqual(doc.devices, ['1', '2', '3']);
    assert.equal(doc.lastChangeAt.getTime(), clock.getTime());
    // Offline: the list kept, removed 90 days on
    tick(60000);
    const wentAt = clock;
    await send(inv, user, id, Buffer.alloc(0));
    doc = await record(user, id);
    assert.equal(doc.reportedStatus, 'offline');
    assert.deepEqual(doc.devices, ['1', '2', '3']);
    assert.equal(doc.offlineAt.getTime(), wentAt.getTime());
    assert.equal(doc.expireAt.getTime(), wentAt.getTime() + 90 * DAY_MS);
    // Offline again (its Last Will after a clean close): the run began earlier
    tick(60000);
    await send(inv, user, id, Buffer.alloc(0), { retain: true });
    assert.equal((await record(user, id)).offlineAt.getTime(), wentAt.getTime());
    // Back online, after an upgrade
    tick(60000);
    await send(inv, user, id, online({ version: '0.5.1', devices: undefined }));
    doc = await record(user, id);
    assert.equal(doc.reportedStatus, 'online');
    assert.equal(doc.version, '0.5.1');
    assert.equal(doc.inventoryStatus, 'omitted');
    assert.deepEqual(doc.devices, []);
    assert.equal(doc.offlineAt, undefined);
    assert.equal(doc.expireAt, undefined);
    // Unreadable: online, list invalid and cleared, type and version kept
    tick(60000);
    await send(inv, user, id, online({ schema: 9 }));
    doc = await record(user, id);
    assert.equal(doc.reportedStatus, 'online');
    assert.equal(doc.inventoryStatus, 'invalid');
    assert.deepEqual(doc.devices, []);
    assert.equal(doc.version, '0.5.1');
    assert.equal(doc.lastChangeAt.getTime(), clock.getTime());
    assert.equal(inv.summary().messages.unreadable, 1);
  });

  await t.test('never creates a record from an unreadable or offline message, an unknown account or another client ID', async () => {
    const user = await fixtures.createUser();
    const inv = inventory();
    const ids = [install(), install()];
    await send(inv, user, ids[0], online({ version: '<b>' }));
    await send(inv, user, ids[1], Buffer.alloc(0));
    await send(inv, { username: 'no-such-account-' + Date.now() }, install(), online());
    await send(inv, user, 'nrash-0.5.0-1f2e', online());
    await send(inv, user, '0F8E2A4C-1B3D-4E5F-8A9B-0C1D2E3F4A5B', online());
    assert.equal(await Client.countDocuments({ accountId: user._id }), 0);
    const s = inv.summary();
    assert.equal(s.refused.offlineUnknown, 2);
    assert.equal(s.refused.noAccount, 1);
    assert.equal(s.messages.notInstallId, 2);
    assert.equal(s.created, 0);
  });

  await t.test("the install's MQTT client ID as the last level is read as its install ID", async () => {
    const user = await fixtures.createUser();
    const id = install();
    const inv = inventory();
    await send(inv, user, 'nrash-' + id, online({ version: '0.5.2' }));
    await send(inv, user, id, online({ version: '0.5.3' }));
    const docs = await Client.find({ accountId: user._id }).lean();
    assert.equal(docs.length, 1, 'one install, one record');
    assert.equal(docs[0].installId, id);
    assert.equal(docs[0].version, '0.5.3');
  });

  await t.test('at most 20 per account: the oldest offline one makes room, otherwise the new one is refused', async () => {
    const user = await fixtures.createUser();
    const inv = inventory();
    const ids = Array.from({ length: MAX_PER_ACCOUNT }, install);
    // Concurrent creates for one account still hold the limit
    for (const id of ids) inv.handle('presence/' + user.username + '/' + id, online(), {});
    const extra = install();
    inv.handle('presence/' + user.username + '/' + extra, online(), {});
    await inv.idle();
    assert.equal(MAX_PER_ACCOUNT, 20);
    assert.equal(await Client.countDocuments({ accountId: user._id }), 20);
    assert.equal(inv.summary().refused.limit, 1);
    // Writes run side by side, so any one of the last few may be the one
    // refused
    const all = ids.concat(extra);
    const refused = [];
    for (const id of all) if (!(await record(user, id))) refused.push(id);
    assert.equal(refused.length, 1);
    const kept = all.filter((id) => id !== refused[0]);
    // Two go offline; the one that went first makes room
    tick(1000);
    await send(inv, user, kept[3], Buffer.alloc(0));
    tick(1000);
    await send(inv, user, kept[5], Buffer.alloc(0));
    await send(inv, user, refused[0], online());
    assert.equal(await Client.countDocuments({ accountId: user._id }), 20);
    assert.equal(await record(user, kept[3]), null);
    assert.ok(await record(user, kept[5]));
    assert.ok(await record(user, refused[0]));
    assert.equal(inv.summary().reclaimed, 1);
  });

  await t.test('changes for one install are written in order, the newest replacing one still waiting', async () => {
    const user = await fixtures.createUser();
    const id = install();
    const inv = inventory();
    const topic = 'presence/' + user.username + '/' + id;
    inv.handle(topic, online({ version: '0.5.0' }), {});
    tick(1000);
    inv.handle(topic, online({ version: '0.5.1' }), {});
    tick(1000);
    inv.handle(topic, online({ version: '0.5.2' }), {});
    await inv.idle();
    assert.equal((await record(user, id)).version, '0.5.2');
    assert.ok(inv.summary().written <= 2, 'the middle change was replaced');
    // Bounded: past the limit, new installs wait for nothing and are counted
    const small = inventory({ maxWaiting: 1, schedule: () => {} });
    small.handle(topic, online(), {});
    small.handle('presence/' + user.username + '/' + install(), online(), {});
    assert.equal(small.summary().dropped, 1);
  });

  await t.test('a database error is retried, then counted as failed', async () => {
    const user = await fixtures.createUser();
    const id = install();
    let failures = 1;
    const models = () => ({
      Account,
      Client: {
        findOne: (...args) => {
          if (failures-- > 0) throw new Error('database unavailable');
          return Client.findOne(...args);
        },
        countDocuments: (...args) => Client.countDocuments(...args),
        updateOne: (...args) => Client.updateOne(...args),
        deleteOne: (...args) => Client.deleteOne(...args),
      },
    });
    const timers = [];
    const inv = inventory({ models, retryMs: 1, setTimer: (fn) => timers.push(fn) });
    await send(inv, user, id, online());
    assert.equal(inv.summary().retried, 1);
    timers.shift()();
    await inv.idle();
    assert.ok(await record(user, id), 'written on the retry');
    // Failing every time: given up after three attempts
    failures = Infinity;
    await send(inv, user, id, Buffer.alloc(0));
    timers.shift()();
    await inv.idle();
    timers.shift()();
    await inv.idle();
    assert.equal(inv.summary().failed, 1);
    assert.equal(timers.length, 0);
  });

  await t.test('after a reconnect, records no presence refreshed are marked offline', async () => {
    const user = await fixtures.createUser();
    const [stays, gone] = [install(), install()];
    const timers = [];
    const inv = inventory({ setTimer: (fn, ms) => (timers.push({ fn, ms }), timers.length) , clearTimer: () => {} });
    await send(inv, user, stays, online());
    await send(inv, user, gone, online());
    // The web app reconnects; only one install's retained message comes back
    tick(60000);
    inv.connected();
    tick(1000);
    await send(inv, user, stays, online(), { retain: true });
    assert.equal(timers.at(-1).ms, STALE_AFTER_CONNECT_MS);
    tick(STALE_AFTER_CONNECT_MS);
    timers.at(-1).fn();
    for (let i = 0; i < 50 && (await record(user, gone)).reportedStatus === 'online'; i++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.equal((await record(user, stays)).reportedStatus, 'online');
    const doc = await record(user, gone);
    assert.equal(doc.reportedStatus, 'offline');
    assert.equal(doc.expireAt.getTime(), doc.offlineAt.getTime() + 90 * DAY_MS);
  });

  await t.test('through the broker: recorded off the message path; removed with the account; in its export', async () => {
    const user = await fixtures.createUser();
    const id = install();
    broker.emit('message', 'presence/' + user.username + '/' + id, online({ version: '0.5.4' }), { retain: false });
    await clientsModule.idle();
    assert.equal((await Client.findOne({ accountId: user._id, installId: id }).lean()).version, '0.5.4');

    const { exportAccountAsync } = require(path.join(SRC, 'services', 'account-export'));
    const data = await exportAccountAsync({ username: user.username });
    assert.equal(typeof data.about.nodeRedInstalls, 'string');
    assert.equal(data.nodeRedInstalls.length, 1);
    assert.deepEqual(
      Object.assign({}, data.nodeRedInstalls[0], { lastReport: null, lastOnlineLive: null, lastChange: null }),
      { installId: id, type: 'node-red', version: '0.5.4', status: 'online', deviceList: 'valid', devices: ['1', '2'], lastReport: null, lastOnlineLive: null, lastChange: null, offlineSince: null }
    );

    const { deleteAccountAsync } = require(path.join(SRC, 'services', 'account-deletion'));
    // Another account's record stays
    const other = await fixtures.createUser();
    broker.emit('message', 'presence/' + other.username + '/' + install(), online(), {});
    await clientsModule.idle();
    assert.equal(await deleteAccountAsync(await Account.findById(user._id)), true);
    assert.equal(await Client.countDocuments({ accountId: user._id }), 0);
    assert.equal(await Client.countDocuments({ accountId: other._id }), 1);
  });

  await t.test('admin statistics: recorded, online and offline installs, online ones by version (counts only)', async () => {
    const adminStats = require(path.join(SRC, 'services', 'admin-stats'));
    const mongoose = require(require.resolve('mongoose', { paths: [SRC] }));
    const conn = mongoose.connection.useDb('clients-stats');
    const Isolated = conn.models.StatsClient || conn.model('StatsClient', new mongoose.Schema({}, { strict: false, collection: 'clients', autoIndex: false }));
    await Isolated.deleteMany({});
    await Isolated.insertMany([
      { reportedStatus: 'online', type: 'node-red', version: '0.5.0' },
      { reportedStatus: 'online', type: 'node-red', version: '0.5.0' },
      { reportedStatus: 'online', type: 'node-red', version: '0.5.1-beta.2' },
      { reportedStatus: 'online', type: 'other-client', version: '0.5.0' },
      { reportedStatus: 'online', inventoryStatus: 'invalid' },
      { reportedStatus: 'offline', type: 'node-red', version: '0.5.0' },
    ]);
    assert.deepEqual(await adminStats.clientStatsAsync(Isolated), {
      recorded: 6,
      online: 5,
      offline: 1,
      versions: [
        { version: 'unknown', clients: 2 },
        { version: '0.5.0', clients: 2 },
        { version: '0.5.1-pre', clients: 1 },
      ].sort((a, b) => b.clients - a.clients || (a.version === 'unknown') - (b.version === 'unknown')),
    });
    await conn.dropDatabase();

    // The page shows the table, with no install ID, username or raw version
    const service = await Account.findOne({ username: process.env.MQTT_USER });
    const user = await fixtures.createUser();
    const id = install();
    broker.emit('message', 'presence/' + user.username + '/' + id, online({ version: '0.5.7-secret-text' }), {});
    await clientsModule.idle();
    adminStats.clearCache();
    const admin = await fixtures.login(app, service, process.env.MQTT_PASSWORD);
    const res = await admin.get('/admin/stats');
    assert.equal(res.status, 200);
    assert.match(res.text, /<caption>Node-RED installs recorded \(add-in 0\.5 and later\)<\/caption>/);
    assert.match(res.text, /Online, add-in 0\.5\.7-pre<\/th>/);
    assert.doesNotMatch(res.text, new RegExp(id));
    assert.doesNotMatch(res.text, /secret-text/);
    assert.doesNotMatch(res.text, new RegExp(user.username));
  });
};
