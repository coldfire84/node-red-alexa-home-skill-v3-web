'use strict';
// What Alexa and Google are told when an existing device's capabilities,
// name or type change, and why.
//
// Amazon (developer.amazon.com, read 2026-12-22):
// - AddOrUpdateReport's payload.endpoints is an "Array of Endpoint objects"
//   and may hold "all the endpoints associated with the customer account,
//   or only the new or updated endpoints" (Alexa.Discovery). Each endpoint
//   object has its required fields (Alexa.Discovery objects).
// - "You must proactively send an Alexa.Discovery.AddOrUpdateReport message
//   if the feature support of your endpoint changes after your initial
//   discovery response"; the example resends the whole endpoint
//   (Alexa.InputController).
// - Amazon does not say whether a resent endpoint replaces or is merged
//   with what Alexa holds. Sending the complete current endpoint (every
//   required field and the full capability list) is right under either
//   reading: an added capability is in the list, a removed one is not.
// - The endpointId "must be consistent for all discovery requests for the
//   same device" (Alexa.Discovery objects). DeleteReport tells Alexa "the
//   device is no longer in use"; what Alexa then does to routines and
//   groups that use it is not documented. So an edit never sends a
//   DeleteReport and never changes the endpointId; DeleteReport is only for
//   a deleted device.
//
// Google (developers.home.google.com, read 2026-12-22):
// - Request Sync is required when a user adds, removes or renames a device,
//   or "If you implement a new device type, trait, or add a new device
//   feature" (Request Sync); SYNC then returns "all devices associated with
//   the user" with their current traits (SYNC intent).
// - The device id "should be immutable for the device; if it changes, the
//   Assistant will treat it as a new device" (SYNC intent).
const assert = require('assert/strict');
const crypto = require('crypto');
const path = require('path');
const request = require('supertest');
const platformFakes = require('../platform-fakes');
const alexaSchema = require('../specs/alexa-schema');
const google = require('../specs/google-checker');

