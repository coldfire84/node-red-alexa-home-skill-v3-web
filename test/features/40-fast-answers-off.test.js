'use strict';
// Early answers switched off (FAST_ANSWERS and FAST_ANSWERS_SILENT off, the
// default) answer exactly as 0.61 did: the responses and the published
// commands below were recorded against 0.61.0 (test/recorded/
// fast-answers-off.json; RECORD_FAST_ANSWERS_OFF=1 writes it again, run
// with SRC_DIR pointing at the 0.61 tree). Nothing here needs the
// fast-answers module, so the same file runs against 0.61. The broker
// connection lost and every install offline would each be answered early
// in on mode; off, they wait as before.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const request = require('supertest');

const RECORDED = path.join(__dirname, '..', 'recorded', 'fast-answers-off.json');
const A = '11111111-1111-4111-8111-111111111111';
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

module.exports = async (t, { app, broker, fixtures, SRC }) => {
  let fa = null;
  try {
    fa = require(path.join(SRC, 'services', 'fast-answers'));
  } catch (e) {
    // 0.61: no such module
  }
  const saved = fa ? Object.assign({}, fa.settings) : null;
  if (fa) Object.assign(fa.settings, { fastMode: () => 'off', silentMode: () => 'off' });
  const user = await fixtures.createUser();
  const plug = await fixtures.createDevice(user, { friendlyName: 'Recorded Plug', capabilities: ['PowerController'], displayCategories: ['SMARTPLUG'] });
  const lamp = await fixtures.createDevice(user, { friendlyName: 'Recorded Lamp', capabilities: ['PowerController'], displayCategories: ['LIGHT'] });
  const token = await fixtures.bearerToken(user);
  // The token and username as they are; device ids only as whole JSON
  // strings or topic levels (they are short numbers)
  const devices = [
    [String(plug.endpointId), 'PLUG'],
    [String(lamp.endpointId), 'LAMP'],
  ];
  const normal = (text) => {
    let out = String(text)
      .split(token)
      .join('TOKEN')
      .split(user.username)
      .join('USER')
      .replace(/c-[0-9a-f]{24}/g, 'MESSAGE-ID')
      .replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z/g, 'TIME');
    for (const [id, name] of devices) {
      out = out.split('"' + id + '"').join('"' + name + '"');
      if (out.endsWith('/' + id)) out = out.slice(0, -id.length) + name;
    }
    return out;
  };
  const send = (topic, payload) => broker.emit('message', topic, payload === null ? Buffer.alloc(0) : Buffer.from(JSON.stringify(payload)), { retain: false });
  const mine = () => broker.published.filter((p) => p.topic.startsWith('command/' + user.username + '/'));
  const directive = (device, messageId) => ({
    directive: {
      header: { namespace: 'Alexa.PowerController', name: 'TurnOn', payloadVersion: '3', messageId, correlationToken: 'c' },
      endpoint: { scope: { type: 'BearerToken', token }, endpointId: String(device.endpointId), cookie: {} },
      payload: {},
    },
  });
  const alexa = (device, messageId) => request(app).post('/api/v1/command2').set('Authorization', 'Bearer ' + token).send(directive(device, messageId)).then((r) => r);
  const execute = (devices, requestId) =>
    request(app)
      .post('/api/ghome/action')
      .set('Authorization', 'Bearer ' + token)
      .send({ requestId, inputs: [{ intent: 'action.devices.EXECUTE', payload: { commands: [{ devices: devices.map((d) => ({ id: String(d.endpointId) })), execution: [{ command: 'action.devices.commands.OnOff', params: { on: true } }] }] } }] })
      .then((r) => r);
  async function answer(device, before, success) {
    const forDevice = () => mine().filter((p) => p.topic.endsWith('/' + device.endpointId));
    while (forDevice().length === before) await tick();
    const message = JSON.parse(forDevice().pop().message);
    const messageId = message.requestId || message.directive.header.messageId;
    send('response/' + user.username + '/' + device.endpointId, { messageId, success });
  }
  const shape = (res) => ({ status: res.status, type: res.headers['content-type'] || null, body: normal(res.text) });
  const results = {};
  try {
    // Every install of the account offline (on mode would answer at once)
    send('availability/' + user.username + '/' + A, { status: 'online', schema: 1, version: '0.5.0', devices: [String(lamp.endpointId)] });
    send('availability/' + user.username + '/' + A, null);

    let pending = alexa(plug, 'rec-ack');
    await answer(plug, 0, true);
    results.alexaAcknowledged = shape(await pending);
    pending = alexa(plug, 'rec-error');
    await answer(plug, 1, false);
    results.alexaNodeRedError = shape(await pending);
    results.alexaTimeout = shape(await alexa(plug, 'rec-timeout'));
    // Not connected to the broker (on mode: 503 SERVICE, not published)
    broker.connected = false;
    try {
      results.alexaNotConnected = shape(await alexa(plug, 'rec-down'));
    } finally {
      broker.connected = true;
    }
    pending = execute([plug, lamp], 'rec-google');
    await answer(lamp, 0, true);
    results.googleOneAcknowledged = shape(await pending);
    results.published = mine().map((p) => ({ topic: normal(p.topic), message: normal(p.message), options: p.options }));
  } finally {
    if (fa) Object.assign(fa.settings, saved);
    broker.connected = true;
  }

  if (process.env.RECORD_FAST_ANSWERS_OFF === '1') {
    fs.mkdirSync(path.dirname(RECORDED), { recursive: true });
    fs.writeFileSync(RECORDED, JSON.stringify(results, null, 2) + '\n');
  }
  const recorded = JSON.parse(fs.readFileSync(RECORDED, 'utf8'));
  for (const key of Object.keys(recorded)) {
    await t.test('off answers as 0.61: ' + key, () => {
      assert.deepEqual(results[key], recorded[key]);
    });
  }
};
