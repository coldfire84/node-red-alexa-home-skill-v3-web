'use strict';
// Two copies of one Node-RED install replacing each other
// (services/duplicate-installs.js): two runIds taking turns on one install
// open an incident, kept in memory; one email per incident to the account
// owner when EMAIL_DUPLICATE_INSTALLS=1, claimed on the account so a
// restart or a second process never sends it again; counts only in Admin.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { app, broker, fixtures, SRC }) => {
  const dup = require(path.join(SRC, 'services', 'duplicate-installs'));
  const { createDuplicateInstalls, alternating, WINDOW_MS, QUIET_MS, RETRY_MS, REPEAT_MS, DAILY_MAX } = dup;
  const { Account } = fixtures;
  const INSTALL = '3c1d2e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f';
  const OTHER = '9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a';
  const MINUTE = 60 * 1000;
  const availability = (runId, extra) =>
    Buffer.from(JSON.stringify(Object.assign({ status: 'online', schema: 1, version: '0.5.0', runId }, extra)));
  const RUN_A = 'aaaaaaaa-1111-4111-8111-111111111111';
  const RUN_B = 'bbbbbbbb-2222-4222-8222-222222222222';
  const RUN_C = 'cccccccc-3333-4333-8333-333333333333';

  /** A detector with a clock the test moves, and a mailer that records. */
  function setup({ email = false, outcome = () => true, dailyMax } = {}) {
    const state = { time: new Date('2027-03-01T10:00:00Z').getTime(), sent: [] };
    class Mailer {
      send(to, from, subject, text, html, callback) {
        state.sent.push({ to, subject, text, html });
        const ok = outcome();
        setImmediate(() => (ok === true ? callback(true) : callback(false, { outcome: ok })));
      }
    }
    const detector = createDuplicateInstalls({
      Mailer: () => Mailer,
      emailEnabled: () => email,
      now: () => new Date(state.time),
      dailyMax,
    });
    const at = (user, install = INSTALL) => (run, { minutes = 1, retain = false } = {}) => {
      state.time += minutes * MINUTE;
      return detector.handle('availability/' + user.username + '/nrash-' + install, availability(run), { retain });
    };
    return { state, detector, at };
  }

  await t.test('two runIds taking turns open an incident; restarts and replays do not', async () => {
    const user = await fixtures.createUser();
    const { detector, at, state } = setup();
    const send = at(user);
    send(RUN_A);
    send(RUN_B); // a restart: one replaced the other
    send(RUN_C); // and another
    assert.equal(detector.summary().incidents, 0);
    // A retained replay of an older message is not a report
    send(RUN_B, { retain: true });
    assert.equal(detector.summary().incidents, 0);
    // Another client ID form, or no runId: not counted
    detector.handle('availability/' + user.username + '/nrash-0.5.0-1f2e', availability(RUN_A), {});
    detector.handle('availability/' + user.username + '/' + INSTALL, availability(undefined), {});
    assert.equal(detector.summary().incidents, 0);
    // B, C, B: taking turns
    const result = await send(RUN_B);
    assert.equal(result, 'off', 'the email is off by default');
    let s = detector.summary();
    assert.equal(s.incidents, 1);
    assert.equal(s.open, 1);
    assert.equal(s.emailEnabled, false);
    assert.equal(state.sent.length, 0);
    // More turns: the same incident
    send(RUN_B);
    send(RUN_C);
    assert.equal(detector.summary().incidents, 1);
    // Quiet for 15 minutes: closed
    send(RUN_C, { minutes: QUIET_MS / MINUTE });
    s = detector.summary();
    assert.equal(s.open, 0);
    assert.equal(s.closed, 1);
    // A, B, C, A is not two copies taking turns
    assert.equal(alternating([RUN_A, RUN_B, RUN_C, RUN_A]), false);
    assert.equal(alternating([RUN_A, RUN_B, RUN_A]), true);
    const four = at(user, '7e6d5c4b-3a29-4180-9f7e-6d5c4b3a2918');
    four(RUN_A);
    four(RUN_B);
    four(RUN_C);
    four(RUN_A);
    assert.equal(detector.summary().incidents, 1);
    // Turns spread over more than 30 minutes are not an incident
    const slow = at(user, OTHER);
    slow(RUN_A);
    slow(RUN_B, { minutes: 20 });
    slow(RUN_A, { minutes: 20 });
    assert.equal(detector.summary().incidents, 1);
    // Entries not seen for 30 minutes are dropped
    state.time += WINDOW_MS;
    detector.sweep(state.time);
    assert.equal(detector.summary().tracked, 0);
    // Nothing about the runIds or the user in the counts
    const text = JSON.stringify(detector.summary());
    assert.ok(![RUN_A, RUN_B, RUN_C, INSTALL].some((v) => text.includes(v)));
    assert.ok(!text.includes(user.username));
  });

  await t.test('both client ID forms are one install; another account\'s is ignored', async () => {
    const user = await fixtures.createUser();
    const detector = createDuplicateInstalls({ emailEnabled: () => false });
    const plain = 'availability/' + user.username + '/nrash-' + INSTALL;
    const named = 'availability/' + user.username + '/' + user.username + '-nrash-' + INSTALL;
    const other = 'availability/' + user.username + '/someone-else-nrash-' + INSTALL;
    detector.handle(plain, availability(RUN_A), {});
    detector.handle(other, availability(RUN_B), {});
    detector.handle(named, availability(RUN_A), {});
    assert.equal(detector.summary().incidents, 0, 'the other account did not take a turn');
    detector.handle(named, availability(RUN_B), {});
    await detector.handle(plain, availability(RUN_A), {});
    assert.equal(detector.summary().incidents, 1);
    assert.equal(detector.summary().tracked, 1);
  });

  await t.test('the map is capped', async () => {
    const user = await fixtures.createUser();
    const detector = createDuplicateInstalls({ maxEntries: 1, emailEnabled: () => false });
    detector.handle('availability/' + user.username + '/' + INSTALL, availability(RUN_A), {});
    detector.handle('availability/' + user.username + '/' + OTHER, availability(RUN_A), {});
    assert.equal(detector.summary().tracked, 1);
    assert.equal(detector.summary().full, 1);
  });

  await t.test('one email per account every 7 days, in the account language', async () => {
    const user = await fixtures.createUser({ language: 'de' });
    const { detector, at, state } = setup({ email: true });
    const send = at(user);
    send(RUN_A);
    send(RUN_B);
    assert.equal(await send(RUN_A), 'sent');
    assert.equal(state.sent.length, 1);
    assert.equal(state.sent[0].to, user.email);
    assert.match(state.sent[0].subject, /Zwei Kopien Ihres Node-RED/);
    assert.match(state.sent[0].text, /Zwei Kopien Ihres Node-RED nutzen dieselbe Verbindung/);
    assert.match(state.sent[0].text, /Beenden oder deaktivieren Sie die Kopie/);
    assert.match(state.sent[0].html, /Beenden oder deaktivieren Sie die Kopie/);
    assert.ok(!state.sent[0].text.includes(RUN_A) && !state.sent[0].html.includes(INSTALL));
    const doc = await Account.findById(user._id).lean();
    assert.deepEqual(doc.duplicateInstallNotice, { sentAt: new Date(state.time) });
    // More turns: no more email
    send(RUN_B, { minutes: RETRY_MS / MINUTE });
    send(RUN_A);
    assert.equal(detector.summary().emailsSent, 1);
    // Another install, another process, six days later: not sent
    const other = setup({ email: true });
    other.state.time = state.time + 6 * 24 * 60 * MINUTE;
    const send2 = other.at(user, OTHER);
    send2(RUN_C);
    send2(RUN_A);
    assert.equal(await send2(RUN_C), 'not claimed');
    assert.equal(other.state.sent.length, 0);
    // After 7 days: sent
    other.state.time = state.time + REPEAT_MS;
    const send3 = other.at(user, INSTALL);
    send3(RUN_B);
    send3(RUN_C);
    assert.equal(await send3(RUN_B), 'sent');
  });

  await t.test('only to an active account with a verified address', async () => {
    for (const fields of [{ $set: { isVerified: false } }, { $set: { active: false } }, { $unset: { email: 1 } }]) {
      const user = await fixtures.createUser();
      await Account.updateOne({ _id: user._id }, fields);
      const { at, state } = setup({ email: true });
      const send = at(user);
      send(RUN_A);
      send(RUN_B);
      assert.equal(await send(RUN_A), 'not claimed', JSON.stringify(fields));
      assert.equal(state.sent.length, 0);
    }
  });

  await t.test('refused: released and tried again later; unclear: counted as sent', async () => {
    const user = await fixtures.createUser();
    let outcome = 'refused';
    const { detector, at, state } = setup({ email: true, outcome: () => outcome });
    const send = at(user);
    send(RUN_A);
    send(RUN_B);
    assert.equal(await send(RUN_A), 'refused');
    assert.equal((await Account.findById(user._id).lean()).duplicateInstallNotice.reservedAt, undefined);
    assert.equal(detector.summary().emailsFailed, 1);
    // Within the retry gap: not tried
    assert.equal(send(RUN_B), null);
    // A dropped connection: it may have been sent, so never again
    outcome = 'unavailable';
    assert.equal(await send(RUN_A, { minutes: RETRY_MS / MINUTE }), 'uncertain');
    const notice = (await Account.findById(user._id).lean()).duplicateInstallNotice;
    assert.equal(notice.sentAt.getTime(), state.time);
    assert.equal(notice.reservedAt, undefined);
    assert.equal(detector.summary().emailsUncertain, 1);
    assert.equal(state.sent.length, 2);
  });

  await t.test('a failure before the mailer releases the reservation; the English text', async () => {
    const user = await fixtures.createUser();
    let broken = true;
    const detector = createDuplicateInstalls({
      emailEnabled: () => true,
      now: () => new Date('2027-03-02T10:00:00Z'),
      templates: () => (broken ? { render: () => { throw new Error('render'); } } : require(path.join(SRC, 'services', 'email-templates'))),
      Mailer: () => class { send(to, from, subject, text, html, cb) { sent.push(text); setImmediate(() => cb(true)); } },
    });
    const sent = [];
    const topic = 'availability/' + user.username + '/nrash-' + INSTALL;
    detector.handle(topic, availability(RUN_A), {});
    detector.handle(topic, availability(RUN_B), {});
    assert.equal(await detector.handle(topic, availability(RUN_A), {}), 'error');
    assert.equal((await Account.findById(user._id).lean()).duplicateInstallNotice.reservedAt, undefined);
    broken = false;
    const again = createDuplicateInstalls({
      emailEnabled: () => true,
      now: () => new Date('2027-03-02T10:00:00Z'),
      Mailer: () => class { send(to, from, subject, text, html, cb) { sent.push(text); setImmediate(() => cb(true)); } },
    });
    again.handle(topic, availability(RUN_A), {});
    again.handle(topic, availability(RUN_B), {});
    assert.equal(await again.handle(topic, availability(RUN_A), {}), 'sent');
    // The English email, as written
    assert.match(sent[0], /Two copies of your Node-RED are using the same connection to Test Brand and keep replacing each other\./);
    assert.match(sent[0], /Stop or disable the copy you no longer use\./);
  });

  await t.test('the site-wide daily limit: one slot left, many asking at once', async () => {
    const DailyCount = require(path.join(SRC, 'models', 'daily-count'));
    const day = new Date('2027-04-01T00:00:00Z');
    await DailyCount.create({ _id: 'duplicate-install-email:2027-04-01', count: DAILY_MAX - 1, day });
    const detector = createDuplicateInstalls({ now: () => new Date('2027-04-01T09:00:00Z') });
    const got = await Promise.all(Array.from({ length: 6 }, () => detector.reserveSlotAsync(new Date('2027-04-01T09:00:00Z'))));
    assert.equal(got.filter(Boolean).length, 1);
    assert.equal((await DailyCount.findById('duplicate-install-email:2027-04-01').lean()).count, DAILY_MAX);
    // A new day starts at zero, also when many ask for the first slot
    const first = await Promise.all(Array.from({ length: 4 }, () => detector.reserveSlotAsync(new Date('2027-04-02T09:00:00Z'))));
    assert.equal(first.filter(Boolean).length, 4);
    // With the limit reached, the email is not sent and the account is released
    const user = await fixtures.createUser();
    const { at, state } = setup({ email: true, dailyMax: 0 });
    const send = at(user);
    send(RUN_A);
    send(RUN_B);
    assert.equal(await send(RUN_A), 'daily limit');
    assert.equal(state.sent.length, 0);
    assert.equal((await Account.findById(user._id).lean()).duplicateInstallNotice.reservedAt, undefined);
  });

  await t.test('wired to the broker, and counted on the statistics page', async () => {
    const user = await fixtures.createUser();
    const before = process.env.EMAIL_DUPLICATE_INSTALLS;
    delete process.env.EMAIL_DUPLICATE_INSTALLS;
    const start = dup.summary().incidents;
    try {
      for (const run of [RUN_A, RUN_B, RUN_A]) {
        broker.emit('message', 'availability/' + user.username + '/nrash-' + OTHER, availability(run), { retain: false });
      }
      assert.equal(dup.summary().incidents, start + 1);
    } finally {
      if (before !== undefined) process.env.EMAIL_DUPLICATE_INSTALLS = before;
    }
    await Account.updateOne({ _id: user._id }, { $set: { duplicateInstallNotice: { sentAt: new Date() } } });
    const adminStats = require(path.join(SRC, 'services', 'admin-stats'));
    adminStats.clearCache();
    const stats = await adminStats.getAsync();
    assert.ok(stats.accounts.duplicateEmails >= 1);
    assert.equal(stats.duplicates.incidents, dup.summary().incidents);
    const service = await Account.findOne({ username: process.env.MQTT_USER });
    const admin = await fixtures.login(app, service, process.env.MQTT_PASSWORD);
    await adminStats.countAndSaveAsync();
    const res = await admin.get('/admin/analytics');
    assert.equal(res.status, 200);
    assert.match(res.text, /Two copies of one install, since the app started/);
    assert.match(res.text, /Accounts emailed about two copies, last 30 days/);
    assert.ok(!res.text.includes(RUN_A) && !res.text.includes(OTHER) && !res.text.includes(user.username));
  });
};
