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
  const { createDuplicateInstalls, WINDOW_MS, QUIET_MS, RETRY_MS, ACCOUNT_REPEAT_MS } = dup;
  const { Account } = fixtures;
  const INSTALL = '3c1d2e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f';
  const OTHER = '9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a';
  const MINUTE = 60 * 1000;
  const presence = (runId, extra) =>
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
      return detector.handle('presence/' + user.username + '/nrash-' + install, presence(run), { retain });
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
    detector.handle('presence/' + user.username + '/nrash-0.5.0-1f2e', presence(RUN_A), {});
    detector.handle('presence/' + user.username + '/' + INSTALL, presence(undefined), {});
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

  await t.test('the map is capped', async () => {
    const user = await fixtures.createUser();
    const detector = createDuplicateInstalls({ maxEntries: 1, emailEnabled: () => false });
    detector.handle('presence/' + user.username + '/' + INSTALL, presence(RUN_A), {});
    detector.handle('presence/' + user.username + '/' + OTHER, presence(RUN_A), {});
    assert.equal(detector.summary().tracked, 1);
    assert.equal(detector.summary().full, 1);
  });

  await t.test('one email per incident, in the account language, claimed on the account', async () => {
    const user = await fixtures.createUser({ language: 'de' });
    const { detector, at, state } = setup({ email: true });
    const send = at(user);
    send(RUN_A);
    send(RUN_B);
    assert.equal(await send(RUN_A), 'sent');
    assert.equal(state.sent.length, 1);
    assert.equal(state.sent[0].to, user.email);
    assert.match(state.sent[0].subject, /Zwei Kopien Ihres Node-RED/);
    assert.match(state.sent[0].text, /Beenden oder deaktivieren Sie die Kopie/);
    assert.ok(!state.sent[0].text.includes(RUN_A) && !state.sent[0].html.includes(INSTALL));
    const doc = await Account.findById(user._id).lean();
    assert.equal(doc.duplicateInstallNotice.at.getTime(), state.time);
    assert.match(doc.duplicateInstallNotice.key, /^[0-9a-f]{24}$/);
    // More turns in the same incident: no more email
    send(RUN_B, { minutes: RETRY_MS / MINUTE });
    send(RUN_A);
    assert.equal(detector.summary().emailsSent, 1);
    assert.equal(state.sent.length, 1);

    // After a restart (a new detector, or a second process): the same two
    // copies are the same incident, so the claim fails
    const again = setup({ email: true });
    again.state.time = state.time + 2 * ACCOUNT_REPEAT_MS;
    const send2 = again.at(user);
    send2(RUN_B);
    send2(RUN_A);
    assert.equal(await send2(RUN_B), 'not claimed');
    assert.equal(again.state.sent.length, 0);
    // A different pair within a day of the last email: not sent either
    const soon = setup({ email: true });
    soon.state.time = state.time + 60 * MINUTE;
    const send3 = soon.at(user);
    send3(RUN_A);
    send3(RUN_C);
    assert.equal(await send3(RUN_A), 'not claimed');
    // ... but after a day, a new incident gets its email
    soon.state.time = state.time + ACCOUNT_REPEAT_MS + MINUTE;
    const later = soon.at(user, OTHER);
    later(RUN_A);
    later(RUN_C);
    assert.equal(await later(RUN_A), 'sent');
  });

  await t.test('a failed send gives the claim back and is tried again later', async () => {
    const user = await fixtures.createUser();
    let fail = true;
    const { detector, at, state } = setup({ email: true, outcome: () => (fail ? 'unavailable' : true) });
    const send = at(user);
    send(RUN_A);
    send(RUN_B);
    assert.equal(await send(RUN_A), 'unavailable');
    assert.equal((await Account.findById(user._id).lean()).duplicateInstallNotice, undefined);
    assert.equal(detector.summary().emailsFailed, 1);
    fail = false;
    // Within the retry gap: not tried
    assert.equal(send(RUN_B), null);
    assert.equal(await send(RUN_A, { minutes: RETRY_MS / MINUTE }), 'sent');
    assert.equal(state.sent.length, 2);
    // The English text, as written
    assert.match(state.sent[1].text, /Two copies of your Node-RED are using the same connection and keep replacing each other\./);
    assert.match(state.sent[1].text, /Stop or disable the copy you no longer use\./);
  });

  await t.test('the daily limit across the site holds the email back', async () => {
    const user = await fixtures.createUser();
    const { at, state } = setup({ email: true, dailyMax: 0 });
    const send = at(user);
    send(RUN_A);
    send(RUN_B);
    assert.equal(await send(RUN_A), 'daily limit');
    assert.equal(state.sent.length, 0);
  });

  await t.test('wired to the broker, and counted on the statistics page', async () => {
    const user = await fixtures.createUser();
    const before = process.env.EMAIL_DUPLICATE_INSTALLS;
    delete process.env.EMAIL_DUPLICATE_INSTALLS;
    const start = dup.summary().incidents;
    try {
      for (const run of [RUN_A, RUN_B, RUN_A]) {
        broker.emit('message', 'presence/' + user.username + '/nrash-' + OTHER, presence(run), { retain: false });
      }
      assert.equal(dup.summary().incidents, start + 1);
    } finally {
      if (before !== undefined) process.env.EMAIL_DUPLICATE_INSTALLS = before;
    }
    await Account.updateOne({ _id: user._id }, { $set: { duplicateInstallNotice: { at: new Date(), key: 'k' } } });
    const adminStats = require(path.join(SRC, 'services', 'admin-stats'));
    adminStats.clearCache();
    const stats = await adminStats.getAsync();
    assert.ok(stats.accounts.duplicateEmails >= 1);
    assert.equal(stats.duplicates.incidents, dup.summary().incidents);
    const service = await Account.findOne({ username: process.env.MQTT_USER });
    const admin = await fixtures.login(app, service, process.env.MQTT_PASSWORD);
    const res = await admin.get('/admin/stats');
    assert.equal(res.status, 200);
    assert.match(res.text, /Two copies of one install replacing each other: incidents since start/);
    assert.match(res.text, /Accounts emailed about two copies, last 30 days/);
    assert.ok(!res.text.includes(RUN_A) && !res.text.includes(OTHER) && !res.text.includes(user.username));
  });
};
