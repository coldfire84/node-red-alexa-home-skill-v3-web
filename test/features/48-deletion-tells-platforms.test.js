'use strict';
// Account deletion tells Alexa and Google (services/platform-unlink.js):
// a DeleteReport for every device when Amazon is active, Home Graph
// agentUsers.delete when Google is active, a few tries each, never holding
// the deletion past its wait, and the outcome logged as counts.
const assert = require('assert/strict');
const path = require('path');
const crypto = require('crypto');

module.exports = async (t, { fixtures, SRC }) => {
  const { createPlatformUnlink } = require(
    path.join(SRC, 'services', 'platform-unlink')
  );
  const homegraph = require(path.join(SRC, 'services', 'homegraph'));
  const platformFakes = require('../platform-fakes')(SRC);
  const { Account } = fixtures;

  async function linkedUser(services, devices = 2) {
    const user = await fixtures.createUser();
    await Account.updateOne(
      { _id: user._id },
      { $set: { activeServices: services } }
    );
    for (let i = 0; i < devices; i += 1)
      await fixtures.createDevice(user, {
        friendlyName: 'Lamp ' + i,
        capabilities: ['PowerController'],
        displayCategories: ['LIGHT'],
      });
    return Account.findById(user._id);
  }
  function setup(overrides = {}) {
    const s = { alexa: [], google: [], sleeps: [], order: [] };
    s.u = createPlatformUnlink(
      Object.assign(
        {
          sendAlexaAsync: async (account, ids) => {
            s.order.push('alexa');
            s.alexa.push(ids.map(String).sort());
            return { ok: true };
          },
          deleteGoogleAsync: async (account) => {
            s.google.push(String(account._id));
            return { ok: true, outcome: 'deleted' };
          },
          googleConfigured: () => true,
          forgetQueuedAsync: async () => {
            s.order.push('forget');
            return { idle: true, deleted: [] };
          },
          sleep: async (ms) => s.sleeps.push(ms),
        },
        overrides
      )
    );
    return s;
  }

  await t.test(
    'Alexa gets every device in a DeleteReport and Google an agentUsers.delete, when each is active',
    async () => {
      const user = await linkedUser(['Amazon', 'Google'], 3);
      const s = setup();
      const result = await s.u.tellAsync(user);
      assert.deepEqual(result, { alexa: 'sent', google: 'sent' });
      assert.equal(s.alexa.length, 1);
      assert.equal(s.alexa[0].length, 3);
      assert.deepEqual(s.google, [String(user._id)]);
      assert.deepEqual(
        s.order,
        ['forget', 'alexa'],
        'the queue is dropped first'
      );
    }
  );

  await t.test(
    'nothing for a platform that is not active, or with no devices',
    async () => {
      const s = setup();
      assert.deepEqual(await s.u.tellAsync(await linkedUser([], 2)), {
        alexa: 'skipped',
        google: 'skipped',
      });
      assert.deepEqual(await s.u.tellAsync(await linkedUser(['Amazon'], 0)), {
        alexa: 'skipped',
        google: 'skipped',
      });
      assert.equal(s.alexa.length + s.google.length, 0);
    }
  );

  await t.test(
    'a failure is tried twice; a call that hangs does not hold the deletion',
    async () => {
      const user = await linkedUser(['Amazon', 'Google'], 1);
      let tries = 0;
      const s = setup({
        sendAlexaAsync: async () => {
          tries += 1;
          return { ok: false };
        },
        deleteGoogleAsync: async () => {
          throw new Error('network');
        },
      });
      assert.deepEqual(await s.u.tellAsync(user), {
        alexa: 'failed',
        google: 'error',
      });
      assert.equal(tries, 2);
      assert.deepEqual(s.sleeps, [250, 250]);
      // The wait leaves the account read 200 ms (waitMs less the margins):
      // a shorter one gave the read a 1 ms time limit, which a real server
      // can miss, and the outcome was then an error, not waiting
      const hang = setup({
        waitMs: 600,
        sendAlexaAsync: () => new Promise(() => {}),
      });
      const started = Date.now();
      assert.deepEqual(await hang.u.tellAsync(user), {
        alexa: 'waiting',
        google: 'waiting',
      });
      assert.ok(Date.now() - started < 1000);
    }
  );

  await t.test('Google not linked any more (404) is not retried', async () => {
    const user = await linkedUser(['Google'], 0);
    let calls = 0;
    const s = setup({
      deleteGoogleAsync: async () => {
        calls += 1;
        return { ok: false, outcome: 'not-linked' };
      },
    });
    assert.deepEqual(await s.u.tellAsync(user), {
      alexa: 'skipped',
      google: 'not-linked',
    });
    assert.equal(calls, 1);
  });

  await t.test(
    'Home Graph agentUsers.delete: DELETE on the agent user, a new token on 401',
    async () => {
      const { privateKey } = crypto.generateKeyPairSync('rsa', {
        modulusLength: 2048,
      });
      homegraph.setServiceAccount({
        client_email: 'svc@example.test',
        private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
      });
      platformFakes.install();
      try {
        platformFakes.on('https://accounts.google.com/o/oauth2/token', {
          status: 200,
          data: { access_token: 'g-token', expires_in: 3600 },
        });
        platformFakes.on('https://homegraph.googleapis.com/v1/agentUsers/', [
          { status: 401 },
          { status: 200, data: '' },
        ]);
        const result = await homegraph.deleteAgentUserAsync({ _id: 'abc123' });
        assert.deepEqual(result, { ok: true, outcome: 'deleted', status: 200 });
        const deletes = platformFakes.calls.filter((c) =>
          c.url.includes('/agentUsers/')
        );
        assert.equal(deletes.length, 2);
        assert.ok(
          deletes[0].url.startsWith(
            'https://homegraph.googleapis.com/v1/agentUsers/abc123?requestId='
          )
        );
        assert.equal(deletes[0].options.method, 'delete');
        assert.equal(
          deletes[0].options.headers.Authorization,
          'Bearer g-token'
        );
        platformFakes.on('https://homegraph.googleapis.com/v1/agentUsers/', {
          status: 404,
        });
        assert.equal(
          (await homegraph.deleteAgentUserAsync({ _id: 'abc123' })).outcome,
          'not-linked'
        );
        platformFakes.on('https://homegraph.googleapis.com/v1/agentUsers/', {
          status: 503,
        });
        assert.equal(
          (await homegraph.deleteAgentUserAsync({ _id: 'abc123' })).outcome,
          'retry'
        );
      } finally {
        platformFakes.restore();
        homegraph.setServiceAccount(undefined);
      }
    }
  );

  await t.test(
    'through the deletion: the platforms are told before the devices and tokens go',
    async () => {
      const user = await linkedUser(['Amazon', 'Google'], 2);
      const unlink = require(path.join(SRC, 'services', 'platform-unlink'));
      const Devices = require(path.join(SRC, 'models', 'devices'));
      const saved = Object.assign({}, unlink.settings);
      const seen = [];
      Object.assign(unlink.settings, {
        sendAlexaAsync: async (account, ids) => {
          seen.push([
            'alexa',
            ids.length,
            await Devices.countDocuments({ username: account.username }),
          ]);
          return { ok: true };
        },
        deleteGoogleAsync: async (account) => {
          seen.push([
            'google',
            String(account._id),
            Boolean(await Account.exists({ _id: account._id })),
          ]);
          return { ok: true, outcome: 'deleted' };
        },
        googleConfigured: () => true,
      });
      try {
        const { deleteAccountAsync } = require(
          path.join(SRC, 'services', 'account-deletion')
        );
        assert.equal(await deleteAccountAsync(user, { reason: 'self' }), true);
        assert.deepEqual(seen.sort(), [
          ['alexa', 2, 2],
          ['google', String(user._id), true],
        ]);
        assert.equal(await Account.exists({ _id: user._id }), null);
      } finally {
        Object.assign(unlink.settings, saved);
      }
    }
  );
  // A local server that takes requests and never answers
  async function silentServer() {
    const server = require('http').createServer(() => {});
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    return {
      url: 'http://127.0.0.1:' + server.address().port + '/',
      close: () => {
        server.closeAllConnections();
        return new Promise((resolve) => server.close(resolve));
      },
    };
  }

  await t.test(
    'with a deadline, a request is cut off at it, a later one fails at once and a sleep ends at it',
    async () => {
      const { http, withDeadline } = require(
        path.join(SRC, 'services', 'platform-http')
      );
      const server = await silentServer();
      try {
        let started = Date.now();
        await assert.rejects(
          withDeadline(Date.now() + 200, () =>
            http.post(server.url, {}, { timeout: 10000 })
          )
        );
        const took = Date.now() - started;
        assert.ok(took >= 150 && took < 1500, 'cut at the deadline: ' + took);
        started = Date.now();
        await assert.rejects(
          withDeadline(Date.now() - 1, () => http.delete(server.url))
        );
        assert.ok(Date.now() - started < 100, 'no request after the deadline');
        started = Date.now();
        await withDeadline(Date.now() + 100, () => http.sleep(5000));
        assert.ok(
          Date.now() - started < 1000,
          'the sleep ends at the deadline'
        );
      } finally {
        await server.close();
      }
    }
  );

  await t.test(
    'each try ends inside the wait, and is made once more only when the time left allows',
    async () => {
      const { http } = require(path.join(SRC, 'services', 'platform-http'));
      const user = await linkedUser(['Amazon'], 1);
      const server = await silentServer();
      try {
        let tries = 0;
        const hanging = (overrides) =>
          createPlatformUnlink(
            Object.assign(
              {
                sendAlexaAsync: async () => {
                  tries += 1;
                  return http.post(server.url, {}, { timeout: 10000 });
                },
                forgetQueuedAsync: async () => ({ idle: true, deleted: [] }),
                waitMs: 1500,
                callMs: 300,
                callMinMs: 200,
              },
              overrides
            )
          );
        let started = Date.now();
        assert.deepEqual(await hanging().tellAsync(user), {
          alexa: 'error',
          google: 'skipped',
        });
        assert.equal(tries, 2);
        assert.ok(Date.now() - started < 1500, 'inside the wait');
        tries = 0;
        started = Date.now();
        assert.deepEqual(await hanging({ callMinMs: 5000 }).tellAsync(user), {
          alexa: 'error',
          google: 'skipped',
        });
        assert.equal(tries, 1, 'no time left for a second try');
        assert.ok(Date.now() - started < 1000);
      } finally {
        await server.close();
      }
    }
  );

  await t.test(
    'what is queued for Alexa and Google is dropped, nothing more is queued, and a send under way stops before its next request',
    async () => {
      const notify = require(path.join(SRC, 'services', 'notify'));
      const alexaDiscovery = require(
        path.join(SRC, 'services', 'alexa-discovery')
      );
      const AlexaAuth = fixtures.model('alexa-auth');
      await notify.whenIdle();
      const saved = Object.assign({}, notify.options);
      const user = await linkedUser(['Amazon'], 1);
      const grant = await AlexaAuth.AlexaAuthGrantCode.create({
        user: user._id,
        code: 'g-' + user._id,
        region: 'EU',
      });
      await AlexaAuth.AlexaAuthAccessToken.create({
        user: user._id,
        grant: grant._id,
        token: 'Atza|a-' + user._id,
        expires: new Date(Date.now() + 3600000),
      });
      const device = await fixtures.Devices.findOne({
        username: user.username,
      });
      platformFakes.install();
      platformFakes.on(platformFakes.GATEWAY.EU, { status: 202, data: '' });
      notify.options.debounceMs = 40;
      notify.options.maxWaitMs = 400;
      const events = () =>
        platformFakes.calls.filter((c) => c.url === platformFakes.GATEWAY.EU);
      try {
        notify.changed(user, [device.endpointId]);
        assert.deepEqual(await notify.forgetAccountAsync(user, 500), {
          idle: true,
          deleted: [],
        });
        await new Promise((resolve) => setTimeout(resolve, 150));
        assert.equal(events().length, 0, 'the queued change was not sent');
        notify.changed(user, [device.endpointId]);
        notify.deleted(user, [device.endpointId]);
        await new Promise((resolve) => setTimeout(resolve, 150));
        assert.equal(events().length, 0, 'nothing more is queued');
        assert.equal(notify.fenced(user._id), true);
        const result = await alexaDiscovery.sendDiscoveryReportsAsync(user, {
          deleted: [device.endpointId],
          cancelled: () => true,
        });
        assert.equal(result.ok, false);
        assert.equal(result.results[0].outcome, 'cancelled');
        assert.equal(events().length, 0, 'no request once cancelled');
        // The deletion's own DeleteReport still goes
        const own = await alexaDiscovery.sendDiscoveryReportsAsync(user, {
          deleted: [device.endpointId],
        });
        assert.equal(own.ok, true);
        assert.equal(events().length, 1);
        assert.equal(events()[0].data.event.header.name, 'DeleteReport');
      } finally {
        await notify.whenIdle();
        platformFakes.restore();
        Object.assign(notify.options, saved);
      }
    }
  );
  await t.test(
    'a queue check that fails counts as a send under way: neither platform is called',
    async () => {
      const user = await linkedUser(['Amazon', 'Google'], 1);
      const s = setup({
        forgetQueuedAsync: async () => {
          throw new Error('queue check failed');
        },
      });
      const result = await s.u.tellAsync(user);
      assert.equal(result.alexa, 'waiting');
      assert.equal(s.alexa.length, 0);
    }
  );
  await t.test(
    'the hourly retry passes over accounts still being deleted and reaches the others',
    async () => {
      const DeletedAccount = require(path.join(SRC, 'models', 'deleted-account'));
      const Account = require(path.join(SRC, 'models', 'account'));
      const waiting = await linkedUser(['Google'], 0);
      const gone = await linkedUser(['Google'], 0);
      const old = new Date(Date.now() - 3600000);
      await DeletedAccount.updateOne({ _id: waiting._id }, { $set: { google: 'pending', googleTriedAt: new Date(old.getTime() - 1000) } }, { upsert: true });
      await DeletedAccount.updateOne({ _id: gone._id }, { $set: { google: 'pending', googleTriedAt: old } }, { upsert: true });
      await Account.deleteOne({ _id: gone._id });
      const s = setup({ deleteGoogleAsync: async () => ({ ok: true }) });
      // Limit 1: the account still there is passed over, the next one tried
      const counts = await s.u.retryGoogleAsync({ limit: 1 });
      assert.equal(counts.tried, 1);
      assert.equal(counts.skipped, 1);
      assert.equal((await DeletedAccount.findById(gone._id).lean()).google, undefined);
      // and goes to the back of the queue
      assert.ok((await DeletedAccount.findById(waiting._id).lean()).googleTriedAt > old);
      await DeletedAccount.deleteMany({ _id: { $in: [waiting._id, gone._id] } });
      await Account.deleteOne({ _id: waiting._id });
    }
  );
  await t.test(
    'devices deleted here that Alexa was not told about yet go in the DeleteReport',
    async () => {
      const user = await linkedUser(['Amazon'], 2);
      const s = setup({
        forgetQueuedAsync: async () => ({
          idle: true,
          deleted: [9001, 9002],
        }),
      });
      assert.equal((await s.u.tellAsync(user)).alexa, 'sent');
      assert.equal(s.alexa[0].length, 4);
      assert.ok(s.alexa[0].includes('9001') && s.alexa[0].includes('9002'));
      // forgetAccountAsync hands back what was queued for Alexa
      const notify = require(path.join(SRC, 'services', 'notify'));
      await notify.whenIdle();
      const saved = Object.assign({}, notify.options);
      notify.options.debounceMs = 5000;
      const other = await linkedUser(['Amazon'], 1);
      try {
        notify.deleted(other, [9009]);
        assert.deepEqual(await notify.forgetAccountAsync(other, 100), {
          idle: true,
          deleted: [9009],
        });
      } finally {
        Object.assign(notify.options, saved);
        await notify.whenIdle();
      }
    }
  );

  await t.test(
    'a Home Graph delete not done in the wait is noted and tried again until it is',
    async () => {
      const DeletedAccount = require(
        path.join(SRC, 'models', 'deleted-account')
      );
      const user = await linkedUser(['Google'], 0);
      await DeletedAccount.updateOne(
        { _id: user._id },
        { $setOnInsert: { at: new Date(), reason: 'self' } },
        { upsert: true }
      );
      let answer = { ok: false, outcome: 'retry' };
      const s = setup({ deleteGoogleAsync: async () => answer });
      assert.equal((await s.u.tellAsync(user)).google, 'retry');
      assert.equal(
        (await DeletedAccount.findById(user._id).lean()).google,
        'pending'
      );
      // Still there: its deletion has not finished, so not tried yet
      assert.deepEqual(await s.u.retryGoogleAsync(), {
        tried: 0,
        done: 0,
        skipped: 1,
      });
      await Account.deleteOne({ _id: user._id });
      assert.deepEqual(await s.u.retryGoogleAsync(), { tried: 1, done: 0 });
      answer = { ok: false, outcome: 'not-linked' };
      assert.deepEqual(await s.u.retryGoogleAsync(), { tried: 1, done: 1 });
      assert.equal(
        (await DeletedAccount.findById(user._id).lean()).google,
        undefined
      );
      assert.deepEqual(await s.u.retryGoogleAsync(), { tried: 0, done: 0 });
      // Done in the wait: nothing noted
      const done = await linkedUser(['Google'], 0);
      await DeletedAccount.updateOne(
        { _id: done._id },
        { $setOnInsert: { at: new Date(), reason: 'self' } },
        { upsert: true }
      );
      assert.equal((await setup().u.tellAsync(done)).google, 'sent');
      assert.equal(
        (await DeletedAccount.findById(done._id).lean()).google,
        undefined
      );
    }
  );
  await t.test(
    'pending Home Graph deletes each get a turn, and one not read in time is noted',
    async () => {
      const DeletedAccount = require(
        path.join(SRC, 'models', 'deleted-account')
      );
      const ids = [];
      for (let i = 0; i < 2; i += 1) {
        const u = await linkedUser(['Google'], 0);
        ids.push(String(u._id));
        await DeletedAccount.updateOne(
          { _id: u._id },
          { $set: { at: new Date(), reason: 'self', google: 'pending' } },
          { upsert: true }
        );
      }
      await DeletedAccount.updateMany(
        { google: 'pending', _id: { $nin: ids } },
        { $unset: { google: '' } }
      );
      // Deletions finished: the accounts are gone
      await Account.deleteMany({ _id: { $in: ids } });
      const tried = [];
      const s = setup({
        deleteGoogleAsync: async (account) => {
          tried.push(String(account._id));
          return { ok: false, outcome: 'retry' };
        },
      });
      await s.u.retryGoogleAsync({ limit: 1 });
      await s.u.retryGoogleAsync({ limit: 1 });
      assert.deepEqual(tried.sort(), ids.sort());
      // The account read does not finish in the wait: the delete is noted
      const slow = await linkedUser(['Google'], 0);
      await DeletedAccount.updateOne(
        { _id: slow._id },
        { $setOnInsert: { at: new Date(), reason: 'self' } },
        { upsert: true }
      );
      const never = {
        select: () => never,
        maxTimeMS: () => never,
        lean: () => new Promise(() => {}),
      };
      const late = setup({
        waitMs: 600,
        Account: () => ({ findById: () => never }),
      });
      assert.deepEqual(await late.u.tellAsync(slow), {
        alexa: 'waiting',
        google: 'waiting',
      });
      assert.equal(
        (await DeletedAccount.findById(slow._id).lean()).google,
        'pending'
      );
      await DeletedAccount.updateMany(
        { _id: { $in: [...ids, String(slow._id)] } },
        { $unset: { google: '' } }
      );
    }
  );
  await t.test(
    'a deletion starts with the Home Graph delete pending, and only a known outcome clears it',
    async () => {
      const DeletedAccount = require(
        path.join(SRC, 'models', 'deleted-account')
      );
      assert.deepEqual(setup().u.startingMark(), { google: 'pending' });
      assert.deepEqual(
        setup({ googleConfigured: () => false }).u.startingMark(),
        {}
      );
      const user = await linkedUser(['Google'], 0);
      const pending = () =>
        DeletedAccount.updateOne(
          { _id: user._id },
          { $set: { at: new Date(), google: 'pending' } },
          { upsert: true }
        );
      const googleOf = async () =>
        (await DeletedAccount.findById(user._id).lean()).google;
      // Done: cleared
      await pending();
      assert.equal((await setup().u.tellAsync(user)).google, 'sent');
      assert.equal(await googleOf(), undefined);
      // Not linked to Google: nothing to delete, cleared
      await pending();
      const other = await linkedUser(['Amazon'], 0);
      await DeletedAccount.updateOne(
        { _id: other._id },
        { $set: { at: new Date(), google: 'pending' } },
        { upsert: true }
      );
      await setup().u.tellAsync(other);
      assert.equal(
        (await DeletedAccount.findById(other._id).lean()).google,
        undefined
      );
      // Not done, and the note cannot be written: the starting mark stays
      await pending();
      const down = {
        updateOne: () => ({
          maxTimeMS: () => Promise.reject(new Error('down')),
        }),
      };
      const failed = setup({
        deleteGoogleAsync: async () => ({ ok: false, outcome: 'retry' }),
        DeletedAccount: () => down,
      });
      assert.equal((await failed.u.tellAsync(user)).google, 'retry');
      assert.equal(await googleOf(), 'pending');
      // account-deletion.js writes the mark before tellAsync runs
      const unlink = require(path.join(SRC, 'services', 'platform-unlink'));
      const deletion = require(path.join(SRC, 'services', 'account-deletion'));
      const saved = {
        tellAsync: unlink.tellAsync,
        googleConfigured: unlink.settings.googleConfigured,
      };
      const doomed = await linkedUser(['Google'], 0);
      let seen;
      unlink.settings.googleConfigured = () => true;
      unlink.tellAsync = async (account) => {
        seen = (await DeletedAccount.findById(account._id).lean()).google;
        return { alexa: 'skipped', google: 'waiting' };
      };
      try {
        assert.equal(await deletion.deleteAccountAsync(doomed), true);
      } finally {
        unlink.tellAsync = saved.tellAsync;
        unlink.settings.googleConfigured = saved.googleConfigured;
      }
      assert.equal(seen, 'pending');
      await DeletedAccount.updateMany(
        { _id: { $in: [user._id, other._id, doomed._id] } },
        { $unset: { google: '' } }
      );
    }
  );
  await t.test(
    'the account is fenced before it is read, and nothing goes to Alexa or Google after the wait',
    async () => {
      const user = await linkedUser(['Amazon', 'Google'], 1);
      const chain = (p) => {
        const c = { select: () => c, maxTimeMS: () => c, lean: () => p };
        return c;
      };
      // The read fails: the fence is still set
      const fenced = [];
      const failing = setup({
        forgetQueuedAsync: async (account) => {
          fenced.push(String(account._id));
          return { idle: true, deleted: [] };
        },
        Account: () => ({
          findById: () => chain(Promise.reject(new Error('down'))),
        }),
      });
      assert.deepEqual(await failing.u.tellAsync(user), {
        alexa: 'error',
        google: 'error',
      });
      assert.deepEqual(fenced, [String(user._id)]);
      // The read answers after the wait: no call is started then
      const full = await Account.findById(user._id)
        .select('_id username activeServices')
        .lean();
      const late = setup({
        waitMs: 600,
        Account: () => ({
          findById: () =>
            chain(
              new Promise((resolve) => setTimeout(() => resolve(full), 700))
            ),
        }),
      });
      assert.deepEqual(await late.u.tellAsync(user), {
        alexa: 'waiting',
        google: 'waiting',
      });
      assert.deepEqual(late.order, ['forget']);
      await new Promise((resolve) => setTimeout(resolve, 400));
      assert.deepEqual(late.order, ['forget']);
      assert.equal(late.alexa.length + late.google.length, 0);
    }
  );
  await t.test(
    'the hourly retry never calls Home Graph for an account whose deletion is still going',
    async () => {
      const DeletedAccount = require(
        path.join(SRC, 'models', 'deleted-account')
      );
      const user = await linkedUser(['Google'], 0);
      await DeletedAccount.updateMany(
        { google: 'pending' },
        { $unset: { google: '' } }
      );
      await DeletedAccount.updateOne(
        { _id: user._id },
        { $set: { at: new Date(), reason: 'self', google: 'pending' } },
        { upsert: true }
      );
      const calls = [];
      const s = setup({
        deleteGoogleAsync: async (account) => {
          calls.push(String(account._id));
          return { ok: true };
        },
      });
      await s.u.retryGoogleAsync();
      assert.deepEqual(calls, [], 'not while the account is there');
      assert.equal(
        (await DeletedAccount.findById(user._id).lean()).google,
        'pending'
      );
      await Account.deleteOne({ _id: user._id });
      assert.deepEqual(await s.u.retryGoogleAsync(), { tried: 1, done: 1 });
      assert.deepEqual(calls, [String(user._id)]);
    }
  );
  await t.test(
    'a send already under way is waited for, inside the wait, so the DeleteReport comes last',
    async () => {
      const user = await linkedUser(['Amazon'], 1);
      const order = [];
      let asked = null;
      // The send under way settles after 400 ms: the DeleteReport follows it
      const settles = setup({
        waitMs: 3000,
        callMs: 500,
        callMinMs: 300,
        forgetQueuedAsync: async (account, ms) => {
          asked = ms;
          await new Promise((r) => setTimeout(r, 400));
          order.push('earlier send settled');
          return { idle: true, deleted: [] };
        },
        sendAlexaAsync: async () => {
          order.push('DeleteReport');
          return { ok: true };
        },
      });
      assert.equal((await settles.u.tellAsync(user)).alexa, 'sent');
      assert.deepEqual(order, ['earlier send settled', 'DeleteReport']);
      assert.ok(asked > 1500, 'waits up to the wait less one try: ' + asked);
      // Still under way when a try must start: no DeleteReport, no Home Graph call
      const both = await linkedUser(['Amazon', 'Google'], 1);
      const calls = [];
      const stuck = setup({
        waitMs: 1200,
        callMs: 300,
        callMinMs: 300,
        forgetQueuedAsync: async (account, ms) => {
          await new Promise((r) => setTimeout(r, ms));
          return { idle: false, deleted: [] };
        },
        sendAlexaAsync: async () => {
          calls.push('alexa');
          return { ok: true };
        },
        deleteGoogleAsync: async () => {
          calls.push('google');
          return { ok: true, outcome: 'deleted' };
        },
      });
      const started = Date.now();
      assert.deepEqual(await stuck.u.tellAsync(both), {
        alexa: 'waiting',
        google: 'waiting',
      });
      assert.ok(Date.now() - started < 1200, 'inside the wait');
      assert.deepEqual(calls, []);
    }
  );
};
