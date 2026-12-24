'use strict';
// A malformed Google request gets a 4xx answer; it never leaves the request
// unanswered or ends the process (Express 4 does not handle a rejected async
// handler, and Node.js 16 exits on an unhandled rejection).
const assert = require('assert/strict');
const request = require('supertest');

module.exports = async (t, { app, fixtures }) => {
  const user = await fixtures.createUser();
  await fixtures.createDevice(user);
  const token = await fixtures.bearerToken(user);
  const post = () =>
    request(app).post('/api/ghome/action').set('Authorization', 'Bearer ' + token).timeout(3000);
  const rejections = [];
  const onRejection = (error) => rejections.push(String(error && error.message));
  process.on('unhandledRejection', onRejection);
  try {
    const cases = [
      ['no body', () => post()],
      ['an empty object', () => post().send({})],
      ['inputs not a list', () => post().send({ requestId: 'm-1', inputs: 'SYNC' })],
      ['inputs empty', () => post().send({ requestId: 'm-2', inputs: [] })],
      ['inputs [null]', () => post().send({ requestId: 'm-3', inputs: [null] })],
      ['no requestId', () => post().send({ inputs: [{ intent: 'action.devices.SYNC' }] })],
      ['an unknown intent', () => post().send({ requestId: 'm-4', inputs: [{ intent: 'action.devices.UNKNOWN' }] })],
      ['a list as the body', () => post().send([{ requestId: 'm-5' }])],
      ['garbage JSON', () => post().set('Content-Type', 'application/json').send('{"requestId": "m-6", inputs: [')],
      ['QUERY without devices', () => post().send({ requestId: 'm-7', inputs: [{ intent: 'action.devices.QUERY', payload: {} }] })],
      ['QUERY with a device without an id', () => post().send({ requestId: 'm-8', inputs: [{ intent: 'action.devices.QUERY', payload: { devices: [null] } }] })],
      ['EXECUTE without a payload', () => post().send({ requestId: 'm-9', inputs: [{ intent: 'action.devices.EXECUTE' }] })],
      ['EXECUTE with no commands', () => post().send({ requestId: 'm-10', inputs: [{ intent: 'action.devices.EXECUTE', payload: { commands: [] } }] })],
      ['EXECUTE without devices', () => post().send({ requestId: 'm-11', inputs: [{ intent: 'action.devices.EXECUTE', payload: { commands: [{ execution: [{ command: 'action.devices.commands.OnOff', params: { on: true } }] }] } }] })],
      ['EXECUTE without executions', () => post().send({ requestId: 'm-12', inputs: [{ intent: 'action.devices.EXECUTE', payload: { commands: [{ devices: [{ id: '1' }] }] } }] })],
      ['EXECUTE with params that are not an object', () => post().send({ requestId: 'm-13', inputs: [{ intent: 'action.devices.EXECUTE', payload: { commands: [{ devices: [{ id: '1' }], execution: [{ command: 'action.devices.commands.OnOff', params: 'on' }] }] } }] })],
    ];
    for (const [name, send] of cases) {
      await t.test(name + ': answered with a 4xx, the next request works', async () => {
        let res;
        try {
          res = await send();
        } catch (e) {
          assert.fail('no answer: ' + e.message);
        }
        assert.ok(res.status >= 400 && res.status < 500, name + ': HTTP ' + res.status);
        await new Promise((resolve) => setImmediate(resolve));
        assert.deepEqual(rejections, [], 'unhandled rejection (would end the process)');
        const sync = await post().send({ requestId: 'm-ok', inputs: [{ intent: 'action.devices.SYNC' }] });
        assert.equal(sync.status, 200);
        assert.equal(sync.body.payload.devices.length, 1);
      });
    }
  } finally {
    process.removeListener('unhandledRejection', onRejection);
  }
};
