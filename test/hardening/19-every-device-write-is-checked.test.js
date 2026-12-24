'use strict';
// Every route that creates or changes a device checks the stored result
// against device-rules.js, so field names MongoDB or Mongoose would read
// as instructions (update operators such as $unset, dotted paths such as
// "attributes.temperatureScale") cannot slip a change past the checks.
const assert = require('assert/strict');
const request = require('supertest');

module.exports = async (t, { app, fixtures }) => {
  const { Devices, SITE_ORIGIN } = fixtures;
  const user = await fixtures.createUser();
  const agent = await fixtures.login(app, user);
  const thermostat = (overrides) =>
    Object.assign(
      {
        friendlyName: 'Heating',
        description: 'Thermostat',
        capabilities: ['ThermostatController'],
        displayCategories: ['THERMOSTAT'],
        reportState: true,
        attributes: {
          temperatureScale: 'CELSIUS',
          thermostatModes: ['HEAT'],
        },
      },
      overrides
    );

  await t.test(
    'creating a device with a dotted or $ field name is refused, and nothing is stored',
    async () => {
      const bodies = [
        thermostat({ 'attributes.temperatureScale': 'KELVIN' }),
        thermostat({ 'attributes.thermostatModes': ['AUTO'] }),
        thermostat({ $set: { friendlyName: '' } }),
        thermostat({
          attributes: {
            temperatureScale: 'CELSIUS',
            thermostatModes: ['HEAT'],
            $where: 'x',
          },
        }),
      ];
      for (const body of bodies) {
        const before = await Devices.countDocuments({
          username: user.username,
        });
        const res = await agent
          .put('/devices')
          .set('Origin', SITE_ORIGIN)
          .send(body);
        assert.equal(res.status, 400, JSON.stringify(body));
        assert.equal(
          await Devices.countDocuments({ username: user.username }),
          before
        );
      }
    }
  );

  await t.test(
    'editing a device with a dotted or $ field name is refused, and the device is unchanged',
    async () => {
      const device = await fixtures.createDevice(user, thermostat());
      const stored = (await Devices.findById(device._id)).toJSON();
      for (const attributes of [
        Object.assign({}, stored.attributes, {
          'temperatureRange.temperatureMin': 30,
        }),
        Object.assign({}, stored.attributes, { $unset: 'temperatureScale' }),
      ]) {
        const res = await agent
          .post('/device/' + device._id)
          .set('Origin', SITE_ORIGIN)
          .send(Object.assign({}, stored, { attributes }));
        assert.equal(res.status, 400);
      }
      assert.deepEqual((await Devices.findById(device._id)).toJSON(), stored);
    }
  );

  await t.test(
    'the devices API refuses update operators and dotted paths, and writes nothing',
    async () => {
      const token = await fixtures.bearerToken(user);
      const device = await fixtures.createDevice(
        user,
        thermostat({ friendlyName: 'Upstairs Heating' })
      );
      const stored = (await Devices.findById(device._id)).toJSON();
      const post = (body) =>
        request(app)
          .post('/api/v1/devices')
          .set('Authorization', 'Bearer ' + token)
          .send(body);
      for (const update of [
        { $unset: { 'attributes.temperatureScale': 1 } },
        { $set: { friendlyName: "Bob's" } },
        { 'attributes.thermostatModes': ['AUTO'] },
        { 'attributes.temperatureScale': 'KELVIN' },
        { $rename: { description: 'notes' } },
      ]) {
        const res = await post([
          Object.assign({ endpointId: device.endpointId }, update),
        ]);
        assert.equal(res.status, 400, JSON.stringify(update));
        assert.deepEqual(
          (await Devices.findById(device._id)).toJSON(),
          stored,
          JSON.stringify(update)
        );
      }
    }
  );
};
