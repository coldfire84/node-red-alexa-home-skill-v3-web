'use strict';
// Alexa state reports (ChangeReport) under load: a few sent at once, the
// latest waiting per endpoint, and a throttled gateway slows every event,
// not just the one it refused (services/state-report-queue.js and the
// shared throttle in services/alexa-gateway.js).
const assert = require('assert/strict');
const path = require('path');
const platformFakes = require('../platform-fakes');

module.exports = async (t, { fixtures, SRC }) => {
  const fakes = platformFakes(SRC);
  const funcAlexa = require(path.join(SRC, 'services', 'func-alexa'));
  const queue = require(path.join(SRC, 'services', 'state-report-queue'));
  const AlexaAuth = fixtures.model('alexa-auth');
  const { Account } = fixtures;
  const HOUR = 60 * 60 * 1000;
  const CONCURRENCY = 8;

  async function linked() {
    const user = await fixtures.createUser({ country: 'GB' });
    await Account.updateOne({ _id: user._id }, { $addToSet: { activeServices: 'Amazon' } });
    const grant = await AlexaAuth.AlexaAuthGrantCode.create({ user: user._id, code: 'grant-' + user._id, region: 'EU' });
    await AlexaAuth.AlexaAuthRefreshToken.create({ user: user._id, token: 'Atzr|stored-' + user._id });
    await AlexaAuth.AlexaAuthAccessToken.create({
      user: user._id,
      grant: grant._id,
      token: 'Atza|stored-' + user._id,
      expires: new Date(Date.now() + HOUR),
    });
    return Account.findById(user._id);
  }
  const report = (endpointId, power) =>
    funcAlexa.buildChangeReport({ endpointId }, [
      { namespace: 'Alexa.PowerController', name: 'powerState', value: power, timeOfSample: new Date().toISOString(), uncertaintyInMilliseconds: 0 },
    ]);
  const sent = () => fakes.calls.filter((c) => c.url === fakes.GATEWAY.EU);
  const tick = () => new Promise((resolve) => setTimeout(resolve, 20));

  // Gateway answers held until released, counting how many are open at once.
  // Once released, it stays released: reports the queue sends later (after
  // its own database reads, which can take longer than a tick on a busy
  // machine) are answered at once instead of waiting for a release that
  // never comes.
  let current;
  function heldGateway() {
    let open = 0;
    let most = 0;
    let released = false;
    const releases = [];
    fakes.on(fakes.GATEWAY.EU, () => {
      open += 1;
      most = Math.max(most, open);
      if (released) {
        open -= 1;
        return Promise.resolve({ status: 202, data: '' });
      }
      return new Promise((resolve) => releases.push(() => { open -= 1; resolve({ status: 202, data: '' }); }));
    });
    return (current = {
      most: () => most,
      releaseAll: async () => {
        released = true;
        while (releases.length || open) {
          releases.splice(0).forEach((release) => release());
          await tick();
        }
      },
    });
  }

  async function withFakes(fn) {
    fakes.install();
    current = undefined;
    try {
      await fn();
    } finally {
      // A failed test leaves no request waiting for the next one
      if (current) await current.releaseAll();
      fakes.restore();
    }
  }

  await t.test('no more than ' + CONCURRENCY + ' state reports are sent at once', async () => {
    await withFakes(async () => {
      const user = await linked();
      const gateway = heldGateway();
      const results = Array.from({ length: 30 }, (_, i) => funcAlexa.sendStateAsync(user, report(1000 + i, 'ON')));
      for (let i = 0; i < 5; i++) await tick();
      assert.equal(sent().length, CONCURRENCY, 'the rest wait');
      await gateway.releaseAll();
      const outcomes = (await Promise.all(results)).map((r) => r.outcome);
      assert.ok(outcomes.every((o) => o === 'accepted'));
      assert.equal(sent().length, 30);
      assert.ok(gateway.most() <= CONCURRENCY);
    });
  });

  await t.test('only the latest waiting state report per endpoint is sent', async () => {
    await withFakes(async () => {
      const user = await linked();
      const gateway = heldGateway();
      // Fill every slot, then queue three reports for one endpoint
      const busy = Array.from({ length: CONCURRENCY }, (_, i) => funcAlexa.sendStateAsync(user, report(2000 + i, 'ON')));
      for (let i = 0; i < 3; i++) await tick();
      const queued = ['ON', 'OFF', 'ON'].map((power) => funcAlexa.sendStateAsync(user, report(3000, power)));
      await gateway.releaseAll();
      await Promise.all(busy);
      assert.deepEqual((await Promise.all(queued)).map((r) => r.outcome), ['superseded', 'superseded', 'accepted']);
      const forEndpoint = sent().filter((c) => c.data.event.endpoint.endpointId === '3000');
      assert.equal(forEndpoint.length, 1);
      assert.equal(forEndpoint[0].data.event.payload.change.properties[0].value, 'ON');
    });
  });

  await t.test('after a 429 other state reports wait the same delay before their first send', async () => {
    await withFakes(async () => {
      const user = await linked();
      fakes.on(fakes.GATEWAY.EU, [{ status: 429, data: {} }, { status: 202, data: '' }]);
      assert.equal((await funcAlexa.sendStateAsync(user, report(4000, 'ON'))).outcome, 'accepted');
      assert.equal(fakes.sleeps.length, 1, 'one resend delay');
      // The clock has not moved (the test sleeps return at once): still throttled
      assert.equal((await funcAlexa.sendStateAsync(user, report(4001, 'ON'))).outcome, 'accepted');
      assert.equal(fakes.sleeps.length, 2, 'the next report waited too');
      assert.ok(fakes.sleeps[1] > 0 && fakes.sleeps[1] <= fakes.sleeps[0]);
    });
  });

  await t.test('a report for an endpoint waits while one for the same endpoint is being sent', async () => {
    await withFakes(async () => {
      const user = await linked();
      const gateway = heldGateway();
      const first = funcAlexa.sendStateAsync(user, report(5000, 'ON'));
      for (let i = 0; i < 3; i++) await tick();
      const second = funcAlexa.sendStateAsync(user, report(5000, 'OFF'));
      for (let i = 0; i < 3; i++) await tick();
      assert.equal(sent().length, 1, 'slots are free, but the endpoint is busy');
      await gateway.releaseAll();
      assert.deepEqual([(await first).outcome, (await second).outcome], ['accepted', 'accepted']);
      assert.deepEqual(sent().map((c) => c.data.event.payload.change.properties[0].value), ['ON', 'OFF'], 'in order');
      assert.ok(gateway.most() <= 1);
    });
  });

  await t.test('reports waiting are capped: over the limit the oldest is dropped and counted', async () => {
    const maxWaiting = queue.options.maxWaiting;
    queue.options.maxWaiting = 3;
    const dropped = queue.stats.dropped;
    try {
      await withFakes(async () => {
        const user = await linked();
        const gateway = heldGateway();
        const busy = Array.from({ length: CONCURRENCY }, (_, i) => funcAlexa.sendStateAsync(user, report(6000 + i, 'ON')));
        for (let i = 0; i < 3; i++) await tick();
        const queued = Array.from({ length: 5 }, (_, i) => funcAlexa.sendStateAsync(user, report(7000 + i, 'ON')));
        assert.equal(queue.pending().waiting, 3);
        await gateway.releaseAll();
        await Promise.all(busy);
        assert.deepEqual((await Promise.all(queued)).map((r) => r.outcome), ['dropped', 'dropped', 'accepted', 'accepted', 'accepted']);
        assert.equal(queue.stats.dropped - dropped, 2);
        assert.equal(sent().length, CONCURRENCY + 3);
      });
    } finally {
      queue.options.maxWaiting = maxWaiting;
    }
  });
};
