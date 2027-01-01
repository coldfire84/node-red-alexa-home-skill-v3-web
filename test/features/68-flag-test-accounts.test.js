'use strict';
const testFlags = require('../flags');
// Test accounts (config/features.js): the accounts named in
// FEATURE_TEST_ACCOUNTS, compared in lower case, get every account feature
// at its fullest setting whatever its flag says; an account with no user
// name is never one; the notice flags still wait for the notice date.
// Recording writes test accounts' data, the unused-account job warns,
// reminds and deletes test accounts only while its flag is off (dry runs
// and forecasts too), the duplicate-bridge email reaches them, early
// answers are on for them in decide and timedOut, and Google sees their
// sensors in SYNC and QUERY. The names are never shown.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');

const INSTALL = '0f8e2a4c-1b3d-4e5f-8a9b-0c1d2e3f4a5b';
const MINUTE = 60 * 1000;
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

module.exports = async (t, { app, fixtures, SRC }) => {
  const features = require(path.join(SRC, 'config', 'features'));
  const flagsModule = require(path.join(SRC, 'config', 'flags'));
  const startup = require(path.join(SRC, 'config', 'startup'));
  const mongoose = require(require.resolve('mongoose', { paths: [SRC] }));
  const { Account } = fixtures;
  const db = mongoose.connection;

  /** Runs fn with FEATURE_TEST_ACCOUNTS set to names, then clears it. */
  async function withTesters(names, fn) {
    process.env.FEATURE_TEST_ACCOUNTS = names;
    try {
      return await fn();
    } finally {
      delete process.env.FEATURE_TEST_ACCOUNTS;
    }
  }
  /** Runs fn with flag key on variant, then puts the flags back. */
  async function onVariant(key, variant, fn) {
    testFlags.set(key, variant);
    try {
      return await fn();
    } finally {
      testFlags.reset();
    }
  }
  /** Runs fn past the notice date with the notice flags off for everyone. */
  async function flagsOffAfterNotice(fn) {
    for (const key of features.NOTICE_FLAGS) testFlags.set(key, 'off');
    testFlags.setClock(() => features.noticeEffectiveMs() + 24 * 60 * 60 * 1000);
    try {
      return await fn();
    } finally {
      testFlags.reset();
    }
  }
  const availability = (extra) =>
    Buffer.from(JSON.stringify(Object.assign({ status: 'online', schema: 1, version: '0.5.2', runId: '44444444-4444-4444-8444-444444444444' }, extra)));

  await t.test('the list: trimmed, lower case, no blanks or repeats; no user name is never a test account', async () => {
    const tester = await fixtures.createUser();
    await withTesters(' , ' + tester.username.toUpperCase() + ' ,,' + tester.username + ' , ', async () => {
      assert.deepEqual(features.testAccounts(), [tester.username]);
      assert.equal(features.isTestAccount(tester), true);
      assert.equal(features.isTestAccount({ username: tester.username.toUpperCase() }), true);
      assert.equal(features.isTestAccount(tester.username), true);
      for (const who of [undefined, null, '', {}, { id: String(tester._id) }, { _id: tester._id }, String(tester._id), 42])
        assert.equal(features.isTestAccount(who), false, JSON.stringify(who));
    });
    assert.deepEqual(features.testAccounts(), []);
    assert.equal(features.isTestAccount(tester), false);
  });

  await t.test('test accounts get the fullest setting whatever the flag; others the flag; not before the notice date or in preview', async () => {
    const tester = await fixtures.createUser();
    const other = await fixtures.createUser();
    const flagOf = { recording: 'notice-recording', unusedAccountEmails: 'unused-account-emails', duplicateBridgeEmails: 'duplicate-bridge-emails' };
    await flagsOffAfterNotice(async () => {
      for (const [name, key] of Object.entries(flagOf)) {
        const f = features[name];
        assert.equal(f.gate(), false, name + ': off, nobody named');
        await withTesters(tester.username.toUpperCase(), async () => {
          assert.equal(f.gate(), true, name + ' runs for the test account');
          assert.equal(f.forEveryone(), false, name);
          assert.equal(f.gate(tester), true, name);
          assert.equal(f.gate({ username: tester.username }), true, name);
          assert.equal(features.enabledFor(key, tester), true, name);
          assert.equal(f.gate(other), false, name);
          assert.equal(f.gate(undefined), false, name + ': no account');
          assert.equal(f.gate({ id: String(tester._id) }), false, name + ': an id only');
          testFlags.setClock(() => features.noticeEffectiveMs() - 1000);
          assert.equal(f.gate(), false, name + ' before the notice date');
          assert.equal(f.gate(tester), false, name + ' before the notice date');
          testFlags.setClock(() => features.noticeEffectiveMs());
          process.env.PREVIEW_MODE = '1';
          try {
            assert.equal(f.gate(tester), false, name + ' in preview');
          } finally {
            delete process.env.PREVIEW_MODE;
          }
        });
        testFlags.set(key, 'on');
        assert.equal(f.gate(other), true, name + ' on: everyone');
        assert.equal(f.forEveryone(), true, name);
      }
    });
    await withTesters(tester.username, async () => {
      assert.equal(features.enabledFor('fast-answers', tester), 'on');
      assert.equal(features.enabledFor('fast-answers', other), 'log', 'the flag for others');
      assert.equal(features.enabledFor('google-sensors', tester), 'all');
      assert.equal(features.enabledFor('google-sensors', other), 'off');
      assert.equal(features.googleSensors.gate(tester), true);
      assert.equal(features.googleSensors.gate(other), false);
    });
    await onVariant('google-sensors', 'all', async () => assert.equal(features.googleSensors.gate(other), true));
  });

  await t.test('no test variants: google-sensors is off or all', () => {
    const defs = flagsModule.readDefinitions();
    assert.deepEqual(flagsModule.check(defs), []);
    assert.deepEqual(startup.noticeProblems(defs), []);
    for (const [key, flag] of Object.entries(defs.flags)) assert.ok(!Object.hasOwn(flag.variants, 'test'), key);
    assert.deepEqual(Object.keys(defs.flags['google-sensors'].variants), ['off', 'all']);
    assert.ok(flagsModule.parseOverrides('google-sensors=test', defs).problems.length);
  });

  await t.test('the old GOOGLE_SENSORS_TEST_ACCOUNTS is retired, and its value never shown', () => {
    const base = { MONGO_USER: 'u', MONGO_PASSWORD: 'p', MQTT_USER: 'm', MQTT_PASSWORD: 'p', BRAND: 'b' };
    const secret = 'name-not-to-show';
    const r = startup.run(Object.assign({ GOOGLE_SENSORS_TEST_ACCOUNTS: secret, FEATURE_TEST_ACCOUNTS: secret + ', ' + secret.toUpperCase() + ', other-name' }, base));
    assert.equal(r.warnings.filter((w) => w.startsWith('GOOGLE_SENSORS_TEST_ACCOUNTS is no longer read')).length, 1);
    assert.ok(r.warnings.includes('FEATURE_TEST_ACCOUNTS names 2 accounts, which get every account feature at its fullest'));
    assert.ok(!JSON.stringify(r).includes('other-name'));
    assert.ok(!JSON.stringify(r).includes(secret));
  });

  await t.test('Admin, Settings: how many test accounts there are and what they get, never who', async () => {
    const admin = await fixtures.createUser({ admin: true });
    const tester = await fixtures.createUser();
    const asAdmin = await fixtures.login(app, admin);
    await withTesters(tester.username + ',another-name', async () => {
      const page = await asAdmin.get('/admin/settings').set('Accept', 'text/html');
      assert.equal(page.status, 200);
      assert.match(page.text, /data-flag="google-sensors">[\s\S]*?>off<\/span> <span class="sec">from the file; 2 test accounts get all/);
      assert.match(page.text, /data-flag="notice-recording">[\s\S]*?2 test accounts get on/);
      assert.ok(!page.text.includes(tester.username), 'no name on the page');
      assert.ok(!page.text.includes('another-name'), 'no name on the page');
    });
  });

  await t.test('recording: add-in version groups, bridges, account history and last commands of test accounts only', async () => {
    const tester = await fixtures.createUser({ username: 'Mixed' + Date.now().toString(36).slice(-6) });
    const other = await fixtures.createUser();
    const { createAddInVersions } = require(path.join(SRC, 'services', 'add-in-versions'));
    const { createBridges } = require(path.join(SRC, 'services', 'bridges'));
    const { createActivity } = require(path.join(SRC, 'services', 'activity'));
    const { createRecentCommands } = require(path.join(SRC, 'services', 'recent-commands'));
    const bridges = () => db.collection('bridges');
    const days = db.collection('accountdays_testaccounts');
    // The other account's bridge, recorded while the flag was on
    await onVariant('notice-recording', 'on', async () => {
      const b = createBridges({ windowMs: 0, perSecond: 1000, incident: () => false });
      b.handle('availability/' + other.username + '/' + INSTALL, availability({ version: '0.5.1' }), {});
      await b.settledAsync();
    });
    const before = await bridges().findOne({ username: other.username, bridgeId: INSTALL });
    assert.equal(before.version, '0.5.1');
    await flagsOffAfterNotice(() =>
      withTesters(tester.username.toLowerCase(), async () => {
        const versions = createAddInVersions();
        for (const u of [tester, other]) versions.handle('availability/' + u.username + '/' + INSTALL, availability(), {});
        await tick(30);
        assert.equal((await Account.findById(tester._id).lean()).addInVersion, '0.5.x');
        assert.equal((await Account.findById(other._id).lean()).addInVersion, undefined);

        const b = createBridges({ windowMs: 0, perSecond: 1000, incident: () => false });
        for (const u of [tester, other]) b.handle('availability/' + u.username + '/' + INSTALL, availability({ version: '0.5.3' }), {});
        await b.noteLegacyAsync(other.username, new Date());
        await b.settledAsync();
        assert.equal((await bridges().findOne({ username: tester.username, bridgeId: INSTALL })).version, '0.5.3');
        const after = await bridges().findOne({ username: other.username, bridgeId: INSTALL });
        assert.equal(after.version, '0.5.1', 'the earlier record is kept, not updated');
        assert.equal(await bridges().findOne({ username: other.username, bridgeId: 'legacy' }), null);
        // Recorded data is still read (Admin, export)
        assert.equal((await b.forAccountAsync(other)).length, 1);

        const a = createActivity({ collection: () => days, now: () => new Date() });
        a.command({ id: String(tester._id), username: tester.username }, 'alexa', 'success');
        a.command({ id: String(other._id), username: other.username }, 'alexa', 'success');
        a.command({ id: String(tester._id) }, 'alexa', 'success');
        a.stateUpdate(tester.username);
        a.stateUpdate(other.username);
        await a.flushAsync();
        const written = await days.find({}).toArray();
        assert.deepEqual(written.map((d) => String(d.a)), [String(tester._id)]);
        assert.deepEqual(written[0].c, { a: { ok: 1 } }, 'the count with an id only is not recorded');
        assert.equal(written[0].su, 1);

        const r = createRecentCommands();
        const cmd = { platform: 'alexa', endpointId: '1', name: 'PowerController.TurnOn', outcome: 'success' };
        assert.ok(r.add({ id: String(tester._id), username: tester.username }, cmd));
        assert.equal(r.add({ id: String(other._id), username: other.username }, cmd), null);
        assert.equal(r.add(String(tester._id), cmd), null, 'an id only');
        assert.equal(r.read(String(tester._id)).length, 1);
        assert.deepEqual(r.read(String(other._id)), []);
      })
    );
  });

  await t.test('the unused-account job: warnings, reminders, deletions, dry runs and forecasts for test accounts only', async () => {
    const job = require(path.join(SRC, 'services', 'inactive-accounts'));
    const at = (s) => new Date(s);
    const unused = async (username) => {
      const account = await fixtures.createUser(username ? { username } : {});
      await Account.collection.updateOne({ _id: account._id }, { $set: { lastSeen: { portal: at('2028-01-01') } } });
      return account;
    };
    const tester = await unused('Old' + Date.now().toString(36).slice(-6));
    const other = await unused();
    const scope = { _id: { $in: [tester._id, other._id] } };
    const sent = [];
    const mailer = { send: (to, from, subject, text, html, callback) => (sent.push(to), callback(true)) };
    const run = (now, options = {}) => job.runAsync(Object.assign({ scope, apply: true, now: at(now), mailer }, options));
    const tasks = require(path.join(SRC, 'services', 'tasks', 'inactive-accounts'));
    await flagsOffAfterNotice(async () => {
      // Nobody named: a real run, which the task runs with newDeletions from
      // NOTICE_LIVE, warns nobody
      assert.equal(job.NOTICE_LIVE, false);
      let c = await run('2028-12-10T03:00Z', { newDeletions: job.NOTICE_LIVE });
      assert.equal(c.warnings, 0);
      await withTesters('not-an-account-name', async () => {
        assert.equal(job.NOTICE_LIVE, true);
        c = await run('2028-12-10T03:00Z', { newDeletions: job.NOTICE_LIVE });
        assert.equal(c.warnings, 0, 'a name that is no account matches nothing');
        assert.equal((await job.forecastAsync({ now: at('2028-12-10T03:00Z'), scope })).comingUp[7].warnings, 0);
      });
      await withTesters(tester.username.toLowerCase(), async () => {
        assert.equal(job.NOTICE_LIVE, true);
        assert.ok(tasks.facts({}).includes(tasks.TEST_ONLY), 'the task page says so');
        const dry = await job.runAsync({ scope, now: at('2028-12-10T03:00Z') });
        assert.equal(dry.warnings, 1, 'a dry run counts the test account only');
        const forecast = await job.forecastAsync({ now: at('2028-12-10T03:00Z'), scope });
        assert.equal(forecast.comingUp[7].warnings, 1, 'the forecast too');
        // The flag read once; a change before the email is checked again
        const work = await job.newWorkAsync();
        assert.equal(work.on, true);
        process.env.FEATURE_TEST_ACCOUNTS = '';
        try {
          const stale = await run('2028-12-10T03:00Z', { newDeletions: work });
          assert.equal(stale.warnings, 0, 'no longer a test account: not warned');
          assert.equal(stale.deferredWarnings, 1);
          const off = await job.newWorkAsync();
          assert.equal(off.on, false, 'off: no new work');
          assert.equal((await run('2028-12-10T03:00Z', { newDeletions: off })).warnings, 0);
        } finally {
          process.env.FEATURE_TEST_ACCOUNTS = tester.username.toLowerCase();
        }
        assert.deepEqual(sent, []);
        c = await run('2028-12-10T03:00Z');
        assert.equal(c.warnings, 1);
        assert.deepEqual(sent, [tester.email]);
        c = await run('2029-01-05T03:00Z');
        assert.equal(c.reminders, 1);
        c = await run('2029-03-01T03:00Z');
        assert.equal(c.deletions, 1);
        assert.equal(await Account.exists({ _id: tester._id }), null);
      });
    });
    assert.ok(await Account.exists({ _id: other._id }), 'the other account is kept');
    assert.equal((await Account.findById(other._id).lean()).inactivity, undefined, 'and never warned');
    assert.ok(!sent.includes(other.email));
  });

  await t.test('the duplicate-bridge email: test accounts only', async () => {
    const { createDuplicateInstalls } = require(path.join(SRC, 'services', 'duplicate-installs'));
    const tester = await fixtures.createUser();
    const other = await fixtures.createUser();
    const sent = [];
    class Mailer {
      send(to, from, subject, text, html, callback) {
        sent.push(to);
        setImmediate(() => callback(true));
      }
    }
    let time = Date.parse('2027-03-01T10:00:00Z');
    const detector = createDuplicateInstalls({ Mailer: () => Mailer, now: () => new Date(time) });
    const runs = ['aaaaaaaa-1111-4111-8111-111111111111', 'bbbbbbbb-2222-4222-8222-222222222222'];
    const turns = (u) => {
      let last;
      for (const run of [runs[0], runs[1], runs[0]]) {
        time += MINUTE;
        last = detector.handle('availability/' + u.username + '/nrash-' + INSTALL, availability({ runId: run, version: '0.5.0' }), {});
      }
      return last;
    };
    await flagsOffAfterNotice(() =>
      withTesters(tester.username.toUpperCase(), async () => {
        assert.equal(await turns(other), 'off');
        assert.equal(await turns(tester), 'sent');
      })
    );
    assert.deepEqual(sent, [tester.email]);
  });

  await t.test('early answers: on for test accounts, the flag (off) for the rest and for no account', async () => {
    const { EventEmitter } = require('events');
    const fastAnswers = require(path.join(SRC, 'services', 'fast-answers'));
    const tester = await fixtures.createUser();
    await onVariant('fast-answers', 'off', () =>
      withTesters(tester.username, async () => {
        const full = { offline: 'on', silent: 'on' };
        const off = { offline: 'off', silent: 'off' };
        assert.deepEqual(features.fastAnswersModes(tester.username), full);
        assert.deepEqual(features.fastAnswersModes('someone-else'), off);
        assert.deepEqual(features.fastAnswersModes(undefined), off);
        assert.deepEqual(features.fastAnswersModes(), full, 'the widest, for shared work');
        // The default wiring asks per account in decide and timedOut
        const clock = { t: 1e12 };
        const client = new EventEmitter();
        client.connected = false;
        client.subscribe = (filter, options, cb) => cb && cb(null, [{ topic: filter, qos: 0 }]);
        client.unsubscribe = () => {};
        const fa = fastAnswers.createFastAnswers({
          now: () => clock.t,
          bridgeRecords: { enabled: () => false, loadAsync: async () => [], noteLegacy: () => {} },
          subscriptionState: () => ({ 'availability/+/+': { state: 'granted' } }),
          serviceUser: () => 'service-account',
        });
        assert.equal(fa.settings.silentMode(tester.username), 'on');
        assert.equal(fa.settings.silentMode('someone-else'), 'off');
        assert.equal(fa.settings.silentMode(), 'on');
        assert.equal(fa.settings.fastMode(tester.username), 'on');
        assert.equal(fa.settings.fastMode('someone-else'), 'off');
        fa.attach(client);
        await fa.loadRecordsAsync();
        client.connected = true;
        client.emit('connect');
        client.emit('message', '$SYS/broker/uptime', Buffer.from('3600 seconds'), { retain: true });
        client.emit('message', 'availability/platform', Buffer.from(JSON.stringify({ schema: 1, status: 'online', since: 'x' })), { retain: true });
        clock.t += 10 * MINUTE;
        for (const step of [0, 15000, 14999, 1]) {
          clock.t += step;
          fa.timedOut(tester.username);
          fa.timedOut('someone-else');
        }
        const decide = (username) => fa.decide({ platform: 'alexa', username, endpointId: 1, messageIds: ['m-' + Math.random()], connected: true });
        const mine = decide(tester.username);
        assert.equal(mine && mine.act, true, 'the test account is answered early');
        assert.equal(decide('someone-else'), null, 'the other account: off');
        // Not connected to the broker (offline rules): the same per account
        const notConnected = (username) => fa.decide({ platform: 'alexa', username, endpointId: 2, messageIds: ['m-' + Math.random()], connected: false });
        assert.equal(notConnected(tester.username).rule, 'not_connected');
        assert.equal(notConnected('someone-else'), null);
      })
    );
  });

  await t.test('Google sensors with the flag off: in SYNC and QUERY for test accounts only', async () => {
    const defaults = require(path.join(SRC, 'services', 'default-state'));
    const make = async () => {
      const u = await fixtures.createUser({ activeServices: ['Google'] });
      const capabilities = ['TemperatureSensor'];
      const attributes = { temperatureScale: 'CELSIUS', roomHint: 'Lounge' };
      const device = await fixtures.createDevice(u, {
        friendlyName: 'Office Sensor',
        capabilities,
        displayCategories: ['TEMPERATURE_SENSOR'],
        reportState: true,
        attributes,
        state: defaults.createState({ capabilities, attributes }, '2027-01-01T09:00:00.000Z'),
      });
      return { u, device, token: await fixtures.bearerToken(u) };
    };
    const tester = await make();
    const other = await make();
    // A first reading for each (known readings), recorded, not sent
    const state = require(path.join(SRC, 'services', 'state'));
    const savedGoogle = state.reporters.google;
    state.reporters.google = async () => true;
    try {
      for (const who of [tester, other]) await state.updateDeviceState(who.u.username, who.device.endpointId, { state: { temperature: 19 } });
    } finally {
      state.reporters.google = savedGoogle;
    }
    const action = (who, intent, payload) =>
      request(app).post('/api/ghome/action').set('Authorization', 'Bearer ' + who.token).send({ requestId: 'r', inputs: [{ intent, payload }] });
    const sync = async (who) => (await action(who, 'action.devices.SYNC')).body.payload.devices.map((d) => d.id);
    const query = async (who) => (await action(who, 'action.devices.QUERY', { devices: [{ id: String(who.device.endpointId) }] })).body.payload.devices[String(who.device.endpointId)];
    await onVariant('google-sensors', 'off', () =>
      withTesters(tester.u.username.toUpperCase(), async () => {
        assert.deepEqual(await sync(tester), [String(tester.device.endpointId)]);
        assert.deepEqual(await sync(other), []);
        const mine = await query(tester);
        assert.equal(mine.status, 'SUCCESS');
        const theirs = await query(other);
        assert.ok(theirs === undefined || theirs.status === 'ERROR', 'a sensor synced earlier gets no state');
      })
    );
  });
};
