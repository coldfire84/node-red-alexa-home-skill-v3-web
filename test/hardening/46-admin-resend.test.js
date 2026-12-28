'use strict';
// The superuser's resend of device lists (/admin/resend,
// services/admin-resend.js): access, CSRF, one run at a time, the dry run
// a start needs, outcomes through the app's own code path, failures and
// retry, resume after a restart, token scoping, the account queue shared
// with the app's own sends, and counts only in the page and the logs.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');
const platformFakes = require('../platform-fakes');

module.exports = async (t, { app, fixtures, SRC }) => {
  const fakes = platformFakes(SRC);
  const notify = require(path.join(SRC, 'services', 'notify'));
  const homegraph = require(path.join(SRC, 'services', 'homegraph'));
  const gateway = require(path.join(SRC, 'services', 'alexa-gateway'));
  const lists = require(path.join(SRC, 'services', 'resend-device-lists'));
  const resend = require(path.join(SRC, 'services', 'admin-resend'));
  const logger = require(path.join(SRC, 'loaders', 'logger'));
  const ResendRun = require(path.join(SRC, 'models', 'resend-run'));
  const AlexaAuth = fixtures.model('alexa-auth');
  const { Account, Devices, SITE_ORIGIN, OTHER_ORIGIN } = fixtures;
  const {
    AlexaAuthGrantCode: Grant,
    AlexaAuthRefreshToken: Refresh,
    AlexaAuthAccessToken: Access,
  } = AlexaAuth;
  const HOUR = 3600000;
  const GOOGLE_TOKEN = 'https://accounts.google.com/o/oauth2/token';
  const REQUEST_SYNC =
    'https://homegraph.googleapis.com/v1/devices:requestSync';
  const crypto = require('crypto');
  const { privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  await notify.whenIdle();

  const admin = await fixtures.createUser();
  await Account.updateOne({ _id: admin._id }, { $set: { superuser: true } });
  const adminAgent = await fixtures.login(app, admin);
  const someone = await fixtures.createUser();
  const userAgent = await fixtures.login(app, someone);

  /** An account with one device, linked to Alexa (token expired or not) and/or Google. */
  async function account(services, { expired = false } = {}) {
    const user = await fixtures.createUser();
    await Account.updateOne(
      { _id: user._id },
      { $set: { activeServices: services } }
    );
    if (services.includes('Amazon')) {
      const grant = await Grant.create({
        user: user._id,
        code: 'g-' + user._id,
        region: 'EU',
      });
      await Refresh.create({ user: user._id, token: 'Atzr|r-' + user._id });
      await Access.create({
        user: user._id,
        grant: grant._id,
        token: 'Atza|a-' + user._id,
        expires: new Date(Date.now() + (expired ? -1000 : HOUR)),
      });
    }
    await fixtures.createDevice(user, {
      state: { power: 'ON', time: new Date().toISOString() },
    });
    return Account.findById(user._id);
  }
  // The accounts the run visits
  const realActive = lists.activeAccountIdsAsync;
  const population = (xs) => {
    lists.activeAccountIdsAsync = async () =>
      new Set(xs.map((x) => String(x._id)));
  };
  const post = (agent, url, body) =>
    agent
      .post(url)
      .set('Origin', SITE_ORIGIN)
      .send(body || {});
  const lwaByRefreshToken = (call) => {
    const tag = fakes.lwaForm(call).refresh_token.replace('Atzr|', '');
    return {
      status: 200,
      data: {
        access_token: 'Atza|new-' + tag,
        refresh_token: 'Atzr|' + tag,
        token_type: 'bearer',
        expires_in: 3600,
      },
    };
  };
  const bearer = (call) =>
    call.options.headers.Authorization.replace('Bearer ', '');
  const record = async (id) => ({
    grant: await Grant.findOne({ user: id }).lean(),
    services: (await Account.findById(id).lean()).activeServices,
  });
  // Dry run, then start with its figures; resolves the finished status
  async function runAll(agent = adminAgent, kind = 'all') {
    const dry = await post(agent, '/admin/resend/dry-run', { kind });
    assert.equal(dry.status, 200, dry.text);
    const p = dry.body.status.preview;
    const started = await post(agent, '/admin/resend/start', {
      previewId: p.id,
      toSend: p.figures.toSend,
    });
    assert.equal(started.status, 200, started.text);
    await resend.whenDone();
    return (
      await post(agent, '/admin/resend/dry-run', { kind: 'none' }).then(() =>
        adminAgent.get('/admin/resend/status')
      )
    ).body.status;
  }
  const clean = async () => {
    await resend.whenDone();
    resend.resetForTests();
    await ResendRun.deleteMany({});
  };

  try {
    await t.test(
      'superuser only: a visitor is sent to log in, a user and an API token get nothing, and nothing starts',
      async () => {
        for (const url of ['/admin/resend', '/admin/resend/status']) {
          const anon = await request(app).get(url);
          assert.equal(anon.status, 302);
          assert.equal(anon.headers.location, '/login');
          assert.equal((await userAgent.get(url)).status, 403, url);
        }
        for (const url of [
          '/admin/resend/dry-run',
          '/admin/resend/start',
          '/admin/resend/resume',
        ]) {
          const anon = await request(app)
            .post(url)
            .set('Origin', SITE_ORIGIN)
            .send({ kind: 'all' });
          assert.equal(anon.status, 302, url);
          assert.equal(
            (await post(userAgent, url, { kind: 'all' })).status,
            403,
            url
          );
        }
        // The API's bearer tokens are not a session: the admin pages ignore them
        const token = await fixtures.bearerToken(admin);
        const api = await request(app)
          .post('/admin/resend/dry-run')
          .set('Authorization', 'Bearer ' + token)
          .set('Origin', SITE_ORIGIN)
          .send({ kind: 'all' });
        assert.equal(api.status, 302);
        assert.equal(await ResendRun.countDocuments(), 0);
        assert.equal(
          (await resend.statusAsync()).preview,
          undefined,
          'no dry run was made'
        );
        const page = await adminAgent.get('/admin/resend');
        assert.equal(page.status, 200);
        assert.match(page.text, /<h1>Sync devices to Alexa and Google<\/h1>/);
        assert.match(page.text, /href="\/admin\/resend"/, 'in the Manage menu');
        assert.doesNotMatch(
          (await userAgent.get('/devices')).text,
          /href="\/admin\/resend"/
        );
      }
    );

    await t.test(
      'CSRF: another site, no origin at all, or a form post are refused and change nothing',
      async () => {
        const cases = [
          adminAgent
            .post('/admin/resend/dry-run')
            .set('Origin', OTHER_ORIGIN)
            .send({ kind: 'all' }),
          adminAgent.post('/admin/resend/dry-run').send({ kind: 'all' }),
          adminAgent
            .post('/admin/resend/dry-run')
            .set('Origin', SITE_ORIGIN)
            .type('form')
            .send({ kind: 'all' }),
          adminAgent
            .post('/admin/resend/start')
            .set('Referer', OTHER_ORIGIN + '/admin/resend')
            .send({ previewId: 'x', toSend: 0 }),
        ];
        const statuses = [];
        for (const c of cases) statuses.push((await c).status);
        assert.deepEqual(statuses, [403, 403, 415, 403]);
        assert.equal((await resend.statusAsync()).preview, undefined);
        assert.equal(await ResendRun.countDocuments(), 0);
      }
    );

    await t.test(
      'the dry run counts without sending; a start needs that dry run and its count to send',
      async () => {
        fakes.install();
        try {
          const a = await account(['Amazon']);
          const b = await account(['Amazon']);
          const none = await account([]);
          population([a, b, none]);
          fakes.on(fakes.GATEWAY.EU, { status: 202, data: '' });
          const dry = await post(adminAgent, '/admin/resend/dry-run', {
            kind: 'all',
          });
          assert.equal(dry.status, 200);
          const p = dry.body.status.preview;
          assert.equal(p.figures.accounts, 3);
          assert.equal(p.figures.toSend, 2);
          assert.equal(p.figures.alexa, 2);
          assert.equal(p.figures.nothingToSend, 1);
          assert.equal(fakes.calls.length, 0, 'nothing sent');
          for (const body of [
            { previewId: 'nope', toSend: 2 },
            { previewId: p.id, toSend: 3 },
            { previewId: p.id },
          ]) {
            const r = await post(adminAgent, '/admin/resend/start', body);
            assert.equal(r.status, 409, JSON.stringify(body));
          }
          assert.equal(await ResendRun.countDocuments(), 0);
          assert.equal(fakes.calls.length, 0);
          // An expired dry run
          const now = fakes.http.now;
          fakes.http.now = () =>
            Date.now() + resend.options.previewTtlMs + 1000;
          try {
            assert.equal(
              (
                await post(adminAgent, '/admin/resend/start', {
                  previewId: p.id,
                  toSend: 2,
                })
              ).status,
              409
            );
          } finally {
            fakes.http.now = now;
          }
        } finally {
          await clean();
          fakes.restore();
        }
      }
    );

    await t.test(
      "outcomes through the app's own path: sent, unlinked (removed as the app removes them), failed; retry sends only the failed platforms",
      async () => {
        fakes.install();
        homegraph.setServiceAccount({
          client_email: 'sa@test.iam.gserviceaccount.test',
          private_key: privateKey,
        });
        try {
          const ok = await account(['Amazon', 'Google'], { expired: true });
          const refused = await account(['Amazon'], { expired: true });
          const disabled = await account(['Amazon']);
          const twice401 = await account(['Amazon']);
          const never = await account(['Amazon']);
          const down = await account(['Amazon', 'Google']);
          const googleGone = await account(['Google']);
          population([
            ok,
            refused,
            disabled,
            twice401,
            never,
            down,
            googleGone,
          ]);
          fakes.on(fakes.LWA, (call) =>
            fakes.lwaForm(call).refresh_token === 'Atzr|r-' + refused._id
              ? { status: 400, data: { error: 'invalid_grant' } }
              : lwaByRefreshToken(call)
          );
          const owner = (call) =>
            [disabled, twice401, never, down].find((x) =>
              bearer(call).endsWith(String(x._id))
            );
          const gw = (call) => {
            const x = owner(call);
            if (x === disabled)
              return fakes.gatewayError(403, 'SKILL_DISABLED_EXCEPTION');
            if (x === twice401)
              return fakes.gatewayError(401, 'INVALID_ACCESS_TOKEN_EXCEPTION');
            if (x === never)
              return fakes.gatewayError(403, 'SKILL_NEVER_ENABLED_EXCEPTION');
            if (x === down) return { status: 503, data: {} };
            return { status: 202, data: '' };
          };
          for (const url of Object.values(fakes.GATEWAY)) fakes.on(url, gw);
          fakes.on(GOOGLE_TOKEN, {
            status: 200,
            data: { access_token: 'ya29.fake', expires_in: 3600 },
          });
          fakes.on(REQUEST_SYNC, (call) =>
            call.data.agentUserId === String(googleGone._id)
              ? { status: 404, data: {} }
              : call.data.agentUserId === String(down._id)
                ? { status: 500, data: {} }
                : { status: 200, data: {} }
          );
          const lines = [];
          const log = logger.log;
          logger.log = function (level, message, meta) {
            lines.push(message + ' ' + JSON.stringify(meta || {}));
            return log.apply(this, arguments);
          };
          let status;
          try {
            status = await runAll();
          } finally {
            logger.log = log;
          }
          const c = status.run.counts;
          assert.equal(status.run.state, 'finished');
          assert.deepEqual(
            {
              visited: c.visited,
              alexaSent: c.alexaSent,
              googleSent: c.googleSent,
              alexaUnlinked: c.alexaUnlinked,
              googleUnlinked: c.googleUnlinked,
              failed: c.failed,
              skipped: c.skipped,
            },
            {
              visited: 7,
              alexaSent: 1,
              googleSent: 1,
              alexaUnlinked: 3,
              googleUnlinked: 1,
              failed: 2,
              skipped: 0,
            }
          );
          // The app's own handling: a refused refresh and SKILL_DISABLED remove
          // the link; a 401 again (a failure, to retry) and SKILL_NEVER_ENABLED
          // (unlinked for events) leave it
          assert.equal((await record(refused._id)).grant, null);
          assert.deepEqual((await record(refused._id)).services, []);
          assert.equal((await record(disabled._id)).grant, null);
          assert.ok((await record(twice401._id)).grant);
          assert.ok((await record(never._id)).grant);
          assert.ok(
            !(await record(googleGone._id)).services.includes('Google')
          );
          assert.ok(
            (await record(down._id)).grant,
            'a failure removes nothing'
          );
          // Counts only in the logs and the status
          const text = lines.join('\n') + JSON.stringify(status);
          for (const x of [
            ok,
            refused,
            disabled,
            twice401,
            never,
            down,
            googleGone,
          ]) {
            assert.ok(!text.includes(x.username), 'no user name');
          }
          assert.ok(!/Atz[ar]\||ya29/.test(text), 'no token');
          assert.ok(
            !JSON.stringify(status).match(/[0-9a-f]{24}/),
            'no ids in the status'
          );

          // Retry failed: only the failed accounts, only their failed platforms
          assert.equal(status.run.failedAccounts, 2);
          for (const url of Object.values(fakes.GATEWAY))
            fakes.on(url, { status: 202, data: '' });
          fakes.on(REQUEST_SYNC, { status: 200, data: {} });
          fakes.calls.length = 0;
          const retried = await runAll(adminAgent, 'retry');
          assert.equal(retried.run.kind, 'retry');
          assert.equal(retried.run.counts.visited, 2);
          assert.equal(retried.run.counts.alexaSent, 2);
          assert.equal(retried.run.counts.googleSent, 1);
          assert.equal(retried.run.counts.failed, 0);
          const others = [ok, refused, disabled, never, googleGone].map((x) =>
            String(x._id)
          );
          assert.ok(
            fakes.calls
              .filter((x) => x.url.includes('amazonalexa'))
              .every((x) => !others.some((id) => bearer(x).endsWith(id)))
          );
          assert.deepEqual(
            fakes.calls
              .filter((x) => x.url === REQUEST_SYNC)
              .map((x) => x.data.agentUserId),
            [String(down._id)]
          );
          // Nothing left to retry
          assert.equal(
            (await post(adminAgent, '/admin/resend/dry-run', { kind: 'retry' }))
              .status,
            409
          );
        } finally {
          await clean();
          homegraph.setServiceAccount(null);
          fakes.restore();
        }
      }
    );

    await t.test(
      "each account's event carries its own token and its own devices",
      async () => {
        fakes.install();
        try {
          const xs = [
            await account(['Amazon'], { expired: true }),
            await account(['Amazon'], { expired: true }),
            await account(['Amazon']),
          ];
          population(xs);
          fakes.on(fakes.LWA, lwaByRefreshToken);
          fakes.on(fakes.GATEWAY.EU, { status: 202, data: '' });
          await runAll();
          const events = fakes.calls.filter((x) => x.url === fakes.GATEWAY.EU);
          assert.equal(events.length, 3);
          for (const x of xs) {
            const own = (await Devices.find({ username: x.username }).lean())
              .map((d) => String(d.endpointId))
              .sort();
            const token = (await Access.findOne({ user: x._id })).token;
            assert.ok(token.endsWith(String(x._id)));
            const event = events.find((e) => bearer(e) === token);
            assert.ok(event, "an event with this account's token");
            assert.equal(event.data.event.payload.scope.token, token);
            assert.deepEqual(
              event.data.event.payload.endpoints
                .map((e) => String(e.endpointId))
                .sort(),
              own
            );
          }
          const refreshed = fakes.calls
            .filter((x) => x.url === fakes.LWA)
            .map((x) => fakes.lwaForm(x).refresh_token)
            .sort();
          assert.deepEqual(
            refreshed,
            xs
              .slice(0, 2)
              .map((x) => 'Atzr|r-' + x._id)
              .sort()
          );
        } finally {
          await clean();
          fakes.restore();
        }
      }
    );

    await t.test(
      "the account queue is shared with the app: a state report during the run's refresh waits for it and uses its token",
      async () => {
        fakes.install();
        try {
          const x = await account(['Amazon'], { expired: true });
          population([x]);
          const held = fakes.held();
          fakes.on(fakes.LWA, held.reply);
          fakes.on(fakes.GATEWAY.EU, { status: 202, data: '' });
          const dry = await post(adminAgent, '/admin/resend/dry-run', {
            kind: 'all',
          });
          const p = dry.body.status.preview;
          await post(adminAgent, '/admin/resend/start', {
            previewId: p.id,
            toSend: p.figures.toSend,
          });
          await held.arrived;
          // The app's own state report for the same account, while the run's refresh is in flight
          const report = gateway.sendEventAsync(
            x,
            (token) => ({
              event: {
                header: { name: 'ChangeReport' },
                payload: { scope: { token } },
              },
            }),
            { kind: 'ChangeReport' }
          );
          await new Promise((r) => setTimeout(r, 50));
          assert.equal(
            fakes.calls.filter((c) => c.url === fakes.LWA).length,
            1,
            'the report waits in the queue'
          );
          held.release(
            lwaByRefreshToken({
              data:
                'grant_type=refresh_token&refresh_token=' +
                encodeURIComponent('Atzr|r-' + x._id),
            })
          );
          assert.equal((await report).ok, true);
          await resend.whenDone();
          assert.equal(
            fakes.calls.filter((c) => c.url === fakes.LWA).length,
            1,
            'one refresh for both'
          );
          const tokens = fakes.calls
            .filter((c) => c.url === fakes.GATEWAY.EU)
            .map(bearer);
          assert.deepEqual(tokens, [
            'Atza|new-r-' + x._id,
            'Atza|new-r-' + x._id,
          ]);
        } finally {
          await clean();
          fakes.restore();
        }
      }
    );

    await t.test(
      'one run at a time: a second start is refused while one runs, also at the same moment',
      async () => {
        fakes.install();
        try {
          const x = await account(['Amazon']);
          const y = await account(['Amazon']);
          population([x, y]);
          const held = fakes.held();
          fakes.on(fakes.GATEWAY.EU, [held.reply, { status: 202, data: '' }]);
          const dry = await post(adminAgent, '/admin/resend/dry-run', {
            kind: 'all',
          });
          const p = dry.body.status.preview;
          const [one, two] = await Promise.all([
            post(adminAgent, '/admin/resend/start', {
              previewId: p.id,
              toSend: p.figures.toSend,
            }),
            post(adminAgent, '/admin/resend/start', {
              previewId: p.id,
              toSend: p.figures.toSend,
            }),
          ]);
          assert.deepEqual([one.status, two.status].sort(), [200, 409]);
          await held.arrived;
          // A new dry run and start while it runs
          const dry2 = await post(adminAgent, '/admin/resend/dry-run', {
            kind: 'all',
          });
          const p2 = dry2.body.status.preview;
          const again = await post(adminAgent, '/admin/resend/start', {
            previewId: p2.id,
            toSend: p2.figures.toSend,
          });
          assert.equal(again.status, 409);
          assert.match(again.body.error, /already in progress/);
          assert.equal(
            (await post(adminAgent, '/admin/resend/resume', {})).status,
            409
          );
          held.release({ status: 202, data: '' });
          await resend.whenDone();
          const status = (await adminAgent.get('/admin/resend/status')).body
            .status;
          assert.equal(status.run.state, 'finished');
          assert.equal(
            status.run.counts.alexaSent,
            2,
            'each account sent once'
          );
        } finally {
          await clean();
          fakes.restore();
        }
      }
    );

    await t.test(
      'after a restart a run left running is interrupted; resume sends from the account it was sending, and a new run can replace it',
      async () => {
        fakes.install();
        try {
          const xs = [
            await account(['Amazon']),
            await account(['Amazon']),
            await account(['Amazon']),
          ];
          const ids = xs.map((x) => String(x._id)).sort();
          // Left by another process (the app before a restart), after the first account
          await ResendRun.collection.insertOne({
            _id: 'device-lists',
            state: 'running',
            kind: 'all',
            owner: 'previous-process',
            startedAt: new Date(),
            updatedAt: new Date(),
            since: new Date(),
            ids,
            platforms: [3, 3, 3],
            total: 3,
            next: 1,
            counts: {
              visited: 1,
              alexaSent: 1,
              googleSent: 0,
              alexaUnlinked: 0,
              googleUnlinked: 0,
              failed: 0,
              skipped: 0,
            },
            failed: [],
          });
          const status = (await adminAgent.get('/admin/resend/status')).body
            .status;
          assert.equal(status.run.state, 'interrupted');
          assert.match((await adminAgent.get('/admin/resend')).text, /Resume/);
          fakes.on(fakes.GATEWAY.EU, { status: 202, data: '' });
          assert.equal(
            (await post(adminAgent, '/admin/resend/resume', {})).status,
            200
          );
          await resend.whenDone();
          const done = (await adminAgent.get('/admin/resend/status')).body
            .status;
          assert.equal(done.run.state, 'finished');
          assert.equal(done.run.counts.visited, 3);
          assert.equal(done.run.counts.alexaSent, 3);
          const sent = fakes.calls
            .filter((c) => c.url === fakes.GATEWAY.EU)
            .map(bearer)
            .sort();
          assert.deepEqual(
            sent,
            ids
              .slice(1)
              .map((id) => 'Atza|a-' + id)
              .sort(),
            'from the second account on'
          );
          assert.equal(
            (await post(adminAgent, '/admin/resend/resume', {})).status,
            409,
            'nothing to resume once finished'
          );

          // A graceful stop marks the run interrupted, with its progress
          population(xs);
          const held = fakes.held();
          fakes.on(fakes.GATEWAY.EU, [held.reply, { status: 202, data: '' }]);
          const dry = await post(adminAgent, '/admin/resend/dry-run', {
            kind: 'all',
          });
          const p = dry.body.status.preview;
          await post(adminAgent, '/admin/resend/start', {
            previewId: p.id,
            toSend: p.figures.toSend,
          });
          await held.arrived;
          const stopping = resend.stopAsync();
          held.release({ status: 202, data: '' });
          await stopping;
          const stopped = await resend.statusAsync();
          assert.equal(stopped.run.state, 'interrupted');
          assert.equal(stopped.run.next, 1);
        } finally {
          await clean();
          fakes.restore();
        }
      }
    );

    await t.test(
      "the status shows the run's progress between its saves",
      async () => {
        fakes.install();
        let release;
        let released = false;
        const third = new Promise((r) => (release = r));
        try {
          const xs = [
            await account(['Amazon']),
            await account(['Amazon']),
            await account(['Amazon']),
          ];
          population(xs);
          let arrived;
          const atThird = new Promise((r) => (arrived = r));
          // The third account's send waits until released
          fakes.on(fakes.GATEWAY.EU, (call) => {
            if (!bearer(call).endsWith(String(xs[2]._id)))
              return { status: 202, data: '' };
            arrived();
            return third;
          });
          const dry = await post(adminAgent, '/admin/resend/dry-run', {
            kind: 'all',
          });
          const p = dry.body.status.preview;
          await post(adminAgent, '/admin/resend/start', {
            previewId: p.id,
            toSend: p.figures.toSend,
          });
          await atThird;
          const mid = (await adminAgent.get('/admin/resend/status')).body.status
            .run;
          assert.equal(mid.state, 'running');
          assert.equal(mid.next, 2);
          assert.equal(
            mid.counts.visited,
            3,
            'the account being sent is counted as visited'
          );
          assert.equal(mid.counts.alexaSent, 2);
          assert.equal(
            (await ResendRun.findById('device-lists').lean()).next,
            0,
            'not saved yet'
          );
          release({ status: 202, data: '' });
          released = true;
          await resend.whenDone();
          const done = (await adminAgent.get('/admin/resend/status')).body
            .status.run;
          assert.equal(done.state, 'finished');
          assert.equal(done.counts.alexaSent, 3);
        } finally {
          if (!released) release({ status: 202, data: '' });
          await clean();
          fakes.restore();
        }
      }
    );

    await t.test(
      'the run sends to the accounts and platforms the dry run counted, no others',
      async () => {
        fakes.install();
        try {
          homegraph.setServiceAccount({
            client_email: 'sa@test.iam.gserviceaccount.test',
            private_key: privateKey,
          });
          fakes.on(GOOGLE_TOKEN, {
            status: 200,
            data: { access_token: 'ya29.t', expires_in: 3600 },
          });
          fakes.on(REQUEST_SYNC, { status: 200, data: {} });
          const a = await account(['Amazon']);
          const later = await account([]);
          population([a, later]);
          fakes.on(fakes.GATEWAY.EU, { status: 202, data: '' });
          const dry = await post(adminAgent, '/admin/resend/dry-run', {
            kind: 'all',
          });
          const p = dry.body.status.preview;
          assert.equal(p.figures.toSend, 1);
          assert.equal(p.figures.google, 0);
          // Linked to Alexa, and the counted account to Google, after the dry run
          await Account.updateOne(
            { _id: later._id },
            { $set: { activeServices: ['Amazon'] } }
          );
          await Account.updateOne(
            { _id: a._id },
            { $set: { activeServices: ['Amazon', 'Google'] } }
          );
          const grant = await Grant.create({
            user: later._id,
            code: 'g-' + later._id,
            region: 'EU',
          });
          await Refresh.create({
            user: later._id,
            token: 'Atzr|r-' + later._id,
          });
          await Access.create({
            user: later._id,
            grant: grant._id,
            token: 'Atza|a-' + later._id,
            expires: new Date(Date.now() + HOUR),
          });
          await post(adminAgent, '/admin/resend/start', {
            previewId: p.id,
            toSend: 1,
          });
          await resend.whenDone();
          const run = (await resend.statusAsync()).run;
          assert.equal(run.total, 1);
          assert.equal(run.counts.visited, 1);
          assert.equal(run.counts.alexaSent, 1);
          const sent = fakes.calls
            .filter((c) => c.url === fakes.GATEWAY.EU)
            .map(bearer);
          assert.ok(sent.length > 0);
          assert.ok(
            sent.every((tok) => tok.endsWith(String(a._id))),
            'only the counted account'
          );
          assert.equal(run.counts.googleSent, 0);
          assert.equal(
            fakes.calls.filter((c) => c.url === REQUEST_SYNC).length,
            0,
            'only the counted platform'
          );
        } finally {
          homegraph.setServiceAccount(null);
          await clean();
          fakes.restore();
        }
      }
    );

    await t.test(
      'status reads while a run starts and sends never interrupt it',
      async () => {
        fakes.install();
        let release;
        const held = new Promise((r) => (release = r));
        try {
          const xs = [await account(['Amazon']), await account(['Amazon'])];
          population(xs);
          let arrived;
          const atFirst = new Promise((r) => (arrived = r));
          fakes.on(fakes.GATEWAY.EU, () => {
            arrived();
            return held;
          });
          const dry = await post(adminAgent, '/admin/resend/dry-run', {
            kind: 'all',
          });
          const p = dry.body.status.preview;
          // Status reads at the same moment as the start, and during the send
          const [started, ...reads] = await Promise.all([
            post(adminAgent, '/admin/resend/start', {
              previewId: p.id,
              toSend: p.figures.toSend,
            }),
            ...Array.from({ length: 5 }, () => resend.statusAsync()),
          ]);
          assert.equal(started.status, 200);
          await atFirst;
          for (let i = 0; i < 5; i++) await resend.statusAsync();
          assert.equal(
            (await ResendRun.findById('device-lists').lean()).state,
            'running'
          );
          assert.ok(
            reads.every((r) => !r.run || r.run.state !== 'interrupted')
          );
          // A resume now has nothing to take over
          assert.equal(
            (await post(adminAgent, '/admin/resend/resume', {})).status,
            409
          );
          release({ status: 202, data: '' });
          await resend.whenDone();
          const done = await resend.statusAsync();
          assert.equal(done.run.state, 'finished');
          assert.equal(done.run.counts.alexaSent, 2);
        } finally {
          release({ status: 202, data: '' });
          await clean();
          fakes.restore();
        }
      }
    );

    await t.test(
      'a run marked running with no loop sending it in this app is interrupted',
      async () => {
        fakes.install();
        try {
          const a = await account(['Amazon']);
          population([a]);
          fakes.on(fakes.GATEWAY.EU, { status: 202, data: '' });
          await runAll();
          // As after an error the run could not save: still running, owned here
          await ResendRun.updateOne(
            { _id: 'device-lists' },
            { $set: { state: 'running' } }
          );
          assert.equal((await resend.statusAsync()).run.state, 'interrupted');
          assert.equal(
            (await post(adminAgent, '/admin/resend/resume', {})).status,
            200
          );
          await resend.whenDone();
          assert.equal((await resend.statusAsync()).run.state, 'finished');
        } finally {
          await clean();
          fakes.restore();
        }
      }
    );

    await t.test(
      'too many failures stop the run; it can be resumed',
      async () => {
        fakes.install();
        const max = resend.options.maxFailed;
        resend.options.maxFailed = 2;
        try {
          const xs = [
            await account(['Amazon']),
            await account(['Amazon']),
            await account(['Amazon']),
          ];
          population(xs);
          fakes.on(fakes.GATEWAY.EU, { status: 400, data: {} });
          const status = await runAll();
          assert.equal(status.run.state, 'stopped');
          assert.equal(status.run.counts.failed, 2);
          assert.equal(status.run.next, 2);
          // A retry would replace the accounts still to visit: resume first
          const early = await post(adminAgent, '/admin/resend/dry-run', {
            kind: 'retry',
          });
          assert.equal(early.status, 409);
          assert.match(early.body.error, /Resume the run/);
          fakes.on(fakes.GATEWAY.EU, { status: 202, data: '' });
          assert.equal(
            (await post(adminAgent, '/admin/resend/resume', {})).status,
            200
          );
          await resend.whenDone();
          const done = await resend.statusAsync();
          assert.equal(done.run.state, 'finished');
          assert.equal(done.run.counts.alexaSent, 1);
          assert.equal(done.run.failedAccounts, 2);
        } finally {
          resend.options.maxFailed = max;
          await clean();
          fakes.restore();
        }
      }
    );
  } finally {
    lists.activeAccountIdsAsync = realActive;
    await clean();
  }
};
