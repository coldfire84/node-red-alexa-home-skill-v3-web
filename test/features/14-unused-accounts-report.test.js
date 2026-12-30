'use strict';
// The Unused accounts report (/admin/unused-accounts,
// services/unused-accounts-report.js): counts per row for fixture accounts
// of each kind, link renewals as a signal, periods before tracking started
// marked incomplete, the add-in counts, and counts only on the page.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { app, fixtures, SRC }) => {
  const reportModule = require(path.join(SRC, 'services', 'unused-accounts-report'));
  const nodeRedClients = require(path.join(SRC, 'services', 'node-red-clients'));
  const mongoose = require(require.resolve('mongoose', { paths: [SRC] }));
  const { Account, oauthModels } = fixtures;
  const at = (s) => new Date(s);
  const NOW = at('2027-08-01T12:00:00Z');
  const report = reportModule.createReport({ clock: () => new Date(NOW), cacheMs: 0 });
  const tokenAt = (user, when) =>
    oauthModels.AccessToken.create({ _id: mongoose.Types.ObjectId.createFromTime(Math.floor(when.getTime() / 1000)), user: user._id });

  async function user(fields = {}, unset = ['lastSeen']) {
    const u = await fixtures.createUser();
    const change = { $set: fields };
    if (unset.length) change.$unset = Object.fromEntries(unset.map((f) => [f, 1]));
    await Account.collection.updateOne({ _id: u._id }, change);
    return Account.findById(u._id);
  }
  const delta = (after, before) => ({
    all: [after.rows.all.count - before.rows.all.count, after.rows.all.unverified - before.rows.all.unverified],
    neverSetUp: [after.rows.neverSetUp.count - before.rows.neverSetUp.count, after.rows.neverSetUp.unverified - before.rows.neverSetUp.unverified],
    noUse: [after.rows.noUse.count - before.rows.noUse.count, after.rows.noUse.unverified - before.rows.noUse.unverified],
    silent: after.periods.map((p, i) => p.count - before.periods[i].count),
  });
  const made = [];

  await t.test('fixture accounts of each kind give the expected counts; superusers and accounts being deleted are in none', async () => {
    const before = await report.getAsync({ refresh: true });
    // Never set up, never used
    made.push(await user());
    // Linked to Alexa, never heard from
    const linked = await user({ activeServices: ['Amazon'] });
    await oauthModels.GrantCode.create({ user: linked._id });
    made.push(linked);
    // Devices, last used 7 months ago
    const devices = await user({ lastSeen: { nodeRed: at('2027-01-10') } }, []);
    await fixtures.createDevice(devices);
    made.push(devices);
    // Devices, used last month
    const active = await user({ lastSeen: { portal: at('2027-07-01') } }, []);
    await fixtures.createDevice(active);
    made.push(active);
    // Linked to Google; Google renewed the link four months ago, nothing else
    const renewed = await user({ activeServices: ['Google'] });
    await tokenAt(renewed, at('2027-04-01T00:00:00Z'));
    made.push(renewed);
    // Never set up, email not verified
    made.push(await user({ isVerified: false }));
    // Left out: a superuser and an account being deleted
    made.push(await user({ superuser: true }));
    made.push(await user({ deleting: { at: at('2027-07-31'), reason: 'self' } }));
    const after = await report.getAsync({ refresh: true });
    assert.deepEqual(delta(after, before), {
      all: [6, 1],
      neverSetUp: [2, 1],
      noUse: [3, 1],
      // 3, 6, 9 and 12 months: the renewal four months ago counts as use
      // in the 6, 9 and 12 month periods, not in the 3 month one
      silent: [3, 2, 1, 1],
    });
  });

  await t.test('periods reaching before tracking started are marked incomplete; six months is highlighted', async () => {
    const r = await report.getAsync();
    assert.deepEqual(r.periods.map((p) => p.months), [3, 6, 9, 12]);
    assert.deepEqual(r.periods.map((p) => p.incomplete), [false, false, true, true]);
    assert.deepEqual(r.periods.map((p) => p.highlighted), [false, true, false, false]);
  });

  await t.test('the add-in counts follow the Node-RED client counts while the broker grants availability', async () => {
    const counted = reportModule.createReport({
      clock: () => new Date(NOW),
      nodeRedClients: () => ({
        summary: () => ({
          availabilityRead: true,
          availabilitySubscription: 'granted',
          accountsOnline: 3,
          clientsOnline: 9,
          versions: [1, 2, 3, 4, 5, 6, 7].map((n) => ({ version: '0.5.' + n, clients: 1 })).concat({ version: '0.4.0', clients: 2 }),
          withoutAvailability24h: 4,
        }),
      }),
    });
    const r = await counted.getAsync();
    assert.equal(r.addIns.counted, true);
    assert.equal(r.addIns.versions.length, 6, 'the top five and other');
    assert.deepEqual(r.addIns.versions.at(-1), { version: 'other', clients: 4 });
    assert.equal(r.addIns.withoutAvailability24h, 4);
    // Not granted: not counted, and the state is passed on for the page
    const waiting = reportModule.createReport({
      clock: () => new Date(NOW),
      nodeRedClients: () => ({
        summary: () => ({ availabilityRead: true, availabilitySubscription: 'refused', accountsOnline: 0, clientsOnline: 0, versions: [], withoutAvailability24h: 0 }),
      }),
    });
    const w = (await waiting.getAsync()).addIns;
    assert.equal(w.counted, false);
    assert.equal(w.subscription, 'refused');
    const live = (await report.getAsync()).addIns;
    const summary = nodeRedClients.summary();
    assert.equal(live.counted, summary.availabilityRead === true && summary.availabilitySubscription === 'granted');
    assert.equal(live.withoutAvailability24h, summary.withoutAvailability24h);
  });

  await t.test('the page holds counts only and writes nothing', async () => {
    const admin = await fixtures.createUser();
    await Account.updateOne({ _id: admin._id }, { $set: { superuser: true } });
    const agent = await fixtures.login(app, admin);
    const snapshot = async () => JSON.stringify(await Account.find({ _id: { $in: made.map((u) => u._id) } }).sort({ _id: 1 }).lean());
    const before = await snapshot();
    // The count of the Count unused accounts task, stored for the page
    await reportModule.countAndSaveAsync();
    const page = await agent.get('/admin/unused-accounts');
    assert.equal(page.status, 200);
    assert.match(page.text, /<h1>Unused accounts<\/h1>/);
    assert.match(page.text, /Never set up/);
    assert.match(page.text, /No use since 24 Dec 2026/);
    assert.match(page.text, /An incomplete period starts before 24 Dec 2026/);
    // The test broker answers no subscriptions, so add-ins are not counted
    if (nodeRedClients.summary().availabilitySubscription !== 'granted') assert.match(page.text, /Connected add-ins are not counted because the broker has not granted the availability subscription/);
    for (const u of made)
      for (const value of [u.username, u.email, String(u._id)]) assert.ok(!page.text.includes(value), value);
    assert.equal(await snapshot(), before);
    assert.match(page.text, /Counted at <time datetime="[^"]+">[^<]+<\/time> by the <a href="\/admin\/tasks\/count-unused-accounts">Count unused accounts<\/a> task\./);
    assert.match(page.text, /data-count-start>Count again<\/button>/);
  });
};
