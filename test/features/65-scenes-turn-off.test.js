'use strict';
// Scenes that can be turned off (src/services/scenes.js). A scene set to
// "Can be turned off" is offered to Alexa (supportsDeactivation: "include
// the supportsDeactivation property to specify whether you support
// deactivating a scene") and to Google (sceneReversible: "Indicates that
// this scene can be cancelled"), while the account's bridges take
// Deactivate (add-in 0.5.0 or later). A Deactivate the flow acknowledges
// gets Alexa's DeactivationStarted event. Otherwise it is refused before
// anything is sent: Google functionNotSupported, Alexa 418 (the Lambda
// answers INVALID_DIRECTIVE).
const assert = require('assert/strict');
const path = require('path');
const mongoose = require('mongoose');
const request = require('supertest');
const google = require('../specs/google-checker');
const alexaSchema = require('../specs/alexa-schema');
const testFlags = require('../flags');

const DAY = 24 * 60 * 60 * 1000;
// A 0.5 add-in's install ID, which it sends with each response
const BRIDGE_ID = '3f2b6c1e-8d4a-4b7e-9c2f-1a5d6e7f8a9b';

module.exports = async (t, { app, broker, fixtures, SRC }) => {
  const scenes = require(path.join(SRC, 'services', 'scenes'));
  const alexa = require(path.join(SRC, 'services', 'func-alexa'));
  const ghome = require(path.join(SRC, 'services', 'func-ghome'));
  const bridges = () => mongoose.connection.collection('bridges');
  testFlags.set('notice-recording', 'on');

  await t.test('canTurnOff: only a scene stored with true', () => {
    const scene = (value) => ({ capabilities: ['SceneController'], attributes: { sceneReversible: value } });
    assert.equal(scenes.canTurnOff(scene(true)), true);
    assert.equal(scenes.canTurnOff(scene(false)), false);
    assert.equal(scenes.canTurnOff(scene('true')), false);
    assert.equal(scenes.canTurnOff({ capabilities: ['SceneController'], attributes: {} }), false);
    assert.equal(scenes.canTurnOff({ capabilities: ['SceneController'] }), false);
    assert.equal(scenes.canTurnOff({ capabilities: ['PowerController'], attributes: { sceneReversible: true } }), false);
    assert.equal(scenes.alexaEventName('Activate'), 'ActivationStarted');
    assert.equal(scenes.alexaEventName('Deactivate'), 'DeactivationStarted');
  });

  const user = await fixtures.createUser({ activeServices: ['Amazon', 'Google'] });
  const token = await fixtures.bearerToken(user);
  const scene = (name, reversible) =>
    fixtures.createDevice(user, {
      friendlyName: name,
      capabilities: ['SceneController'],
      displayCategories: ['ACTIVITY_TRIGGER'],
      reportState: false,
      attributes: { sceneReversible: reversible },
      state: { time: new Date().toISOString() },
    });
  const reversible = await scene('Movie Time', true);
  const fixed = await scene('Good Night', false);
  const bridgeOn = () =>
    bridges().insertOne({ username: user.username, accountId: user._id, bridgeId: BRIDGE_ID, version: '0.6.0', status: 'online', lastOnlineAt: new Date(), expireAt: new Date(Date.now() + 90 * DAY) });
  const bridgeOff = () => bridges().deleteMany({ username: user.username });

  const discovery = async () => {
    const res = await request(app).get('/api/v1/devices').set('Authorization', 'Bearer ' + token);
    assert.equal(res.status, 200);
    const sceneOf = (d) => res.body.find((e) => e.endpointId === String(d.endpointId)).capabilities.find((c) => c.interface === 'Alexa.SceneController');
    return { reversible: sceneOf(reversible), fixed: sceneOf(fixed), endpoints: res.body };
  };
  const googleSync = async () => {
    const res = await request(app).post('/api/ghome/action').set('Authorization', 'Bearer ' + token).send({ requestId: 'sync-scenes', inputs: [{ intent: 'action.devices.SYNC' }] });
    assert.deepEqual(google.checkSync(res.body), []);
    return Object.fromEntries(res.body.payload.devices.map((d) => [d.id, d]));
  };
  const commandsTo = (device, from) => broker.published.slice(from).filter((p) => p.topic === 'command/' + user.username + '/' + device.endpointId);
  const waitFor = async (device, from) => {
    for (let i = 0; i < 100; i++) {
      const found = commandsTo(device, from)[0];
      if (found) return JSON.parse(found.message);
      await new Promise((r) => setTimeout(r, 20));
    }
    return undefined;
  };
  let commands = 0;
  const alexaScene = async (device, name, acknowledged = true) => {
    const messageId = 'scene-' + name + '-' + ++commands;
    const from = broker.published.length;
    const pending = request(app)
      .post('/api/v1/command2')
      .set('Authorization', 'Bearer ' + token)
      .send({
        directive: {
          header: { namespace: 'Alexa.SceneController', name, payloadVersion: '3', messageId, correlationToken: 'corr-' + commands },
          endpoint: { scope: { type: 'BearerToken', token }, endpointId: String(device.endpointId), cookie: {} },
          payload: {},
        },
      })
      .then((r) => r);
    if (acknowledged) {
      const sent = await waitFor(device, from);
      if (sent) broker.emit('message', 'response/' + user.username + '/' + device.endpointId, Buffer.from(JSON.stringify({ messageId, success: true, installId: BRIDGE_ID })));
    }
    const res = await pending;
    return { res, sent: commandsTo(device, from).length };
  };
  const googleScene = async (device, deactivate) => {
    const from = broker.published.length;
    const pending = request(app)
      .post('/api/ghome/action')
      .set('Authorization', 'Bearer ' + token)
      .send({
        requestId: 'exec-scene',
        inputs: [{ intent: 'action.devices.EXECUTE', payload: { commands: [{ devices: [{ id: String(device.endpointId) }], execution: [{ command: 'action.devices.commands.ActivateScene', params: { deactivate } }] }] } }],
      })
      .then((r) => r);
    const sent = await Promise.race([waitFor(device, from), pending.then(() => undefined)]);
    if (sent) broker.emit('message', 'response/' + user.username + '/' + device.endpointId, Buffer.from(JSON.stringify({ messageId: sent.requestId, success: true, installId: BRIDGE_ID })));
    const res = await pending;
    return { result: res.body.payload.commands[0], sent: sent && sent.execution.execution[0] };
  };

  await t.test('with no bridge on 0.5.0: no scene can be turned off', async () => {
    const found = await discovery();
    assert.equal(found.reversible.supportsDeactivation, false);
    const synced = await googleSync();
    assert.equal(synced[String(reversible.endpointId)].attributes.sceneReversible, false);
    const { res, sent } = await alexaScene(reversible, 'Deactivate', false);
    assert.equal(res.status, 418);
    assert.equal(sent, 0);
    const g = await googleScene(reversible, true);
    assert.deepEqual(g.result, { ids: [String(reversible.endpointId)], status: 'ERROR', errorCode: 'functionNotSupported' });
    assert.equal(g.sent, undefined);
  });

  await bridgeOn();

  await t.test('discovery and SYNC follow the option', async () => {
    const found = await discovery();
    assert.equal(found.reversible.supportsDeactivation, true);
    assert.equal(found.fixed.supportsDeactivation, false);
    const endpoints = await alexa.buildEndpointsAsync([reversible, fixed], { user });
    const message = { event: { header: { namespace: 'Alexa.Discovery', name: 'Discover.Response', payloadVersion: '3', messageId: 'scenes-1' }, payload: { endpoints } } };
    assert.deepEqual(alexaSchema.validate(message), []);
    const synced = await googleSync();
    assert.equal(synced[String(reversible.endpointId)].attributes.sceneReversible, true);
    assert.equal(synced[String(fixed.endpointId)].attributes.sceneReversible, false);
  });

  await t.test('Alexa: Activate gets ActivationStarted and Deactivate DeactivationStarted', async () => {
    for (const [name, event] of [['Activate', 'ActivationStarted'], ['Deactivate', 'DeactivationStarted']]) {
      const { res, sent } = await alexaScene(reversible, name);
      assert.equal(res.status, 200, name);
      assert.equal(sent, 1);
      assert.equal(res.body.event.header.namespace, 'Alexa.SceneController');
      assert.equal(res.body.event.header.name, event);
      assert.equal(res.body.event.header.correlationToken, 'corr-' + commands);
      assert.equal(res.body.event.payload.cause.type, 'VOICE_INTERACTION');
      assert.deepEqual(res.body.context, {});
      assert.deepEqual(alexaSchema.validate(res.body), [], name);
    }
  });

  await t.test('Alexa: Deactivate of a scene that cannot be turned off is refused', async () => {
    const { res, sent } = await alexaScene(fixed, 'Deactivate', false);
    assert.equal(res.status, 418);
    assert.equal(sent, 0);
  });

  await t.test('Google: deactivate is sent as Google sent it, or refused', async () => {
    const on = await googleScene(reversible, true);
    assert.equal(on.result.status, 'SUCCESS');
    assert.deepEqual(on.sent, { command: 'action.devices.commands.ActivateScene', params: { deactivate: true } });
    const off = await googleScene(fixed, true);
    assert.deepEqual(off.result, { ids: [String(fixed.endpointId)], status: 'ERROR', errorCode: 'functionNotSupported' });
    assert.equal(off.sent, undefined);
    const activate = await googleScene(fixed, false);
    assert.equal(activate.result.status, 'SUCCESS');
  });

  await t.test('the bridge check is made again for each command', async () => {
    await bridgeOff();
    await bridges().insertOne({ username: user.username, accountId: user._id, bridgeId: 'legacy', lastTrafficAt: new Date(), expireAt: new Date(Date.now() + 90 * DAY) });
    const g = await googleScene(reversible, true);
    assert.equal(g.result.errorCode, 'functionNotSupported');
    const { res } = await alexaScene(reversible, 'Deactivate', false);
    assert.equal(res.status, 418);
    assert.equal((await ghome.offersAsync(user, [reversible])).newCommands, false);
  });
};
