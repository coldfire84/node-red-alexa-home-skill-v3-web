'use strict';
// Google open percentages (developers.home.google.com/cloud-to-cloud/
// traits/openclose): openPercent is 0 (closed) to 100 (fully open) in
// EXECUTE answers, QUERY and Report State, whatever Node-RED reported.
// OpenCloseRelative ("open a bit more", openRelativePercent -100 to 100)
// reaches Node-RED as Google sent it (add-in 0.5.1 passes it to flows as
// AdjustRangeValue), and its answer gives the stored position plus the
// change, kept within 0 to 100, when a position is stored.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');
const google = require('../specs/google-checker');

module.exports = async (t, { app, broker, fixtures, SRC }) => {
  const ghome = require(path.join(SRC, 'services', 'func-ghome'));
  const state = require(path.join(SRC, 'services', 'state'));
  const user = await fixtures.createUser();
  const token = await fixtures.bearerToken(user);
  const blind = (name, attributes, rangeValue) =>
    fixtures.createDevice(user, {
      friendlyName: name,
      capabilities: ['RangeController'],
      displayCategories: ['INTERIOR_BLIND'],
      reportState: true,
      attributes,
      state: rangeValue === undefined ? undefined : { rangeValue, time: new Date().toISOString() },
    });
  const lounge = await blind('Lounge Blind', {}, 40);
  const curtain = await blind('Lounge Curtain', { googleDeviceType: 'CURTAIN' }, 90);
  const unknown = await blind('Hall Blind', {});
  const relative = (by) => ({ command: 'action.devices.commands.OpenCloseRelative', params: { openRelativePercent: by } });
  const answer = async (device, execution) => ghome.statesAfterCommand(execution, await ghome.buildSyncDeviceAsync(device), device);
  const action = (body) => request(app).post('/api/ghome/action').set('Authorization', 'Bearer ' + token).send(body);

  await t.test('OpenCloseRelative: the stored position plus the change, kept within 0 to 100', async () => {
    assert.deepEqual(await answer(lounge, relative(5)), { openPercent: 45 });
    assert.deepEqual(await answer(lounge, relative(-10)), { openPercent: 30 });
    assert.deepEqual(await answer(lounge, relative(80)), { openPercent: 100 });
    assert.deepEqual(await answer(lounge, relative(-100)), { openPercent: 0 });
    assert.deepEqual(await answer(curtain, relative(20)), { openPercent: 100 }, 'a curtain too');
    assert.deepEqual(await answer(unknown, relative(5)), {}, 'no stored position: no state');
    assert.deepEqual(await answer(lounge, relative(150)), {}, 'outside -100 to 100: no state');
  });

  await t.test('OpenClose: an openPercent outside 0 to 100 is never answered', async () => {
    const set = (openPercent) => ({ command: 'action.devices.commands.OpenClose', params: { openPercent } });
    assert.deepEqual(await answer(lounge, set(60)), { openPercent: 60 });
    assert.deepEqual(await answer(lounge, set(120)), { openPercent: 100 });
    assert.deepEqual(await answer(lounge, set(-3)), { openPercent: 0 });
  });

  await t.test('a fractional position is answered as a whole percent', async () => {
    const half = await blind('Landing Blind', {}, 42.5);
    assert.deepEqual(await answer(half, relative(5)), { openPercent: 48 }, 'relative: 47.5 rounds to 48');
    assert.deepEqual(await answer(half, { command: 'action.devices.commands.OpenClose', params: { openPercent: 33.3 } }), { openPercent: 33 });
    const states = await ghome.queryDeviceStateAsync(half);
    assert.equal(states.openPercent, 43, 'QUERY and Report State: 42.5 rounds to 43');
    assert.ok(Number.isInteger(states.openPercent));
  });

  await t.test('QUERY and Report State keep a stored position within 0 to 100', async () => {
    const high = await blind('Bedroom Blind', {}, 150);
    const low = await blind('Study Blind', {}, -5);
    const res = await action({
      requestId: 'query-open',
      inputs: [{ intent: 'action.devices.QUERY', payload: { devices: [high, low, unknown].map((d) => ({ id: String(d.endpointId) })) } }],
    });
    const sync = await action({ requestId: 'sync-open', inputs: [{ intent: 'action.devices.SYNC' }] });
    const syncDevices = Object.fromEntries(sync.body.payload.devices.map((d) => [d.id, d]));
    assert.deepEqual(google.checkQuery(res.body, syncDevices), []);
    assert.equal(res.body.payload.devices[String(high.endpointId)].openPercent, 100);
    assert.equal(res.body.payload.devices[String(low.endpointId)].openPercent, 0);
    assert.equal(res.body.payload.devices[String(unknown.endpointId)].openPercent, undefined);
    assert.deepEqual(await state.reportable.google(high), { openPercent: 100 });
    assert.deepEqual(await state.reportable.google(low), { openPercent: 0 });
  });

  await t.test('OpenCloseRelative reaches Node-RED as Google sent it, and the answer has the new position', async () => {
    const topic = 'command/' + user.username + '/' + lounge.endpointId;
    const from = broker.published.length;
    const execution = relative(5);
    const pending = action({
      requestId: 'exec-relative',
      inputs: [{ intent: 'action.devices.EXECUTE', payload: { commands: [{ devices: [{ id: String(lounge.endpointId) }], execution: [execution] }] } }],
    }).then((r) => r);
    let published;
    for (let i = 0; i < 100 && !published; i++) {
      published = broker.published.slice(from).find((p) => p.topic === topic);
      if (!published) await new Promise((r) => setTimeout(r, 20));
    }
    assert.ok(published, 'sent to Node-RED');
    const message = JSON.parse(published.message);
    assert.deepEqual(message.execution.execution, [execution]);
    broker.emit('message', 'response/' + user.username + '/' + lounge.endpointId, Buffer.from(JSON.stringify({ messageId: message.requestId, success: true })));
    const res = await pending;
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.payload.commands, [{ ids: [String(lounge.endpointId)], status: 'SUCCESS', states: { online: true, openPercent: 45 } }]);
  });
};
