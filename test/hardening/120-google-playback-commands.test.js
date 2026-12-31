'use strict';
// Google playback: a device with the Playback interface declares
// TransportControl, so Google sends pause, resume, stop, next and previous
// (developers.home.google.com/cloud-to-cloud/traits/transportcontrol).
// Before, only MediaState was declared, which has no commands, and Google
// had nowhere to send them. The execution reaches Node-RED as Google sent
// it: add-in 0.5.0 maps mediaPause to Pause, mediaResume to Play,
// mediaStop, mediaNext and mediaPrevious to Stop, Next and Previous
// (src/protocol/google-execution.ts in the add-in).
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');
const google = require('../specs/google-checker');

module.exports = async (t, { app, broker, fixtures, SRC }) => {
  const ghome = require(path.join(SRC, 'services', 'func-ghome'));
  const usage = require(path.join(SRC, 'services', 'usage'));
  const { commandWord } = require(path.join(SRC, 'services', 'account-activity'));
  const COMMANDS = ['mediaPause', 'mediaResume', 'mediaStop', 'mediaNext', 'mediaPrevious'];
  const user = await fixtures.createUser();
  const token = await fixtures.bearerToken(user);
  const tv = await fixtures.createDevice(user, {
    friendlyName: 'Lounge TV',
    capabilities: ['PowerController', 'PlaybackController', 'Speaker'],
    displayCategories: ['TV'],
    reportState: true,
    state: { power: 'ON', volume: 20, mute: false },
  });
  const action = (body) => request(app).post('/api/ghome/action').set('Authorization', 'Bearer ' + token).send(body);
  let syncDevices = {};

  await t.test('SYNC: Playback declares MediaState and TransportControl with its commands', async () => {
    const res = await action({ requestId: 'sync-playback', inputs: [{ intent: 'action.devices.SYNC' }] });
    assert.equal(res.status, 200);
    assert.deepEqual(google.checkSync(res.body), []);
    syncDevices = Object.fromEntries(res.body.payload.devices.map((d) => [d.id, d]));
    const d = syncDevices[String(tv.endpointId)];
    assert.equal(d.type, 'action.devices.types.TV');
    assert.deepEqual(d.traits, [
      'action.devices.traits.OnOff',
      'action.devices.traits.MediaState',
      'action.devices.traits.TransportControl',
      'action.devices.traits.Volume',
    ]);
    assert.deepEqual(d.attributes.transportControlSupportedCommands, ['NEXT', 'PREVIOUS', 'PAUSE', 'STOP', 'RESUME']);
    assert.equal(d.attributes.supportActivityState, false);
    assert.equal(d.attributes.supportPlaybackState, false);
  });

  await t.test('a device without Playback gets no TransportControl', async () => {
    const synced = await ghome.buildSyncDeviceAsync({
      endpointId: 1, friendlyName: 'TV', capabilities: ['PowerController'], displayCategories: ['TV'], reportState: false, attributes: {},
    });
    assert.deepEqual(synced.traits, ['action.devices.traits.OnOff']);
    assert.equal(synced.attributes.transportControlSupportedCommands, undefined);
  });

  for (const name of COMMANDS) {
    await t.test(name + ' reaches Node-RED as Google sent it and is answered SUCCESS', async () => {
      const topic = 'command/' + user.username + '/' + tv.endpointId;
      const from = broker.published.length;
      const execution = { command: 'action.devices.commands.' + name, params: {} };
      const pending = action({
        requestId: 'exec-' + name,
        inputs: [{ intent: 'action.devices.EXECUTE', payload: { commands: [{ devices: [{ id: String(tv.endpointId) }], execution: [execution] }] } }],
      }).then((r) => r);
      let published;
      for (let i = 0; i < 100 && !published; i++) {
        published = broker.published.slice(from).find((p) => p.topic === topic);
        if (!published) await new Promise((r) => setTimeout(r, 20));
      }
      assert.ok(published, 'sent to Node-RED');
      const message = JSON.parse(published.message);
      assert.deepEqual(message.execution.execution, [execution]);
      assert.deepEqual(message.execution.devices, [{ id: String(tv.endpointId) }]);
      broker.emit('message', 'response/' + user.username + '/' + tv.endpointId, Buffer.from(JSON.stringify({ messageId: message.requestId, success: true })));
      const res = await pending;
      assert.equal(res.status, 200);
      assert.deepEqual(google.checkExecute(res.body, syncDevices), []);
      assert.deepEqual(res.body.payload.commands, [{ ids: [String(tv.endpointId)], status: 'SUCCESS', states: { online: true } }]);
    });
  }

  await t.test('the playback commands are counted by name and shown in plain words', () => {
    const words = { mediaPause: 'pause', mediaResume: 'play', mediaStop: 'stop', mediaNext: 'next', mediaPrevious: 'previous' };
    for (const name of COMMANDS) {
      assert.equal(usage.googleName('action.devices.commands.' + name), name);
      assert.equal(commandWord(name), words[name]);
    }
  });
};
