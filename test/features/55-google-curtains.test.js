'use strict';
// Curtains in Google Home: an interior blind its owner marks "Show as a
// curtain in Google Home" (attributes.googleDeviceType CURTAIN) is sent to
// Google as action.devices.types.CURTAIN, which takes OpenClose as BLINDS
// does (developers.home.google.com/cloud-to-cloud/guides/curtain). Alexa
// has no curtain display category, so Alexa still gets INTERIOR_BLIND.
// Commands and state do not change. A device not marked keeps its type.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');
const google = require('../specs/google-checker');
const alexaSchema = require('../specs/alexa-schema');

module.exports = async (t, { app, fixtures, SRC }) => {
  const alexa = require(path.join(SRC, 'services', 'func-alexa'));
  const { SITE_ORIGIN } = fixtures;
  const user = await fixtures.createUser();
  const agent = await fixtures.login(app, user);
  const token = await fixtures.bearerToken(user);
  const blind = (name, type, attributes) => ({
    friendlyName: name,
    description: 'Node-RED device',
    capabilities: ['RangeController'],
    displayCategories: [type],
    reportState: true,
    attributes,
  });
  const save = async (body) => {
    const res = await agent.put('/devices').set('Origin', SITE_ORIGIN).send(body);
    assert.ok(res.status < 300, 'saved: ' + res.status + ' ' + JSON.stringify(res.body));
    return fixtures.Devices.findOne({ username: user.username, friendlyName: body.friendlyName });
  };
  const curtain = await save(blind('Lounge Curtain', 'INTERIOR_BLIND', { googleDeviceType: 'CURTAIN' }));
  const plain = await save(blind('Kitchen Blind', 'INTERIOR_BLIND', {}));
  const awning = await save(blind('Patio Awning', 'EXTERIOR_BLIND', { googleDeviceType: 'CURTAIN' }));
  await fixtures.Devices.updateOne({ _id: curtain._id }, { $set: { state: { rangeValue: 40, time: new Date().toISOString() } } });
  const action = (body) => request(app).post('/api/ghome/action').set('Authorization', 'Bearer ' + token).send(body);
  let syncDevices = {};

  await t.test('the portal saves the curtain choice with the device', () => {
    assert.equal(curtain.attributes.googleDeviceType, 'CURTAIN');
    assert.deepEqual(curtain.displayCategories, ['INTERIOR_BLIND']);
  });

  await t.test('SYNC: a marked interior blind is a CURTAIN; others keep their type', async () => {
    const res = await action({ requestId: 'sync-curtain', inputs: [{ intent: 'action.devices.SYNC' }] });
    assert.equal(res.status, 200);
    assert.deepEqual(google.checkSync(res.body), []);
    syncDevices = Object.fromEntries(res.body.payload.devices.map((d) => [d.id, d]));
    const c = syncDevices[String(curtain.endpointId)];
    assert.equal(c.type, 'action.devices.types.CURTAIN');
    assert.deepEqual(c.traits, ['action.devices.traits.OpenClose']);
    assert.deepEqual(c.attributes, {}, 'nothing Google does not define');
    assert.equal(syncDevices[String(plain.endpointId)].type, 'action.devices.types.BLINDS');
    assert.equal(syncDevices[String(awning.endpointId)].type, 'action.devices.types.AWNING', 'curtain is for interior blinds only');
  });

  await t.test('QUERY: the position is openPercent, as for a blind', async () => {
    const res = await action({
      requestId: 'query-curtain',
      inputs: [{ intent: 'action.devices.QUERY', payload: { devices: [{ id: String(curtain.endpointId) }] } }],
    });
    assert.deepEqual(google.checkQuery(res.body, syncDevices), []);
    assert.equal(res.body.payload.devices[String(curtain.endpointId)].openPercent, 40);
  });

  await t.test('Alexa: a curtain is discovered exactly as an interior blind', async () => {
    const [c, p] = await alexa.buildEndpointsAsync([curtain, plain]);
    assert.deepEqual(c.displayCategories, ['INTERIOR_BLIND']);
    assert.deepEqual(c.capabilities, p.capabilities);
    assert.deepEqual(
      alexaSchema.validate({ event: { header: { namespace: 'Alexa.Discovery', name: 'Discover.Response', payloadVersion: '3', messageId: 'm' }, payload: { endpoints: [c, p] } } }),
      []
    );
  });

  await t.test('the device form offers the choice under Interior blind, hidden until that type is chosen', async () => {
    const page = (await agent.get('/devices').set('Accept', 'text/html')).text;
    const option = page.match(/<div class="form-check ms-4" id="googleCurtainOption" hidden>[\s\S]*?<\/div>/);
    assert.ok(option, 'the option is there');
    assert.match(option[0], /id="GoogleCurtain"/);
    assert.match(option[0], /Show as a curtain in Google Home/);
    assert.doesNotMatch(option[0], /name="appType"/, 'not a device type of its own');
    assert.ok(page.indexOf('id="googleCurtainOption"') > page.indexOf('id="INTERIOR_BLIND"'));
    // The form sends it with the device, and loads it again on edit
    assert.match(page, /device\.attributes\.googleDeviceType = "CURTAIN"/);
    assert.match(page, /\$\('#GoogleCurtain'\)\.prop\('checked', \(device\.attributes \|\| \{\}\)\.googleDeviceType === "CURTAIN"\)/);
  });
};
