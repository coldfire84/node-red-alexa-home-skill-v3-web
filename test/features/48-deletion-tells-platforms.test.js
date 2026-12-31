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
    const s = { alexa: [], google: [], sleeps: [] };
    s.u = createPlatformUnlink(
      Object.assign(
        {
          sendAlexaAsync: async (account, ids) => {
            s.alexa.push(ids.map(String).sort());
            return { ok: true };
          },
          deleteGoogleAsync: async (account) => {
            s.google.push(String(account._id));
            return { ok: true, outcome: 'deleted' };
          },
          googleConfigured: () => true,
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
    'a failure is tried 3 times; a call that hangs does not hold the deletion',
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
      assert.equal(tries, 3);
      assert.deepEqual(s.sleeps, [1000, 2000, 1000, 2000]);
      const hang = setup({
        waitMs: 50,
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
};
