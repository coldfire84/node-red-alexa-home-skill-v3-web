'use strict';
// The one-off resend of device lists: who counts as active, the dry run,
// throttling, resuming, and output without user names or tokens.
const assert = require('assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const platformFakes = require('../platform-fakes');

module.exports = async (t, { fixtures, SRC }) => {
  const fakes = platformFakes(SRC);
  const notify = require(path.join(SRC, 'services', 'notify'));
  const homegraph = require(path.join(SRC, 'services', 'homegraph'));
  const resend = require(path.join(SRC, 'services', 'resend-device-lists'));
  const AlexaAuth = fixtures.model('alexa-auth');
  const OAuth = fixtures.oauthModels;
  const { Account } = fixtures;
  const DAY = 24 * 60 * 60 * 1000;
  const GOOGLE_TOKEN = 'https://accounts.google.com/o/oauth2/token';
  const REQUEST_SYNC = 'https://homegraph.googleapis.com/v1/devices:requestSync';
  await notify.whenIdle();
  const { privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });

  async function account(services, { devices = 1, stateAgeDays, tokenAgeDays } = {}) {
    const user = await fixtures.createUser();
    await Account.updateOne({ _id: user._id }, { $set: { activeServices: services } });
    if (services.includes('Amazon')) {
      const grant = await AlexaAuth.AlexaAuthGrantCode.create({ user: user._id, code: 'g-' + user._id, region: 'EU' });
      await AlexaAuth.AlexaAuthRefreshToken.create({ user: user._id, token: 'Atzr|r-' + user._id });
      // Valid for sending, but issued long ago as far as activity goes
      await AlexaAuth.AlexaAuthAccessToken.create({ user: user._id, grant: grant._id, token: 'Atza|a-' + user._id, expires: new Date(Date.now() + 3600000) });
    }
    const time = new Date(Date.now() - (stateAgeDays === undefined ? 30 : stateAgeDays) * DAY).toISOString();
    for (let i = 0; i < devices; i++) await fixtures.createDevice(user, { state: { power: 'ON', time } });
    if (tokenAgeDays !== undefined) {
      const application = await fixtures.createApplication();
      await OAuth.AccessToken.create({ user: user._id, application: application._id, expires: new Date(Date.now() - tokenAgeDays * DAY + 30 * 60000) });
    }
    return Account.findById(user._id);
  }

  // The Alexa access tokens above are fresh, which would count as activity;
  // the activity tests look at the other two signals with them backdated
  const backdateAlexaTokens = (ids) =>
    AlexaAuth.AlexaAuthAccessToken.updateMany({ user: { $in: ids } }, { $set: { expires: new Date(Date.now() - 20 * DAY) } });

  await t.test('active means an assistant token or a device state update within the window', async () => {
    const byToken = await account(['Google'], { tokenAgeDays: 2 });
    const byState = await account(['Amazon'], { stateAgeDays: 1 });
    const oldToken = await account(['Google'], { tokenAgeDays: 9 });
    const quiet = await account(['Amazon', 'Google'], { stateAgeDays: 20 });
    await backdateAlexaTokens([byState._id, quiet._id]);
    const ids = await resend.activeAccountIdsAsync(new Date(Date.now() - 7 * DAY));
    assert.ok(ids.has(String(byToken._id)));
    assert.ok(ids.has(String(byState._id)));
    assert.ok(!ids.has(String(oldToken._id)));
    assert.ok(!ids.has(String(quiet._id)));
    // A Login with Amazon token refreshed in the window counts too
    await AlexaAuth.AlexaAuthAccessToken.updateMany({ user: quiet._id }, { $set: { expires: new Date(Date.now() + 3600000) } });
    assert.ok((await resend.activeAccountIdsAsync(new Date(Date.now() - 7 * DAY))).has(String(quiet._id)));
  });

  await t.test('activity counts tokens issued in the window, for 30-minute and one-hour tokens alike', async () => {
    const MIN = 60000;
    const since = new Date(Date.now() - 7 * DAY);
    // A token issued at a time, lasting 30 minutes (before 0.60) or an hour
    async function withToken(issuedAt, minutes) {
      const user = await fixtures.createUser();
      const application = await fixtures.createApplication();
      await OAuth.AccessToken.create({ user: user._id, application: application._id, expires: new Date(issuedAt + minutes * MIN) });
      return String(user._id);
    }
    const inside30 = await withToken(since.getTime() + 5 * MIN, 30);
    const inside60 = await withToken(since.getTime() + 5 * MIN, 60);
    const before30 = await withToken(since.getTime() - 5 * MIN, 30);
    const before60 = await withToken(since.getTime() - 45 * MIN, 60);
    const ids = await resend.activeAccountIdsAsync(since);
    assert.ok(ids.has(inside30), 'a 30-minute token issued in the window');
    assert.ok(ids.has(inside60), 'a one-hour token issued in the window');
    assert.ok(!ids.has(before30), 'a 30-minute token issued before the window');
    assert.ok(!ids.has(before60), 'a one-hour token issued well before the window');
  });

  await t.test('the dry run prints counts only and sends nothing', async () => {
    fakes.install();
    homegraph.setServiceAccount({ client_email: 'sa@test.iam.gserviceaccount.test', private_key: privateKey });
    try {
      const both = await account(['Amazon', 'Google'], { devices: 3, stateAgeDays: 1 });
      const lines = [];
      const result = await resend.resendDeviceListsAsync({ log: (l) => lines.push(l) });
      assert.equal(result.apply, false);
      assert.ok(result.toSend >= 1);
      assert.equal(fakes.calls.length, 0);
      assert.equal(lines.length, 1);
      assert.match(lines[0], /^Dry run: accounts active since .*: \d+ accounts, \d+ to send \(\d+ Alexa, \d+ Google\), \d+ Alexa endpoints of \d+ devices/);
      const text = lines.join('\n');
      assert.ok(!text.includes(both.username) && !text.includes(String(both._id)) && !text.includes('Atza|'));

      const one = await resend.resendDeviceListsAsync({ accounts: [both._id], log: () => {} });
      assert.equal(one.toSend, 1);
      assert.equal(one.devices, 3);
    } finally {
      fakes.restore();
      homegraph.setServiceAccount(null);
    }
  });

  await t.test('apply sends one AddOrUpdateReport with every device and one Request Sync, throttled, and removes its progress file', async () => {
    fakes.install();
    homegraph.setServiceAccount({ client_email: 'sa@test.iam.gserviceaccount.test', private_key: privateKey });
    fakes.on(GOOGLE_TOKEN, { status: 200, data: { access_token: 'ya29.fake', expires_in: 3600 } });
    fakes.on(REQUEST_SYNC, { status: 200, data: {} });
    fakes.on(fakes.GATEWAY.EU, { status: 202, data: '' });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'resend-test-'));
    const progressFile = path.join(dir, 'progress.json');
    try {
      const a = await account(['Amazon', 'Google'], { devices: 4 });
      const b = await account(['Amazon'], { devices: 2 });
      const c = await account(['Google'], { devices: 1 });
      const none = await account([], { devices: 1 });
      const empty = await account(['Amazon', 'Google'], { devices: 0 });
      const ids = [a, b, c, none, empty].map((x) => x._id);
      const lines = [];
      const result = await resend.resendDeviceListsAsync({ apply: true, accounts: ids, rate: 2, progressFile, log: (l) => lines.push(l) });
      assert.equal(result.toSend, 3);
      assert.equal(result.complete, true);
      const reports = fakes.calls.filter((x) => x.url === fakes.GATEWAY.EU);
      assert.equal(reports.length, 2);
      assert.deepEqual(reports.map((r) => r.data.event.header.name), ['AddOrUpdateReport', 'AddOrUpdateReport']);
      assert.deepEqual(reports.map((r) => r.data.event.payload.endpoints.length).sort(), [2, 4]);
      const syncs = fakes.calls.filter((x) => x.url === REQUEST_SYNC);
      assert.deepEqual(syncs.map((s) => s.data.agentUserId).sort(), [String(a._id), String(c._id)].sort());
      assert.ok(fakes.sleeps.length >= 2 && fakes.sleeps.every((ms) => ms > 0 && ms <= 500), 'about 2 accounts a second');
      assert.equal(result.state.alexa.accepted, 2);
      assert.equal(result.state.google.accepted, 2);
      const text = lines.join('\n');
      for (const x of [a, b, c]) assert.ok(!text.includes(x.username) && !text.includes(String(x._id)));

      assert.equal(fs.existsSync(progressFile), false, 'a finished run removes its progress file');

      // A later run starts over: no earlier run makes it skip accounts
      fakes.calls.length = 0;
      const again = await resend.resendDeviceListsAsync({ apply: true, accounts: ids, progressFile, log: () => {} });
      assert.equal(again.toSend, 3);
      assert.equal(fs.existsSync(progressFile), false);

      // Interrupted while sending the third account (Google fails hard)
      fakes.calls.length = 0;
      const real = homegraph.requestSyncAsync;
      let syncCalls = 0;
      homegraph.requestSyncAsync = async (...args) => {
        syncCalls += 1;
        if (syncCalls === 2) throw new Error('interrupted');
        return real.apply(homegraph, args);
      };
      try {
        await assert.rejects(resend.resendDeviceListsAsync({ apply: true, accounts: ids, progressFile, log: () => {} }), /interrupted/);
      } finally {
        homegraph.requestSyncAsync = real;
      }
      assert.ok(fs.existsSync(progressFile), 'the progress file stays for --resume');
      const saved = fs.readFileSync(progressFile, 'utf8');
      // A new run refuses to reuse it, and leaves it as it is
      await assert.rejects(resend.resendDeviceListsAsync({ apply: true, accounts: ids, progressFile, log: () => {} }), /already exists/);
      assert.equal(fs.readFileSync(progressFile, 'utf8'), saved);
      // Resuming with other options is refused
      await assert.rejects(resend.resendDeviceListsAsync({ apply: true, resume: progressFile, accounts: [a._id], log: () => {} }), /--account differs/);
      await assert.rejects(resend.resendDeviceListsAsync({ apply: true, resume: progressFile, days: 30, log: () => {} }), /--days differs/);
      await assert.rejects(resend.resendDeviceListsAsync({ apply: true, resume: progressFile, all: true, log: () => {} }), /--all differs/);
      assert.equal(fs.readFileSync(progressFile, 'utf8'), saved);
      // --resume continues with the account being sent, with the run's accounts
      fakes.calls.length = 0;
      const resumed = await resend.resendDeviceListsAsync({ apply: true, resume: progressFile, log: () => {} });
      assert.equal(resumed.toSend, 1, 'only the account not finished');
      assert.equal(resumed.state.done, 5);
      assert.equal(resumed.complete, true);
      assert.equal(fs.existsSync(progressFile), false);
      // Nothing to resume once finished
      await assert.rejects(resend.resendDeviceListsAsync({ apply: true, resume: progressFile, log: () => {} }), /cannot read the progress file/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
      fakes.restore();
      homegraph.setServiceAccount(null);
    }
  });

  await t.test('the resend only reads Alexa tokens: an account whose token needs refreshing, or whose event is refused, is outstanding: kept, counted and sent on resume', async () => {
    fakes.install();
    fakes.on(fakes.LWA, fakes.lwaTokens());
    try {
      const ok = await account(['Amazon'], { devices: 1 });
      const expired = await account(['Amazon'], { devices: 1 });
      const refused = await account(['Amazon'], { devices: 1 });
      await AlexaAuth.AlexaAuthAccessToken.updateOne({ user: expired._id }, { $set: { expires: new Date(Date.now() - 1000) } });
      fakes.on(fakes.GATEWAY.EU, (call) =>
        call.options.headers.Authorization === 'Bearer Atza|a-' + refused._id ? fakes.gatewayError(403, 'SKILL_DISABLED_EXCEPTION') : { status: 202, data: '' }
      );
      const ids = [ok, expired, refused].map((x) => x._id);
      const snapshot = () =>
        Promise.all([AlexaAuth.AlexaAuthGrantCode, AlexaAuth.AlexaAuthRefreshToken, AlexaAuth.AlexaAuthAccessToken].map((M) => M.find({ user: { $in: ids } }).sort({ _id: 1 }).lean()));
      const before = JSON.stringify(await snapshot());
      const lines = [];
      const result = await resend.resendDeviceListsAsync({ apply: true, accounts: ids, log: (l) => lines.push(l) });
      assert.equal(JSON.stringify(await snapshot()), before, 'no token refreshed, written or deleted');
      assert.equal(fakes.calls.filter((c) => c.url === fakes.LWA).length, 0, 'nothing refreshed');
      assert.equal(result.state.alexa.accepted, 1);
      assert.equal(result.state.alexa.failed, 0);
      assert.equal(result.state.needsWebApp, 2);
      assert.equal(result.complete, false, 'outstanding accounts leave the run incomplete');
      assert.deepEqual(result.state.outstanding.sort(), [expired, refused].map((x) => String(x._id)).sort());
      assert.deepEqual(result.state.failed, [], 'and are not failures');
      assert.match(lines.join('\n'), /2 Alexa accounts outstanding: their token needs the web app to refresh it/);
      assert.ok((await Account.findById(refused._id)).activeServices.includes('Amazon'), 'not unlinked by the script');

      // With a progress file they are kept, and sent (Alexa only) on resume
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'resend-outstanding-'));
      const progressFile = path.join(dir, 'progress.json');
      try {
        const kept = await resend.resendDeviceListsAsync({ apply: true, accounts: ids, progressFile, log: () => {} });
        assert.equal(kept.complete, false);
        assert.equal(JSON.parse(fs.readFileSync(progressFile, 'utf8')).outstanding.length, 2);
        // The web app has refreshed the token, and Alexa accepts again
        await AlexaAuth.AlexaAuthAccessToken.updateOne({ user: expired._id }, { $set: { expires: new Date(Date.now() + 3600000) } });
        fakes.on(fakes.GATEWAY.EU, { status: 202, data: '' });
        fakes.calls.length = 0;
        const resumed = await resend.resendDeviceListsAsync({ apply: true, resume: progressFile, log: () => {} });
        assert.equal(resumed.complete, true);
        assert.deepEqual(resumed.state.outstanding, []);
        assert.equal(fakes.calls.filter((c) => c.url === fakes.GATEWAY.EU).length, 2, 'the two outstanding accounts only');
        assert.equal(fs.existsSync(progressFile), false);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    } finally {
      fakes.restore();
    }
  });

  await t.test('resumed with failures at the limit and an outstanding account that now fails: the progress file can still be resumed', async () => {
    fakes.install();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'resend-budget-'));
    const progressFile = path.join(dir, 'progress.json');
    try {
      const user = await account(['Amazon'], { devices: 1 });
      await AlexaAuth.AlexaAuthAccessToken.updateOne({ user: user._id }, { $set: { expires: new Date(Date.now() - 1000) } });
      fakes.on(fakes.GATEWAY.EU, { status: 202, data: '' });
      await resend.resendDeviceListsAsync({ apply: true, accounts: [user._id], progressFile, log: () => {} });
      const kept = JSON.parse(fs.readFileSync(progressFile, 'utf8'));
      assert.deepEqual(kept.outstanding, [String(user._id)]);
      // The limit of failures still to send again (accounts gone since)
      kept.failed = Array.from({ length: 500 }, () => ({ id: crypto.randomBytes(12).toString('hex'), alexa: true, google: false }));
      fs.writeFileSync(progressFile, JSON.stringify(kept));
      const gone = new Set(kept.failed.map((f) => f.id));
      // The token is usable again, but Alexa now refuses the event outright
      await AlexaAuth.AlexaAuthAccessToken.updateOne({ user: user._id }, { $set: { expires: new Date(Date.now() + 3600000) } });
      fakes.on(fakes.GATEWAY.EU, fakes.gatewayError(400, 'INVALID_REQUEST_EXCEPTION'));
      // Interrupted at the first failure it sends again (after the
      // summary, which looks at every account first)
      const findById = Account.findById;
      let summarised = false;
      Account.findById = function (id) {
        if (String(id) === String(user._id)) summarised = true;
        else if (summarised && gone.has(String(id))) throw new Error('interrupted');
        return findById.apply(this, arguments);
      };
      try {
        await assert.rejects(resend.resendDeviceListsAsync({ apply: true, resume: progressFile, log: () => {} }), /interrupted|failed; stopped/);
      } finally {
        Account.findById = findById;
      }
      const saved = JSON.parse(fs.readFileSync(progressFile, 'utf8'));
      assert.ok(saved.failed.length <= 500, 'at most the limit: ' + saved.failed.length);
      const resumed = await resend.resendDeviceListsAsync({ apply: true, resume: progressFile, log: () => {} });
      assert.equal(resumed.complete, false, 'the account that failed is left');
      assert.deepEqual(resumed.state.failed.map((f) => f.id), [String(user._id)]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
      fakes.restore();
    }
  });

  await t.test('an applying run needs an explicit scope', async () => {
    await assert.rejects(resend.resendDeviceListsAsync({ apply: true, log: () => {} }), /needs --account or --all/);
    await assert.rejects(resend.resendDeviceListsAsync({ accounts: ['nope'], log: () => {} }), /not valid/);
  });

  await t.test('failed sends are kept, reported, and sent again first on resume', async () => {
    fakes.install();
    homegraph.setServiceAccount({ client_email: 'sa@test.iam.gserviceaccount.test', private_key: privateKey });
    fakes.on(GOOGLE_TOKEN, { status: 200, data: { access_token: 'ya29.fake', expires_in: 3600 } });
    fakes.on(fakes.GATEWAY.EU, { status: 202, data: '' });
    // Google is down: every Request Sync fails
    fakes.on(REQUEST_SYNC, { status: 500, data: {} });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'resend-test-'));
    const progressFile = path.join(dir, 'progress.json');
    try {
      const both = await account(['Amazon', 'Google'], { devices: 2 });
      const alexaOnly = await account(['Amazon'], { devices: 1 });
      const ids = [both._id, alexaOnly._id];
      const lines = [];
      const first = await resend.resendDeviceListsAsync({ apply: true, accounts: ids, progressFile, log: (l) => lines.push(l) });
      assert.equal(first.complete, false, 'a failed send is reported');
      assert.equal(first.state.alexa.accepted, 2);
      assert.equal(first.state.google.failed, 1);
      assert.deepEqual(first.state.failed, [{ id: String(both._id), alexa: false, google: true }]);
      assert.match(lines.join('\n'), /1 accounts had a send fail; the progress file is kept/);
      assert.ok(fs.existsSync(progressFile), 'kept while a failure is left');
      const kept = JSON.parse(fs.readFileSync(progressFile, 'utf8'));
      assert.equal(kept.next, 2);
      assert.equal(kept.failed.length, 1);

      // Still down: still kept, still not complete
      const second = await resend.resendDeviceListsAsync({ apply: true, resume: progressFile, log: () => {} });
      assert.equal(second.complete, false);
      assert.ok(fs.existsSync(progressFile));

      // Google is back: only the failed platform of the failed account is sent again
      fakes.on(REQUEST_SYNC, { status: 200, data: {} });
      fakes.calls.length = 0;
      const third = await resend.resendDeviceListsAsync({ apply: true, resume: progressFile, log: () => {} });
      assert.equal(third.complete, true);
      assert.deepEqual(third.state.failed, []);
      assert.equal(fakes.calls.filter((x) => x.url === fakes.GATEWAY.EU).length, 0, 'Alexa, which accepted, is not sent again');
      assert.deepEqual(fakes.calls.filter((x) => x.url === REQUEST_SYNC).map((x) => x.data.agentUserId), [String(both._id)]);
      assert.equal(fs.existsSync(progressFile), false, 'removed once nothing is left');

      // Without a progress file (one account), a failure still makes the run incomplete
      fakes.on(REQUEST_SYNC, { status: 500, data: {} });
      const one = await resend.resendDeviceListsAsync({ apply: true, accounts: [both._id], log: () => {} });
      assert.equal(one.complete, false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
      fakes.restore();
      homegraph.setServiceAccount(null);
    }
  });

  await t.test('progress files that are not this run\'s are refused and left as they are', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'resend-test-'));
    try {
      const cases = {
        unrelated: 'MONGO_PASSWORD=do-not-touch\n',
        truncated: '{"kind":"resend-device-lists","version":2,"runId":"0123456789abcdef","scope":{"all":tr',
        otherKind: JSON.stringify({ kind: 'repair-devices', version: 2, runId: '0123456789abcdef' }),
        oldVersion: JSON.stringify({ kind: 'resend-device-lists', options: { days: 7, accounts: null }, lastId: null }),
        badIds: JSON.stringify({ kind: 'resend-device-lists', version: 2, runId: '0123456789abcdef', scope: { all: true }, days: 7, since: new Date().toISOString(), ids: ['not-an-id'], next: 0, done: 0, alexa: { accepted: 0, failed: 0 }, google: { accepted: 0, failed: 0 }, failed: [] }),
      };
      for (const [name, text] of Object.entries(cases)) {
        const f = path.join(dir, name);
        fs.writeFileSync(f, text);
        await assert.rejects(resend.resendDeviceListsAsync({ apply: true, resume: f, log: () => {} }), (e) => e.operatorMessage === true, name);
        await assert.rejects(resend.resendDeviceListsAsync({ apply: true, accounts: [crypto.randomBytes(12).toString('hex')], progressFile: f, log: () => {} }), /already exists/, name);
        assert.equal(fs.readFileSync(f, 'utf8'), text, name + ' left as it is');
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  await t.test('the dry run says when Alexa or Google cannot be sent to, and counts what the Alexa builder sends', async () => {
    fakes.install({ alexaCredentials: false });
    try {
      const both = await account(['Amazon', 'Google'], { devices: 2 });
      const lines = [];
      const result = await resend.resendDeviceListsAsync({ accounts: [both._id], log: (l) => lines.push(l) });
      assert.match(lines[0], /no Login with Amazon client id\/secret: Alexa skipped/);
      assert.match(lines[0], /no Home Graph key: Google skipped/);
      assert.equal(result.toSend, 0);
    } finally {
      fakes.restore();
    }
    fakes.install();
    try {
      const both = await account(['Amazon'], { devices: 2 });
      const lines = [];
      const result = await resend.resendDeviceListsAsync({ accounts: [both._id], log: (l) => lines.push(l) });
      assert.equal(result.endpoints, 2);
      assert.match(lines[0], /2 Alexa endpoints of 2 devices \(0 left out by the Alexa builder/);
    } finally {
      fakes.restore();
    }
  });
};
