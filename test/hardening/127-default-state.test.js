'use strict';
// A new device's starting state, and the state of an interface ticked on
// an edit, are made by the service (services/default-state.js), not by the
// browser. Any state in the body of PUT /devices or POST /device/:id is
// ignored, so the device form can no longer write state. An edit never
// replaces the stored state: stored values are kept (even ones the checks
// would refuse), only newly ticked interfaces get defaults, and unticked
// interfaces lose their values, in one write on the document as it is
// then, so a reading stored while the form was open survives. Before, the
// browser sent the whole state with every save, with range checks that
// let anything through.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { app, fixtures, SRC }) => {
  const defaults = require(path.join(SRC, 'services', 'default-state'));
  const { Devices, SITE_ORIGIN } = fixtures;

  await t.test(
    'defaults for every interface, as the device form gave them',
    () => {
      assert.deepEqual(
        defaults.defaultState(
          [
            'BrightnessController',
            'ColorController',
            'ColorTemperatureController',
            'ContactSensor',
            'LockController',
            'MotionSensor',
            'PercentageController',
            'PowerController',
            'RangeController',
            'Speaker',
            'TemperatureSensor',
            'ThermostatController',
          ],
          { temperatureScale: 'CELSIUS', thermostatModes: ['HEAT', 'OFF'] }
        ),
        {
          brightness: 75,
          colorHue: 120,
          colorSaturation: 1,
          colorBrightness: 1,
          colorTemperature: 2200,
          contact: 'DETECTED',
          lock: 'UNLOCKED',
          motion: 'NOT_DETECTED',
          percentage: 100,
          power: 'OFF',
          rangeValue: 5,
          volume: 50,
          temperature: 22,
          thermostatSetPoint: 22,
          thermostatMode: 'HEAT',
        }
      );
      assert.deepEqual(
        defaults.defaultState(['ThermostatController'], {
          temperatureScale: 'FAHRENHEIT',
          thermostatModes: ['HEAT'],
        }),
        { thermostatSetPoint: 74, thermostatMode: 'HEAT' }
      );
      assert.deepEqual(
        defaults.defaultState(
          ['SceneController', 'InputController', 'StepSpeaker'],
          {}
        ),
        {}
      );
    }
  );

  await t.test('defaults keep to the configured ranges and modes', () => {
    const thermostat = (attributes) =>
      defaults.defaultState(['ThermostatController'], attributes);
    assert.equal(
      thermostat({
        temperatureScale: 'CELSIUS',
        temperatureRange: { temperatureMin: '5', temperatureMax: '20' },
      }).thermostatSetPoint,
      20
    );
    assert.equal(
      thermostat({
        temperatureScale: 'FAHRENHEIT',
        temperatureRange: { temperatureMin: 76, temperatureMax: 86 },
      }).thermostatSetPoint,
      76
    );
    assert.equal(
      thermostat({ thermostatModes: ['COOL', 'OFF'] }).thermostatMode,
      'COOL',
      'the first configured mode'
    );
    assert.equal(
      thermostat({}).thermostatMode,
      undefined,
      'no mode configured: none'
    );
    const light = defaults.defaultState(['ColorTemperatureController'], {
      colorTemperatureRange: {
        temperatureMinK: '2700',
        temperatureMaxK: '6500',
      },
    });
    assert.equal(light.colorTemperature, 2700);
  });

  const user = await fixtures.createUser();
  const agent = await fixtures.login(app, user);
  const FORM_STATE = {
    brightness: 5,
    humidity: 99,
    time: '2020-01-01T00:00:00.000Z',
    madeUp: 'x',
  };
  const lamp = {
    friendlyName: 'Hall Lamp',
    description: 'Lamp',
    capabilities: ['PowerController', 'BrightnessController'],
    displayCategories: ['LIGHT'],
    reportState: true,
    attributes: {},
  };

  await t.test(
    'PUT /devices: the service makes the state, the body state is ignored',
    async () => {
      const before = Date.now();
      const res = await agent
        .put('/devices')
        .set('Origin', SITE_ORIGIN)
        .send(Object.assign({}, lamp, { state: FORM_STATE }));
      assert.equal(res.status, 201);
      const stored = (await Devices.findById(res.body._id)).toObject().state;
      assert.ok(
        Date.parse(stored.time) >= before,
        'stored at the time of the save'
      );
      delete stored.time;
      assert.deepEqual(stored, { power: 'OFF', brightness: 75 });
    }
  );

  const save = async (device, changes) =>
    agent
      .post('/device/' + device._id)
      .set('Origin', SITE_ORIGIN)
      .send(
        Object.assign(
          (await Devices.findById(device._id)).toJSON(),
          { state: FORM_STATE },
          changes
        )
      );
  const stateOf = async (device) =>
    (await Devices.findById(device._id)).toObject().state;

  await t.test(
    'POST /device/:id: stored values kept, the body state ignored',
    async () => {
      const device = await fixtures.createDevice(user, {
        capabilities: [
          'PowerController',
          'BrightnessController',
          'PercentageController',
          'Speaker',
        ],
        displayCategories: ['OTHER'],
        // 0 and false are values too; one the checks would refuse is left alone
        state: {
          power: 'ON',
          brightness: 0,
          percentage: 'abc',
          volume: 10,
          mute: false,
          time: '2026-12-31T10:00:00.000Z',
        },
      });
      assert.equal((await save(device, { description: 'Edited' })).status, 201);
      assert.deepEqual(await stateOf(device), {
        power: 'ON',
        brightness: 0,
        percentage: 'abc',
        volume: 10,
        mute: false,
        time: '2026-12-31T10:00:00.000Z',
      });
    }
  );

  await t.test(
    'POST /device/:id: a newly ticked interface gets its default, an unticked one loses its values',
    async () => {
      const device = await fixtures.createDevice(user, {
        capabilities: ['PowerController', 'Speaker'],
        displayCategories: ['OTHER'],
        state: {
          power: 'ON',
          volume: 10,
          mute: true,
          time: '2026-12-31T10:00:00.000Z',
        },
      });
      const res = await save(device, {
        capabilities: ['PowerController', 'BrightnessController'],
      });
      assert.equal(res.status, 201);
      assert.deepEqual(await stateOf(device), {
        power: 'ON',
        brightness: 75,
        time: '2026-12-31T10:00:00.000Z',
      });
      assert.deepEqual(
        res.body.state,
        await stateOf(device),
        'the answer is the device as saved'
      );
    }
  );

  await t.test(
    'a reading stored while the form is open survives the save',
    async () => {
      const device = await fixtures.createDevice(user, {
        capabilities: ['PowerController', 'BrightnessController'],
        state: {
          power: 'OFF',
          brightness: 40,
          time: '2026-12-31T10:00:00.000Z',
        },
      });
      // The form was opened with the state above; Node-RED then reports
      const form = (await Devices.findById(device._id)).toJSON();
      await Devices.updateOne(
        { _id: device._id },
        {
          $set: {
            state: {
              power: 'ON',
              brightness: 90,
              time: '2026-12-31T10:05:00.000Z',
            },
          },
        }
      );
      const res = await agent
        .post('/device/' + device._id)
        .set('Origin', SITE_ORIGIN)
        .send(Object.assign(form, { description: 'Edited' }));
      assert.equal(res.status, 201);
      assert.deepEqual(await stateOf(device), {
        power: 'ON',
        brightness: 90,
        time: '2026-12-31T10:05:00.000Z',
      });
    }
  );

  await t.test(
    'a changed temperature scale removes the setpoint and temperature in the same save',
    async () => {
      const attributes = (scale) => ({
        temperatureScale: scale,
        thermostatModes: ['HEAT', 'OFF'],
        temperatureRange: { temperatureMin: '5', temperatureMax: '90' },
      });
      const device = await fixtures.createDevice(user, {
        capabilities: ['ThermostatController', 'TemperatureSensor'],
        displayCategories: ['THERMOSTAT'],
        attributes: attributes('CELSIUS'),
        state: {
          thermostatSetPoint: 21,
          thermostatMode: 'HEAT',
          temperature: 20,
          time: '2026-12-31T10:00:00.000Z',
        },
      });
      assert.equal((await save(device, { description: 'Edited' })).status, 201);
      assert.equal(
        (await stateOf(device)).thermostatSetPoint,
        21,
        'kept without a scale change'
      );
      assert.equal(
        (await save(device, { attributes: attributes('FAHRENHEIT') })).status,
        201
      );
      assert.deepEqual(await stateOf(device), {
        thermostatMode: 'HEAT',
        time: '2026-12-31T10:00:00.000Z',
      });
    }
  );

  // Runs fn once, just after the next Devices.findOne (the report's read)
  const afterRead = async (between, fn) => {
    const findOne = Devices.findOne;
    Devices.findOne = function (...args) {
      Devices.findOne = findOne;
      return findOne.apply(this, args).then(async (doc) => {
        await between();
        return doc;
      });
    };
    try {
      return await fn();
    } finally {
      Devices.findOne = findOne;
    }
  };

  await t.test(
    'a state report read before an edit cannot undo it, nor report what it undid',
    async () => {
      const state = require(path.join(SRC, 'services', 'state'));
      const linked = await fixtures.createUser();
      await fixtures.Account.updateOne(
        { _id: linked._id },
        { $set: { activeServices: ['Amazon', 'Google'] } }
      );
      const linkedAgent = await fixtures.login(app, linked);
      const device = await fixtures.createDevice(linked, {
        capabilities: ['PowerController', 'Speaker'],
        displayCategories: ['LIGHT'],
        reportState: true,
        state: {
          power: 'OFF',
          volume: 10,
          mute: false,
          time: '2026-12-31T10:00:00.000Z',
        },
      });
      const saved = Object.assign({}, state.reporters);
      const reported = {};
      state.reporters.alexa = async (u, d) => {
        reported.alexa = await state.reportable.alexa(d);
        return true;
      };
      state.reporters.google = async (u, d) => {
        reported.google = await state.reportable.google(d);
        return true;
      };
      try {
        // The edit (Brightness ticked, Speaker unticked) lands after the
        // report read the device and before it writes
        const outcome = await afterRead(
          async () => {
            const res = await linkedAgent
              .post('/device/' + device._id)
              .set('Origin', SITE_ORIGIN)
              .send(
                Object.assign((await Devices.findById(device._id)).toJSON(), {
                  capabilities: ['PowerController', 'BrightnessController'],
                })
              );
            assert.equal(res.status, 201);
          },
          () =>
            state.updateDeviceState(linked.username, device.endpointId, {
              state: { power: 'ON', volume: 20 },
            })
        );
        assert.equal(outcome.outcome, 'updated');
        for (let i = 0; i < 50 && !(reported.alexa && reported.google); i++)
          await new Promise((r) => setTimeout(r, 20));
      } finally {
        Object.assign(state.reporters, saved);
      }
      const after = await stateOf(device);
      assert.equal(after.power, 'ON', 'the report is stored');
      assert.equal(after.brightness, 75, 'the default the edit added stays');
      assert.equal(after.volume, undefined, 'an unticked value is not stored');
      assert.equal(after.mute, undefined);
      // Reported: only what was accepted
      const alexa = Object.fromEntries(
        reported.alexa
          .filter((p) => p.namespace !== 'Alexa.EndpointHealth')
          .map((p) => [p.name, p.value])
      );
      assert.deepEqual(alexa, { powerState: 'ON', brightness: 75 });
      assert.deepEqual(reported.google, { on: true, brightness: 75 });
    }
  );

  await t.test(
    'a value a report carries is written even when it matches what was read',
    async () => {
      const state = require(path.join(SRC, 'services', 'state'));
      const device = await fixtures.createDevice(user, {
        capabilities: ['PowerController', 'BrightnessController'],
        displayCategories: ['LIGHT'],
        state: {
          power: 'OFF',
          brightness: 40,
          time: '2026-12-31T10:00:00.000Z',
        },
      });
      // ON is stored (by another writer) after this OFF report was read
      const outcome = await afterRead(
        () =>
          Devices.updateOne(
            { _id: device._id },
            { $set: { 'state.power': 'ON' } }
          ),
        () =>
          state.updateDeviceState(user.username, device.endpointId, {
            state: { power: 'OFF', brightness: 50 },
          })
      );
      assert.equal(outcome.outcome, 'updated');
      const after = await stateOf(device);
      assert.equal(after.power, 'OFF', 'the explicit OFF is not lost');
      assert.equal(after.brightness, 50);
    }
  );

  await t.test(
    'an edit of a device deleted meanwhile is answered 404',
    async () => {
      const device = await fixtures.createDevice(user, {
        capabilities: ['PowerController'],
        displayCategories: ['OTHER'],
      });
      const body = Object.assign(
        (await Devices.findById(device._id)).toJSON(),
        {
          description: 'Edited',
        }
      );
      // Deleted after the edit read it
      const findOne = Devices.findOne;
      Devices.findOne = function (...args) {
        Devices.findOne = findOne;
        return findOne.apply(this, args).then(async (doc) => {
          await Devices.deleteOne({ _id: device._id });
          return doc;
        });
      };
      let res;
      try {
        res = await agent
          .post('/device/' + device._id)
          .set('Origin', SITE_ORIGIN)
          .send(body);
      } finally {
        Devices.findOne = findOne;
      }
      assert.equal(res.status, 404);
      assert.equal(await Devices.findById(device._id), null);
    }
  );

  await t.test(
    'an edit with a name or description that is not text is refused',
    async () => {
      // Stored before the rules: an empty description
      const device = await fixtures.createDevice(user, {
        capabilities: ['PowerController'],
        displayCategories: ['OTHER'],
        description: '',
      });
      for (const changes of [
        { friendlyName: 5 },
        { friendlyName: ['Lamp'] },
        { friendlyName: { name: 'Lamp' } },
        { description: {} },
        { description: 7 },
        { description: ['Lamp'] },
      ]) {
        const res = await save(device, changes);
        assert.equal(res.status, 400, JSON.stringify(changes));
      }
      const after = (await Devices.findById(device._id)).toObject();
      assert.equal(typeof after.friendlyName, 'string');
      assert.equal(after.description, '');
    }
  );

  await t.test(
    'the form ticks Temperature sensor with Thermostat for a new device only',
    async () => {
      const vm = require('vm');
      const page = await agent.get('/devices');
      const source = page.text.match(
        /function tickSensorWithThermostat\(\) \{[\s\S]*?\n\}\n/
      );
      assert.ok(source, 'the function is on the page');
      assert.match(
        page.text,
        /\$\("#ThermostatController"\)\.change\(function\(e\) \{[\s\S]*?tickSensorWithThermostat\(\);/,
        'called when Thermostat is ticked'
      );
      // A stand-in for jQuery over a few form fields
      const run = (fields) => {
        const changed = [];
        const $ = (selector) => {
          const id = selector.slice(1);
          return {
            val: () => fields[id],
            prop(name, value) {
              if (value === undefined) return fields[id + '.' + name];
              fields[id + '.' + name] = value;
              return this;
            },
            change() {
              changed.push(id);
              return this;
            },
          };
        };
        vm.runInNewContext(source[0] + 'tickSensorWithThermostat();', { $ });
        return { fields, changed };
      };
      const fresh = run({ devID: '', 'TemperatureSensor.disabled': false });
      assert.equal(fresh.fields['TemperatureSensor.checked'], true);
      assert.deepEqual(fresh.changed, ['TemperatureSensor']);
      const existing = run({
        devID: 'abc',
        'TemperatureSensor.checked': false,
      });
      assert.equal(existing.fields['TemperatureSensor.checked'], false);
      assert.deepEqual(existing.changed, []);
    }
  );

  await t.test('the room temperature default is in the device scale', () => {
    assert.equal(
      defaults.defaultState(['TemperatureSensor'], {
        temperatureScale: 'CELSIUS',
      }).temperature,
      22
    );
    assert.equal(
      defaults.defaultState(['TemperatureSensor'], {
        temperatureScale: 'FAHRENHEIT',
      }).temperature,
      72
    );
    assert.equal(
      defaults.defaultState(['TemperatureSensor'], {}).temperature,
      22
    );
  });

  await t.test('the devices page makes no state in the browser', async () => {
    const res = await agent.get('/devices');
    assert.equal(res.status, 200);
    assert.ok(!res.text.includes('generateState'));
    assert.ok(!/device\.state\s*=/.test(res.text), 'the form sends no state');
  });
};
