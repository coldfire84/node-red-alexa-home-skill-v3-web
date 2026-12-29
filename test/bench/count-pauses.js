'use strict';
// How long the Statistics and Unused accounts counts hold the event loop,
// on made-up data in an in-memory MongoDB: 15,000 accounts, 50,000 devices
// and tokens for 10,000 linked accounts. Not part of npm test.
//
//   node test/bench/count-pauses.js [checkout]   (default: this checkout)
//   RUNS=5 node test/bench/count-pauses.js
//
// For each count it prints the total time, and the longest delay of the
// event loop from perf_hooks monitorEventLoopDelay (maxDelayMs, 1 ms
// resolution) and from a setImmediate loop (longestGapMs). The first run
// includes compiling the code.
const path = require('path');
const { monitorEventLoopDelay, performance } = require('perf_hooks');
const W = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
const req = (id) =>
  require(require.resolve(id, { paths: [path.join(W, 'src')] }));
process.env.NODE_ENV = 'bench';
const ACCOUNTS = 15000,
  DEVICES = 50000,
  RUNS = Number(process.env.RUNS || 3);
(async () => {
  const { MongoMemoryServer } = req('mongodb-memory-server');
  const mongoose = req('mongoose');
  const mongo = await MongoMemoryServer.create({
    binary: { version: '6.0.19' },
  });
  await mongoose.connect(mongo.getUri('bench'));
  const Account = require(path.join(W, 'src/models/account'));
  const Devices = require(path.join(W, 'src/models/devices'));
  const UsageDay = require(path.join(W, 'src/models/usage-day'));
  const oauth = require(path.join(W, 'src/models/oauth'));
  const alexa = require(path.join(W, 'src/models/alexa-auth'));
  const DAY = 864e5,
    now = Date.now();
  const ids = [];
  const accounts = [];
  const services = [[], ['Amazon'], ['Google'], ['Amazon', 'Google']];
  for (let i = 0; i < ACCOUNTS; i++) {
    const _id = new mongoose.Types.ObjectId();
    ids.push(_id);
    accounts.push({
      _id,
      username: 'bench' + i,
      email: 'bench' + i + '@example.test',
      created: new Date(now - (i % 2000) * DAY),
      isVerified: i % 5 !== 0,
      active: i % 50 !== 0,
      activeServices: services[i % 4],
      hash: 'h'.repeat(1024),
      salt: 's'.repeat(64),
      mqttPass: 'p'.repeat(60),
      country: 'GB',
      region: 'Europe',
      addInVersion: '0.5',
      lastPresenceAt: new Date(now - (i % 40) * DAY),
      lastSeen:
        i % 3 === 0
          ? {}
          : {
              alexa: new Date(now - (i % 400) * DAY),
              google: new Date(now - (i % 200) * DAY),
              portal: new Date(now - (i % 500) * DAY),
              nodeRed: new Date(now - (i % 90) * DAY),
            },
    });
  }
  await Account.collection.insertMany(accounts, { ordered: false });
  const cats = ['LIGHT', 'SMARTPLUG', 'SWITCH', 'THERMOSTAT', 'OTHER'];
  let batch = [];
  for (let i = 0; i < DEVICES; i++) {
    const owner = i < 400 ? 0 : 1 + (i % 11000);
    batch.push({
      username: 'bench' + owner,
      endpointId: i,
      friendlyName: i % 40 === 0 ? 'Lamp #' + i : 'Lamp ' + i,
      description: 'Generated device',
      capabilities:
        i % 7 === 0
          ? ['PowerController', 'BrightnessController', 'ColorController']
          : ['PowerController'],
      displayCategories: [cats[i % 5]],
      reportState: i % 2 === 0,
      attributes:
        i % 7 === 0
          ? { colorModel: 'hsv' }
          : i % 5 === 3
            ? {
                temperatureScale: 'CELSIUS',
                thermostatModes: ['HEAT', 'OFF', 'AUTO'],
                temperatureRange: { temperatureMin: 10, temperatureMax: 30 },
              }
            : {},
      cookie: { extraDetail1: 'a' },
      state: { power: 'ON', brightness: 50, time: new Date().toISOString() },
    });
    if (batch.length === 10000) {
      await Devices.collection.insertMany(batch, { ordered: false });
      batch = [];
    }
  }
  if (batch.length) await Devices.collection.insertMany(batch);
  // Tokens: 10,000 linked accounts, 3 access tokens each
  const tok = (Model, n) => {
    const docs = [];
    for (let i = 0; i < 10000; i++)
      for (let k = 0; k < n; k++)
        docs.push({
          _id: new mongoose.Types.ObjectId(),
          user: ids[i],
          code: 'c' + i + '-' + k,
          token: 't' + i + '-' + k,
          refreshToken: 'r' + i + '-' + k,
        });
    return Model.collection.insertMany(docs, { ordered: false });
  };
  await tok(oauth.AccessToken, 3);
  await tok(oauth.RefreshToken, 1);
  await tok(oauth.GrantCode, 1);
  await tok(alexa.AlexaAuthAccessToken, 1);
  await tok(alexa.AlexaAuthRefreshToken, 1);
  await tok(alexa.AlexaAuthGrantCode, 1);
  const stats = require(
    path.join(W, 'src/services/admin-stats')
  ).createAdminStats({ models: () => ({ Account, Devices, UsageDay }) });
  const report = require(
    path.join(W, 'src/services/unused-accounts-report')
  ).createReport({});
  async function measure(name, fn) {
    const out = [];
    for (let r = 0; r < RUNS; r++) {
      const h = monitorEventLoopDelay({ resolution: 1 });
      // The longest gap between two turns of the event loop
      let last = performance.now(),
        gap = 0,
        going = true;
      const spin = () => {
        const t = performance.now();
        gap = Math.max(gap, t - last);
        last = t;
        if (going) setImmediate(spin);
      };
      setImmediate(spin);
      h.enable();
      const t0 = performance.now();
      await fn();
      const total = performance.now() - t0;
      h.disable();
      going = false;
      out.push({
        run: r + 1,
        totalMs: Math.round(total),
        maxDelayMs: +(h.max / 1e6).toFixed(1),
        p99DelayMs: +(h.percentile(99) / 1e6).toFixed(1),
        longestGapMs: +gap.toFixed(1),
      });
    }
    console.log(JSON.stringify({ name, runs: out }));
  }
  await measure('statistics', () => stats.computeAsync());
  await measure('unused-accounts', () => report.computeAsync());
  await mongoose.disconnect();
  await mongo.stop();
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
