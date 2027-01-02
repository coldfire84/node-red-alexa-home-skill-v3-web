'use strict';
const testFlags = require('../flags');
// Early-access accounts (config/features.js): the accounts named in
// FEATURE_TEST_ACCOUNTS and matched to an account id at start-up get every
// account feature at its fullest, before the privacy notice date too,
// except the unused-account emails (they are only counted in the log). A
// switch-off (DISABLED, FLAG_OVERRIDES) and preview mode win over early
// access. Every decision goes through decide(); timers run whatever the
// flag said at start; a capture is asked for again before it is written.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const request = require('supertest');

const INSTALL = '0f8e2a4c-1b3d-4e5f-8a9b-0c1d2e3f4a5b';
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

module.exports = async (t, { app, fixtures, SRC }) => {
  const features = require(path.join(SRC, 'config', 'features'));
  const flagsModule = require(path.join(SRC, 'config', 'flags'));
  const startup = require(path.join(SRC, 'config', 'startup'));
  const mongoose = require(require.resolve('mongoose', { paths: [SRC] }));
  const { Account } = fixtures;
  const db = mongoose.connection;
  const early = testFlags.earlyAccess;

  /** Runs fn with early access for names (matched to accounts), then clears it. */
  async function withEarly(names, fn) {
    await early(names);
    try {
      return await fn();
    } finally {
      await early();
    }
  }
  /** Runs fn with flag key forced to variant (an override), then puts the flags back. */
  async function onVariant(key, variant, fn) {
    testFlags.set(key, variant);
    try {
      return await fn();
    } finally {
      testFlags.reset();
    }
  }
  /** Flags from the file (defs), with overrides, at time ms. */
  const flagsAt = (ms, { defs = flagsModule.readDefinitions(), overrides = '' } = {}) =>
    flagsModule.createFlags({ defs, overrides: flagsModule.parseOverrides(overrides, defs).map, clock: () => ms });
  const before = () => features.noticeEffectiveMs() - DAY;
  const after = () => features.noticeEffectiveMs() + DAY;
  const availability = (extra) =>
    Buffer.from(JSON.stringify(Object.assign({ status: 'online', schema: 1, version: '0.5.2', runId: '44444444-4444-4444-8444-444444444444' }, extra)));

  await t.test('membership: named and matched to an account at start-up; an id must be that account\'s', async () => {
    const tester = await fixtures.createUser();
    const other = await fixtures.createUser();
    // Named but not matched yet: nothing
    process.env.FEATURE_TEST_ACCOUNTS = tester.username;
    assert.equal(features.isTestAccount(tester), false, 'not matched yet');
    const found = await early(' , ' + tester.username.toUpperCase() + ' ,,' + tester.username + ' , no-such-account ');
    assert.deepEqual(found, { named: 2, found: 1 });
    assert.deepEqual(features.earlyAccessIds(), [String(tester._id)]);
    assert.equal(features.isTestAccount(tester), true);
    assert.equal(features.isTestAccount({ username: tester.username.toUpperCase() }), true);
    assert.equal(features.isTestAccount(tester.username), true);
    assert.equal(features.isTestAccount({ _id: other._id, username: tester.username }), false, 'another id');
    assert.equal(features.isTestAccount('no-such-account'), false, 'a name with no account');
    for (const who of [undefined, null, '', {}, { id: String(tester._id) }, { _id: tester._id }, String(tester._id), 42])
      assert.equal(features.isTestAccount(who), false, JSON.stringify(who));
    // The setting changed since: none until matched again, also when it
    // goes back to the value matched before (A, B, A)
    process.env.FEATURE_TEST_ACCOUNTS = tester.username + ',' + other.username;
    assert.equal(features.isTestAccount(tester), false);
    process.env.FEATURE_TEST_ACCOUNTS = ' , ' + tester.username.toUpperCase() + ' ,,' + tester.username + ' , no-such-account ';
    assert.equal(features.isTestAccount(tester), false, 'back to A without matching: nobody');
    assert.deepEqual(features.earlyAccessIds(), []);
    await early();
    assert.equal(features.isTestAccount(tester), false);
  });

  await t.test('precedence: preview, switched off, override, early access, the notice date, the flag', async () => {
    const tester = await fixtures.createUser();
    const other = await fixtures.createUser();
    await withEarly(tester.username, async () => {
      const f = flagsAt(before());
      for (const key of ['notice-recording', 'duplicate-bridge-emails']) {
        assert.deepEqual(features.decide(key, tester, f), { value: true, why: 'early' }, key + ': early access before the date');
        assert.deepEqual(features.decide(key, other, f), { value: false, why: 'date' }, key);
        assert.deepEqual(features.decide(key, undefined, f), { value: false, why: 'date' }, key + ': no account');
      }
      assert.equal(features.decide('unused-account-emails', tester, f).value, false, 'unused-account emails: not early');
      assert.equal(features.decide('fast-answers', tester, f).value, 'on');
      assert.equal(features.decide('fast-answers', other, f).value, 'log');
      assert.equal(features.decide('google-sensors', tester, f).value, 'all');
      assert.equal(features.decide('google-sensors', other, f).value, 'off');
      assert.equal(features.decide('email-first-sign-up', tester, f).value, true, 'sign-up: no early access');
      // The date passes, same flags, no restart
      const g = flagsAt(after());
      assert.deepEqual(features.decide('notice-recording', other, g), { value: true, why: 'flag' });
      // A switch-off in FLAG_OVERRIDES: everyone, early access too
      const killed = flagsAt(after(), { overrides: 'notice-recording=off,fast-answers=log,email-first-sign-up=off' });
      assert.deepEqual(features.decide('notice-recording', tester, killed), { value: false, why: 'override' });
      assert.equal(features.decide('fast-answers', tester, killed).value, 'log');
      assert.equal(features.decide('email-first-sign-up', undefined, killed).value, false);
      // DISABLED in the file: the typed off value, over an override too
      const defs = flagsModule.readDefinitions();
      for (const key of Object.keys(defs.flags)) defs.flags[key].state = 'DISABLED';
      const off = flagsAt(after(), { defs, overrides: 'fast-answers=log' });
      for (const [key, value] of [['notice-recording', false], ['fast-answers', 'off'], ['google-sensors', 'off'], ['email-first-sign-up', false]])
        assert.deepEqual(features.decide(key, tester, off), { value, why: 'disabled' }, key);
      // A value the code does not accept fails closed, before early access
      const odd = flagsModule.readDefinitions();
      odd.flags['google-sensors'].variants.some = 'some';
      odd.flags['google-sensors'].defaultVariant = 'some';
      assert.deepEqual(features.decide('google-sensors', tester, flagsAt(after(), { defs: odd })), { value: 'off', why: 'error' });
      // Unknown feature: refused
      assert.throws(() => features.decide('no-such-feature', tester, f));
      // Preview: notice features off, early access too
      process.env.PREVIEW_MODE = '1';
      try {
        assert.deepEqual(features.decide('notice-recording', tester, g), { value: false, why: 'preview' });
      } finally {
        delete process.env.PREVIEW_MODE;
      }
    });
  });

  await t.test('anyone() is for timers only and grants nothing; gate() with no account is what everyone gets', async () => {
    const tester = await fixtures.createUser();
    assert.equal(features.recording.anyone(), false, 'before the date, nobody named');
    await withEarly(tester.username, async () => {
      assert.equal(features.recording.anyone(), true);
      assert.equal(features.recording.gate(), false, 'no account: what everyone gets');
      assert.equal(features.recording.gate(tester), true);
      assert.equal(features.recording.forEveryone(), false);
      assert.equal(features.unusedAccountEmails.anyone(), false, 'unused-account emails: no early access');
      await onVariant('notice-recording', 'off', async () => assert.equal(features.recording.anyone(), false, 'switched off'));
    });
    await withEarly('no-such-account', async () => assert.equal(features.recording.anyone(), false, 'a name with no account'));
  });

  await t.test('start-up and Admin, Settings: counts, never names', async () => {
    const base = { MONGO_USER: 'u', MONGO_PASSWORD: 'p', MQTT_USER: 'm', MQTT_PASSWORD: 'p', BRAND: 'b' };
    const secret = 'name-not-to-show';
    const r = startup.run(Object.assign({ GOOGLE_SENSORS_TEST_ACCOUNTS: secret, FEATURE_TEST_ACCOUNTS: secret + ', ' + secret.toUpperCase() + ', other-name' }, base));
    assert.equal(r.warnings.filter((w) => w.startsWith('GOOGLE_SENSORS_TEST_ACCOUNTS is no longer read')).length, 1);
    assert.ok(r.warnings.includes('FEATURE_TEST_ACCOUNTS names 2 accounts, which get every account feature at its fullest, once matched to an account'));
    assert.ok(!JSON.stringify(r).includes('other-name'));
    assert.ok(!JSON.stringify(r).includes(secret));
    const admin = await fixtures.createUser({ admin: true });
    const tester = await fixtures.createUser();
    const asAdmin = await fixtures.login(app, admin);
    await withEarly(tester.username + ',another-name', async () => {
      let page = await asAdmin.get('/admin/settings').set('Accept', 'text/html');
      assert.equal(page.status, 200);
      // One position each, the widest audience that gets it, and one line
      assert.match(page.text, /data-flag="google-sensors">[\s\S]*?<span class="sp info">Early access<\/span><\/td>\s*<td class="c-who"><p class="who">1 early-access account: all\.<\/p>/);
      assert.match(page.text, /data-flag="notice-recording">[\s\S]*?<span class="sp info">Early access<\/span><\/td>\s*<td class="c-who"><p class="who">1 early-access account\.<\/p><\/td>\s*<td class="c-next"><b class="num">5 Jan 2027<\/b><span class="sec">On for everyone<\/span>/);
      assert.match(page.text, /data-flag="fast-answers">[\s\S]*?<span class="sp info">Early access<\/span><\/td>\s*<td class="c-who"><p class="who">1 early-access account: on\. Everyone else: dry run\.<\/p>/);
      assert.match(page.text, /data-flag="email-first-sign-up">[\s\S]*?<span class="sp ok">On<\/span><\/td>\s*<td class="c-who"><p class="who">The whole site\.<\/p>/);
      assert.match(page.text, /data-flag="unused-account-emails">[\s\S]*?early-access accounts are only counted in the log/);
      assert.ok(!page.text.includes(tester.username), 'no name on the page');
      assert.ok(!page.text.includes('another-name'), 'no name on the page');
      const row = (text, key) => {
        const start = text.indexOf('data-flag="' + key + '"');
        return text.slice(start, text.indexOf('</tr>', start));
      };
      testFlags.set('notice-recording', 'off');
      try {
        page = await asAdmin.get('/admin/settings').set('Accept', 'text/html');
        // An override to off is a kill switch
        assert.match(row(page.text, 'notice-recording'), /<span class="sp warn">Off<\/span><\/td>\s*<td class="c-who"><p class="who">Switched off by the operator\.<\/p>/);
        assert.doesNotMatch(row(page.text, 'notice-recording'), /\d early-access account/, 'switched off: not claimed');
      } finally {
        testFlags.reset();
      }
      // The rows are decide()'s: DISABLED in the file beats an override, and
      // a value the code does not accept shows off, with no early access
      const defs = flagsModule.flags().definitions();
      const saved = JSON.stringify(defs.flags);
      try {
        defs.flags['fast-answers'].state = 'DISABLED';
        testFlags.set('fast-answers', 'on');
        defs.flags['google-sensors'].variants.some = 'some';
        testFlags.set('google-sensors', 'some');
        page = await asAdmin.get('/admin/settings').set('Accept', 'text/html');
        const fast = row(page.text, 'fast-answers');
        assert.match(fast, /<span class="sp warn">Off<\/span><\/td>\s*<td class="c-who"><p class="who">Switched off by the operator\.<\/p>/);
        assert.doesNotMatch(fast, /\d early-access account/);
        const sensors = row(page.text, 'google-sensors');
        assert.match(sensors, /<span class="sp warn">Off<\/span><\/td>\s*<td class="c-who"><p class="who">Not readable or not accepted: off is used\.<\/p>/);
        assert.doesNotMatch(sensors, /\d early-access account/);
      } finally {
        testFlags.reset();
        Object.assign(defs.flags, JSON.parse(saved));
      }
    });
  });

  await t.test('recording before the notice date: add-in versions, bridges, account history and last commands of early-access accounts only', async () => {
    const tester = await fixtures.createUser({ username: 'Mixed' + Date.now().toString(36).slice(-6) });
    const other = await fixtures.createUser();
    const { createAddInVersions } = require(path.join(SRC, 'services', 'add-in-versions'));
    const { createBridges } = require(path.join(SRC, 'services', 'bridges'));
    const { createActivity } = require(path.join(SRC, 'services', 'activity'));
    const { createRecentCommands } = require(path.join(SRC, 'services', 'recent-commands'));
    const bridges = () => db.collection('bridges');
    const days = db.collection('accountdays_earlyaccess');
    await withEarly(tester.username.toLowerCase(), async () => {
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
      assert.equal(await bridges().findOne({ username: other.username }), null);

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

      // Switched off: nothing more for the early-access account either
      await onVariant('notice-recording', 'off', async () => {
        const b2 = createBridges({ windowMs: 0, perSecond: 1000, incident: () => false });
        b2.handle('availability/' + tester.username + '/' + INSTALL, availability({ version: '0.5.4' }), {});
        await b2.settledAsync();
        assert.equal((await bridges().findOne({ username: tester.username, bridgeId: INSTALL })).version, '0.5.3');
        assert.equal(r.add({ id: String(tester._id), username: tester.username }, cmd), null);
      });
      // Counted, then removed from early access before the write: not written
      await days.deleteMany({});
      a.command({ id: String(tester._id), username: tester.username }, 'alexa', 'success');
      await early();
      await a.flushAsync();
      assert.equal(await days.countDocuments({}), 0, 'checked again before the write');
    });
  });

  await t.test('timers start whatever the flag says; the notice date and a switch-off take effect with no restart', async () => {
    const other = await fixtures.createUser();
    const { createActivity } = require(path.join(SRC, 'services', 'activity'));
    const days = db.collection('accountdays_rollover');
    const a = createActivity({ collection: () => days, now: () => new Date() });
    await a.startAsync();
    try {
      assert.ok(a.nextFlushAt(), 'the hourly write is scheduled while recording is off');
      const who = { id: String(other._id), username: other.username };
      a.command(who, 'alexa', 'success');
      assert.equal(a.size(), 0, 'off before the date');
      testFlags.setClock(after);
      a.command(who, 'alexa', 'success');
      await a.flushAsync();
      assert.equal(await days.countDocuments({ a: other._id }), 1, 'on from the date, same process');
      testFlags.set('notice-recording', 'off');
      a.command(who, 'alexa', 'success');
      assert.equal(a.size(), 0, 'switched off at once');
    } finally {
      testFlags.reset();
      await a.stopAsync();
    }
  });

  await t.test('My Account and My Devices read per account', async () => {
    const tester = await fixtures.createUser();
    const other = await fixtures.createUser();
    const { createBridges } = require(path.join(SRC, 'services', 'bridges'));
    // Both have a bridge record, written after the notice date (the
    // other's from a time the flag was on for everyone)
    testFlags.setClock(after);
    try {
      assert.equal(features.recording.gate(other), true, 'on for everyone after the date');
      const b = createBridges({ windowMs: 0, perSecond: 1000, incident: () => false });
      for (const u of [tester, other]) b.handle('availability/' + u.username + '/' + INSTALL, availability(), {});
      await b.settledAsync();
    } finally {
      testFlags.reset();
    }
    for (const u of [tester, other]) assert.ok(await db.collection('bridges').findOne({ username: u.username, bridgeId: INSTALL }), 'seeded');
    // Back before the date: recording is on for early access only
    assert.equal(features.recording.gate(other), false);
    await withEarly(tester.username, async () => {
      const asTester = await fixtures.login(app, tester);
      const asOther = await fixtures.login(app, other);
      assert.match((await asTester.get('/my-account')).text, /class="account-card account-activity"/);
      assert.doesNotMatch((await asOther.get('/my-account')).text, /class="account-card account-activity"/, 'no history box for others');
      assert.match((await asTester.get('/devices')).text, /data-bridge-history/);
      assert.doesNotMatch((await asOther.get('/devices')).text, /data-bridge-history/, 'no bridge records for others');
    });
  });

  await t.test('before the notice date, matched early-access accounts due a warning or a deletion get no email and no new deletion', async () => {
    const job = require(path.join(SRC, 'services', 'inactive-accounts'));
    const at = (s) => new Date(s);
    const make = async (extra) => {
      const u = await fixtures.createUser({ username: 'Due' + Math.random().toString(36).slice(2, 8) });
      await Account.collection.updateOne({ _id: u._id }, { $set: Object.assign({ created: at('2026-01-01'), lastSeen: { portal: at('2027-01-01') } }, extra) });
      return u;
    };
    const warnDue = await make({});
    const deleteDue = await make({ inactivity: { warnedAt: at('2028-04-01T03:00:00Z'), remindedAt: at('2028-04-25T03:00:00Z'), deleteOn: at('2028-05-01T03:00:00Z') } });
    const ids = [warnDue._id, deleteDue._id];
    const sent = [];
    const mailer = { send: (to, from, subject, text, html, callback) => (sent.push(to), callback(true)) };
    await withEarly(warnDue.username + ',' + deleteDue.username, async () => {
      assert.equal(job.NOTICE_LIVE, false);
      const c = await job.runAsync({ scope: { _id: { $in: ids } }, apply: true, now: at('2028-06-01T03:00:00Z'), mailer });
      assert.deepEqual([c.warnings, c.reminders, c.deletions], [0, 0, 0]);
      assert.deepEqual(sent, [], 'no email');
      assert.equal((await Account.findById(warnDue._id).lean()).inactivity, undefined, 'no warning recorded');
      assert.ok(await Account.findById(deleteDue._id), 'not deleted');
    });
    await Account.deleteMany({ _id: { $in: ids } });
  });

  await t.test('the unused-account job, as the task runs it: early-access accounts only counted in the log; warned in full after the date, as everyone', async () => {
    const job = require(path.join(SRC, 'services', 'inactive-accounts'));
    const logger = require(path.join(SRC, 'loaders', 'logger'));
    const at = (s) => new Date(s);
    const unused = async () => {
      const account = await fixtures.createUser({ username: 'Old' + Math.random().toString(36).slice(2, 8) });
      await Account.collection.updateOne({ _id: account._id }, { $set: { lastSeen: { portal: at('2028-01-01') } } });
      return account;
    };
    const tester = await unused();
    const other = await unused();
    const scope = { _id: { $in: [tester._id, other._id] } };
    const sent = [];
    const mailer = { send: (to, from, subject, text, html, callback) => (sent.push(to), callback(true)) };
    // As the task: the new work read once, then a real run (run hour 03:00 UTC)
    const settings = Object.assign({}, job.SETTINGS, { runHourUtc: 3 });
    const real = async (now) => job.runAsync({ scope, apply: true, now: at(now), mailer, settings });
    const lines = [];
    const log = logger.log;
    logger.log = function (level, message, meta) {
      if (/Early access/.test(String(message))) lines.push(meta);
      return log.apply(this, arguments);
    };
    const tasks = require(path.join(SRC, 'services', 'tasks', 'inactive-accounts'));
    try {
      await withEarly(tester.username, async () => {
        assert.equal(job.NOTICE_LIVE, false);
        assert.ok(tasks.facts({}).includes(tasks.EARLY_ONLY), 'the task page says so');
        for (const now of ['2028-12-10T03:00Z', '2029-01-05T03:00Z', '2029-03-01T03:00Z']) {
          const c = await real(now);
          assert.deepEqual([c.warnings, c.reminders, c.deletions], [0, 0, 0], now);
        }
        assert.deepEqual(lines[0], { warn: 1, remind: 0, delete: 0 }, 'the real run logs the count');
        assert.equal(lines.length, 3);
        assert.deepEqual(sent, [], 'no email');
        for (const u of [tester, other]) {
          const stored = await Account.findById(u._id).lean();
          assert.ok(stored, 'not deleted');
          assert.equal(stored.inactivity, undefined, 'no warning recorded');
        }
        // After the date: each due account gets its first warning with the
        // full notice, the early-access one as any other
        testFlags.setClock(after);
        try {
          assert.equal(job.NOTICE_LIVE, true);
          assert.equal((await real('2029-03-01T03:00Z')).warnings, 2);
          assert.deepEqual(sent.sort(), [tester.email, other.email].sort());
          assert.equal((await real('2029-03-02T03:00Z')).deletions, 0, 'not deleted: the notice runs from the warning');
          for (const u of [tester, other]) assert.ok(await Account.exists({ _id: u._id }));
        } finally {
          testFlags.reset();
        }
      });
    } finally {
      logger.log = log;
    }
  });

  await t.test('the duplicate-bridge email: early-access accounts only, before the date', async () => {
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
    await withEarly(tester.username.toUpperCase(), async () => {
      assert.equal(await turns(other), 'off');
      assert.equal(await turns(tester), 'sent');
    });
    assert.deepEqual(sent, [tester.email]);
  });

  await t.test('early answers: on for early-access accounts, the flag for the rest; bridge records asked per account', async () => {
    const tester = await fixtures.createUser();
    await withEarly(tester.username, async () => {
      assert.deepEqual(features.fastAnswersModes(tester.username), { offline: 'on', silent: 'on' });
      assert.deepEqual(features.fastAnswersModes('someone-else'), { offline: 'log', silent: 'log' });
      assert.deepEqual(features.fastAnswersModes(undefined), { offline: 'log', silent: 'log' });
      assert.deepEqual(features.fastAnswersModes(), { offline: 'on', silent: 'on' }, 'the widest, for shared work');
      const bridges = require(path.join(SRC, 'services', 'bridges'));
      const records = bridges.recordsForFastAnswers ? bridges.recordsForFastAnswers() : null;
      if (records) {
        assert.equal(records.enabled(tester.username), true);
        assert.equal(records.enabled('someone-else'), false, 'others: no records asked for');
      }
    });
  });

  await t.test('Google sensors with the flag off: in SYNC and QUERY for early-access accounts only', async () => {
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
    await withEarly(tester.u.username.toUpperCase(), async () => {
      assert.deepEqual(await sync(tester), [String(tester.device.endpointId)]);
      assert.deepEqual(await sync(other), []);
      // Switched off by an override: early access too
      await onVariant('google-sensors', 'off', async () => assert.deepEqual(await sync(tester), []));
    });
  });

  await t.test('one decision point: the registry matches the file, and flags are read in features.js only', () => {
    const defs = flagsModule.readDefinitions();
    assert.deepEqual(Object.keys(features.REGISTRY).sort(), Object.keys(defs.flags).sort());
    for (const [key, spec] of Object.entries(features.REGISTRY)) {
      const values = Object.values(defs.flags[key].variants);
      assert.deepEqual([...spec.values].sort(), [...values].sort(), key + ': every value accepted');
      assert.ok(values.includes(spec.off), key + ': an off value');
    }
    // Raw reads: only the decision module, the evaluator and the start-up check
    const allowed = new Set(['config/features.js', 'config/flags.js', 'config/startup.js']);
    const raw = /require\(['"][./]*(config\/)?flags['"]\)|get(Boolean|String)(Value|Details)\(|noticeEffectiveMs\(/;
    const offenders = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith('.js')) {
          const rel = path.relative(SRC, full).split(path.sep).join('/');
          if (!allowed.has(rel) && !rel.startsWith('interfaces/static/') && raw.test(fs.readFileSync(full, 'utf8'))) offenders.push(rel);
        }
      }
    };
    walk(SRC);
    assert.deepEqual(offenders, []);
    // Inside features.js the flags are read in decide() only
    const src = fs.readFileSync(path.join(SRC, 'config', 'features.js'), 'utf8');
    const body = src.slice(src.indexOf('function decide('), src.indexOf('/** The value of key for who'));
    const outside = src.replace(body, '');
    assert.doesNotMatch(outside, /get(Boolean|String)(Value|Details)\(/);
  });
};
