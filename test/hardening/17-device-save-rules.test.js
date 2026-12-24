'use strict';
// The portal and the devices API refuse a device Alexa or Google would
// reject (src/services/device-rules.js, with the sources there), with a
// message for the person. A device saved before these checks can still be
// edited: an edit may not add a problem, and the name's characters are
// checked when the name changes.
const assert = require('assert/strict');
const request = require('supertest');

module.exports = async (t, { app, fixtures }) => {
  const { Devices, SITE_ORIGIN } = fixtures;
  const user = await fixtures.createUser();
  const agent = await fixtures.login(app, user);
  const valid = () => ({
    friendlyName: 'Hall Light',
    description: 'Light',
    capabilities: ['PowerController'],
    displayCategories: ['LIGHT'],
    reportState: true,
    attributes: {},
  });
  const thermostat = (attributes) =>
    Object.assign(valid(), {
      friendlyName: 'Heating',
      capabilities: ['ThermostatController'],
      displayCategories: ['THERMOSTAT'],
      attributes: Object.assign(
        {
          temperatureScale: 'CELSIUS',
          thermostatModes: ['HEAT'],
          temperatureRange: { temperatureMin: '10', temperatureMax: '30' },
        },
        attributes
      ),
    });
  const create = (body) =>
    agent.put('/devices').set('Origin', SITE_ORIGIN).send(body);

  await t.test(
    'creating a device that breaks a rule is refused with a message, and nothing is stored',
    async () => {
      const cases = [
        [
          'no description',
          Object.assign(valid(), { description: '' }),
          /description/i,
        ],
        [
          'a name over 128 characters',
          Object.assign(valid(), { friendlyName: 'N'.repeat(129) }),
          /128 characters/,
        ],
        [
          'punctuation in the name',
          Object.assign(valid(), { friendlyName: "Kid's Lamp" }),
          /letters, numbers and spaces/,
        ],
        ['no type', Object.assign(valid(), { displayCategories: [] }), /type/],
        [
          'an unknown type',
          Object.assign(valid(), { displayCategories: ['SPACESHIP'] }),
          /type/,
        ],
        [
          'no capabilities',
          Object.assign(valid(), { capabilities: [] }),
          /action/,
        ],
        [
          'an unknown capability',
          Object.assign(valid(), { capabilities: ['ModeController'] }),
          /action/,
        ],
        [
          'reportState not a boolean',
          Object.assign(valid(), { reportState: 'yes' }),
          /State reporting/,
        ],
        [
          'a thermostat with AUTO only',
          thermostat({ thermostatModes: ['AUTO'] }),
          /HEAT or COOL/,
        ],
        [
          'a thermostat with no scale',
          thermostat({ temperatureScale: undefined }),
          /Celsius or Fahrenheit/,
        ],
        [
          'a thermostat range upside down',
          thermostat({
            temperatureRange: { temperatureMin: '30', temperatureMax: '10' },
          }),
          /minimum temperature/,
        ],
        [
          'an empty colour temperature range',
          Object.assign(valid(), {
            capabilities: ['PowerController', 'ColorTemperatureController'],
            attributes: {
              colorTemperatureRange: {
                temperatureMinK: '',
                temperatureMaxK: '',
              },
            },
          }),
          /colour temperature/,
        ],
        [
          'a temperature sensor with no scale',
          Object.assign(valid(), {
            capabilities: ['TemperatureSensor'],
            displayCategories: ['TEMPERATURE_SENSOR'],
          }),
          /Celsius or Fahrenheit/,
        ],
      ];
      for (const [label, body, message] of cases) {
        const before = await Devices.countDocuments({
          username: user.username,
        });
        const res = await create(body);
        assert.equal(res.status, 400, label);
        assert.match(res.text, message, label);
        assert.equal(
          await Devices.countDocuments({ username: user.username }),
          before,
          label
        );
      }
    }
  );

  await t.test(
    'valid devices are saved, with names in any script',
    async () => {
      for (const name of [
        'Hall Light',
        'Lumière Salon',
        'Küche Licht 2',
        'リビング',
      ]) {
        const res = await create(
          Object.assign(valid(), { friendlyName: name })
        );
        assert.equal(res.status, 201, name);
      }
      assert.equal(
        (await create(thermostat({ thermostatModes: ['AUTO', 'COOL'] })))
          .status,
        201
      );
    }
  );

  await t.test(
    "an account holds at most 300 devices (Amazon's limit per customer)",
    async () => {
      const full = await fixtures.createUser();
      const fullAgent = await fixtures.login(app, full);
      await Devices.insertMany(
        Array.from({ length: 300 }, (_, i) => ({
          username: full.username,
          endpointId: 800000 + i,
          friendlyName: 'Lamp ' + i,
          description: 'Lamp',
          capabilities: ['PowerController'],
          displayCategories: ['LIGHT'],
          reportState: false,
        }))
      );
      const res = await fullAgent
        .put('/devices')
        .set('Origin', SITE_ORIGIN)
        .send(Object.assign(valid(), { friendlyName: 'One Too Many' }));
      assert.equal(res.status, 400);
      assert.match(res.text, /300 devices/);
    }
  );

  await t.test(
    'a device saved before the checks can still be edited, but an edit may not add a problem',
    async () => {
      const legacy = await fixtures.createDevice(user, {
        friendlyName: "Kid's Lamp",
        description: 'Lamp',
        displayCategories: ['THERMOSTAT'],
        capabilities: ['ThermostatController'],
        attributes: { temperatureScale: 'CELSIUS', thermostatModes: ['AUTO'] },
      });
      const edit = async (changes) =>
        agent
          .post('/device/' + legacy._id)
          .set('Origin', SITE_ORIGIN)
          .send(
            Object.assign(
              (await Devices.findById(legacy._id)).toJSON(),
              changes
            )
          );
      assert.equal(
        (await edit({ description: 'Edited' })).status,
        201,
        'unchanged problems do not block an edit'
      );
      const renamed = await edit({ friendlyName: "Bob's Lamp" });
      assert.equal(renamed.status, 400, 'a new name is checked');
      assert.equal((await edit({ friendlyName: 'Bobs Lamp' })).status, 201);
      const worse = await edit({ friendlyName: 'Bobs Lamp', description: '' });
      assert.equal(worse.status, 400, 'a new problem is refused');
      const saved = await Devices.findById(legacy._id);
      assert.equal(saved.friendlyName, 'Bobs Lamp');
      assert.equal(saved.description, 'Edited');
      assert.equal(saved.endpointId, legacy.endpointId);
    }
  );

  await t.test(
    'the devices API applies the same rules, and writes nothing when one update is refused',
    async () => {
      const token = await fixtures.bearerToken(user);
      const a = await fixtures.createDevice(user, {
        friendlyName: 'Desk Lamp',
      });
      const b = await fixtures.createDevice(user, {
        friendlyName: 'Floor Lamp',
      });
      const post = (body) =>
        request(app)
          .post('/api/v1/devices')
          .set('Authorization', 'Bearer ' + token)
          .send(body);
      const refused = await post([
        { endpointId: a.endpointId, friendlyName: 'Desk Lamp 2' },
        { endpointId: b.endpointId, description: '' },
      ]);
      assert.equal(refused.status, 400);
      assert.match(refused.text, /description/i);
      assert.equal(
        (await Devices.findById(a._id)).friendlyName,
        'Desk Lamp',
        'nothing written'
      );
      assert.equal(
        (
          await post([
            { endpointId: a.endpointId, friendlyName: 'Desk Lamp 2' },
          ])
        ).status,
        202
      );
      assert.equal((await Devices.findById(a._id)).friendlyName, 'Desk Lamp 2');
    }
  );
};