module.exports = async (t, { app, fixtures, SRC }) => {
  const fakes = platformFakes(SRC);
  const notify = require(path.join(SRC, 'services', 'notify'));
  const homegraph = require(path.join(SRC, 'services', 'homegraph'));
  const AlexaAuth = fixtures.model('alexa-auth');
  const { Account, Devices, SITE_ORIGIN } = fixtures;
  const GOOGLE_TOKEN = 'https://accounts.google.com/o/oauth2/token';
  const REQUEST_SYNC =
    'https://homegraph.googleapis.com/v1/devices:requestSync';
  await notify.whenIdle();
  const saved = Object.assign({}, notify.options);
  const { privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });

  const user = await fixtures.createUser();
  await Account.updateOne(
    { _id: user._id },
    { $set: { activeServices: ['Amazon', 'Google'] } }
  );
  const grant = await AlexaAuth.AlexaAuthGrantCode.create({
    user: user._id,
    code: 'g-' + user._id,
    region: 'EU',
  });
  await AlexaAuth.AlexaAuthRefreshToken.create({
    user: user._id,
    token: 'Atzr|r-' + user._id,
  });
  await AlexaAuth.AlexaAuthAccessToken.create({
    user: user._id,
    grant: grant._id,
    token: 'Atza|a-' + user._id,
    expires: new Date(Date.now() + 3600000),
  });
  const agent = await fixtures.login(app, user);
  const token = await fixtures.bearerToken(user);
  const light = await fixtures.createDevice(user, {
    friendlyName: 'Garage Light',
    description: 'Light',
    capabilities: ['PowerController'],
    displayCategories: ['LIGHT'],
  });

  const events = (name) =>
    fakes.calls
      .filter(
        (c) => c.url === fakes.GATEWAY.EU && c.data.event.header.name === name
      )
      .map((c) => c.data);
  const syncs = () => fakes.calls.filter((c) => c.url === REQUEST_SYNC);
  const interfaces = (endpoint) =>
    endpoint.capabilities.map((c) => c.interface).sort();
  async function sync() {
    const res = await request(app)
      .post('/api/ghome/action')
      .set('Authorization', 'Bearer ' + token)
      .send({ requestId: 's', inputs: [{ intent: 'action.devices.SYNC' }] });
    assert.deepEqual(
      google.checkSync(res.body, { agentUserId: String(user._id) }),
      []
    );
    return res.body.payload.devices;
  }
  async function change(edit) {
    fakes.install();
    homegraph.setServiceAccount({
      client_email: 'sa@test-project.iam.gserviceaccount.test',
      private_key: privateKey,
    });
    notify.options.debounceMs = 20;
    notify.options.maxWaitMs = 200;
    fakes.on(GOOGLE_TOKEN, {
      status: 200,
      data: { access_token: 'ya29.fake', expires_in: 3600 },
    });
    fakes.on(REQUEST_SYNC, { status: 200, data: {} });
    fakes.on(fakes.GATEWAY.EU, { status: 202, data: '' });
    try {
      await edit();
      await notify.whenIdle();
      const reports = events('AddOrUpdateReport');
      assert.equal(reports.length, 1, 'one AddOrUpdateReport');
      assert.equal(
        events('DeleteReport').length,
        0,
        'an edit never sends a DeleteReport'
      );
      assert.equal(syncs().length, 1, 'one Request Sync');
      assert.deepEqual(
        alexaSchema.validate(reports[0]),
        [],
        'a complete, valid endpoint'
      );
      const endpoint = reports[0].event.payload.endpoints[0];
      assert.equal(
        endpoint.endpointId,
        String(light.endpointId),
        'the endpointId stays'
      );
      assert.equal(
        (await Devices.findById(light._id)).endpointId,
        light.endpointId
      );
      return endpoint;
    } finally {
      fakes.restore();
      homegraph.setServiceAccount(null);
      Object.assign(notify.options, saved);
    }
  }
  const portalEdit = (changes) => async () => {
    const doc = (await Devices.findById(light._id)).toJSON();
    const res = await agent
      .post('/device/' + light._id)
      .set('Origin', SITE_ORIGIN)
      .send(Object.assign(doc, changes));
    assert.equal(res.status, 201);
  };

  await t.test(
    'a capability added: the whole endpoint with the full list; Google syncs the new trait',
    async () => {
      const endpoint = await change(
        portalEdit({
          capabilities: ['PowerController', 'BrightnessController'],
        })
      );
      assert.deepEqual(interfaces(endpoint), [
        'Alexa',
        'Alexa.BrightnessController',
        'Alexa.EndpointHealth',
        'Alexa.PowerController',
      ]);
      assert.equal(endpoint.friendlyName, 'Garage Light');
      assert.deepEqual(endpoint.displayCategories, ['LIGHT']);
      const [device] = (await sync()).filter(
        (d) => d.id === String(light.endpointId)
      );
      assert.deepEqual(device.traits, [
        'action.devices.traits.OnOff',
        'action.devices.traits.Brightness',
      ]);
    }
  );

  await t.test(
    'a capability removed: the full list without it, no DeleteReport; Google drops the trait',
    async () => {
      const endpoint = await change(
        portalEdit({ capabilities: ['PowerController'] })
      );
      assert.deepEqual(interfaces(endpoint), [
        'Alexa',
        'Alexa.EndpointHealth',
        'Alexa.PowerController',
      ]);
      const [device] = (await sync()).filter(
        (d) => d.id === String(light.endpointId)
      );
      assert.deepEqual(device.traits, ['action.devices.traits.OnOff']);
    }
  );

  await t.test(
    'renamed and given another type: same endpointId and Google id, new name and category',
    async () => {
      const endpoint = await change(
        portalEdit({
          friendlyName: 'Garage Switch',
          description: 'Switch',
          displayCategories: ['SWITCH'],
        })
      );
      assert.equal(endpoint.friendlyName, 'Garage Switch');
      assert.equal(endpoint.description, 'Switch');
      assert.deepEqual(endpoint.displayCategories, ['SWITCH']);
      const [device] = (await sync()).filter(
        (d) => d.id === String(light.endpointId)
      );
      assert.equal(device.type, 'action.devices.types.SWITCH');
      assert.equal(device.name.name, 'Garage Switch');
    }
  );

  await t.test('the same through the devices API', async () => {
    const endpoint = await change(async () => {
      const res = await request(app)
        .post('/api/v1/devices')
        .set('Authorization', 'Bearer ' + token)
        .send([
          {
            endpointId: light.endpointId,
            capabilities: ['PowerController', 'BrightnessController'],
            displayCategories: ['LIGHT'],
          },
        ]);
      assert.equal(res.status, 202);
    });
    assert.deepEqual(interfaces(endpoint), [
      'Alexa',
      'Alexa.BrightnessController',
      'Alexa.EndpointHealth',
      'Alexa.PowerController',
    ]);
  });
};
