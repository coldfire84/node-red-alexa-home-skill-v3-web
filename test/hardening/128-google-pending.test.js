'use strict';
// Google EXECUTE answers PENDING for a device whose every execution was
// acknowledged automatically (`auto: true`, add-in 0.6.0's command node):
// Node-RED got the command, but the flow has not confirmed it. Google's
// PENDING is "Command is enqueued but expected to succeed"; SUCCESS is
// "Confirm that the command succeeded". One acknowledgement from the flow,
// or from an add-in that does not say (0.4.x, 0.5.x), keeps SUCCESS. The
// states are the same either way. Alexa ignores the field.
const assert = require('assert/strict');
const path = require('path');
const request = require('supertest');
const google = require('../specs/google-checker');

module.exports = async (t, { app, broker, fixtures, SRC }) => {
  const ghome = require(path.join(SRC, 'services', 'func-ghome'));
  const user = await fixtures.createUser({
    activeServices: ['Amazon', 'Google'],
  });
  const token = await fixtures.bearerToken(user);
  const switchDevice = (name) =>
    fixtures.createDevice(user, {
      friendlyName: name,
      capabilities: ['PowerController'],
      displayCategories: ['SWITCH'],
      reportState: true,
      state: { power: 'OFF', time: '2027-01-01T09:00:00.000Z' },
    });
  const hall = await switchDevice('Hall Switch');
  const porch = await switchDevice('Porch Switch');
  const lamp = await fixtures.createDevice(user, {
    friendlyName: 'Desk Lamp',
    capabilities: ['PowerController', 'BrightnessController'],
    displayCategories: ['LIGHT'],
    reportState: true,
    state: { power: 'OFF', brightness: 50, time: '2027-01-01T09:00:00.000Z' },
  });

  // The messages published for a device from index `from`, as they arrive
  const publishedFor = async (device, from, count) => {
    const topic = 'command/' + user.username + '/' + device.endpointId;
    for (let i = 0; i < 100; i++) {
      const found = broker.published
        .slice(from)
        .filter((p) => p.topic === topic);
      if (found.length >= count) return found.map((p) => JSON.parse(p.message));
      await new Promise((r) => setTimeout(r, 20));
    }
    return [];
  };
  const ack = (device, messageId, fields) =>
    broker.emit(
      'message',
      'response/' + user.username + '/' + device.endpointId,
      Buffer.from(
        JSON.stringify(Object.assign({ messageId, success: true }, fields))
      )
    );
  const ON = { command: 'action.devices.commands.OnOff', params: { on: true } };
  const BRIGHT = {
    command: 'action.devices.commands.BrightnessAbsolute',
    params: { brightness: 80 },
  };
  let requests = 0;
  // acks: per device, the extra fields of each execution's acknowledgement
  const execute = async (commands, acks) => {
    const from = broker.published.length;
    const pending = request(app)
      .post('/api/ghome/action')
      .set('Authorization', 'Bearer ' + token)
      .send({
        requestId: 'pending-' + ++requests,
        inputs: [{ intent: 'action.devices.EXECUTE', payload: { commands } }],
      })
      .then((r) => r);
    for (const [device, fields] of acks) {
      const sent = await publishedFor(device, from, fields.length);
      assert.equal(
        sent.length,
        fields.length,
        device.friendlyName + ': every execution sent'
      );
      sent.forEach((message, i) => ack(device, message.requestId, fields[i]));
    }
    const res = await pending;
    assert.equal(res.status, 200);
    return res.body;
  };
  const syncOf = async (...devices) => {
    const out = {};
    for (const d of devices)
      out[d.endpointId] = await ghome.buildSyncDeviceAsync(
        await fixtures.Devices.findById(d._id)
      );
    return out;
  };
  const one = (device, execution) => [
    { devices: [{ id: String(device.endpointId) }], execution },
  ];

  await t.test(
    'every execution acknowledged automatically: PENDING, with the same states',
    async () => {
      const answer = await execute(one(hall, [ON]), [[hall, [{ auto: true }]]]);
      assert.deepEqual(answer.payload.commands, [
        {
          ids: [String(hall.endpointId)],
          status: 'PENDING',
          states: { online: true, on: true },
        },
      ]);
      assert.deepEqual(google.checkExecute(answer, await syncOf(hall)), []);
    }
  );

  await t.test(
    'an acknowledgement without auto (0.4.x, 0.5.x, or the flow): SUCCESS',
    async () => {
      for (const fields of [{}, { auto: false }, { auto: 'true' }]) {
        const answer = await execute(one(hall, [ON]), [[hall, [fields]]]);
        assert.deepEqual(
          answer.payload.commands,
          [
            {
              ids: [String(hall.endpointId)],
              status: 'SUCCESS',
              states: { online: true, on: true },
            },
          ],
          JSON.stringify(fields)
        );
      }
    }
  );

  await t.test(
    'one flow-confirmed execution on the device is enough for SUCCESS',
    async () => {
      const answer = await execute(one(lamp, [ON, BRIGHT]), [
        [lamp, [{ auto: true }, {}]],
      ]);
      assert.equal(answer.payload.commands.length, 1);
      assert.equal(answer.payload.commands[0].status, 'SUCCESS');
      const both = await execute(one(lamp, [ON, BRIGHT]), [
        [lamp, [{ auto: true }, { auto: true }]],
      ]);
      assert.deepEqual(both.payload.commands, [
        {
          ids: [String(lamp.endpointId)],
          status: 'PENDING',
          states: { online: true, on: true, brightness: 80 },
        },
      ]);
    }
  );

  await t.test(
    'a request for two devices answers each on its own',
    async () => {
      const answer = await execute(
        [
          {
            devices: [
              { id: String(hall.endpointId) },
              { id: String(porch.endpointId) },
            ],
            execution: [ON],
          },
        ],
        [
          [hall, [{ auto: true }]],
          [porch, [{}]],
        ]
      );
      const byStatus = Object.fromEntries(
        answer.payload.commands.map((c) => [c.status, c.ids])
      );
      assert.deepEqual(byStatus, {
        PENDING: [String(hall.endpointId)],
        SUCCESS: [String(porch.endpointId)],
      });
      assert.deepEqual(
        google.checkExecute(answer, await syncOf(hall, porch)),
        []
      );
    }
  );

  await t.test(
    "an auto flag that is not the message's own field: SUCCESS",
    async () => {
      const from = broker.published.length;
      const pending = request(app)
        .post('/api/ghome/action')
        .set('Authorization', 'Bearer ' + token)
        .send({
          requestId: 'pending-' + ++requests,
          inputs: [
            {
              intent: 'action.devices.EXECUTE',
              payload: { commands: one(porch, [ON]) },
            },
          ],
        })
        .then((r) => r);
      const [sent] = await publishedFor(porch, from, 1);
      // As a crafted message could carry it: in a __proto__ field
      broker.emit(
        'message',
        'response/' + user.username + '/' + porch.endpointId,
        Buffer.from(
          '{"messageId":' +
            JSON.stringify(sent.requestId) +
            ',"success":true,"__proto__":{"auto":true}}'
        )
      );
      const res = await pending;
      assert.equal(res.body.payload.commands[0].status, 'SUCCESS');
    }
  );

  await t.test(
    'only an own auto: true marks an automatic acknowledgement',
    () => {
      const { isAutoAcknowledgement } = require(
        path.join(SRC, 'services', 'google-execute')
      );
      assert.equal(isAutoAcknowledgement({ auto: true }), true);
      assert.equal(isAutoAcknowledgement(Object.create({ auto: true })), false);
      for (const answer of [undefined, null, {}, { auto: 'true' }, { auto: 1 }])
        assert.equal(isAutoAcknowledgement(answer), false, String(answer));
    }
  );

  await t.test('a failure is still an error, auto or not', async () => {
    const answer = await execute(one(hall, [ON]), [
      [hall, [{ auto: true, success: false }]],
    ]);
    assert.deepEqual(answer.payload.commands, [
      {
        ids: [String(hall.endpointId)],
        status: 'ERROR',
        errorCode: 'transientError',
      },
    ]);
  });

  await t.test('Alexa answers are the same with auto', async () => {
    let n = 0;
    const alexa = async (fields) => {
      const messageId = 'pending-alexa-' + ++n;
      const from = broker.published.length;
      const pending = request(app)
        .post('/api/v1/command2')
        .set('Authorization', 'Bearer ' + token)
        .send({
          directive: {
            header: {
              namespace: 'Alexa.PowerController',
              name: 'TurnOn',
              payloadVersion: '3',
              messageId,
              correlationToken: 'c',
            },
            endpoint: {
              scope: { type: 'BearerToken', token },
              endpointId: String(hall.endpointId),
              cookie: {},
            },
            payload: {},
          },
        })
        .then((r) => r);
      const [sent] = await publishedFor(hall, from, 1);
      assert.ok(sent, 'sent to Node-RED');
      ack(hall, messageId, fields);
      const res = await pending;
      return {
        status: res.status,
        name: res.body.event && res.body.event.header.name,
      };
    };
    assert.deepEqual(await alexa({ auto: true }), await alexa({}));
    assert.deepEqual(await alexa({}), { status: 200, name: 'Response' });
  });
};
