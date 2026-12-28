'use strict';
// A person's data on request (services/account-export.js): their account,
// last-used days, linked services and devices with state, with a header
// saying what each part is, and no secrets.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { fixtures, SRC }) => {
  const { exportAccountAsync } = require(path.join(SRC, 'services', 'account-export'));
  const AlexaAuth = fixtures.model('alexa-auth');
  const { Account, oauthModels } = fixtures;

  const u = await fixtures.createUser({ country: 'DE', region: 'Europe', language: 'de' });
  await Account.collection.updateOne(
    { _id: u._id },
    { $set: { activeServices: ['Amazon', 'Google'], lastSeen: { alexa: new Date('2027-02-01'), portal: new Date('2027-01-15') } } }
  );
  const lamp = await fixtures.createDevice(u, { state: { power: 'ON', brightness: 40 } });
  await fixtures.createDevice(u, {
    friendlyName: 'Front door',
    displayCategories: ['SMARTLOCK'],
    capabilities: ['LockController'],
    attributes: { require2FA: true, type2FA: 'pin', pin: '4711' },
  });
  // Links: an Alexa skill and Google (by its redirect domain), with tokens
  const accessToken = await fixtures.bearerToken(u);
  const google = await oauthModels.Application.create({ title: 'Google', domains: ['oauth-redirect.googleusercontent.com'] });
  const googleGrant = await oauthModels.GrantCode.create({ user: u._id, application: google._id });
  const refresh = await oauthModels.RefreshToken.create({ user: u._id, application: google._id });
  const lwa = await AlexaAuth.AlexaAuthGrantCode.create({ code: 'lwa-code-export-' + u._id, user: u._id });
  await AlexaAuth.AlexaAuthAccessToken.create({ token: 'lwa-access-export-' + u._id, user: u._id, grant: lwa._id });
  // As stored, every field (the model hides the hash and salt)
  const stored = await Account.collection.findOne({ _id: u._id });
  const now = new Date('2027-03-01T12:00:00Z');

  await t.test('the account, last-used days, links and devices, with a header', async () => {
    const data = await exportAccountAsync({ username: u.username }, now);
    assert.equal(data.about.exportedAt, '2027-03-01T12:00:00.000Z');
    for (const part of ['account', 'lastSeen', 'linkedServices', 'devices', 'leftOut'])
      assert.equal(typeof data.about[part], 'string', part);
    assert.equal(data.about.deletionWarning, undefined, 'only when there is one');
    assert.deepEqual(data.account, {
      username: u.username,
      email: u.email,
      country: 'DE',
      region: 'Europe',
      language: 'de',
      created: stored.created.toISOString(),
      verified: true,
      active: true,
      firstNodeRedResponse: null,
      addInVersion: null,
      lastAddInPresence: null,
      privacyNoticeSeen: null,
      duplicateInstallEmail: null,
    });
    assert.deepEqual(data.lastSeen, { alexa: '2027-02-01T00:00:00.000Z', google: null, nodeRed: null, portal: '2027-01-15T00:00:00.000Z' });
    assert.equal(data.linkedServices.alexa.linked, true);
    assert.equal(data.linkedServices.google.linked, true);
    assert.equal(data.linkedServices.google.since, googleGrant._id.getTimestamp().toISOString());
    assert.match(data.linkedServices.alexa.since, /^\d{4}-/);
    assert.deepEqual(data.linkedServices.alexaEvents, { allowed: true, since: lwa._id.getTimestamp().toISOString() });
    assert.equal(data.devices.length, 2);
    const exportedLamp = data.devices.find((d) => d.endpointId === lamp.endpointId);
    assert.equal(exportedLamp.friendlyName, lamp.friendlyName);
    assert.deepEqual(exportedLamp.state, { power: 'ON', brightness: 40 });
    const door = data.devices.find((d) => d.friendlyName === 'Front door');
    assert.equal(door.attributes.require2FA, true);
    assert.equal(door.attributes.pin, '(set; not included)');
  });

  await t.test('no secrets: password hash and salt, MQTT password, codes, tokens, PINs', async () => {
    const text = JSON.stringify(await exportAccountAsync({ username: u.username }, now));
    const grant = await oauthModels.GrantCode.findOne({ user: u._id, application: { $ne: google._id } }).lean();
    const secrets = [stored.hash, stored.salt, stored.mqttPass, accessToken, grant.code, googleGrant.code, refresh.token, 'lwa-code-export-', 'lwa-access-export-', '4711'];
    for (const secret of secrets) assert.ok(secret && !text.includes(secret), 'left out');
    for (const field of ['"hash"', '"salt"', '"mqttPass"', '"password"', '"attempts"', '"token"', '"code"'])
      assert.ok(!text.includes(field), field);
  });

  await t.test('by email address in any letter case; refused when it is not one account', async () => {
    const data = await exportAccountAsync({ email: u.email.toUpperCase() }, now);
    assert.equal(data.account.username, u.username);
    await assert.rejects(exportAccountAsync({ username: 'nobody-' + Date.now() }), /no account matches/);
    const twin = await fixtures.createUser();
    await Account.collection.updateOne({ _id: twin._id }, { $set: { email: 'shared-' + u.email } });
    // Older accounts can share an address in letter case; a database with
    // the case-insensitive unique index (made by earlier tests) cannot
    const other = await fixtures.createUser();
    try {
      await Account.collection.updateOne({ _id: other._id }, { $set: { email: 'SHARED-' + u.email } });
      await assert.rejects(exportAccountAsync({ email: 'shared-' + u.email }), /more than one account/);
    } catch (e) {
      if (e.code !== 11000) throw e;
    }
    await assert.rejects(exportAccountAsync({}), /either a username or an email/);
  });

  await t.test('a deletion warning, when there is one', async () => {
    await Account.collection.updateOne({ _id: u._id }, { $set: { inactivity: { warnedAt: new Date('2029-01-01T03:00Z'), deleteOn: new Date('2029-02-01') } } });
    const data = await exportAccountAsync({ username: u.username }, now);
    assert.deepEqual(data.deletionWarning, {
      warnedAt: '2029-01-01T03:00:00.000Z',
      remindedAt: null,
      deleteOn: '2029-02-01T00:00:00.000Z',
      undeliverable: { warning: false, reminder: false },
      refused: null,
    });
    assert.equal(typeof data.about.deletionWarning, 'string');
  });

  await t.test('the warning steps recorded as undeliverable, and a refused email, are in the export', async () => {
    const u = await fixtures.createUser();
    await Account.collection.updateOne(
      { _id: u._id },
      {
        $set: {
          inactivity: {
            warnedAt: new Date('2029-01-01T03:00Z'),
            deleteOn: new Date('2029-02-01T03:00Z'),
            undeliverable: { warning: true },
            refused: { kind: 'remind', count: 2, firstAt: new Date('2029-01-25T03:00Z'), address: '0123456789abcdef', episode: new Date('2029-01-01T03:00Z') },
          },
        },
      }
    );
    const data = await exportAccountAsync({ username: u.username }, now);
    assert.deepEqual(data.deletionWarning.undeliverable, { warning: true, reminder: false });
    assert.deepEqual(data.deletionWarning.refused, {
      email: 'reminder',
      runs: 2,
      firstTriedAt: '2029-01-25T03:00:00.000Z',
      about: '2029-01-01T03:00:00.000Z',
      addressFingerprint: '0123456789abcdef',
    });
    // A first warning refused before any was sent: present as well
    await Account.collection.updateOne(
      { _id: u._id },
      { $set: { inactivity: { refused: { kind: 'warn', count: 1, firstAt: new Date('2029-01-01T03:00Z'), address: 'fedcba9876543210', episode: new Date('2028-01-01') } } } }
    );
    const first = await exportAccountAsync({ username: u.username }, now);
    assert.equal(first.deletionWarning.warnedAt, null);
    assert.equal(first.deletionWarning.refused.email, 'warning');
    assert.match(first.about.deletionWarning, /refused/);
  });
};
