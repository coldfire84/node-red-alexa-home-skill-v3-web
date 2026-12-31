'use strict';
// Contact sensors in Google Home: type SENSOR with OpenClose in query-only,
// discrete-only mode (developers.home.google.com/cloud-to-cloud/guides/
// sensor: "window sensors should use the OpenClose trait with the
// queryOnlyOpenClose attribute set to true"). Alexa's DETECTED (open) is
// openPercent 100, NOT_DETECTED (closed) 0. States are reported with
// Report State; commands are refused.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');
const google = require('../specs/google-checker');

module.exports = async (t, { app, broker, fixtures, SRC }) => {
  const state = require(path.join(SRC, 'services', 'state'));
  const user = await fixtures.createUser();
  const token = await fixtures.bearerToken(user);
  const sensor = (name, contact) =>
    fixtures.createDevice(user, {
      friendlyName: name,
      capabilities: ['ContactSensor'],
      displayCategories: ['CONTACT_SENSOR'],
      reportState: true,
      state: contact === undefined ? {} : { contact },
    });
  const open = await sensor('Back Door', 'DETECTED');
  const closed = await sensor('Kitchen Window', 'NOT_DETECTED');
  const unknown = await sensor('Garage Door');
  const action = (body) => request(app).post('/api/ghome/action').set('Authorization', 'Bearer ' + token).send(body);
  let syncDevices = {};

  await t.test('SYNC: a contact sensor is a SENSOR with query-only, discrete-only OpenClose', async () => {
    const res = await action({ requestId: 'sync-contact', inputs: [{ intent: 'action.devices.SYNC' }] });
    assert.equal(res.status, 200);
    assert.deepEqual(google.checkSync(res.body), []);
    syncDevices = Object.fromEntries(res.body.payload.devices.map((d) => [d.id, d]));
    const d = syncDevices[String(open.endpointId)];
    assert.ok(d, 'in SYNC');
    assert.equal(d.type, 'action.devices.types.SENSOR');
    assert.deepEqual(d.traits, ['action.devices.traits.OpenClose']);
    assert.deepEqual(d.attributes, { discreteOnlyOpenClose: true, queryOnlyOpenClose: true });
    assert.equal(d.willReportState, true);
  });

  await t.test('QUERY: open is 100, closed is 0, no reading yet has no openPercent', async () => {
    const ids = [open, closed, unknown].map((d) => ({ id: String(d.endpointId) }));
    const res = await action({ requestId: 'query-contact', inputs: [{ intent: 'action.devices.QUERY', payload: { devices: ids } }] });
    assert.equal(res.status, 200);
    assert.deepEqual(google.checkQuery(res.body, syncDevices), []);
    const devices = res.body.payload.devices;
    assert.equal(devices[String(open.endpointId)].openPercent, 100);
    assert.equal(devices[String(closed.endpointId)].openPercent, 0);
    assert.equal(devices[String(unknown.endpointId)].openPercent, undefined);
  });

  await t.test('Report State: the reading is reported as openPercent', async () => {
    assert.deepEqual(await state.reportable.google(open), { openPercent: 100 });
    assert.deepEqual(await state.reportable.google(closed), { openPercent: 0 });
    assert.equal(await state.reportable.google(unknown), undefined, 'nothing to report');
    const body = {
      requestId: 'r',
      agentUserId: String(user._id),
      payload: { devices: { states: { [String(open.endpointId)]: { openPercent: 100 }, [String(closed.endpointId)]: { openPercent: 0 } } } },
    };
    assert.deepEqual(google.checkReportState(body, syncDevices), []);
  });

  await t.test('EXECUTE: a command for a contact sensor is refused and nothing is sent to Node-RED', async () => {
    const from = broker.published.length;
    const res = await action({
      requestId: 'exec-contact',
      inputs: [{
        intent: 'action.devices.EXECUTE',
        payload: { commands: [{ devices: [{ id: String(open.endpointId) }], execution: [{ command: 'action.devices.commands.OpenClose', params: { openPercent: 0 } }] }] },
      }],
    });
    assert.equal(res.status, 200);
    assert.deepEqual(google.checkExecute(res.body, syncDevices), []);
    assert.deepEqual(res.body.payload.commands, [{ ids: [String(open.endpointId)], status: 'ERROR', errorCode: 'functionNotSupported' }]);
    assert.equal(broker.published.slice(from).filter((p) => p.topic.startsWith('command/')).length, 0);
  });

  await t.test('the device form shows Google for the contact sensor type', async () => {
    const agent = await fixtures.login(app, user);
    const page = (await agent.get('/devices').set('Accept', 'text/html')).text;
    const label = page.slice(page.indexOf('for="CONTACT_SENSOR"'), page.indexOf('</label>', page.indexOf('for="CONTACT_SENSOR"')));
    assert.match(label, /alt="Google"/);
  });
};
