'use strict';
// The one-off repair (scripts/archive/repair-devices.js) fixes the problems that
// can be fixed without changing how anyone addresses a device, writes
// each device once and only over the values it read, never renames, can be
// run again safely, and prints counts only.
const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

module.exports = async (t, { fixtures, SRC }) => {
  const { Devices } = fixtures;
  const repair = require(path.join(SRC, 'services', 'repair-devices'));
  const { problems } = require(path.join(SRC, 'services', 'device-rules'));
  const codes = (d) =>
    problems(d)
      .map((p) => p.code)
      .sort();
  const run = async (options) => {
    const lines = [];
    const result = await repair.repairDevicesAsync(
      Object.assign({ log: (line) => lines.push(line) }, options)
    );
    return { result, lines };
  };

  const thermostat = (attributes, extra) =>
    Object.assign(
      {
        description: 'Thermostat',
        capabilities: ['ThermostatController'],
        displayCategories: ['THERMOSTAT'],
        reportState: true,
        attributes,
      },
      extra
    );
  const bulb = (range, extra) =>
    Object.assign(
      {
        description: 'Bulb',
        capabilities: ['PowerController', 'ColorTemperatureController'],
        displayCategories: ['LIGHT'],
        reportState: true,
        attributes: { colorTemperatureRange: range, roomHint: 'Hall' },
      },
      extra
    );
  const ok = { temperatureScale: 'CELSIUS', thermostatModes: ['HEAT'] };
  const plug = (extra) =>
    Object.assign(
      {
        description: 'Plug',
        capabilities: ['PowerController'],
        displayCategories: ['SMARTPLUG'],
        reportState: false,
        attributes: { roomHint: 'Hall' },
      },
      extra
    );

  // One account in the United States, one in Britain, one in Puerto Rico
  const us = await fixtures.createUser({ country: 'US' });
  const gb = await fixtures.createUser({ country: 'GB' });
  const pr = await fixtures.createUser({ country: 'PR' });
  const make = (account, name, fields) =>
    fixtures.createDevice(
      account,
      Object.assign({ friendlyName: name }, fields)
    );

  const cases = {
    autoOnly: await make(
      gb,
      'Heating A',
      thermostat(Object.assign({}, ok, { thermostatModes: ['AUTO', 'OFF'] }))
    ),
    autoAlone: await make(
      gb,
      'Heating A2',
      thermostat(Object.assign({}, ok, { thermostatModes: ['auto'] }))
    ),
    emptyModes: await make(
      gb,
      'Heating A3',
      thermostat(Object.assign({}, ok, { thermostatModes: [] }))
    ),
    coolLower: await make(
      gb,
      'Cooler A',
      thermostat(Object.assign({}, ok, { thermostatModes: ['cool'] }))
    ),
    coolOnly: await make(
      gb,
      'Cooler B',
      thermostat(Object.assign({}, ok, { thermostatModes: ['COOL'] }))
    ),
    offOnly: await make(
      gb,
      'Cooler C',
      thermostat(Object.assign({}, ok, { thermostatModes: ['OFF', 'ECO'] }))
    ),
    maxOnly: await make(
      gb,
      'Heating N',
      thermostat(
        Object.assign({}, ok, {
          temperatureRange: { temperatureMin: 'low', temperatureMax: 25 },
        })
      )
    ),
    oneK: await make(
      gb,
      'Bulb F',
      bulb({ temperatureMinK: '', temperatureMaxK: 6500 })
    ),
    usWithRange: await make(
      us,
      'Heating O',
      thermostat({
        thermostatModes: ['HEAT'],
        temperatureRange: { temperatureMin: 60, temperatureMax: 80 },
      })
    ),
    usWithSetpoint: await make(
      us,
      'Heating P',
      thermostat(
        { thermostatModes: ['HEAT'] },
        { state: { thermostatSetPoint: 21, time: new Date().toISOString() } }
      )
    ),
    unknownScale: await make(
      gb,
      'Heating Q',
      thermostat({ temperatureScale: 'KELVIN', thermostatModes: ['HEAT'] })
    ),
    noModes: await make(
      gb,
      'Heating B',
      thermostat({ temperatureScale: 'CELSIUS' })
    ),
    lowerCase: await make(
      gb,
      'Heating C',
      thermostat(Object.assign({}, ok, { thermostatModes: ['heat'] }))
    ),
    emHeat: await make(
      gb,
      'Heating D',
      thermostat(Object.assign({}, ok, { thermostatModes: ['EM_HEAT'] }))
    ),
    noScaleUs: await make(
      us,
      'Heating E',
      thermostat({ thermostatModes: ['HEAT'] })
    ),
    noScaleGb: await make(
      gb,
      'Heating F',
      thermostat({ thermostatModes: ['HEAT'] })
    ),
    noScalePr: await make(
      pr,
      'Heating G',
      thermostat({ thermostatModes: ['COOL'] })
    ),
    misspelt: await make(
      gb,
      'Heating H',
      thermostat({ temperatureScale: 'FARENHEIT', thermostatModes: ['HEAT'] })
    ),
    sensor: await make(us, 'Porch Sensor', {
      description: 'Sensor',
      capabilities: ['TemperatureSensor'],
      displayCategories: ['TEMPERATURE_SENSOR'],
      reportState: true,
      attributes: {},
    }),
    reversedRange: await make(
      gb,
      'Heating I',
      thermostat(
        Object.assign({}, ok, {
          temperatureRange: { temperatureMin: '30', temperatureMax: '10' },
        })
      )
    ),
    emptyRange: await make(
      gb,
      'Heating J',
      thermostat(
        Object.assign({}, ok, {
          temperatureRange: { temperatureMin: '', temperatureMax: '' },
        })
      )
    ),
    equalRange: await make(
      gb,
      'Heating K',
      thermostat(
        Object.assign({}, ok, {
          temperatureRange: { temperatureMin: 20, temperatureMax: 20 },
        })
      )
    ),
    reversedK: await make(
      gb,
      'Bulb A',
      bulb({ temperatureMinK: '6500', temperatureMaxK: '2700' })
    ),
    decimalK: await make(
      gb,
      'Bulb B',
      bulb({ temperatureMinK: 2700.4, temperatureMaxK: 6499.6 })
    ),
    wideK: await make(
      gb,
      'Bulb C',
      bulb({ temperatureMinK: 500, temperatureMaxK: 12000 })
    ),
    emptyK: await make(
      gb,
      'Bulb D',
      bulb({ temperatureMinK: '', temperatureMaxK: '' })
    ),
    missingK: await make(gb, 'Bulb E', bulb(undefined)),
    punctuated: await make(
      gb,
      'Heater #2',
      thermostat({ temperatureScale: 'CELSIUS' })
    ),
    fine: await make(gb, 'Heating L', thermostat(ok)),
    // Fields Alexa needs: description and type
    noDescription: await make(gb, 'Plug A', plug({ description: '' })),
    blankDescription: await make(gb, 'Plug B', plug({ description: '  ' })),
    longDescription: await make(
      gb,
      'Plug C',
      plug({ description: 'Plug by the hall door '.repeat(8) })
    ),
    noType: await make(gb, 'Plug D', plug({ displayCategories: [] })),
    unknownType: await make(
      gb,
      'Plug E',
      plug({ displayCategories: ['smartplug', 'SPACESHIP', 'SMARTPLUG'] })
    ),
    onlyUnknownType: await make(
      gb,
      'Plug F',
      plug({ displayCategories: ['SPACESHIP'] })
    ),
  };
  // The cases left as they are: what the repair would have to guess
  const LEFT = new Set([
    'emHeat',
    'autoOnly',
    'offOnly',
    'equalRange',
    'maxOnly',
    'oneK',
    'usWithRange',
    'usWithSetpoint',
    'unknownScale',
  ]);
  // The cases whose description or types are repaired (not attributes)
  const FIELD_CASES = new Set([
    'noDescription',
    'blankDescription',
    'longDescription',
    'noType',
    'unknownType',
    'onlyUnknownType',
  ]);
  const stored = async (key) =>
    Devices.collection.findOne({ _id: cases[key]._id });
  const before = {};
  for (const key of Object.keys(cases)) before[key] = await stored(key);
  const accountIds = [us, gb, pr].map((a) => String(a._id));

  await t.test(
    'the scale from the country follows CLDR, plus the US territories',
    () => {
      for (const c of [
        'US',
        'us',
        'PR',
        'GU',
        'VI',
        'AS',
        'MP',
        'UM',
        'BS',
        'BZ',
        'KY',
        'PW',
      ])
        assert.equal(repair.scaleForCountry(c), 'FAHRENHEIT', c);
      for (const c of ['GB', 'DE', 'CA', 'AU', 'LR', 'MM', '', undefined, null])
        assert.equal(repair.scaleForCountry(c), 'CELSIUS', String(c));
    }
  );

  await t.test(
    'a dry run writes nothing and prints counts only, per rule',
    async () => {
      const { result, lines } = await run({});
      for (const key of Object.keys(cases)) {
        assert.deepEqual(await stored(key), before[key], key + ' unchanged');
      }
      const text = lines.join('\n');
      for (const rule of repair.RULES)
        assert.match(text, new RegExp(rule.replace('.', '\\.')));
      assert.ok(result.outcome['to change'] >= 18);
      assert.ok(result.outcome['left unchanged'] >= LEFT.size - 1);
      for (const account of [us, gb, pr]) {
        assert.ok(!text.includes(account.username), 'no user names');
        assert.ok(!text.includes(String(account._id)), 'no account ids');
        assert.ok(!text.includes(account.email), 'no email addresses');
      }
      for (const device of Object.values(cases)) {
        assert.ok(!text.includes(device.friendlyName), 'no device names');
        assert.ok(!text.includes(String(device._id)), 'no device ids');
      }
      assert.ok(!text.includes('Hall'), 'no attribute values');
    }
  );

  await t.test('one account first: only its devices change', async () => {
    const { result } = await run({ apply: true, account: String(us._id) });
    assert.equal(result.outcome.changed, 2);
    assert.equal(
      (await stored('noScaleUs')).attributes.temperatureScale,
      'FAHRENHEIT'
    );
    assert.equal(
      (await stored('sensor')).attributes.temperatureScale,
      'FAHRENHEIT'
    );
    assert.deepEqual(
      await stored('noScaleGb'),
      before.noScaleGb,
      'other accounts untouched'
    );
    await assert.rejects(run({ account: 'not-an-id' }), /account id/);
  });

  await t.test(
    'each rule is repaired as documented, and nothing else changes',
    async () => {
      const stateFile = path.join(
        os.tmpdir(),
        'repair-devices-' + Date.now() + '.json'
      );
      for (const id of accountIds.slice(1)) {
        const { result } = await run({
          apply: true,
          account: id,
          progressFile: stateFile,
        });
        assert.equal(result.complete, true);
      }
      assert.ok(
        !fs.existsSync(stateFile),
        'progress file removed when finished'
      );
      const attrs = async (key) => (await stored(key)).attributes;
      assert.deepEqual((await attrs('noModes')).thermostatModes, ['HEAT']);
      assert.deepEqual((await attrs('autoAlone')).thermostatModes, [
        'HEAT',
        'AUTO',
      ]);
      assert.deepEqual((await attrs('emptyModes')).thermostatModes, ['HEAT']);
      assert.deepEqual((await attrs('coolLower')).thermostatModes, ['COOL']);
      assert.deepEqual(await stored('coolOnly'), before.coolOnly);
      for (const key of LEFT) {
        assert.deepEqual(
          await stored(key),
          before[key],
          key + ': left, not guessed'
        );
      }
      assert.deepEqual((await attrs('lowerCase')).thermostatModes, ['HEAT']);
      assert.deepEqual(
        await stored('emHeat'),
        before.emHeat,
        'modes the portal does not offer are left'
      );
      assert.equal((await attrs('noScaleGb')).temperatureScale, 'CELSIUS');
      assert.equal((await attrs('noScalePr')).temperatureScale, 'FAHRENHEIT');
      assert.equal((await attrs('misspelt')).temperatureScale, 'FAHRENHEIT');
      assert.deepEqual((await attrs('reversedRange')).temperatureRange, {
        temperatureMin: '10',
        temperatureMax: '30',
      });
      assert.equal((await attrs('emptyRange')).temperatureRange, undefined);
      assert.deepEqual((await attrs('reversedK')).colorTemperatureRange, {
        temperatureMinK: 2700,
        temperatureMaxK: 6500,
      });
      assert.deepEqual((await attrs('decimalK')).colorTemperatureRange, {
        temperatureMinK: 2700,
        temperatureMaxK: 6500,
      });
      assert.deepEqual((await attrs('wideK')).colorTemperatureRange, {
        temperatureMinK: 1000,
        temperatureMaxK: 10000,
      });
      assert.deepEqual((await attrs('emptyK')).colorTemperatureRange, {
        temperatureMinK: 2200,
        temperatureMaxK: 7000,
      });
      assert.deepEqual((await attrs('missingK')).colorTemperatureRange, {
        temperatureMinK: 2200,
        temperatureMaxK: 7000,
      });
      assert.deepEqual(await stored('fine'), before.fine);
      // Description and type
      const field = async (key, name) => (await stored(key))[name];
      assert.equal(
        await field('noDescription', 'description'),
        'Device controlled by Node-RED'
      );
      assert.equal(
        await field('blankDescription', 'description'),
        'Device controlled by Node-RED'
      );
      const long = before.longDescription.description;
      const cut = await field('longDescription', 'description');
      assert.ok(cut.length <= 128 && long.startsWith(cut), cut);
      assert.equal(long[cut.length], ' ', 'cut on a word boundary');
      assert.deepEqual(await field('noType', 'displayCategories'), ['OTHER']);
      assert.deepEqual(await field('unknownType', 'displayCategories'), [
        'SMARTPLUG',
      ]);
      assert.deepEqual(await field('onlyUnknownType', 'displayCategories'), [
        'OTHER',
      ]);

      const punctuated = await stored('punctuated');
      assert.equal(
        punctuated.friendlyName,
        'Heater #2',
        'names are never changed'
      );
      assert.deepEqual(codes(punctuated), ['friendlyName.characters']);

      for (const key of Object.keys(cases)) {
        const now = await stored(key);
        for (const rule of repair.RULES) {
          if (!LEFT.has(key))
            assert.ok(!codes(now).includes(rule), key + ' ' + rule);
        }
        assert.ok(
          codes(now).every((code) => codes(before[key]).includes(code)),
          key + ' gained no problem'
        );
        // eslint-disable-next-line no-unused-vars
        const { attributes: a, description: d1, displayCategories: c1, ...rest } = now;
        // eslint-disable-next-line no-unused-vars
        const { attributes: b, description: d2, displayCategories: c2, ...restBefore } = before[key];
        assert.deepEqual(rest, restBefore, key + ': nothing else changes');
        if (FIELD_CASES.has(key)) {
          assert.deepEqual(a, b, key + ': attributes unchanged');
        } else {
          assert.deepEqual([d1, c1], [d2, c2], key + ': only attributes change');
        }
        if (b && b.roomHint)
          assert.equal(
            a.roomHint,
            b.roomHint,
            key + ' keeps its other attributes'
          );
      }
    }
  );

  await t.test('running it again changes nothing', async () => {
    const snapshot = {};
    for (const key of Object.keys(cases)) snapshot[key] = await stored(key);
    for (const id of accountIds) {
      const { result } = await run({ apply: true, account: id });
      assert.equal(result.outcome.changed, undefined);
      assert.equal(result.outcome['to change'], undefined);
    }
    for (const key of Object.keys(cases))
      assert.deepEqual(await stored(key), snapshot[key]);
  });

  await t.test(
    'a device changed after it was read is not overwritten',
    async () => {
      const device = await make(
        gb,
        'Heating M',
        thermostat({ temperatureScale: 'CELSIUS', thermostatModes: ['AUTO'] })
      );
      const read = await Devices.collection.findOne({ _id: device._id });
      const plan = await repair.planRepairAsync(read, async () => 'GB');
      assert.ok(plan.write);
      // The owner edits the device in the portal meanwhile
      await Devices.collection.updateOne(
        { _id: device._id },
        { $set: { 'attributes.thermostatModes': ['COOL'] } }
      );
      assert.equal(await repair.writeRepairAsync(read, plan), false);
      assert.deepEqual(
        (await Devices.collection.findOne({ _id: device._id })).attributes
          .thermostatModes,
        ['COOL']
      );
      // Unchanged since read: written
      const again = await Devices.collection.findOne({ _id: device._id });
      await Devices.collection.updateOne(
        { _id: device._id },
        { $set: { 'attributes.thermostatModes': [] } }
      );
      const fresh = await Devices.collection.findOne({ _id: device._id });
      assert.notDeepEqual(again, fresh);
      const freshPlan = await repair.planRepairAsync(fresh, async () => 'GB');
      assert.equal(await repair.writeRepairAsync(fresh, freshPlan), true);
    }
  );

  await t.test(
    'a capability changed after the device was read is not overwritten',
    async () => {
      const device = await make(
        gb,
        'Heating R',
        thermostat({ temperatureScale: 'CELSIUS', thermostatModes: ['AUTO'] })
      );
      const read = await Devices.collection.findOne({ _id: device._id });
      const plan = await repair.planRepairAsync(read, async () => 'GB');
      assert.ok(plan.write);
      // The owner turns it into a plain switch meanwhile; attributes,
      // description and types stay the same
      await Devices.collection.updateOne(
        { _id: device._id },
        { $set: { capabilities: ['PowerController'] } }
      );
      assert.equal(await repair.writeRepairAsync(read, plan), false);
      const now = await Devices.collection.findOne({ _id: device._id });
      assert.deepEqual(now.attributes, read.attributes);
      assert.deepEqual(now.capabilities, ['PowerController']);
    }
  );

  const progressState = (fields) =>
    JSON.stringify(
      Object.assign(
        {
          kind: 'repair-devices',
          version: 2,
          runId: '0123456789abcdef',
          scope: { all: true },
          lastId: null,
          checked: 0,
          rules: {},
          outcome: {},
          failed: [],
        },
        fields
      )
    );

  await t.test(
    'an interrupted run resumes after the last device it finished',
    async () => {
      const owner = await fixtures.createUser({ country: 'GB' });
      const devices = [];
      for (const name of ['Room A', 'Room B', 'Room C']) {
        devices.push(
          await make(owner, name, thermostat({ temperatureScale: 'CELSIUS' }))
        );
      }
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'repair-resume-'));
      const stateFile = path.join(dir, 'progress.json');
      try {
        fs.writeFileSync(
          stateFile,
          progressState({
            scope: { account: String(owner._id) },
            lastId: String(devices[0]._id),
            checked: 1,
          })
        );
        const { result, lines } = await run({
          apply: true,
          resume: stateFile,
        });
        assert.match(lines[0], /resuming after 1 devices, 0 to try again/);
        assert.equal(result.outcome.changed, 2);
        assert.equal(result.complete, true);
        assert.equal(fs.existsSync(stateFile), false, 'its own file removed');
        const modes = async (d) =>
          (await Devices.collection.findOne({ _id: d._id })).attributes
            .thermostatModes;
        assert.equal(
          await modes(devices[0]),
          undefined,
          'done before the interruption, not repeated'
        );
        assert.deepEqual(await modes(devices[1]), ['HEAT']);
        assert.deepEqual(await modes(devices[2]), ['HEAT']);

        // A progress file of another scope is refused, without ids, and kept
        const other = progressState({ lastId: String(devices[2]._id) });
        fs.writeFileSync(stateFile, other);
        await assert.rejects(
          run({ apply: true, account: String(owner._id), resume: stateFile }),
          (e) =>
            /--account differs from the run being resumed/.test(e.message) &&
            !e.message.includes(String(owner._id)) &&
            !e.message.includes(String(devices[2]._id))
        );
        assert.equal(fs.readFileSync(stateFile, 'utf8'), other);
        // An existing file is never taken over by a new run
        await assert.rejects(
          run({ apply: true, all: true, progressFile: stateFile }),
          /already exists/
        );
        assert.equal(fs.readFileSync(stateFile, 'utf8'), other);
        // Damaged or foreign files are refused and kept
        for (const text of [
          other.slice(0, 40),
          '{"scope":"all","lastId":null}',
          progressState({ version: 1 }),
          progressState({ failed: ['nope'] }),
          JSON.stringify({ kind: 'resend-device-lists', version: 2 }),
        ]) {
          fs.writeFileSync(stateFile, text);
          await assert.rejects(
            run({ apply: true, resume: stateFile }),
            (e) => e.operatorMessage === true
          );
          assert.equal(fs.readFileSync(stateFile, 'utf8'), text);
        }
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  );

  await t.test(
    'writes that fail are counted, kept, and tried again on resume',
    async () => {
      const owner = await fixtures.createUser({ country: 'GB' });
      const plugs = [
        await make(owner, 'Plug X', plug({ description: '' })),
        await make(owner, 'Plug Y', plug({ description: '' })),
      ];
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'repair-fail-'));
      const stateFile = path.join(dir, 'progress.json');
      const db = Devices.collection.conn.db;
      // The database refuses the repaired description, as a full disk or
      // a lost primary would refuse any write
      const refuse = (on) =>
        db.command({
          collMod: 'devices',
          validator: on
            ? { description: { $ne: 'Device controlled by Node-RED' } }
            : {},
          validationLevel: on ? 'strict' : 'off',
        });
      try {
        await refuse(true);
        const first = await run({
          apply: true,
          account: String(owner._id),
          progressFile: stateFile,
        });
        assert.equal(first.result.complete, false);
        assert.equal(first.result.outcome['failed to write'], 2);
        assert.equal(first.result.failed, 2);
        assert.match(
          first.lines.join('\n'),
          /2 devices were not written; the progress file is kept/
        );
        const kept = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
        assert.deepEqual(
          kept.failed,
          plugs.map((p) => String(p._id))
        );
        assert.equal(kept.checked, 2);

        const second = await run({ apply: true, resume: stateFile });
        assert.equal(second.result.complete, false);
        assert.equal(second.result.outcome['tried again: failed to write'], 2);
        assert.ok(fs.existsSync(stateFile));

        await refuse(false);
        const third = await run({ apply: true, resume: stateFile });
        assert.equal(third.result.complete, true);
        assert.equal(third.result.outcome['tried again: changed'], 2);
        assert.equal(fs.existsSync(stateFile), false);
        for (const p of plugs) {
          assert.equal(
            (await Devices.collection.findOne({ _id: p._id })).description,
            'Device controlled by Node-RED'
          );
        }

        // Without a progress file (one account), a failure still makes the
        // run incomplete
        const again = await make(owner, 'Plug Z', plug({ description: '' }));
        await refuse(true);
        const one = await run({ apply: true, account: String(owner._id) });
        assert.equal(one.result.complete, false);
        await refuse(false);
        await Devices.collection.deleteOne({ _id: again._id });
      } finally {
        await refuse(false);
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  );

  await t.test(
    'Fahrenheit from the account country is not written if a temperature was stored meanwhile',
    async () => {
      const owner = await fixtures.createUser({ country: 'US' });
      for (const [field, value] of [
        ['state.temperature', 68],
        ['state.thermostatSetPoint', 70],
        ['validRange.minimumValue', 50],
        ['validRange.maximumValue', 90],
      ]) {
        const created = await make(owner, 'Late ' + field, thermostat({ thermostatModes: ['HEAT'] }, { state: { time: new Date().toISOString() } }));
        const read = await Devices.collection.findOne({ _id: created._id });
        const plan = await repair.planRepairAsync(read, async () => 'US');
        assert.match(plan.actions['temperatureScale.required'], /set to FAHRENHEIT/, field);
        // A state update (or an older client) stores a temperature now
        await Devices.collection.updateOne({ _id: created._id }, { $set: { [field]: value } });
        assert.equal(await repair.writeRepairAsync(read, plan), false, field + ': not written');
        const after = await Devices.collection.findOne({ _id: created._id });
        assert.equal(after.attributes.temperatureScale, undefined, field);
      }
      // Nothing stored meanwhile: written
      const quiet = await make(owner, 'Quiet', thermostat({ thermostatModes: ['HEAT'] }, { state: { time: new Date().toISOString() } }));
      const read = await Devices.collection.findOne({ _id: quiet._id });
      const plan = await repair.planRepairAsync(read, async () => 'US');
      assert.equal(await repair.writeRepairAsync(read, plan), true);
      assert.equal((await Devices.collection.findOne({ _id: quiet._id })).attributes.temperatureScale, 'FAHRENHEIT');
    }
  );

  await t.test(
    'at the failure limit the run stops before keeping one more, and the progress file can be resumed',
    async () => {
      const owner = await fixtures.createUser({ country: 'GB' });
      const LIMIT = 1000;
      await Devices.collection.insertMany(
        Array.from({ length: LIMIT + 5 }, (_, i) => ({
          username: owner.username,
          endpointId: 900000 + i,
          friendlyName: 'Bulk plug ' + i,
          description: '',
          capabilities: ['PowerController'],
          displayCategories: ['SMARTPLUG'],
          reportState: false,
          attributes: { roomHint: 'Hall' },
        }))
      );
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'repair-limit-'));
      const stateFile = path.join(dir, 'progress.json');
      const db = Devices.collection.conn.db;
      const refuse = (on) =>
        db.command({
          collMod: 'devices',
          validator: on ? { description: { $ne: 'Device controlled by Node-RED' } } : {},
          validationLevel: on ? 'strict' : 'off',
        });
      try {
        await refuse(true);
        await assert.rejects(
          run({ apply: true, account: String(owner._id), progressFile: stateFile }),
          /more than 1000 devices could not be written/
        );
        const kept = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
        assert.equal(kept.failed.length, LIMIT, 'no more than the limit kept');
        assert.equal(kept.checked, LIMIT, 'the device that did not fit is checked again');
        await refuse(false);
        const resumed = await run({ apply: true, resume: stateFile });
        assert.equal(resumed.result.complete, true);
        assert.equal(resumed.result.outcome['tried again: changed'], LIMIT);
        assert.equal(resumed.result.outcome.changed, 5);
      } finally {
        await refuse(false);
        await Devices.collection.deleteMany({ username: owner.username });
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  );

  await t.test('an applying run needs an explicit scope', async () => {
    await assert.rejects(run({ apply: true }), /needs --account or --all/);
    await assert.rejects(
      run({ progressFile: path.join(os.tmpdir(), 'unused.json') }),
      /only for an applying run/
    );
  });
};
