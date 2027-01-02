'use strict';
// Basic speakers (Speaker (basic): volume up and down, mute) in Google
// Home, and the bridge check they need (src/services/bridge-support.js).
// Google's Volume trait with commandOnlyVolume true ("one-way"
// communication): "States are only relevant if the attribute
// commandOnlyVolume is false", so no volume state is ever given. The
// add-in maps volumeRelative and mute only from 0.5.0, so basic speakers
// are offered, and their commands sent, only while every bridge the
// account used in the last 30 days runs 0.5.0 or later and no older add-in
// has answered in that time.
const assert = require('assert/strict');
const path = require('path');
const mongoose = require('mongoose');
const request = require('supertest');
const google = require('../specs/google-checker');
const testFlags = require('../flags');

const DAY = 24 * 60 * 60 * 1000;
// A 0.5 add-in's install ID, which it sends with each response
const BRIDGE_ID = '3f2b6c1e-8d4a-4b7e-9c2f-1a5d6e7f8a9b';
const VOLUME = 'action.devices.traits.Volume';

module.exports = async (t, { app, broker, fixtures, SRC }) => {
  const ghome = require(path.join(SRC, 'services', 'func-ghome'));
  const support = require(path.join(SRC, 'services', 'bridge-support'));
  const state = require(path.join(SRC, 'services', 'state'));
  const collection = () => mongoose.connection.collection('bridges');
  const bridge = (account, bridgeId, fields) =>
    collection().insertOne(Object.assign({ username: account.username, accountId: account._id, bridgeId, expireAt: new Date(Date.now() + 90 * DAY) }, fields));
  const online = (version) => ({ version, status: 'online', lastOnlineAt: new Date() });

  const user = await fixtures.createUser({ activeServices: ['Google'] });
  const token = await fixtures.bearerToken(user);
  const action = (body) => request(app).post('/api/ghome/action').set('Authorization', 'Bearer ' + token).send(body);
  const speaker = await fixtures.createDevice(user, {
    friendlyName: 'Kitchen Radio',
    capabilities: ['StepSpeaker'],
    displayCategories: ['SPEAKER'],
    reportState: true,
    // A volume stored through the API is still never given
    state: { volume: 30, mute: false, time: new Date().toISOString() },
  });
  const tv = await fixtures.createDevice(user, {
    friendlyName: 'Bedroom TV',
    capabilities: ['PowerController', 'StepSpeaker'],
    displayCategories: ['TV'],
    reportState: true,
    state: { power: 'ON', time: new Date().toISOString() },
  });
  const full = await fixtures.createDevice(user, {
    friendlyName: 'Lounge Speaker',
    capabilities: ['Speaker'],
    displayCategories: ['SPEAKER'],
    reportState: true,
    state: { volume: 40, mute: false, time: new Date().toISOString() },
  });
  const sync = async () => {
    const res = await action({ requestId: 'sync-speakers', inputs: [{ intent: 'action.devices.SYNC' }] });
    assert.equal(res.status, 200);
    assert.deepEqual(google.checkSync(res.body), []);
    return Object.fromEntries(res.body.payload.devices.map((d) => [d.id, d]));
  };
  const execute = (device, execution) =>
    action({
      requestId: 'exec-speaker',
      inputs: [{ intent: 'action.devices.EXECUTE', payload: { commands: [{ devices: [{ id: String(device.endpointId) }], execution: [].concat(execution) }] } }],
    });
  const commandsTo = (device, from) => broker.published.slice(from).filter((p) => p.topic === 'command/' + user.username + '/' + device.endpointId);

  await t.test('the bridge check: closed with no record or while recording is off', async () => {
    testFlags.set('notice-recording', 'on');
    assert.equal(await support.supportsNewCommandsAsync(user), false, 'no record');
    await bridge(user, BRIDGE_ID, online('0.5.0'));
    assert.equal(await support.supportsNewCommandsAsync(user), true, 'one 0.5.0 bridge online');
    testFlags.set('notice-recording', 'off');
    assert.equal(await support.supportsNewCommandsAsync(user), false, 'recording off');
    // Switched off: early access does not bring it back
    await testFlags.earlyAccess('someone-else, ' + user.username);
    assert.equal(await support.supportsNewCommandsAsync(user), false, 'switched off beats early access');
    // Before the notice date, recording on for early access only: this
    // account's records are not kept up to date, so they do not count
    testFlags.reset();
    await testFlags.earlyAccess('someone-else');
    try {
      assert.equal(await support.supportsNewCommandsAsync(user), false, 'recording on for another account only');
      await testFlags.earlyAccess('someone-else, ' + user.username);
      assert.equal(await support.supportsNewCommandsAsync(user), true, 'recording on for this early-access account');
    } finally {
      await testFlags.earlyAccess();
    }
    testFlags.set('notice-recording', 'on');
  });

  await t.test('the bridge check: every bridge seen in 30 days must run 0.5.0 or later', async () => {
    const other = await fixtures.createUser();
    await bridge(other, 'new', online('0.6.0'));
    assert.equal(await support.supportsNewCommandsAsync(other), true);
    await bridge(other, 'old', { version: '0.4.9', status: 'offline', lastOnlineAt: new Date(Date.now() - 2 * DAY) });
    assert.equal(await support.supportsNewCommandsAsync(other), false, 'an older bridge seen 2 days ago');
    await collection().updateOne({ username: other.username, bridgeId: 'old' }, { $set: { lastOnlineAt: new Date(Date.now() - 31 * DAY) } });
    assert.equal(await support.supportsNewCommandsAsync(other), true, 'not seen for 31 days');
    await bridge(other, 'odd', Object.assign(online('unknown')));
    assert.equal(await support.supportsNewCommandsAsync(other), false, 'a version that is not known');
  });

  await t.test('the bridge check: an older add-in answering in 30 days closes it', async () => {
    const other = await fixtures.createUser();
    await bridge(other, 'new', online('0.5.1'));
    await bridge(other, 'legacy', { lastTrafficAt: new Date(Date.now() - 3 * DAY) });
    assert.equal(await support.supportsNewCommandsAsync(other), false);
    await collection().updateOne({ username: other.username, bridgeId: 'legacy' }, { $set: { lastTrafficAt: new Date(Date.now() - 40 * DAY) } });
    assert.equal(await support.supportsNewCommandsAsync(other), true);
  });

  await t.test('the bridge check: records of an older account with the same name do not count', async () => {
    const other = await fixtures.createUser();
    await collection().insertOne({ username: other.username, accountId: new mongoose.Types.ObjectId(), bridgeId: 'x', version: '0.6.0', status: 'online', lastOnlineAt: new Date() });
    assert.equal(await support.supportsNewCommandsAsync(other), false);
  });

  let synced = {};
  await t.test('SYNC: a basic speaker gets a one-way Volume', async () => {
    synced = await sync();
    const expected = { volumeMaxLevel: 100, volumeCanMuteAndUnmute: true, commandOnlyVolume: true, levelStepSize: 1 };
    const s = synced[String(speaker.endpointId)];
    assert.equal(s.type, 'action.devices.types.SPEAKER');
    assert.deepEqual(s.traits, [VOLUME]);
    assert.deepEqual(s.attributes, expected);
    const t2 = synced[String(tv.endpointId)];
    assert.deepEqual(t2.traits, ['action.devices.traits.OnOff', VOLUME]);
    assert.deepEqual(t2.attributes, expected);
    assert.deepEqual(synced[String(full.endpointId)].attributes, { volumeMaxLevel: 100, volumeCanMuteAndUnmute: true });
  });

  await t.test('QUERY and Report State never give a volume for a basic speaker', async () => {
    const res = await action({ requestId: 'query-speakers', inputs: [{ intent: 'action.devices.QUERY', payload: { devices: [speaker, tv, full].map((d) => ({ id: String(d.endpointId) })) } }] });
    assert.deepEqual(google.checkQuery(res.body, synced), []);
    const answers = res.body.payload.devices;
    assert.deepEqual(answers[String(speaker.endpointId)], { status: 'SUCCESS', online: true });
    assert.deepEqual(answers[String(tv.endpointId)], { status: 'SUCCESS', online: true, on: true });
    assert.equal(answers[String(full.endpointId)].currentVolume, 40);
    const offers = await ghome.offersAsync(user, [speaker]);
    assert.equal(await state.reportable.google(speaker, offers), undefined);
  });

  await t.test('EXECUTE: volume up and mute are sent as Google sent them, answered with online only', async () => {
    for (const execution of [
      { command: 'action.devices.commands.volumeRelative', params: { relativeSteps: -2 } },
      { command: 'action.devices.commands.mute', params: { mute: true } },
    ]) {
      const from = broker.published.length;
      const pending = execute(speaker, execution).then((r) => r);
      let published;
      for (let i = 0; i < 100 && !published; i++) {
        published = commandsTo(speaker, from)[0];
        if (!published) await new Promise((r) => setTimeout(r, 20));
      }
      assert.ok(published, execution.command + ' sent');
      const message = JSON.parse(published.message);
      assert.deepEqual(message.execution.execution, [execution]);
      broker.emit('message', 'response/' + user.username + '/' + speaker.endpointId, Buffer.from(JSON.stringify({ messageId: message.requestId, success: true, installId: BRIDGE_ID })));
      const res = await pending;
      assert.deepEqual(google.checkExecute(res.body, synced), []);
      assert.deepEqual(res.body.payload.commands, [{ ids: [String(speaker.endpointId)], status: 'SUCCESS', states: { online: true } }]);
    }
  });

  await t.test('EXECUTE: setting a volume is refused, alone or with mute, and nothing is sent', async () => {
    const setVolume = { command: 'action.devices.commands.setVolume', params: { volumeLevel: 20 } };
    for (const executions of [[setVolume], [{ command: 'action.devices.commands.mute', params: { mute: false } }, setVolume]]) {
      const from = broker.published.length;
      const res = await execute(speaker, executions);
      assert.deepEqual(res.body.payload.commands, [{ ids: [String(speaker.endpointId)], status: 'ERROR', errorCode: 'functionNotSupported' }]);
      assert.equal(commandsTo(speaker, from).length, 0);
    }
  });

  await t.test('with an older bridge, a basic speaker is left out and its commands refused', async () => {
    await bridge(user, 'legacy', { lastTrafficAt: new Date() });
    const devices = await sync();
    assert.equal(devices[String(speaker.endpointId)], undefined);
    assert.deepEqual(devices[String(tv.endpointId)].traits, ['action.devices.traits.OnOff']);
    for (const execution of [
      { command: 'action.devices.commands.volumeRelative', params: { relativeSteps: 1 } },
      { command: 'action.devices.commands.mute', params: { mute: true } },
    ]) {
      const from = broker.published.length;
      const res = await execute(tv, execution);
      assert.deepEqual(res.body.payload.commands, [{ ids: [String(tv.endpointId)], status: 'ERROR', errorCode: 'functionNotSupported' }], execution.command);
      assert.equal(commandsTo(tv, from).length, 0);
    }
    // A full speaker is not affected
    assert.ok(devices[String(full.endpointId)]);
    await collection().deleteOne({ username: user.username, bridgeId: 'legacy' });
  });
};
