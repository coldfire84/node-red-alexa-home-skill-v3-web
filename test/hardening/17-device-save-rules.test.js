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
          'punctuation other than apostrophes in the name',
          Object.assign(valid(), { friendlyName: "Kid's Lamp #2" }),
          /letters, numbers, spaces and apostrophes/,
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
        friendlyName: 'Lamp #1',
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
      const renamed = await edit({ friendlyName: 'Lamp #2' });
      assert.equal(renamed.status, 400, 'a new name is checked');
      assert.equal((await edit({ friendlyName: "Bob's Lamp" })).status, 201);
      const worse = await edit({ friendlyName: "Bob's Lamp", description: '' });
      assert.equal(worse.status, 400, 'a new problem is refused');
      const saved = await Devices.findById(legacy._id);
      assert.equal(saved.friendlyName, "Bob's Lamp");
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

  await t.test(
    'the devices API checks each device once, as it will be stored: two updates for one device are refused and nothing is written',
    async () => {
      const token = await fixtures.bearerToken(user);
      const post = (body) =>
        request(app)
          .post('/api/v1/devices')
          .set('Authorization', 'Bearer ' + token)
          .send(body);
      // A light whose attributes hold valid thermostat settings
      const light = await fixtures.createDevice(user, {
        friendlyName: 'Landing Light',
        attributes: {
          temperatureScale: 'CELSIUS',
          thermostatModes: ['HEAT'],
        },
      });
      const twice = await post([
        {
          endpointId: light.endpointId,
          capabilities: ['ThermostatController'],
        },
        { endpointId: light.endpointId, attributes: {} },
      ]);
      assert.equal(twice.status, 400);
      assert.match(twice.text, /only once/);
      const after = await Devices.findById(light._id).lean();
      assert.deepEqual(after.capabilities, ['PowerController']);
      assert.deepEqual(after.attributes, {
        temperatureScale: 'CELSIUS',
        thermostatModes: ['HEAT'],
      });
      // The same change in one update is checked as a whole
      const combined = await post([
        {
          endpointId: light.endpointId,
          capabilities: ['ThermostatController'],
          attributes: {},
        },
      ]);
      assert.equal(combined.status, 400);
      assert.match(combined.text, /Celsius or Fahrenheit/);
      assert.deepEqual(
        (await Devices.findById(light._id).lean()).capabilities,
        ['PowerController']
      );
    }
  );

  await t.test(
    'a problem a stored device already has is allowed only while its field is unchanged',
    async () => {
      const token = await fixtures.bearerToken(user);
      const post = (body) =>
        request(app)
          .post('/api/v1/devices')
          .set('Authorization', 'Bearer ' + token)
          .send(body);
      const longName = 'N'.repeat(130);
      const legacy = await fixtures.createDevice(user, {
        friendlyName: longName,
      });
      const longer = await post([
        { endpointId: legacy.endpointId, friendlyName: 'N'.repeat(140) },
      ]);
      assert.equal(longer.status, 400, 'a longer invalid name is refused');
      assert.match(longer.text, /128 characters/);
      assert.equal((await Devices.findById(legacy._id)).friendlyName, longName);
      const kept = await post([
        {
          endpointId: legacy.endpointId,
          friendlyName: longName,
          description: 'Edited',
        },
      ]);
      assert.equal(kept.status, 202, 'the unchanged invalid name is kept');
      assert.equal((await Devices.findById(legacy._id)).description, 'Edited');
      // The portal's form: the same rule, and a stored range written as
      // numbers is unchanged when the form sends it back as text
      const thermostat = await fixtures.createDevice(user, {
        friendlyName: 'Old Heating',
        capabilities: ['ThermostatController'],
        displayCategories: ['THERMOSTAT'],
        attributes: {
          temperatureScale: 'CELSIUS',
          thermostatModes: ['HEAT', 'OFF'],
          temperatureRange: { temperatureMin: 30, temperatureMax: 10 },
        },
      });
      const edit = async (changes) =>
        agent
          .post('/device/' + thermostat._id)
          .set('Origin', SITE_ORIGIN)
          .send(
            Object.assign(
              (await Devices.findById(thermostat._id)).toJSON(),
              changes
            )
          );
      assert.equal(
        (
          await edit({
            description: 'Edited',
            attributes: {
              temperatureScale: 'CELSIUS',
              thermostatModes: ['OFF', 'HEAT'],
              temperatureRange: { temperatureMax: '10', temperatureMin: '30' },
            },
          })
        ).status,
        201
      );
      const other = await edit({
        attributes: {
          temperatureScale: 'CELSIUS',
          thermostatModes: ['OFF', 'HEAT'],
          temperatureRange: { temperatureMin: '40', temperatureMax: '10' },
        },
      });
      assert.equal(other.status, 400, 'a different invalid range is refused');
      assert.match(other.text, /minimum temperature/);
    }
  );

  await t.test(
    'one refused device in a batch of three: none is written',
    async () => {
      const token = await fixtures.bearerToken(user);
      const [a, b, c] = await Promise.all(
        ['Shelf Lamp', 'Porch Lamp', 'Attic Lamp'].map((friendlyName) =>
          fixtures.createDevice(user, { friendlyName })
        )
      );
      const res = await request(app)
        .post('/api/v1/devices')
        .set('Authorization', 'Bearer ' + token)
        .send([
          { endpointId: a.endpointId, description: 'Changed' },
          { endpointId: b.endpointId, displayCategories: [] },
          { endpointId: c.endpointId, description: 'Changed' },
        ]);
      assert.equal(res.status, 400);
      for (const d of [a, b, c]) {
        const after = await Devices.findById(d._id).lean();
        assert.equal(after.description, 'Test lamp');
        assert.deepEqual(after.displayCategories, ['LIGHT']);
      }
    }
  );

  await t.test(
    'the devices API refuses a new name another device has',
    async () => {
      const token = await fixtures.bearerToken(user);
      const post = (body) =>
        request(app)
          .post('/api/v1/devices')
          .set('Authorization', 'Bearer ' + token)
          .send(body);
      const a = await fixtures.createDevice(user, { friendlyName: 'Den Lamp' });
      const b = await fixtures.createDevice(user, { friendlyName: 'Den Fan' });
      const taken = await post([
        { endpointId: b.endpointId, friendlyName: 'Den Lamp' },
      ]);
      assert.equal(taken.status, 400);
      assert.match(taken.text, /a different name/);
      const swapped = await post([
        { endpointId: a.endpointId, friendlyName: 'Den Light' },
        { endpointId: b.endpointId, friendlyName: 'Den Light' },
      ]);
      assert.equal(swapped.status, 400, 'two devices given one name');
      assert.equal((await Devices.findById(a._id)).friendlyName, 'Den Lamp');
      const freed = await post([
        { endpointId: a.endpointId, friendlyName: 'Den Light' },
        { endpointId: b.endpointId, friendlyName: 'Den Lamp' },
      ]);
      assert.equal(freed.status, 202, 'a name freed in the same request');
    }
  );

  await t.test(
    'a device changed by another request after it was checked is not overwritten',
    async () => {
      const token = await fixtures.bearerToken(user);
      const device = await fixtures.createDevice(user, {
        friendlyName: 'Garage Lamp',
        cookie: { extraDetail1: 'kept' },
        attributes: { roomHint: 'Garage' },
      });
      // Another request changes the device just after this one reads it
      const find = Devices.find;
      let reads = 0;
      Devices.find = function (...args) {
        const query = find.apply(this, args);
        const exec = query.exec.bind(query);
        query.exec = async (...e) => {
          const out = await exec(...e);
          if (++reads === 1) {
            await Devices.collection.updateOne(
              { _id: device._id },
              { $set: { capabilities: ['PowerController', 'Speaker'] } }
            );
          }
          return out;
        };
        return query;
      };
      let res;
      try {
        res = await request(app)
          .post('/api/v1/devices')
          .set('Authorization', 'Bearer ' + token)
          .send([{ endpointId: device.endpointId, description: 'Changed' }]);
      } finally {
        Devices.find = find;
      }
      assert.equal(res.status, 409);
      const after = await Devices.findById(device._id).lean();
      assert.equal(after.description, 'Test lamp');
      assert.deepEqual(after.capabilities, ['PowerController', 'Speaker']);
      // Without the concurrent change the same update is written
      const again = await request(app)
        .post('/api/v1/devices')
        .set('Authorization', 'Bearer ' + token)
        .send([{ endpointId: device.endpointId, description: 'Changed' }]);
      assert.equal(again.status, 202);
      assert.equal((await Devices.findById(device._id)).description, 'Changed');
    }
  );
};
