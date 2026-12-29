'use strict';
// Logged-in users manage their account and devices through the web UI
const assert = require('assert/strict');

module.exports = async (t, { app, fixtures }) => {
  const { Account, Devices, SITE_ORIGIN, PASSWORD } = fixtures;
  const user = await fixtures.createUser();
  const lamp = await fixtures.createDevice(user, { friendlyName: 'Hall Lamp' });
  const agent = await fixtures.login(app, user);

  await t.test('My Devices lists the user\'s devices', async () => {
    const res = await agent.get('/devices');
    assert.equal(res.status, 200);
    assert.match(res.text, /Hall Lamp/);
  });

  await t.test('My Account shows the user\'s details', async () => {
    const res = await agent.get('/my-account');
    assert.equal(res.status, 200);
    assert.match(res.text, new RegExp(user.username));
    assert.match(res.text, new RegExp(user.email.replace('.', '\\.')));
  });

  let created;
  await t.test('create a device (PUT /devices) assigns an endpointId', async () => {
    const res = await agent
      .put('/devices')
      .set('Origin', SITE_ORIGIN)
      .send({
        friendlyName: 'Kitchen Blind',
        description: 'Blind',
        capabilities: ['RangeController'],
        displayCategories: ['EXTERIOR_BLIND'],
        reportState: true,
        attributes: { rangeController: { minimumValue: 0, maximumValue: 100 } },
      });
    assert.equal(res.status, 201);
    created = res.body;
    assert.equal(created.username, user.username);
    assert.equal(typeof created.endpointId, 'number');
  });

  await t.test('duplicate device names are rejected', async () => {
    const res = await agent
      .put('/devices')
      .set('Origin', SITE_ORIGIN)
      .send({ friendlyName: 'Kitchen Blind', capabilities: ['PowerController'], displayCategories: ['SWITCH'] });
    // 409 Conflict from 0.60; a server error before
    assert.ok([409, 500].includes(res.status), String(res.status));
  });

  await t.test('edit a device (POST /device/:id)', async () => {
    const res = await agent
      .post('/device/' + created._id)
      .set('Origin', SITE_ORIGIN)
      .send(Object.assign({}, created, { friendlyName: 'Kitchen Blind 2', description: 'Edited' }));
    assert.equal(res.status, 201);
    const saved = await Devices.findById(created._id);
    assert.equal(saved.friendlyName, 'Kitchen Blind 2');
    assert.equal(saved.endpointId, created.endpointId);
  });

  await t.test('users cannot edit another user\'s device', async () => {
    const other = await fixtures.createUser();
    const theirs = await fixtures.createDevice(other);
    const res = await agent
      .post('/device/' + theirs._id)
      .set('Origin', SITE_ORIGIN)
      .send({ _id: theirs._id, username: other.username, friendlyName: 'Changed' });
    assert.equal(res.status, 401);
    assert.notEqual((await Devices.findById(theirs._id)).friendlyName, 'Changed');
  });

  await t.test('delete a device', async () => {
    const res = await agent.delete('/device/' + created._id).set('Origin', SITE_ORIGIN);
    assert.equal(res.status, 202);
    assert.equal(await Devices.findById(created._id), null);
    assert.ok(await Devices.findById(lamp._id));
  });

  await t.test('update own email and country (POST /account/:id)', async () => {
    const res = await agent
      .post('/account/' + user._id)
      .set('Origin', SITE_ORIGIN)
      .send({ username: user.username, email: 'changed-' + user.email, country: 'us', currentPassword: fixtures.PASSWORD });
    assert.equal(res.status, 201);
    assert.equal(res.body.email, 'changed-' + user.email);
    const saved = await Account.findById(user._id);
    assert.equal(saved.email, 'changed-' + user.email);
    assert.equal(saved.country, 'US');
    assert.equal(saved.region, 'Americas');
  });

  await t.test('an account with a legacy email that fails today\'s pattern can still be updated', async () => {
    const legacy = await fixtures.createUser({ email: 'legacy-' + Date.now() + '@localhost' });
    const legacyAgent = await fixtures.login(app, legacy);
    const res = await legacyAgent
      .post('/account/' + legacy._id)
      .set('Origin', SITE_ORIGIN)
      .send({ username: legacy.username, email: legacy.email, country: 'us' });
    assert.equal(res.status, 201);
    assert.equal((await Account.findById(legacy._id)).country, 'US');
  });

  await t.test('changing only the letter case of your own email address works', async () => {
    const owner = await fixtures.createUser();
    const ownerAgent = await fixtures.login(app, owner);
    const res = await ownerAgent
      .post('/account/' + owner._id)
      .set('Origin', SITE_ORIGIN)
      .send({ username: owner.username, email: owner.email.toUpperCase(), country: 'GB', currentPassword: fixtures.PASSWORD });
    assert.equal(res.status, 201);
    assert.equal((await Account.findById(owner._id)).email, owner.email.toUpperCase());
  });

  await t.test('accounts that already share an email can still save their details', async () => {
    const shared = 'shared-' + Date.now() + '@example.test';
    const first = await fixtures.createUser({ email: shared });
    // Written directly: registration refuses an email that is already in use,
    // but older accounts can share one
    const second = await fixtures.createUser();
    await Account.updateOne({ _id: second._id }, { $set: { email: shared } });
    const firstAgent = await fixtures.login(app, first);
    const res = await firstAgent
      .post('/account/' + first._id)
      .set('Origin', SITE_ORIGIN)
      .send({ username: first.username, email: shared, country: 'fr' });
    assert.equal(res.status, 201);
    assert.equal((await Account.findById(first._id)).country, 'FR');
  });

  await t.test('change password while logged in; MQTT password follows', async () => {
    const newPassword = 'Another-Strong-Pass-3';
    const res = await agent
      .post('/change-password')
      .set('Origin', SITE_ORIGIN)
      .type('form')
      .send({ currentPassword: PASSWORD, password: newPassword });
    assert.equal(res.status, 202);
    const account = await Account.findByUsername(user.username, true);
    assert.equal(account.mqttPass, 'PBKDF2$sha256$901$' + account.salt + '$' + account.hash);
    await fixtures.login(app, account, newPassword);
  });
};
