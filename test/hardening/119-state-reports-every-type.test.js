'use strict';
// State reports for every device type. Google: a device in SYNC whose
// traits have state is reported (SYNC declares willReportState for it, and
// Report State is required: developers.home.google.com/cloud-to-cloud/
// integration/report-state). Smart switches, TVs and speakers were left
// out before. Alexa: a device that reports state gets a ChangeReport for
// its properties, whatever its type (discovery declares them
// proactivelyReported); one with connectivity only gets none.
const assert = require('assert/strict');
const crypto = require('crypto');
const path = require('path');
const google = require('../specs/google-checker');
const alexaSchema = require('../specs/alexa-schema');
const matrix = require('../specs/device-matrix');
const platformFakes = require('../platform-fakes');

module.exports = async (t, { fixtures, SRC }) => {
  const axios = require('axios');
  const ghome = require(path.join(SRC, 'services', 'func-ghome'));
  const alexa = require(path.join(SRC, 'services', 'func-alexa'));
  const state = require(path.join(SRC, 'services', 'state'));
  const homegraph = require(path.join(SRC, 'services', 'homegraph'));
  const fakes = platformFakes(SRC);
  let nextId = 950000;
  const withId = (d) =>
    Object.assign({ endpointId: nextId++, username: 'reports' }, JSON.parse(JSON.stringify(d)));
  const portal = matrix.portalDevices().map(([label, d]) => [label, withId(d)]);
  const pick = (label, reportState = true) =>
    portal.find(([l, d]) => l === label && d.reportState === reportState)[1];

  await t.test('Google: every device in SYNC whose traits have state is reported, and the report passes the checker', async () => {
    const syncDevices = {};
    const states = {};
    for (const [, d] of portal) {
      const synced = await ghome.buildSyncDeviceAsync(d);
      const reported = await state.reportable.google(d);
      if (!synced) {
        assert.equal(reported, undefined, 'not in SYNC: not reported');
        continue;
      }
      syncDevices[String(d.endpointId)] = synced;
      if (reported) states[String(d.endpointId)] = reported;
    }
    for (const label of ['switch', 'speaker', 'TV PlaybackController+PowerController', 'TV PlaybackController+InputController+Speaker', 'plug', 'light PowerController']) {
      assert.ok(states[String(pick(label).endpointId)], label + ' is reported');
    }
    assert.deepEqual(states[String(pick('switch').endpointId)], { on: false });
    assert.deepEqual(states[String(pick('speaker').endpointId)], { currentVolume: 50, isMuted: false });
    assert.equal(states[String(pick('scene').endpointId)], undefined, 'a scene has no state');
    assert.deepEqual(
      google.checkReportState({ requestId: 'r', agentUserId: 'u-1', payload: { devices: { states } } }, syncDevices),
      []
    );
  });

  await t.test('Google: a speaker with no stored volume sends no partial Volume state', async () => {
    const d = withId(Object.assign(matrix.device('SPEAKER', ['Speaker']), { state: { mute: true, time: '2026-12-22T10:00:00.000Z' } }));
    assert.equal(await state.reportable.google(d), undefined);
    const query = await ghome.queryDeviceStateAsync(d);
    assert.deepEqual(query, { online: true }, 'QUERY matches the report');
  });

  await t.test('Alexa: a device that reports state gets a ChangeReport whatever its type; connectivity alone is not sent', async () => {
    for (const label of ['switch', 'TV PlaybackController+PowerController', 'temperature sensor', 'light PowerController', 'contact sensor']) {
      const d = pick(label);
      const properties = await state.reportable.alexa(d);
      assert.ok(properties && properties.some((p) => p.namespace !== 'Alexa.EndpointHealth'), label);
      const change = alexa.buildChangeReport(d, properties);
      change.event.endpoint.scope.token = 'Atza|token';
      assert.deepEqual(alexaSchema.validate(change), [], label);
    }
    assert.equal(await state.reportable.alexa(pick('switch', false)), undefined, 'reportState off');
    assert.equal(await state.reportable.alexa(pick('light PowerController', false)), undefined, 'reportState off');
    assert.equal(await state.reportable.alexa(pick('scene')), undefined, 'a scene');
    assert.equal(await state.reportable.alexa(pick('speaker')), undefined, 'speaker state is not reported to Alexa');
  });

  await t.test('a smart switch state update reaches Home Graph', async () => {
    const { privateKey } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });
    const user = await fixtures.createUser();
    await fixtures.Account.updateOne({ _id: user._id }, { $set: { activeServices: ['Google'] } });
    const device = await fixtures.createDevice(user, {
      friendlyName: 'Hall Switch',
      capabilities: ['PowerController'],
      displayCategories: ['SWITCH'],
      reportState: true,
      state: { power: 'OFF' },
    });
    fakes.install();
    homegraph.setServiceAccount({ client_email: 'sa@test-project.iam.gserviceaccount.test', private_key: privateKey });
    fakes.on('https://accounts.google.com/o/oauth2/token', { status: 200, data: { access_token: 'ya29.fake-home-graph', expires_in: 3600 } });
    const adapter = axios.defaults.adapter;
    let arrived;
    const sent = new Promise((resolve) => (arrived = resolve));
    axios.defaults.adapter = async (config) => {
      if (!String(config.url).includes('reportStateAndNotification')) return adapter(config);
      arrived(JSON.parse(config.data));
      return { status: 200, statusText: 'OK', headers: {}, config, data: {} };
    };
    try {
      const outcome = await state.updateDeviceState(user.username, device.endpointId, { state: { power: 'ON' } });
      assert.deepEqual(outcome, { outcome: 'updated' });
      const body = await Promise.race([sent, new Promise((r) => setTimeout(() => r('none'), 3000))]);
      assert.notEqual(body, 'none', 'a report was sent');
      assert.equal(body.agentUserId, String(user._id));
      assert.deepEqual(body.payload.devices.states, { [String(device.endpointId)]: { on: true } });
      const synced = await ghome.buildSyncDeviceAsync(device);
      assert.equal(synced.willReportState, true);
      assert.deepEqual(google.checkReportState(body, { [synced.id]: synced }), []);
    } finally {
      axios.defaults.adapter = adapter;
      fakes.restore();
      homegraph.setServiceAccount(null);
    }
  });
};
