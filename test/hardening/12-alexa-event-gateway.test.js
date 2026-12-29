'use strict';
// The Alexa event gateway: AcceptGrant exchanges the code before answering,
// one grant and token record per account, updated in place, everything that
// changes it in the account's queue, the customer's region, and gateway
// errors handled as Amazon's error table says.
// Amazon is replaced by fakes (test/platform-fakes.js).
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');
const platformFakes = require('../platform-fakes');

module.exports = async (t, { app, fixtures, SRC }) => {
  const fakes = platformFakes(SRC);
  const gateway = require(path.join(SRC, 'services', 'alexa-gateway'));
  const region = require(path.join(SRC, 'services', 'alexa-region'));
  const AlexaAuth = fixtures.model('alexa-auth');
  const { Account } = fixtures;
  const HOUR = 60 * 60 * 1000;

  /** Give an account stored event gateway access, as after AcceptGrant. */
  async function linkAmazon(user, { grantRegion, accessExpiresInMs = HOUR, country } = {}) {
    if (country) await Account.updateOne({ _id: user._id }, { $set: { country } });
    await Account.updateOne({ _id: user._id }, { $addToSet: { activeServices: 'Amazon' } });
    const grant = await AlexaAuth.AlexaAuthGrantCode.create({
      user: user._id,
      code: 'grant-' + user._id,
      region: grantRegion,
    });
    await AlexaAuth.AlexaAuthRefreshToken.create({ user: user._id, token: 'Atzr|stored-' + user._id });
    await AlexaAuth.AlexaAuthAccessToken.create({
      user: user._id,
      grant: grant._id,
      token: 'Atza|stored-' + user._id,
      expires: new Date(Date.now() + accessExpiresInMs),
    });
    return Account.findById(user._id);
  }
  const counts = async (user) => ({
    grants: await AlexaAuth.AlexaAuthGrantCode.countDocuments({ user: user._id }),
    refresh: await AlexaAuth.AlexaAuthRefreshToken.countDocuments({ user: user._id }),
    access: await AlexaAuth.AlexaAuthAccessToken.countDocuments({ user: user._id }),
  });
  const services = async (user) => (await Account.findById(user._id)).activeServices;
  /** Wait (up to 2 s) until check() resolves true. */
  async function eventually(check) {
    for (let i = 0; i < 100; i++) {
      if (await check()) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.fail('not reached in time');
  }
  const changeReport = (token) => ({
    event: {
      header: { namespace: 'Alexa', name: 'ChangeReport', payloadVersion: '3', messageId: 'm-1' },
      endpoint: { scope: { type: 'BearerToken', token }, endpointId: '1' },
      payload: {},
    },
  });
  const gatewayCalls = () => fakes.calls.filter((c) => c.url.endsWith('/v3/events'));
  const lwaCalls = () => fakes.calls.filter((c) => c.url === fakes.LWA);

  async function withFakes(fn, options) {
    // Grant codes are unique (as Amazon's are); the tests reuse a few names
    await AlexaAuth.AlexaAuthGrantCode.deleteMany({ code: { $not: /^grant-/ } });
    fakes.install(options);
    try {
      await fn();
    } finally {
      fakes.restore();
    }
  }

  await t.test('region: Amazon\'s country tables, with North America for every other country', async () => {
    const expected = {
      // Smart home table, by locale country or by name
      GB: 'EU', DE: 'EU', FR: 'EU', IT: 'EU', ES: 'EU', NL: 'EU', IN: 'EU', BE: 'EU', LU: 'EU', CH: 'EU',
      JP: 'FE', AU: 'FE',
      US: 'NA', CA: 'NA', MX: 'NA', BR: 'NA', SA: 'NA',
      DK: 'NA', FI: 'NA', NO: 'NA', PL: 'NA', PT: 'NA', SE: 'NA', TR: 'NA',
      AR: 'NA', CL: 'NA', CO: 'NA', CR: 'NA', PE: 'NA', ID: 'NA', MY: 'NA', PH: 'NA', SG: 'NA', KR: 'NA',
      // Not named there: by the Amazon site the country uses
      IE: 'EU', AT: 'EU', LI: 'EU', GR: 'EU', CZ: 'EU', UA: 'EU', NZ: 'FE',
      // Every other country
      ZA: 'NA', AE: 'NA', AQ: 'NA',
    };
    for (const [country, alexaRegion] of Object.entries(expected)) {
      assert.equal(region.regionFromCountry(country), alexaRegion, country);
    }
    assert.equal(region.regionFromCountry('gb'), 'EU');
    assert.equal(region.regionFromCountry(undefined), 'NA');
    assert.equal(region.regionFromLambdaRegion('eu-west-1'), 'EU');
    assert.equal(region.regionFromLambdaRegion('us-east-1'), 'NA');
    assert.equal(region.regionFromLambdaRegion('us-west-2'), 'FE');
    assert.equal(region.regionFromLambdaRegion('ap-south-1'), undefined);
    assert.equal(region.gatewayUrl('FE'), fakes.GATEWAY.FE);
    // An account: by its country, else the continent 0.54 stored
    assert.equal(region.regionForAccount({ country: 'IE', region: 'Americas' }), 'EU');
    assert.equal(region.regionForAccount({ region: 'Oceania' }), 'FE');
    assert.equal(region.regionForAccount({ region: 'Europe' }), 'EU');
    assert.equal(region.regionForAccount({}), 'NA');
  });

  await t.test('AcceptGrant answers success only after the code exchange, and marks Amazon active', async () => {
    await withFakes(async () => {
      fakes.on(fakes.LWA, fakes.lwaTokens());
      const user = await fixtures.createUser();
      const token = await fixtures.bearerToken(user);
      const res = await request(app)
        .post('/api/v1/authorization')
        .set('Authorization', 'Bearer ' + token)
        .send({
          directive: {
            header: { namespace: 'Alexa.Authorization', name: 'AcceptGrant', messageId: 'ag-1', payloadVersion: '3' },
            payload: { grant: { type: 'OAuth2.AuthorizationCode', code: 'code-1' }, grantee: { type: 'BearerToken', token } },
          },
          awsRegion: 'us-west-2',
        });
      assert.equal(res.body.event.header.name, 'AcceptGrant.Response');
      assert.equal(lwaCalls().length, 1);
      const form = fakes.lwaForm(lwaCalls()[0]);
      assert.equal(form.grant_type, 'authorization_code');
      assert.equal(form.code, 'code-1');
      assert.deepEqual(await counts(user), { grants: 1, refresh: 1, access: 1 });
      const grant = await AlexaAuth.AlexaAuthGrantCode.findOne({ user: user._id });
      assert.equal(grant.region, 'FE');
      assert.ok((await services(user)).includes('Amazon'));
    });
  });

  await t.test('a refused or unanswered exchange is reported to Alexa and keeps the stored tokens', async () => {
    await withFakes(async () => {
      const user = await linkAmazon(await fixtures.createUser());
      const token = await fixtures.bearerToken(user);
      const body = {
        directive: {
          header: { namespace: 'Alexa.Authorization', name: 'AcceptGrant', messageId: 'ag-2', payloadVersion: '3' },
          payload: { grant: { type: 'OAuth2.AuthorizationCode', code: 'bad-code' }, grantee: { type: 'BearerToken', token } },
        },
      };
      for (const answer of [{ status: 400, data: { error: 'invalid_grant' } }, { reject: 'ETIMEDOUT' }]) {
        fakes.on(fakes.LWA, answer);
        const res = await request(app).post('/api/v1/authorization').set('Authorization', 'Bearer ' + token).send(body);
        assert.equal(res.body.event.header.name, 'ErrorResponse');
        assert.equal(res.body.event.payload.type, 'ACCEPT_GRANT_FAILED');
        assert.match(res.body.event.payload.message, /^Failed to handle the AcceptGrant directive because /);
      }
      assert.deepEqual(await counts(user), { grants: 1, refresh: 1, access: 1 });
    });
  });

  await t.test('without Login with Amazon credentials AcceptGrant succeeds without an exchange, with one start-up warning', async () => {
    await withFakes(async () => {
      const user = await fixtures.createUser();
      const token = await fixtures.bearerToken(user);
      const res = await request(app)
        .post('/api/v1/authorization')
        .set('Authorization', 'Bearer ' + token)
        .send({
          directive: {
            header: { namespace: 'Alexa.Authorization', name: 'AcceptGrant', messageId: 'ag-3', payloadVersion: '3' },
            payload: { grant: { type: 'OAuth2.AuthorizationCode', code: 'code-3' }, grantee: { type: 'BearerToken', token } },
          },
        });
      assert.equal(res.body.event.header.name, 'AcceptGrant.Response');
      assert.equal(lwaCalls().length, 0, 'nothing exchanged');
      assert.deepEqual(await counts(user), { grants: 0, refresh: 0, access: 0 });
      // The start-up warning is logged once
      const logger = require(path.join(SRC, 'loaders', 'logger'));
      const warnings = [];
      const original = logger.log;
      logger.log = function (level, message) {
        if (level === 'warn' && /ALEXA_CLIENTID/.test(message)) warnings.push(message);
        return original.apply(this, arguments);
      };
      try {
        assert.equal(gateway.warnIfNotConfigured(), false);
        gateway.warnIfNotConfigured();
      } finally {
        logger.log = original;
      }
      assert.ok(warnings.length <= 1, 'at most once per process (it may already have been logged at start-up)');
    }, { alexaCredentials: false });
    fakes.install();
    try {
      assert.equal(gateway.warnIfNotConfigured(), true);
    } finally {
      fakes.restore();
    }
  });

  await t.test('a new AcceptGrant updates the one grant and token record; a replayed code is not exchanged again; a failed write never becomes a success', async () => {
    await withFakes(async () => {
      const user = await linkAmazon(await fixtures.createUser(), { grantRegion: 'FE' });
      const token = await fixtures.bearerToken(user);
      const send = (code) =>
        request(app)
          .post('/api/v1/authorization')
          .set('Authorization', 'Bearer ' + token)
          .send({
            directive: {
              header: { namespace: 'Alexa.Authorization', name: 'AcceptGrant', messageId: 'ag-' + code, payloadVersion: '3' },
              payload: { grant: { type: 'OAuth2.AuthorizationCode', code }, grantee: { type: 'BearerToken', token } },
            },
          });
      const storedCode = async () => (await AlexaAuth.AlexaAuthGrantCode.findOne({ user: user._id })).code;
      const answer = fakes.lwaTokens();
      fakes.on(fakes.LWA, answer);
      assert.equal((await send('relink-1')).body.event.header.name, 'AcceptGrant.Response');
      assert.deepEqual(await counts(user), { grants: 1, refresh: 1, access: 1 });
      const grant = await AlexaAuth.AlexaAuthGrantCode.findOne({ user: user._id });
      assert.equal(grant.code, 'relink-1');
      assert.equal(grant.region, undefined, 'no region reported: the old one is not kept');
      await assertTokens(user, answer);
      // Alexa sends the same AcceptGrant again: success, no second exchange
      assert.equal((await send('relink-1')).body.event.header.name, 'AcceptGrant.Response');
      assert.equal(lwaCalls().length, 1);
      await assertTokens(user, answer);
      // The refresh or access token write fails: the AcceptGrant fails and
      // the code is not stored, so the same code again is exchanged again
      // (Amazon refuses a used code), never answered success
      for (const Model of [AlexaAuth.AlexaAuthRefreshToken, AlexaAuth.AlexaAuthAccessToken]) {
        const code = 'relink-2-' + Model.modelName;
        let exchanges = 0;
        lwaByGrantType({ [code]: () => (exchanges++ === 0 ? fakes.lwaTokens() : { status: 400, data: { error: 'invalid_grant' } }) });
        const original = Model.updateOne;
        Model.updateOne = () => {
          throw new Error('write failed');
        };
        try {
          assert.equal((await send(code)).body.event.payload.type, 'ACCEPT_GRANT_FAILED', Model.modelName);
        } finally {
          Model.updateOne = original;
        }
        assert.equal(await storedCode(), 'relink-1', Model.modelName + ': the code is written last');
        assert.equal((await send(code)).body.event.payload.type, 'ACCEPT_GRANT_FAILED', Model.modelName + ': replay');
        assert.equal(exchanges, 2, Model.modelName + ': exchanged again');
        assert.deepEqual(await counts(user), { grants: 1, refresh: 1, access: 1 });
        assert.ok(await gateway.getAccessTokenAsync(user), Model.modelName + ': a usable token is left');
      }
    });
  });

  await t.test('the same AcceptGrant twice at once is exchanged once and both succeed; a replay queued behind an unlink does not mark Amazon active', async () => {
    await withFakes(async () => {
      const user = await fixtures.createUser();
      const exchange = fakes.held();
      const fresh = fakes.lwaTokens();
      lwaByGrantType({ twice: exchange.reply });
      const first = gateway.acceptGrantAsync(user, 'twice');
      const second = gateway.acceptGrantAsync(user, 'twice');
      await exchange.arrived;
      exchange.release(fresh);
      assert.deepEqual([(await first).ok, (await second).ok], [true, true]);
      assert.equal(lwaCalls().length, 1, 'one exchange');
      await assertLinkedWith(user, 'twice', fresh);
      // Unlink, with the same AcceptGrant sent again right behind it
      lwaByGrantType({ twice: { status: 400, data: { error: 'invalid_grant' } } });
      const unlinking = gateway.unlinkAsync(user);
      const replay = gateway.acceptGrantAsync(user, 'twice');
      await unlinking;
      assert.equal((await replay).ok, false, 'the code is gone: exchanged again and refused');
      assert.deepEqual(await counts(user), { grants: 0, refresh: 0, access: 0 });
      assert.ok(!(await services(user)).includes('Amazon'));
    });
  });

  await t.test('concurrent callers share one refresh; the rotated refresh token and only the new access token are kept', async () => {
    await withFakes(async () => {
      const user = await linkAmazon(await fixtures.createUser(), { accessExpiresInMs: -HOUR });
      const answer = fakes.lwaTokens();
      fakes.on(fakes.LWA, async () => {
        await new Promise((resolve) => setTimeout(resolve, 30));
        return answer;
      });
      const tokens = await Promise.all([1, 2, 3, 4, 5].map(() => gateway.getAccessTokenAsync(user)));
      assert.equal(lwaCalls().length, 1, 'one refresh');
      assert.equal(fakes.lwaForm(lwaCalls()[0]).grant_type, 'refresh_token');
      assert.ok(tokens.every((a) => a && a.token === answer.data.access_token));
      const refresh = await AlexaAuth.AlexaAuthRefreshToken.find({ user: user._id });
      assert.deepEqual(refresh.map((r) => r.token), [answer.data.refresh_token]);
      const access = await AlexaAuth.AlexaAuthAccessToken.find({ user: user._id });
      assert.deepEqual(access.map((a) => a.token), [answer.data.access_token]);
      // A valid stored token is used without a refresh
      await gateway.getAccessTokenAsync(user);
      assert.equal(lwaCalls().length, 1);
    });
  });

  await t.test('a refused refresh (invalid_grant) deletes the link\'s grant and tokens and unlinks that account only', async () => {
    await withFakes(async () => {
      const user = await linkAmazon(await fixtures.createUser(), { accessExpiresInMs: -HOUR });
      const other = await linkAmazon(await fixtures.createUser(), { accessExpiresInMs: -HOUR });
      fakes.on(fakes.LWA, { status: 400, data: { error: 'invalid_grant', error_description: 'revoked' } });
      assert.equal(await gateway.getAccessTokenAsync(user), undefined);
      assert.deepEqual(await counts(user), { grants: 0, refresh: 0, access: 0 });
      assert.ok(!(await services(user)).includes('Amazon'));
      assert.deepEqual(await counts(other), { grants: 1, refresh: 1, access: 1 });
      assert.ok((await services(other)).includes('Amazon'));
    });
  });

  await t.test('other refresh failures change nothing', async () => {
    await withFakes(async () => {
      const user = await linkAmazon(await fixtures.createUser(), { accessExpiresInMs: -HOUR });
      fakes.on(fakes.LWA, [{ status: 500, data: {} }, { reject: 'ECONNRESET' }]);
      assert.equal(await gateway.getAccessTokenAsync(user), undefined);
      assert.equal(await gateway.getAccessTokenAsync(user), undefined);
      assert.deepEqual(await counts(user), { grants: 1, refresh: 1, access: 1 });
      assert.ok((await services(user)).includes('Amazon'));
    });
  });

  await t.test('events go to the gateway of the grant\'s region, or the country\'s', async () => {
    await withFakes(async () => {
      fakes.on('https://api', { status: 202, data: '' });
      const fe = await linkAmazon(await fixtures.createUser(), { grantRegion: 'FE', country: 'GB' });
      const gb = await linkAmazon(await fixtures.createUser(), { country: 'GB' });
      const us = await linkAmazon(await fixtures.createUser(), { country: 'US' });
      for (const user of [fe, gb, us]) assert.equal((await gateway.sendEventAsync(user, changeReport)).ok, true);
      assert.deepEqual(gatewayCalls().map((c) => c.url), [fakes.GATEWAY.FE, fakes.GATEWAY.EU, fakes.GATEWAY.NA]);
      const call = gatewayCalls()[0];
      assert.equal(call.options.headers.Authorization, 'Bearer Atza|stored-' + fe._id);
      assert.equal(call.data.event.endpoint.scope.token, 'Atza|stored-' + fe._id);
    });
  });

  await t.test('401: refresh the token once and resend', async () => {
    await withFakes(async () => {
      const user = await linkAmazon(await fixtures.createUser());
      const tokens = fakes.lwaTokens();
      fakes.on(fakes.LWA, tokens);
      fakes.on(fakes.GATEWAY.EU, [fakes.gatewayError(401, 'INVALID_ACCESS_TOKEN_EXCEPTION'), { status: 202, data: '' }]);
      const result = await gateway.sendEventAsync(user, changeReport);
      assert.equal(result.ok, true);
      assert.equal(lwaCalls().length, 1);
      assert.equal(gatewayCalls()[1].data.event.endpoint.scope.token, tokens.data.access_token);

      // A second 401 is not retried again
      fakes.on(fakes.GATEWAY.EU, fakes.gatewayError(401, 'INVALID_ACCESS_TOKEN_EXCEPTION'));
      fakes.calls.length = 0;
      const again = await gateway.sendEventAsync(user, changeReport);
      assert.equal(again.ok, false);
      assert.equal(gatewayCalls().length, 2);
    });
  });

  await t.test('429, 500, 503 and no answer: up to three resends, at least a second apart, with backoff', async () => {
    await withFakes(async () => {
      const user = await linkAmazon(await fixtures.createUser());
      fakes.on(fakes.GATEWAY.EU, [fakes.gatewayError(429, 'THROTTLING_EXCEPTION'), { reject: 'ETIMEDOUT' }, { status: 202, data: '' }]);
      assert.equal((await gateway.sendEventAsync(user, changeReport)).ok, true);
      assert.equal(gatewayCalls().length, 3);

      fakes.calls.length = 0;
      fakes.sleeps.length = 0;
      // The pause the 429 set for other events (39-state-report-limits) is over
      if (gateway.throttle) gateway.throttle.until = 0;
      fakes.on(fakes.GATEWAY.EU, [fakes.gatewayError(500, 'INTERNAL_SERVICE_EXCEPTION'), fakes.gatewayError(503, 'SERVICE_UNAVAILABLE_EXCEPTION')]);
      const result = await gateway.sendEventAsync(user, changeReport);
      assert.equal(result.ok, false);
      assert.equal(result.outcome, 'gave-up');
      assert.equal(gatewayCalls().length, 4, 'the first send and three resends');
      assert.equal(fakes.sleeps.length, 3);
      assert.ok(fakes.sleeps.every((ms) => ms >= 1000));
      assert.ok(fakes.sleeps[2] > fakes.sleeps[0], 'backoff grows');
      assert.ok((await services(user)).includes('Amazon'));
    });
  });

  await t.test('SKILL_DISABLED unlinks that account only', async () => {
    await withFakes(async () => {
      const user = await linkAmazon(await fixtures.createUser());
      const other = await linkAmazon(await fixtures.createUser());
      fakes.on(fakes.GATEWAY.EU, fakes.gatewayError(403, 'SKILL_DISABLED_EXCEPTION'));
      const result = await gateway.sendEventAsync(user, changeReport);
      assert.equal(result.outcome, 'unlinked');
      assert.equal(gatewayCalls().length, 1, 'not retried');
      assert.deepEqual(await counts(user), { grants: 0, refresh: 0, access: 0 }, 'the grant and all tokens are deleted');
      assert.ok(!(await services(user)).includes('Amazon'));
      assert.deepEqual(await counts(other), { grants: 1, refresh: 1, access: 1 });
    });
  });

  await t.test('SKILL_NEVER_ENABLED: the other gateways are tried once each; the one that accepts is saved and used from then on, also after a restart', async () => {
    await withFakes(async () => {
      // Norway is North America in the country table, but this customer
      // registered with amazon.co.uk, so the skill is enabled in Europe
      const user = await linkAmazon(await fixtures.createUser(), { country: 'NO' });
      fakes.on(fakes.GATEWAY.NA, fakes.gatewayError(403, 'SKILL_NEVER_ENABLED_EXCEPTION'));
      fakes.on(fakes.GATEWAY.EU, { status: 202, data: '' });
      const learned = gateway.stats.regionsLearned;
      const result = await gateway.sendEventAsync(user, changeReport);
      assert.equal(result.ok, true);
      assert.equal(result.outcome, 'accepted');
      assert.deepEqual(gatewayCalls().map((c) => c.url), [fakes.GATEWAY.NA, fakes.GATEWAY.EU]);
      assert.equal(gatewayCalls()[1].data.event.endpoint.scope.token, 'Atza|stored-' + user._id, 'the same token');
      assert.equal((await AlexaAuth.AlexaAuthGrantCode.findOne({ user: user._id })).region, 'EU');
      assert.equal(gateway.stats.regionsLearned, learned + 1);
      assert.equal(lwaCalls().length, 0);

      // The next event goes straight to Europe
      fakes.calls.length = 0;
      assert.equal((await gateway.sendEventAsync(user, changeReport)).ok, true);
      assert.deepEqual(gatewayCalls().map((c) => c.url), [fakes.GATEWAY.EU]);

      // A restarted app (a fresh module) reads the saved region
      const file = require.resolve(path.join(SRC, 'services', 'alexa-gateway'));
      const cached = require.cache[file];
      delete require.cache[file];
      try {
        const restarted = require(file);
        assert.notEqual(restarted, gateway);
        fakes.calls.length = 0;
        assert.equal((await restarted.sendEventAsync(user, changeReport)).ok, true);
        assert.deepEqual(gatewayCalls().map((c) => c.url), [fakes.GATEWAY.EU]);
      } finally {
        require.cache[file] = cached;
      }
    });
  });

  await t.test('SKILL_NEVER_ENABLED everywhere is logged and counted: each gateway is tried once, in a fixed order, and nothing is unlinked', async () => {
    await withFakes(async () => {
      fakes.on('https://api', fakes.gatewayError(403, 'SKILL_NEVER_ENABLED_EXCEPTION'));
      const before = gateway.stats.neverEnabled;
      for (const [options, order] of [
        [{ country: 'GB' }, ['EU', 'NA', 'FE']],
        [{ grantRegion: 'FE' }, ['FE', 'NA', 'EU']],
      ]) {
        fakes.calls.length = 0;
        const user = await linkAmazon(await fixtures.createUser(), options);
        assert.equal((await gateway.sendEventAsync(user, changeReport)).outcome, 'never-enabled');
        assert.deepEqual(gatewayCalls().map((c) => c.url), order.map((r) => fakes.GATEWAY[r]), 'one try per gateway');
        assert.deepEqual(await counts(user), { grants: 1, refresh: 1, access: 1 });
        assert.equal((await AlexaAuth.AlexaAuthGrantCode.findOne({ user: user._id })).region, options.grantRegion, 'no region saved');
        assert.ok((await services(user)).includes('Amazon'));
      }
      assert.equal(gateway.stats.neverEnabled, before + 2);
      assert.equal(lwaCalls().length, 0);
    });
  });

  await t.test('a gateway tried after SKILL_NEVER_ENABLED never unlinks or refreshes, whatever it answers', async () => {
    await withFakes(async () => {
      const user = await linkAmazon(await fixtures.createUser(), { country: 'US' });
      fakes.on(fakes.LWA, fakes.lwaTokens());
      fakes.on(fakes.GATEWAY.NA, fakes.gatewayError(403, 'SKILL_NEVER_ENABLED_EXCEPTION'));
      fakes.on(fakes.GATEWAY.EU, fakes.gatewayError(403, 'SKILL_DISABLED_EXCEPTION'));
      fakes.on(fakes.GATEWAY.FE, fakes.gatewayError(401, 'INVALID_ACCESS_TOKEN_EXCEPTION'));
      const refused = gateway.stats.regionTriesRefused;
      const unlinked = gateway.stats.unlinked;
      assert.equal((await gateway.sendEventAsync(user, changeReport)).outcome, 'never-enabled');
      assert.equal(gatewayCalls().length, 3, 'no resends');
      assert.equal(lwaCalls().length, 0, 'no refresh');
      assert.deepEqual(await counts(user), { grants: 1, refresh: 1, access: 1 });
      assert.equal((await AlexaAuth.AlexaAuthAccessToken.findOne({ user: user._id })).token, 'Atza|stored-' + user._id);
      assert.ok((await services(user)).includes('Amazon'));
      assert.equal(gateway.stats.regionTriesRefused, refused + 2);
      assert.equal(gateway.stats.unlinked, unlinked);
    });
  });

  await t.test('trying other gateways stops if the stored token changes, and runs in the account\'s queue', async () => {
    await withFakes(async () => {
      const user = await linkAmazon(await fixtures.createUser(), { country: 'US' });
      fakes.on(fakes.GATEWAY.NA, fakes.gatewayError(403, 'SKILL_NEVER_ENABLED_EXCEPTION'));
      fakes.on(fakes.GATEWAY.EU, async () => {
        await AlexaAuth.AlexaAuthAccessToken.updateOne({ user: user._id }, { $set: { token: 'Atza|replaced' } });
        return fakes.gatewayError(403, 'SKILL_NEVER_ENABLED_EXCEPTION');
      });
      fakes.on(fakes.GATEWAY.FE, { status: 202, data: '' });
      assert.equal((await gateway.sendEventAsync(user, changeReport)).outcome, 'never-enabled');
      assert.deepEqual(gatewayCalls().map((c) => c.url), [fakes.GATEWAY.NA, fakes.GATEWAY.EU], 'Far East not tried with the old token');
      assert.equal((await AlexaAuth.AlexaAuthGrantCode.findOne({ user: user._id })).region, undefined);

      // A relink while a gateway is being tried waits for it, and its
      // reported region wins
      const other = await linkAmazon(await fixtures.createUser(), { country: 'US' });
      fakes.calls.length = 0;
      const euTry = fakes.held();
      fakes.on(fakes.GATEWAY.EU, euTry.reply);
      fakes.on(fakes.LWA, fakes.lwaTokens());
      const sending = gateway.sendEventAsync(other, changeReport);
      await euTry.arrived;
      const linking = gateway.acceptGrantAsync(other, 'relink-during-try', { region: 'FE' });
      await new Promise((resolve) => setTimeout(resolve, 20));
      assert.equal(lwaCalls().length, 0, 'the relink waits for the try');
      euTry.release({ status: 202, data: '' });
      assert.equal((await sending).ok, true);
      assert.equal((await linking).ok, true);
      assert.equal((await AlexaAuth.AlexaAuthGrantCode.findOne({ user: other._id })).region, 'FE');
    });
  });

  await t.test('a region that accepts but cannot be saved: the event still counts as delivered, and the failed save is counted', async () => {
    await withFakes(async () => {
      const user = await linkAmazon(await fixtures.createUser(), { country: 'NO' });
      fakes.on(fakes.GATEWAY.NA, fakes.gatewayError(403, 'SKILL_NEVER_ENABLED_EXCEPTION'));
      fakes.on(fakes.GATEWAY.EU, { status: 202, data: '' });
      const before = Object.assign({}, gateway.stats);
      const Grant = AlexaAuth.AlexaAuthGrantCode;
      const updateOne = Grant.updateOne;
      Grant.updateOne = () => {
        throw new Error('write failed');
      };
      let result;
      try {
        result = await gateway.sendEventAsync(user, changeReport);
      } finally {
        Grant.updateOne = updateOne;
      }
      assert.equal(result.ok, true);
      assert.equal(result.outcome, 'accepted');
      assert.equal(gatewayCalls().length, 2, 'not sent again');
      assert.equal(gateway.stats.sent, before.sent + 1);
      assert.equal(gateway.stats.failed, before.failed);
      assert.equal(gateway.stats.regionsLearned, before.regionsLearned, 'not counted as learned');
      assert.equal(gateway.stats.regionSaveFailures, before.regionSaveFailures + 1);
      assert.equal((await Grant.findOne({ user: user._id })).region, undefined);
    });
  });

  await t.test('any 2xx is accepted: a 204 from a gateway tried is saved and the last one skipped, and a 204 on a normal send is delivered', async () => {
    await withFakes(async () => {
      const user = await linkAmazon(await fixtures.createUser(), { country: 'US' });
      fakes.on(fakes.GATEWAY.NA, fakes.gatewayError(403, 'SKILL_NEVER_ENABLED_EXCEPTION'));
      fakes.on(fakes.GATEWAY.EU, { status: 204, data: '' });
      fakes.on(fakes.GATEWAY.FE, fakes.gatewayError(403, 'SKILL_NEVER_ENABLED_EXCEPTION'));
      const result = await gateway.sendEventAsync(user, changeReport);
      assert.equal(result.ok, true);
      assert.equal(result.status, 204);
      assert.deepEqual(gatewayCalls().map((c) => c.url), [fakes.GATEWAY.NA, fakes.GATEWAY.EU], 'the Far East is not tried');
      assert.equal((await AlexaAuth.AlexaAuthGrantCode.findOne({ user: user._id })).region, 'EU');
      fakes.calls.length = 0;
      const next = await gateway.sendEventAsync(user, changeReport);
      assert.equal(next.outcome, 'accepted');
      assert.deepEqual(gatewayCalls().map((c) => c.url), [fakes.GATEWAY.EU]);
    });
  });

  await t.test('our own mistakes (400, 413, missing permission) and 404s unlink nobody', async () => {
    await withFakes(async () => {
      const user = await linkAmazon(await fixtures.createUser());
      for (const [status, code] of [
        [400, 'INVALID_REQUEST_EXCEPTION'],
        [413, 'REQUEST_ENTITY_TOO_LARGE_EXCEPTION'],
        [403, 'INSUFFICIENT_PERMISSION_EXCEPTION'],
        [404, 'ACCOUNT_NOT_FOUND_EXCEPTION'],
        [404, 'SKILL_NOT_FOUND_EXCEPTION'],
      ]) {
        fakes.calls.length = 0;
        fakes.on(fakes.GATEWAY.EU, fakes.gatewayError(status, code));
        const result = await gateway.sendEventAsync(user, changeReport);
        assert.equal(result.outcome, 'refused', code);
        assert.equal(gatewayCalls().length, 1, code + ' is not retried');
      }
      assert.deepEqual(await counts(user), { grants: 1, refresh: 1, access: 1 });
      assert.ok((await services(user)).includes('Amazon'));
    });
  });

  await t.test('without Login with Amazon credentials nothing is sent', async () => {
    await withFakes(
      async () => {
        const user = await linkAmazon(await fixtures.createUser());
        const result = await gateway.sendEventAsync(user, changeReport);
        assert.equal(result.ok, false);
        assert.equal(fakes.calls.length, 0);
      },
      { alexaCredentials: false }
    );
  });

  /////////////////////////////////////////////////////////////////////////
  // Interleaving and rollback. One record per account, updated in place;
  // one web process writes it, and everything that changes an account's
  // link runs in its queue. Each case holds Amazon's answers (fakes.held)
  // to interleave the steps.
  /////////////////////////////////////////////////////////////////////////
  /** Route Login with Amazon calls by grant type: refresh or AcceptGrant. */
  function lwaByGrantType(answers) {
    fakes.on(fakes.LWA, (call) => {
      const form = fakes.lwaForm(call);
      const answer = form.grant_type === 'refresh_token' ? answers.refresh : answers[form.code];
      if (!answer) throw new Error('unexpected Login with Amazon call: ' + form.grant_type);
      return typeof answer === 'function' ? answer(call) : answer;
    });
  }
  /** The link made by AcceptGrant(code) answered with tokens is in place, and is the only one. */
  async function assertLinkedWith(user, code, tokens) {
    const grants = await AlexaAuth.AlexaAuthGrantCode.find({ user: user._id });
    assert.deepEqual(grants.map((g) => g.code), [code], 'grant');
    const refresh = await AlexaAuth.AlexaAuthRefreshToken.find({ user: user._id });
    assert.deepEqual(refresh.map((r) => r.token), [tokens.data.refresh_token], 'refresh token');
    const access = await AlexaAuth.AlexaAuthAccessToken.find({ user: user._id });
    assert.deepEqual(access.map((a) => a.token), [tokens.data.access_token], 'access token');
    assert.ok((await services(user)).includes('Amazon'), 'Amazon active');
    const before = lwaCalls().length;
    assert.equal((await gateway.getAccessTokenAsync(user)).token, tokens.data.access_token);
    assert.equal(lwaCalls().length, before, 'used without a refresh');
  }
  /** Only the given refresh and access tokens are stored for the account. */
  async function assertTokens(user, tokens) {
    const refresh = await AlexaAuth.AlexaAuthRefreshToken.find({ user: user._id });
    assert.deepEqual(refresh.map((r) => r.token), [tokens.data.refresh_token], 'refresh token');
    const access = await AlexaAuth.AlexaAuthAccessToken.find({ user: user._id });
    assert.deepEqual(access.map((a) => a.token), [tokens.data.access_token], 'access token');
  }
  const linkedOld = async (options) => linkAmazon(await fixtures.createUser(), Object.assign({ accessExpiresInMs: -HOUR }, options));
  await t.test('state and command requests after an unlink do not mark Amazon active again', async () => {
    await withFakes(async () => {
      const user = await linkAmazon(await fixtures.createUser());
      const token = await fixtures.bearerToken(user);
      fakes.on(fakes.GATEWAY.EU, fakes.gatewayError(403, 'SKILL_DISABLED_EXCEPTION'));
      assert.equal((await gateway.sendEventAsync(user, changeReport)).outcome, 'unlinked');
      await request(app).get('/api/v1/getstate/1').set('Authorization', 'Bearer ' + token);
      await request(app)
        .post('/api/v1/command2')
        .set('Authorization', 'Bearer ' + token)
        .send({ directive: { header: { namespace: 'Alexa.PowerController', name: 'TurnOn', messageId: 'c-1', payloadVersion: '3' }, endpoint: { endpointId: '1', scope: { type: 'BearerToken', token } }, payload: {} } });
      assert.ok(!(await services(user)).includes('Amazon'), 'still unlinked');
      // With a grant stored, the same requests mark Amazon active, as before
      const linked = await linkAmazon(await fixtures.createUser());
      await Account.updateOne({ _id: linked._id }, { $pull: { activeServices: 'Amazon' } });
      await request(app).get('/api/v1/getstate/1').set('Authorization', 'Bearer ' + (await fixtures.bearerToken(linked)));
      // In the background (see 38-commands-do-not-wait-for-alexa-tokens)
      await eventually(async () => (await services(linked)).includes('Amazon'));
    });
  });

  await t.test('a request marking Amazon active while an unlink runs leaves it unlinked', async () => {
    await withFakes(async () => {
      const user = await linkAmazon(await fixtures.createUser());
      const exists = AlexaAuth.AlexaAuthGrantCode.exists;
      let unlinking;
      AlexaAuth.AlexaAuthGrantCode.exists = async function () {
        const found = await exists.apply(this, arguments);
        AlexaAuth.AlexaAuthGrantCode.exists = exists;
        // The unlink starts after the grant was found: it waits its turn
        unlinking = gateway.unlinkAsync(user);
        await Promise.race([unlinking, new Promise((resolve) => setTimeout(resolve, 50))]);
        return found;
      };
      try {
        assert.equal(await gateway.markActiveIfLinkedAsync(user), true);
      } finally {
        AlexaAuth.AlexaAuthGrantCode.exists = exists;
      }
      await unlinking;
      assert.deepEqual(await counts(user), { grants: 0, refresh: 0, access: 0 });
      assert.ok(!(await services(user)).includes('Amazon'));
    });
  });

  await t.test('without Login with Amazon credentials state requests mark Amazon active, as before', async () => {
    await withFakes(
      async () => {
        const user = await fixtures.createUser();
        await request(app).get('/api/v1/getstate/1').set('Authorization', 'Bearer ' + (await fixtures.bearerToken(user)));
        await eventually(async () => (await services(user)).includes('Amazon'));
      },
      { alexaCredentials: false }
    );
  });

  await t.test('an unlink on this site during a refresh waits for it and then removes everything', async () => {
    await withFakes(async () => {
      const user = await linkedOld();
      const refresh = fakes.held();
      lwaByGrantType({ refresh: refresh.reply });
      const refreshing = gateway.getAccessTokenAsync(user);
      await refresh.arrived;
      const unlinking = gateway.unlinkAsync(user);
      refresh.release(fakes.lwaTokens());
      await Promise.all([refreshing, unlinking]);
      assert.deepEqual(await counts(user), { grants: 0, refresh: 0, access: 0 });
      assert.ok(!(await services(user)).includes('Amazon'));
      assert.equal(await gateway.getAccessTokenAsync(user), undefined);
    });
  });

  await t.test('401: a token another request already refreshed is used instead of refreshing again', async () => {
    await withFakes(async () => {
      const user = await linkAmazon(await fixtures.createUser());
      const stored = 'Atza|stored-' + user._id;
      const refreshed = fakes.lwaTokens();
      fakes.on(fakes.LWA, refreshed);
      // Both requests send the stored token; Amazon's 401s are held
      const answers = { first: fakes.held(), second: fakes.held() };
      fakes.on(fakes.GATEWAY.EU, (call) => {
        if (call.options.headers.Authorization !== 'Bearer ' + stored) return { status: 202, data: '' };
        return answers[call.data.event.header.messageId].reply(call);
      });
      const send = (messageId) =>
        gateway.sendEventAsync(user, (token) => {
          const event = changeReport(token);
          event.event.header.messageId = messageId;
          return event;
        });
      const first = send('first');
      const second = send('second');
      await Promise.all([answers.first.arrived, answers.second.arrived]);
      answers.first.release(fakes.gatewayError(401, 'INVALID_ACCESS_TOKEN_EXCEPTION'));
      assert.equal((await first).ok, true);
      // The second request's 401 arrives after the first has refreshed
      answers.second.release(fakes.gatewayError(401, 'INVALID_ACCESS_TOKEN_EXCEPTION'));
      assert.equal((await second).ok, true);
      assert.equal(lwaCalls().length, 1, 'one refresh');
      const resent = gatewayCalls().filter((c) => c.options.headers.Authorization === 'Bearer ' + refreshed.data.access_token);
      assert.equal(resent.length, 2);
    });
  });

  await t.test('401 after a relink in another region: the resend uses the new link\'s token and region', async () => {
    await withFakes(async () => {
      const user = await linkAmazon(await fixtures.createUser(), { grantRegion: 'EU' });
      const answer = fakes.held();
      const fresh = fakes.lwaTokens();
      lwaByGrantType({ 'new-code': fresh });
      fakes.on(fakes.GATEWAY.EU, answer.reply);
      fakes.on(fakes.GATEWAY.FE, { status: 202, data: '' });
      const sending = gateway.sendEventAsync(user, changeReport);
      await answer.arrived;
      assert.equal((await gateway.acceptGrantAsync(user, 'new-code', { region: 'FE' })).ok, true);
      answer.release(fakes.gatewayError(401, 'INVALID_ACCESS_TOKEN_EXCEPTION'));
      assert.equal((await sending).ok, true);
      const last = gatewayCalls().pop();
      assert.equal(last.url, fakes.GATEWAY.FE);
      assert.equal(last.options.headers.Authorization, 'Bearer ' + fresh.data.access_token);
    });
  });

  await t.test('credential errors are logged without their messages, which can hold grant codes or tokens', async () => {
    await withFakes(async () => {
      const logger = require(path.join(SRC, 'loaders', 'logger'));
      const lines = [];
      const original = logger.log;
      logger.log = function () {
        lines.push(JSON.stringify([...arguments], (k, v) => (v instanceof Error ? String(v.stack) : v)));
        return original.apply(this, arguments);
      };
      const grantWrite = AlexaAuth.AlexaAuthGrantCode.updateOne;
      try {
        // A database error quoting the grant code, at AcceptGrant
        const user = await fixtures.createUser();
        const token = await fixtures.bearerToken(user);
        fakes.on(fakes.LWA, fakes.lwaTokens());
        AlexaAuth.AlexaAuthGrantCode.updateOne = () => {
          throw Object.assign(new Error('E11000 duplicate key error dup key: { code: "secret-grant-code" }'), { name: 'MongoServerError', code: 11000 });
        };
        const res = await request(app)
          .post('/api/v1/authorization')
          .set('Authorization', 'Bearer ' + token)
          .send({
            directive: {
              header: { namespace: 'Alexa.Authorization', name: 'AcceptGrant', messageId: 'ag-log', payloadVersion: '3' },
              payload: { grant: { type: 'OAuth2.AuthorizationCode', code: 'secret-grant-code' }, grantee: { type: 'BearerToken', token } },
            },
          });
        assert.equal(res.body.event.payload.type, 'ACCEPT_GRANT_FAILED');
        AlexaAuth.AlexaAuthGrantCode.updateOne = grantWrite;
        // An HTTP error quoting the refresh token, at a refresh
        const linked = await linkedOld();
        fakes.on(fakes.LWA, () => {
          throw new Error('socket hang up sending Atzr|stored-' + linked._id);
        });
        assert.equal(await gateway.getAccessTokenAsync(linked), undefined);
      } finally {
        AlexaAuth.AlexaAuthGrantCode.updateOne = grantWrite;
        logger.log = original;
      }
      const all = lines.join('\n');
      assert.ok(lines.length > 0);
      assert.doesNotMatch(all, /secret-grant-code/);
      assert.doesNotMatch(all, /Atzr\|stored-/);
      assert.match(all, /MongoServerError 11000/);
    });
  });

  await t.test('a token value Login with Amazon returns again is kept, never moved to another account', async () => {
    await withFakes(async () => {
      const user = await linkedOld();
      const other = await linkedOld();
      // Amazon answers this account's refresh with the other account's refresh token
      fakes.on(fakes.LWA, { status: 200, data: { access_token: 'Atza|new-' + user._id, refresh_token: 'Atzr|stored-' + other._id, expires_in: 3600 } });
      await assert.rejects(gateway.getAccessTokenAsync(user), /11000/, 'the write is refused');
      assert.deepEqual(await counts(other), { grants: 1, refresh: 1, access: 1 });
      assert.equal((await AlexaAuth.AlexaAuthRefreshToken.findOne({ token: 'Atzr|stored-' + other._id })).user.toString(), String(other._id));
      assert.deepEqual(await counts(user), { grants: 1, refresh: 1, access: 1 }, 'the account keeps what it had');
      // Its own refresh token returned again (no rotation) is kept as it is
      const same = { status: 200, data: { access_token: 'Atza|again-' + user._id, refresh_token: 'Atzr|stored-' + user._id, expires_in: 3600 } };
      fakes.on(fakes.LWA, same);
      assert.equal((await gateway.getAccessTokenAsync(user)).token, same.data.access_token);
      await assertTokens(user, same);
    });
  });

  /////////////////////////////////////////////////////////////////////////

  await t.test('a refresh and an AcceptGrant at once: they run in turn and the new link is kept', async () => {
    await withFakes(async () => {
      const user = await linkedOld();
      const refresh = fakes.held();
      const fresh = fakes.lwaTokens();
      const code = 'race-' + user._id;
      lwaByGrantType({ refresh: refresh.reply, [code]: fresh });
      const refreshing = gateway.getAccessTokenAsync(user);
      await refresh.arrived;
      const linking = gateway.acceptGrantAsync(user, code);
      refresh.release(fakes.lwaTokens());
      assert.ok(await refreshing);
      assert.equal((await linking).ok, true);
      await assertLinkedWith(user, code, fresh);
    });
  });

  await t.test('SKILL_DISABLED for a token that was replaced meanwhile (a refresh, or a relink): resent once with the stored token, nothing unlinked', async () => {
    await withFakes(async () => {
      for (const replacedBy of ['refresh', 'relink']) {
        const user = await linkAmazon(await fixtures.createUser());
        const old = 'Atza|stored-' + user._id;
        const fresh = fakes.lwaTokens();
        const code = 'new-' + user._id;
        lwaByGrantType({ refresh: fresh, [code]: fresh });
        const answer = fakes.held();
        fakes.on(fakes.GATEWAY.EU, (call) => (call.options.headers.Authorization === 'Bearer ' + old ? answer.reply(call) : { status: 202, data: '' }));
        const sending = gateway.sendEventAsync(user, changeReport);
        await answer.arrived;
        if (replacedBy === 'refresh') assert.ok(await gateway.getAccessTokenAsync(user, { rejected: old }));
        else assert.equal((await gateway.acceptGrantAsync(user, code)).ok, true);
        answer.release(fakes.gatewayError(403, 'SKILL_DISABLED_EXCEPTION'));
        const result = await sending;
        assert.equal(result.ok, true, replacedBy);
        assert.equal(gatewayCalls().pop().options.headers.Authorization, 'Bearer ' + fresh.data.access_token);
        await assertTokens(user, fresh);
        assert.ok((await services(user)).includes('Amazon'));
        // Refused again with the stored token: now a revocation
        fakes.on(fakes.GATEWAY.EU, fakes.gatewayError(403, 'SKILL_DISABLED_EXCEPTION'));
        assert.equal((await gateway.sendEventAsync(user, changeReport)).outcome, 'unlinked');
        assert.deepEqual(await counts(user), { grants: 0, refresh: 0, access: 0 });
        // Repeated: a no-op
        assert.equal((await gateway.sendEventAsync(user, changeReport)).outcome, 'no-access');
        fakes.calls.length = 0;
      }
    });
  });

  await t.test('SKILL_DISABLED held across a relink that kept the same access token: the new link is kept and the event resent to its region', async () => {
    await withFakes(async () => {
      const user = await linkAmazon(await fixtures.createUser(), { country: 'GB' });
      const same = 'Atza|stored-' + user._id;
      const code = 'same-token-' + user._id;
      const relink = fakes.lwaTokens();
      relink.data.access_token = same;
      lwaByGrantType({ [code]: relink });
      const answer = fakes.held();
      fakes.on(fakes.GATEWAY.EU, answer.reply);
      fakes.on(fakes.GATEWAY.FE, { status: 202, data: '' });
      const sending = gateway.sendEventAsync(user, changeReport);
      await answer.arrived;
      // A relink (different code, new refresh token, Far East) completes
      // with the access token the delayed request was sent with
      assert.equal((await gateway.acceptGrantAsync(user, code, { region: 'FE' })).ok, true);
      answer.release(fakes.gatewayError(403, 'SKILL_DISABLED_EXCEPTION'));
      const result = await sending;
      assert.equal(result.ok, true);
      assert.deepEqual(gatewayCalls().map((c) => c.url), [fakes.GATEWAY.EU, fakes.GATEWAY.FE]);
      assert.equal(gatewayCalls()[1].options.headers.Authorization, 'Bearer ' + same);
      await assertLinkedWith(user, code, relink);
      assert.equal((await AlexaAuth.AlexaAuthGrantCode.findOne({ user: user._id })).region, 'FE');
    });
  });

  await t.test('a refusal of a token that is about to expire is a revocation, not a replaced token', async () => {
    await withFakes(async () => {
      const user = await linkAmazon(await fixtures.createUser(), { accessExpiresInMs: 61 * 1000 });
      const answer = fakes.held();
      fakes.on(fakes.GATEWAY.EU, answer.reply);
      const sending = gateway.sendEventAsync(user, changeReport);
      await answer.arrived;
      // The refusal arrives with 59 s left, inside the refresh margin
      await AlexaAuth.AlexaAuthAccessToken.updateOne({ user: user._id }, { $set: { expires: new Date(Date.now() + 59 * 1000) } });
      answer.release(fakes.gatewayError(403, 'SKILL_DISABLED_EXCEPTION'));
      assert.equal((await sending).outcome, 'unlinked');
      assert.equal(lwaCalls().length, 0, 'not refreshed');
      assert.deepEqual(await counts(user), { grants: 0, refresh: 0, access: 0 });
    });
  });

  await t.test('resends after a wait use the stored token, and stop once the link is gone', async () => {
    await withFakes(async () => {
      const user = await linkAmazon(await fixtures.createUser());
      const other = await linkAmazon(await fixtures.createUser());
      fakes.on(fakes.GATEWAY.EU, fakes.gatewayError(503, 'SERVICE_UNAVAILABLE_EXCEPTION'));
      const sleep = fakes.http.sleep;
      // The link is removed while the first resend waits
      fakes.http.sleep = async () => gateway.unlinkAsync(user);
      try {
        assert.equal((await gateway.sendEventAsync(user, changeReport)).outcome, 'no-access');
        assert.equal(gatewayCalls().length, 1, 'nothing sent after the unlink');
        // The token is replaced while the first resend waits
        fakes.calls.length = 0;
        const replaced = 'Atza|replaced-' + other._id;
        fakes.on(fakes.GATEWAY.EU, (call) => (call.options.headers.Authorization === 'Bearer ' + replaced ? { status: 202, data: '' } : fakes.gatewayError(503, 'SERVICE_UNAVAILABLE_EXCEPTION')));
        fakes.http.sleep = async () => AlexaAuth.AlexaAuthAccessToken.updateOne({ user: other._id }, { $set: { token: replaced } });
        assert.equal((await gateway.sendEventAsync(other, changeReport)).ok, true);
        assert.equal(gatewayCalls().length, 2);
        // A relink to another region keeps the same token while the resend
        // waits: the resend goes to the new region
        fakes.calls.length = 0;
        fakes.on(fakes.GATEWAY.EU, fakes.gatewayError(503, 'SERVICE_UNAVAILABLE_EXCEPTION'));
        fakes.on(fakes.GATEWAY.FE, { status: 202, data: '' });
        fakes.http.sleep = async () => AlexaAuth.AlexaAuthGrantCode.updateOne({ user: other._id }, { $set: { region: 'FE' } });
        assert.equal((await gateway.sendEventAsync(other, changeReport)).ok, true);
        assert.deepEqual(gatewayCalls().map((c) => c.url), [fakes.GATEWAY.EU, fakes.GATEWAY.FE]);
      } finally {
        fakes.http.sleep = sleep;
      }
    });
  });

  await t.test('readOnly (the resend script) never refreshes, writes or deletes tokens', async () => {
    await withFakes(async () => {
      fakes.on(fakes.LWA, fakes.lwaTokens());
      fakes.on(fakes.GATEWAY.NA, fakes.gatewayError(403, 'SKILL_NEVER_ENABLED_EXCEPTION'));
      fakes.on(fakes.GATEWAY.FE, { status: 202, data: '' });
      const expiring = await linkAmazon(await fixtures.createUser(), { accessExpiresInMs: 30 * 1000 });
      const disabled = await linkAmazon(await fixtures.createUser());
      const before = async (user) => JSON.stringify(await Promise.all([AlexaAuth.AlexaAuthGrantCode, AlexaAuth.AlexaAuthRefreshToken, AlexaAuth.AlexaAuthAccessToken].map((M) => M.find({ user: user._id }).lean())));
      const snapshots = [await before(expiring), await before(disabled)];
      assert.equal((await gateway.sendEventAsync(expiring, changeReport, { readOnly: true })).outcome, 'needs-web-app');
      for (const [status, code, outcome] of [[401, 'INVALID_ACCESS_TOKEN_EXCEPTION', 'needs-web-app'], [403, 'SKILL_DISABLED_EXCEPTION', 'needs-web-app'], [403, 'SKILL_NEVER_ENABLED_EXCEPTION', 'accepted']]) {
        fakes.on(fakes.GATEWAY.EU, fakes.gatewayError(status, code));
        assert.equal((await gateway.sendEventAsync(disabled, changeReport, { readOnly: true })).outcome, outcome, code);
      }
      // After SKILL_NEVER_ENABLED (from Europe) North America refused and the
      // Far East accepted: the event was delivered there, but the region is
      // not saved (the snapshots below); the web app learns it itself
      assert.deepEqual(gatewayCalls().slice(-2).map((c) => c.url), [fakes.GATEWAY.NA, fakes.GATEWAY.FE]);
      // Tokens without a grant are left as they are
      const orphan = await fixtures.createUser();
      await AlexaAuth.AlexaAuthRefreshToken.create({ user: orphan._id, token: 'Atzr|orphan-' + orphan._id });
      assert.equal((await gateway.sendEventAsync(orphan, changeReport, { readOnly: true })).outcome, 'no-access');
      assert.equal((await counts(orphan)).refresh, 1);
      assert.equal(lwaCalls().length, 0);
      assert.equal(gatewayCalls().length, 5, 'no resends');
      assert.deepEqual([await before(expiring), await before(disabled)], snapshots);
      assert.ok((await services(disabled)).includes('Amazon'));
    });
  });

  await t.test('tokens without a grant (a first link stopped part way) are cleared with Amazon marked inactive, but not while an AcceptGrant is writing them', async () => {
    await withFakes(async () => {
      const orphan = await fixtures.createUser();
      await AlexaAuth.AlexaAuthRefreshToken.create({ user: orphan._id, token: 'Atzr|orphan-' + orphan._id });
      await AlexaAuth.AlexaAuthAccessToken.create({ user: orphan._id, token: 'Atza|orphan-' + orphan._id, expires: new Date(Date.now() + HOUR) });
      await Account.updateOne({ _id: orphan._id }, { $addToSet: { activeServices: 'Amazon' } });
      assert.equal((await gateway.sendEventAsync(orphan, changeReport)).outcome, 'no-access');
      assert.deepEqual(await counts(orphan), { grants: 0, refresh: 0, access: 0 });
      assert.ok(!(await services(orphan)).includes('Amazon'));
      assert.equal(fakes.calls.length, 0, 'nothing sent');
      // A lookup while a first AcceptGrant is writing its tokens waits for it
      const user = await fixtures.createUser();
      const fresh = fakes.lwaTokens();
      const exchange = fakes.held();
      lwaByGrantType({ first: exchange.reply });
      const linking = gateway.acceptGrantAsync(user, 'first');
      await exchange.arrived;
      const write = AlexaAuth.AlexaAuthGrantCode.updateOne;
      let looking;
      AlexaAuth.AlexaAuthGrantCode.updateOne = function () {
        // The tokens are stored, the grant not yet: look up now
        looking = gateway.getAccessTokenAsync(user);
        return write.apply(this, arguments);
      };
      try {
        exchange.release(fresh);
        assert.equal((await linking).ok, true);
      } finally {
        AlexaAuth.AlexaAuthGrantCode.updateOne = write;
      }
      assert.equal((await looking).token, fresh.data.access_token);
      await assertLinkedWith(user, 'first', fresh);
      // Only a grant (linked before 0.55 exchanged codes at AcceptGrant):
      // the code is exchanged; refused, the link is cleared
      const cleared = await fixtures.createUser();
      await AlexaAuth.AlexaAuthGrantCode.create({ user: cleared._id, code: 'grant-' + cleared._id });
      await Account.updateOne({ _id: cleared._id }, { $addToSet: { activeServices: 'Amazon' } });
      fakes.on(fakes.LWA, { status: 400, data: { error: 'invalid_grant' } });
      assert.equal((await gateway.sendEventAsync(cleared, changeReport)).outcome, 'no-access');
      assert.deepEqual(await counts(cleared), { grants: 0, refresh: 0, access: 0 });
      assert.ok(!(await services(cleared)).includes('Amazon'));
    });
  });

  await t.test('duplicates are collapsed to the newest document per account: counts only by default, idempotent', async () => {
    await withFakes(async () => {
      const user = await fixtures.createUser();
      const add = async (Model, docs) => {
        const out = [];
        for (const doc of docs) out.push(await Model.create(Object.assign({ user: user._id }, doc)));
        return out.pop();
      };
      const grant = await add(AlexaAuth.AlexaAuthGrantCode, [{ code: 'dup-1-' + user._id }, { code: 'dup-2-' + user._id }]);
      const refresh = await add(AlexaAuth.AlexaAuthRefreshToken, [1, 2, 3].map((i) => ({ token: 'Atzr|dup-' + i + '-' + user._id })));
      const access = await add(AlexaAuth.AlexaAuthAccessToken, [1, 2].map((i) => ({ token: 'Atza|dup-' + i + '-' + user._id, expires: new Date(Date.now() + HOUR) })));
      const dry = await gateway.tidyAsync({ apply: false });
      assert.ok(dry.grants.removed >= 1 && dry.refreshTokens.removed >= 2 && dry.accessTokens.removed >= 1);
      assert.deepEqual(await counts(user), { grants: 2, refresh: 3, access: 2 }, 'nothing removed in a dry run');
      await gateway.tidyAsync();
      assert.deepEqual(await counts(user), { grants: 1, refresh: 1, access: 1 });
      assert.equal((await AlexaAuth.AlexaAuthGrantCode.findOne({ user: user._id })).code, grant.code);
      assert.equal((await AlexaAuth.AlexaAuthRefreshToken.findOne({ user: user._id })).token, refresh.token);
      assert.equal((await AlexaAuth.AlexaAuthAccessToken.findOne({ user: user._id })).token, access.token);
      const again = await gateway.tidyAsync();
      assert.deepEqual(again, { grants: { accounts: 0, removed: 0 }, refreshTokens: { accounts: 0, removed: 0 }, accessTokens: { accounts: 0, removed: 0 } });
      // Documents without an account are not duplicates of each other
      const loose = await AlexaAuth.AlexaAuthRefreshToken.collection.insertMany([{ token: 'Atzr|loose-1-' + user._id }, { token: 'Atzr|loose-2-' + user._id }]);
      await gateway.tidyAsync();
      assert.equal(await AlexaAuth.AlexaAuthRefreshToken.countDocuments({ _id: { $in: Object.values(loose.insertedIds) } }), 2);
      await AlexaAuth.AlexaAuthRefreshToken.deleteMany({ _id: { $in: Object.values(loose.insertedIds) } });
    });
  });

  await t.test('the start-up tidy finishes before the app listens, and start-up stops if it fails', () => {
    const source = require('fs').readFileSync(path.join(SRC, 'app.js'), 'utf8');
    const tidy = source.indexOf("await require('./services/alexa-gateway').tidyOnStartAsync()");
    assert.ok(tidy > 0, 'awaited');
    assert.ok(tidy < source.indexOf('.listen('), 'before listen');
    assert.match(source.slice(tidy, tidy + 120), /\} catch \(e\) \{\s*process\.exit\(1\);/, 'a failure exits');
  });

  await t.test('the start-up tidy is retried after a failure, and rejects without the error message if it keeps failing', async () => {
    await withFakes(async () => {
      const Refresh = AlexaAuth.AlexaAuthRefreshToken;
      const aggregate = Refresh.aggregate;
      let fails = 1;
      Refresh.aggregate = function () {
        if (fails-- > 0) throw new Error('aggregate failed near Atzr|secret');
        return aggregate.apply(this, arguments);
      };
      try {
        // One failure: tried again after a short wait, then done
        assert.ok(await gateway.tidyOnStartAsync());
        assert.equal(fakes.sleeps.length, 1);
        // Failing every time: three tries, then a rejection
        fails = Infinity;
        fakes.sleeps.length = 0;
        await assert.rejects(gateway.tidyOnStartAsync(), (e) => e.category === 'Error' && !/secret/.test(e.message));
        assert.equal(fakes.sleeps.length, 2);
      } finally {
        Refresh.aggregate = aggregate;
      }
      // A deletion that fails: rejects, the duplicates stay, and a later
      // start-up collapses them
      const user = await fixtures.createUser();
      await Refresh.create({ user: user._id, token: 'Atzr|dup-a-' + user._id });
      await Refresh.create({ user: user._id, token: 'Atzr|dup-b-' + user._id });
      const deleteMany = Refresh.deleteMany;
      Refresh.deleteMany = () => {
        throw new Error('delete failed');
      };
      try {
        await assert.rejects(gateway.tidyOnStartAsync());
      } finally {
        Refresh.deleteMany = deleteMany;
      }
      assert.equal(await Refresh.countDocuments({ user: user._id }), 2);
      await gateway.tidyOnStartAsync();
      assert.equal(await Refresh.countDocuments({ user: user._id }), 1);
    });
  });


  /////////////////////////////////////////////////////////////////////////
  // Rollback to 0.54: 0.54's own lookup (copied verbatim in
  // test/legacy-054-alexa-token.js) reads the one document of each
  // collection, after a crash between any two writes, and once the access
  // token has expired renews it with the one refresh token stored. Login
  // with Amazon accepts only the refresh token it issued last.
  /////////////////////////////////////////////////////////////////////////
  const legacyLookup = require('../legacy-054-alexa-token');
  /** Login with Amazon as 0.54's axios sees it: renews only the refresh token current() names, and records the ones sent. */
  function legacyAmazon(current) {
    const sent = [];
    const refused = () => Object.assign(new Error('Request failed with status code 400'), { response: { status: 400, data: { error: 'invalid_grant' } } });
    const axios = async ({ data }) => {
      const form = fakes.lwaForm({ data });
      // A code is exchanged once, at AcceptGrant
      if (form.grant_type !== 'refresh_token') throw refused();
      sent.push(form.refresh_token);
      if (form.refresh_token !== current()) throw refused();
      return { status: 200, data: { access_token: 'Atza|legacy-' + sent.length + '-' + Math.random(), expires_in: 3600 } };
    };
    return { sent, axios };
  }
  /**
   * Stop every database write after the first n, as a crash would. Only
   * the writes of the code that runs after this call (the call under test,
   * through every await it makes) count and stop: a write the rest of the
   * app makes meanwhile (a last-seen date, a timer) is let through, so a
   * busy machine cannot move the crash to another write.
   */
  const { AsyncLocalStorage } = require('async_hooks');
  const crashScope = new AsyncLocalStorage();
  function crashAfter(n) {
    const models = [AlexaAuth.AlexaAuthGrantCode, AlexaAuth.AlexaAuthRefreshToken, AlexaAuth.AlexaAuthAccessToken, Account];
    const methods = ['create', 'updateOne', 'updateMany', 'deleteOne', 'deleteMany', 'findOneAndUpdate', 'insertMany'];
    const saved = [];
    const scope = {};
    let writes = 0;
    for (const Model of models) {
      for (const name of methods) {
        const original = Model[name];
        saved.push([Model, name, original]);
        Model[name] = function () {
          if (crashScope.getStore() !== scope) return original.apply(this, arguments);
          writes += 1;
          if (writes > n) throw new Error('crashed');
          return original.apply(this, arguments);
        };
      }
    }
    crashScope.enterWith(scope);
    return {
      writes: () => writes,
      restore: () => {
        crashScope.enterWith(undefined);
        saved.reverse().forEach(([Model, name, original]) => (Model[name] = original));
      },
    };
  }
  /** 0.54 reads the account (resolves its token, if any); then, with the access token expired, tries to renew it with the stored refresh token. */
  async function legacyReadsAndRenews(user, current, label) {
    const c = await counts(user);
    assert.ok(c.grants <= 1 && c.refresh <= 1 && c.access <= 1, label + ': one document per collection');
    const amazon = legacyAmazon(current);
    const legacy = legacyLookup({ AlexaAuth, axios: amazon.axios });
    const now = await legacy(user);
    amazon.sent.length = 0;
    await AlexaAuth.AlexaAuthAccessToken.updateMany({ user: user._id }, { $set: { expires: new Date(0) } });
    const stored = await AlexaAuth.AlexaAuthRefreshToken.findOne({ user: user._id });
    const renewed = await legacy(user);
    if (c.grants && stored) assert.deepEqual(amazon.sent, [stored.token], label + ': renewal tried with the stored refresh token');
    return { now, renewed, stored };
  }
  /** Run write (a gateway call) stopped after each of its writes in turn, on a new account each time. */
  async function eachCrash(setup, write, check) {
    let total;
    for (let n = 0; total === undefined || n <= total; n++) {
      const user = await setup();
      const crash = crashAfter(n);
      try {
        await write(user, n).catch(() => undefined);
      } finally {
        crash.restore();
      }
      if (crash.writes() <= n) total = n;
      await check(user, n, total);
    }
    return total;
  }

  await t.test('rollback: AcceptGrant stopped after each write; 0.54 reads one document each and renews once the new refresh token is moved into place', async () => {
    await withFakes(async () => {
      // New tokens for each AcceptGrant (token values are unique); Amazon
      // then accepts only the new refresh token
      let fresh;
      fakes.on(fakes.LWA, () => (fresh = fakes.lwaTokens()));
      const current = () => fresh.data.refresh_token;
      const relinkWrites = await eachCrash(
        async () => linkAmazon(await fixtures.createUser()),
        (user, n) => gateway.acceptGrantAsync(user, 'relink-' + n + '-' + user._id),
        async (user, n, total) => {
          const label = 'relink, after ' + n + ' writes';
          const { now, renewed, stored } = await legacyReadsAndRenews(user, current, label);
          assert.ok(now, label + ': 0.54 finds a token');
          if (n < 4) {
            // The new tokens are staged (fields 0.54 does not read) or the
            // grant switched; the AcceptGrant failed, Alexa told the
            // customer, and the old link cannot renew
            assert.equal(stored.token, 'Atzr|stored-' + user._id, label);
            assert.equal(renewed, undefined, label + ': the old refresh token is refused');
          } else {
            assert.equal(stored.token, fresh.data.refresh_token, label + ': the refresh token is moved first');
            assert.ok(renewed && renewed.token.startsWith('Atza|legacy-'), label + ': renewed');
          }
          if (n === total) assert.equal(now.token, fresh.data.access_token, label + ': complete, the new link is used');
        }
      );
      assert.equal(relinkWrites, 6, 'stage refresh and access tokens, switch the grant, move refresh then access token, Amazon active');
      // First link: 0.54 finds tokens once the grant is written; before
      // that the AcceptGrant failed (Alexa told the customer) and 0.55
      // clears the tokens left
      await eachCrash(
        () => fixtures.createUser(),
        (user, n) => gateway.acceptGrantAsync(user, 'first-' + n + '-' + user._id),
        async (user, n) => {
          const label = 'first link, after ' + n + ' writes';
          const { now, renewed } = await legacyReadsAndRenews(user, current, label);
          if (n >= 3) {
            assert.equal(now && now.token, fresh.data.access_token, label);
            assert.ok(renewed && renewed.token.startsWith('Atza|legacy-'), label + ': renewed');
          } else {
            assert.equal(now, undefined, label + ': no grant, no token');
            assert.equal(await gateway.getAccessTokenAsync(user), undefined);
            assert.deepEqual(await counts(user), { grants: 0, refresh: 0, access: 0 }, label + ': cleared by 0.55');
          }
        }
      );
    });
  });

  await t.test('relink stopped after each write: 0.55 uses the previous link until the grant switches, then only the new one, and settles what is left', async () => {
    await withFakes(async () => {
      let fresh;
      fakes.on(fakes.LWA, () => (fresh = fakes.lwaTokens()));
      const staged = async (user) => {
        const docs = [
          ...(await AlexaAuth.AlexaAuthRefreshToken.find({ user: user._id })),
          ...(await AlexaAuth.AlexaAuthAccessToken.find({ user: user._id })),
        ];
        return docs.filter((d) => d.staged && d.staged.link).length;
      };
      for (const settle of ['lookup', 'start-up']) {
        const writes = await eachCrash(
          async () => linkAmazon(await fixtures.createUser()),
          (user, n) => gateway.acceptGrantAsync(user, 'staged-' + settle + '-' + n + '-' + user._id),
          async (user, n) => {
            const label = settle + ', relink after ' + n + ' writes';
            const before = lwaCalls().length;
            if (settle === 'lookup') {
              const found = await gateway.getAccessTokenAsync(user);
              const expected = n < 3 ? 'Atza|stored-' + user._id : fresh.data.access_token;
              assert.equal(found && found.token, expected, label + ': access token');
            } else {
              await gateway.tidyOnStartAsync();
            }
            assert.equal(lwaCalls().length, before, label + ': no refresh needed');
            const grant = await AlexaAuth.AlexaAuthGrantCode.findOne({ user: user._id });
            const refresh = await AlexaAuth.AlexaAuthRefreshToken.findOne({ user: user._id });
            const access = await AlexaAuth.AlexaAuthAccessToken.findOne({ user: user._id });
            const want = n < 3
              ? { code: 'grant-' + user._id, refresh: 'Atzr|stored-' + user._id, access: 'Atza|stored-' + user._id }
              : { code: 'staged-' + settle + '-' + n + '-' + user._id, refresh: fresh.data.refresh_token, access: fresh.data.access_token };
            assert.deepEqual(
              { code: grant.code, refresh: refresh.token, access: access.token },
              want,
              label + ': one link, never a mix'
            );
            assert.equal(String(access.grant), String(grant._id), label + ': the access token refers to the grant');
            assert.equal(await staged(user), 0, label + ': nothing staged is left');
            assert.deepEqual(await counts(user), { grants: 1, refresh: 1, access: 1 }, label);
          }
        );
        assert.equal(writes, 6);
      }
      // An account whose link had only a grant: the tokens created for a
      // relink that did not switch are removed again
      const user = await fixtures.createUser();
      await AlexaAuth.AlexaAuthGrantCode.create({ user: user._id, code: 'grant-' + user._id });
      const crash = crashAfter(2);
      try {
        await gateway.acceptGrantAsync(user, 'only-grant-' + user._id).catch(() => undefined);
      } finally {
        crash.restore();
      }
      await gateway.tidyOnStartAsync();
      assert.deepEqual(await counts(user), { grants: 1, refresh: 0, access: 0 });
    });
  });

  await t.test('relink: Amazon returns the refresh token already stored; undone, the stored one is kept', async () => {
    await withFakes(async () => {
      const user = await linkAmazon(await fixtures.createUser());
      const same = fakes.lwaTokens();
      same.data.refresh_token = 'Atzr|stored-' + user._id;
      fakes.on(fakes.LWA, same);
      // Stopped after staging both tokens, before the switch
      const crash = crashAfter(2);
      try {
        await gateway.acceptGrantAsync(user, 'same-refresh-' + user._id).catch(() => undefined);
      } finally {
        crash.restore();
      }
      await gateway.tidyOnStartAsync();
      const refresh = await AlexaAuth.AlexaAuthRefreshToken.findOne({ user: user._id });
      assert.equal(refresh && refresh.token, 'Atzr|stored-' + user._id, 'the refresh token is kept');
      assert.equal(refresh.staged && refresh.staged.link, undefined, 'nothing staged');
      assert.deepEqual(await counts(user), { grants: 1, refresh: 1, access: 1 });
      const found = await gateway.getAccessTokenAsync(user);
      assert.equal(found && found.token, 'Atza|stored-' + user._id, 'the previous link is still in use');
    });
  });

  await t.test('relink: a second AcceptGrant (or the same code again) settles an unfinished relink first', async () => {
    await withFakes(async () => {
      let fresh;
      fakes.on(fakes.LWA, () => (fresh = fakes.lwaTokens()));
      const link = async (user) => ({
        code: (await AlexaAuth.AlexaAuthGrantCode.findOne({ user: user._id })).code,
        refresh: (await AlexaAuth.AlexaAuthRefreshToken.findOne({ user: user._id })).token,
        access: (await AlexaAuth.AlexaAuthAccessToken.findOne({ user: user._id })).token,
      });
      const staged = async (user) =>
        (await AlexaAuth.AlexaAuthRefreshToken.countDocuments({ user: user._id, 'staged.link': { $exists: true } })) +
        (await AlexaAuth.AlexaAuthAccessToken.countDocuments({ user: user._id, 'staged.link': { $exists: true } }));
      // A relink stopped after the switch (staged both, switched the grant)
      async function switchedNotMoved(user) {
        const crash = crashAfter(3);
        try {
          await gateway.acceptGrantAsync(user, 'first-relink-' + user._id).catch(() => undefined);
        } finally {
          crash.restore();
        }
        return { code: 'first-relink-' + user._id, refresh: fresh.data.refresh_token, access: fresh.data.access_token };
      }
      // A second AcceptGrant that stops after one write
      let user = await linkAmazon(await fixtures.createUser());
      let first = await switchedNotMoved(user);
      const crash = crashAfter(1);
      try {
        await gateway.acceptGrantAsync(user, 'second-relink-' + user._id).catch(() => undefined);
      } finally {
        crash.restore();
      }
      await gateway.getAccessTokenAsync(user);
      assert.deepEqual(await link(user), first, 'the switched relink, never a mix');
      assert.equal(await staged(user), 0);
      // The same code again (Alexa repeating the AcceptGrant)
      user = await linkAmazon(await fixtures.createUser());
      first = await switchedNotMoved(user);
      const again = await gateway.acceptGrantAsync(user, first.code);
      assert.equal(again.ok, true);
      assert.equal(await staged(user), 0, 'settled by the repeat');
      assert.deepEqual(await link(user), first);
    });
  });

  await t.test('relink: a read racing a relink returns an access token with its own grant code', async () => {
    await withFakes(async () => {
      let fresh;
      fakes.on(fakes.LWA, () => (fresh = fakes.lwaTokens()));
      const user = await linkAmazon(await fixtures.createUser());
      // After the reader has read the grant, a whole relink runs before it
      // reads the tokens
      const Grant = AlexaAuth.AlexaAuthGrantCode;
      const findOne = Grant.findOne;
      let raced = false;
      Grant.findOne = function () {
        const query = findOne.apply(this, arguments);
        if (raced) return query;
        raced = true;
        return query.then(async (grant) => {
          await gateway.acceptGrantAsync(user, 'racing-' + user._id);
          return grant;
        });
      };
      let found;
      try {
        found = await gateway.accessAndCodeAsync(user);
      } finally {
        Grant.findOne = findOne;
      }
      assert.ok(raced);
      const stored = await Grant.findOne({ user: user._id });
      assert.equal(stored.code, 'racing-' + user._id, 'the relink completed');
      assert.deepEqual(
        { access: found && found.access.token, code: found && found.code },
        { access: fresh.data.access_token, code: 'racing-' + user._id },
        'the new token with the new code'
      );
    });
  });

  await t.test('rollback: a refresh with rotation stopped after each write; 0.54 reads one document each and renews once the rotated refresh token is stored', async () => {
    await withFakes(async () => {
      let rotated;
      fakes.on(fakes.LWA, () => (rotated = fakes.lwaTokens()));
      const writes = await eachCrash(
        () => linkedOld(),
        (user) => gateway.getAccessTokenAsync(user),
        async (user, n) => {
          const label = 'after ' + n + ' writes';
          const { now, renewed, stored } = await legacyReadsAndRenews(user, () => rotated.data.refresh_token, label);
          if (n === 0) {
            // Amazon rotated the refresh token but it was never stored
            assert.equal(stored.token, 'Atzr|stored-' + user._id, label);
            assert.equal(renewed, undefined, label + ': the old refresh token is refused');
          } else {
            assert.equal(stored.token, rotated.data.refresh_token, label + ': the refresh token is written first');
            assert.ok(renewed && renewed.token.startsWith('Atza|legacy-'), label + ': renewed');
          }
          if (n >= 2) assert.equal(now.token, rotated.data.access_token, label);
        }
      );
      assert.equal(writes, 2, 'refresh token, access token');
    });
  });
  await t.test('crash: a revocation stopped after each write never leaves a link that refreshes again', async () => {
    await withFakes(async () => {
      for (const [label, expired, refuse] of [
        ['skill disabled', false, (user) => {
          fakes.on(fakes.GATEWAY.EU, fakes.gatewayError(403, 'SKILL_DISABLED_EXCEPTION'));
          return gateway.sendEventAsync(user, changeReport);
        }],
        ['invalid_grant', true, (user) => {
          fakes.on(fakes.LWA, { status: 400, data: { error: 'invalid_grant' } });
          return gateway.getAccessTokenAsync(user);
        }],
      ]) {
        const writes = await eachCrash(
          async () => linkAmazon(await fixtures.createUser(), { accessExpiresInMs: expired ? -HOUR : HOUR }),
          refuse,
          async (user, n) => {
            const at = label + ', after ' + n + ' writes';
            const c = await counts(user);
            // Nothing deleted yet: the link is as it was, and Amazon refuses again next time
            if (n === 0) return assert.deepEqual(c, { grants: 1, refresh: 1, access: 1 }, at);
            assert.equal(c.grants, 0, at + ': the grant goes first');
            // Amazon would now renew the refresh token: it is never asked
            fakes.on(fakes.LWA, fakes.lwaTokens());
            const before = lwaCalls().length;
            assert.equal(await gateway.getAccessTokenAsync(user), undefined, at);
            assert.equal(lwaCalls().length, before, at + ': not refreshed');
            assert.deepEqual(await counts(user), { grants: 0, refresh: 0, access: 0 }, at + ': the orphan is cleared');
            // Stopped after the last token: only the Amazon flag is left
            // (no grant, so nothing is sent)
            if (n < 3) assert.ok(!(await services(user)).includes('Amazon'), at);
          }
        );
        assert.equal(writes, 4, label + ': grant, refresh token, access token, Amazon inactive');
      }
    });
  });
};
