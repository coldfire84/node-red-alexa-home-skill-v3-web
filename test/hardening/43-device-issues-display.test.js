'use strict';
// How stored device problems are shown. My Devices marks a device saved
// before the checks with one compact "Needs review" chip and, beside it in
// plain text, the number of issues and the fields they are in (the
// device's own button opens the Edit form at its issues), never the
// problems' text, so rows keep their height. The
// Edit form lists the issues at the top, what stops a save apart from what
// only needs review, each naming its field (device-form.js issues()).
// Rendering in a browser is checked by hand and with screenshots (see the
// pull request).
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const request = require('supertest');

module.exports = async (t, { app, fixtures, SRC }) => {
  const rules = require(path.join(SRC, 'services', 'device-rules'));
  const form = require(
    path.join(SRC, 'interfaces', 'static', 'js', 'device-form.js')
  );
  const modal = fixtures.view('fragments/device-modal');
  const thermostat = (attributes) => ({
    description: 'Heating',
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

  const user = await fixtures.createUser();
  const agent = await fixtures.login(app, user);
  const clean = [
    await fixtures.createDevice(user, { friendlyName: 'Kitchen Light' }),
    await fixtures.createDevice(user, { friendlyName: "Kid's Room" }),
    await fixtures.createDevice(
      user,
      Object.assign({ friendlyName: 'Lounge Thermostat' }, thermostat({}))
    ),
  ];
  const flagged = {
    name: await fixtures.createDevice(user, { friendlyName: 'Hall #2' }),
    description: await fixtures.createDevice(user, {
      friendlyName: 'Porch Lamp',
      description: '',
    }),
    modes: await fixtures.createDevice(
      user,
      Object.assign(
        { friendlyName: 'Landing Heating' },
        thermostat({ thermostatModes: ['AUTO'] })
      )
    ),
    kelvin: await fixtures.createDevice(user, {
      friendlyName: 'Desk Bulb',
      capabilities: ['PowerController', 'ColorTemperatureController'],
      attributes: {
        colorTemperatureRange: { temperatureMinK: 500, temperatureMaxK: 12000 },
      },
    }),
    many: await fixtures.createDevice(
      user,
      Object.assign(
        { friendlyName: 'Garage <b>"Heater"</b>!' },
        thermostat({ thermostatModes: ['AUTO'], temperatureScale: undefined }),
        { description: '' }
      )
    ),
  };
  const page = await agent.get('/devices');
  assert.equal(page.status, 200);
  // The table row of a device, by its id
  const row = (device) => {
    // One tile per device in the room lists (its menu has list items of
    // its own, so a tile ends at its article)
    const rows = page.text
      .split('<li data-k=')
      .slice(1)
      .map((r) => r.split('</article>')[0]);
    return rows.find((r) => r.includes('data-device-edit="' + device._id + '"'));
  };
  const chipOf = (device) =>
    (row(device).match(
      /<span class="dev-flag"[^>]*><span class="chip chip-review">Needs review<\/span> <span class="dev-flag-fields">[^<]*<\/span><\/span>/
    ) || [])[0];
  const buttonOf = (device) =>
    (row(device).match(/<button type="button" class="dev-open"[^>]*>/) || [])[0];

  await t.test(
    'only devices with stored problems get a chip, one each',
    async () => {
      for (const device of clean)
        assert.equal(chipOf(device), undefined, device.friendlyName);
      for (const [kind, device] of Object.entries(flagged)) {
        const chips = row(device).match(/chip-review/g) || [];
        assert.equal(chips.length, 1, kind);
      }
    }
  );

  await t.test(
    'the chip and the fields it names are visible text, and describe the device\'s button',
    async () => {
      const chip = chipOf(flagged.name);
      assert.match(chip, /^<span class="dev-flag" id="rev-[0-9a-f]{24}">/);
      assert.match(chip, /<span class="dev-flag-fields">1 issue: Name<\/span><\/span>$/);
      // Not only on hover: a title under the tile's button could not be reached
      assert.doesNotMatch(chip, /title=/);
      // Not a control of its own: the device's one button names it
      assert.doesNotMatch(chip, /<button/);
      const button = buttonOf(flagged.name);
      assert.ok(button.includes('data-review="' + flagged.name._id + '"'), 'the button opens the issues');
      assert.ok(button.includes('aria-describedby="rev-' + flagged.name._id + '"'), 'described by the chip');
      assert.match(chipOf(flagged.many), />4 issues: Name, Description, Temperature scale, Thermostat modes</);
      assert.match(chipOf(flagged.kelvin), />1 issue: Colour temperature range</);
      for (const device of clean) assert.doesNotMatch(buttonOf(device), /data-review|aria-describedby/);
    }
  );

  await t.test(
    'the tile shows no problem text and has one control: its name opens the Edit form',
    async () => {
      for (const device of [...clean, ...Object.values(flagged)]) {
        const r = row(device);
        for (const p of rules.problems(device.toJSON())) {
          assert.ok(!r.includes(p.message), 'no message in the row: ' + p.message);
        }
        assert.equal((r.match(/<button\b/g) || []).length, 1, device.friendlyName);
        assert.doesNotMatch(r, /data-device-menu|data-device-delete|dropdown/);
      }
      assert.match(
        row(clean[0]),
        /<h3 class="dev-name"><button type="button" class="dev-open" data-device-edit="[0-9a-f]{24}" aria-label="Edit Kitchen Light"><span id="dev-[0-9a-f]{24}" translate="no">Kitchen Light<\/span><\/button><\/h3>/
      );
    }
  );

  await t.test(
    'the device\'s button opens the Edit form at its list of issues',
    async () => {
      const site = fs.readFileSync(path.join(SRC, 'interfaces', 'static', 'js', 'site.js'), 'utf8');
      assert.match(site, /window\.edit\(el\.getAttribute\('data-device-edit'\), el\.hasAttribute\('data-review'\) \? \{ review: true \} : undefined\)/);
      assert.match(
        page.text,
        /options\.review[\s\S]{0,200}#deviceIssues'\)\.trigger\('focus'\)/
      );
      assert.match(
        modal,
        /<section id="deviceIssues"[^>]*tabindex="-1"[^>]*aria-labelledby="deviceIssuesTitle"[^>]*hidden>/
      );
      assert.match(
        modal,
        /id="deviceIssuesTitle"[^>]*>Issues with this device</
      );
      assert.match(
        modal,
        /id="deviceFormErrors" class="alert alert-danger[^"]*"[^>]*hidden/
      );
      assert.match(
        modal,
        /id="deviceFormNotices" class="alert alert-warning[^"]*"[^>]*hidden/
      );
    }
  );

  await t.test(
    'the form lists stored problems for review, in form order, each with its field and suggestion',
    () => {
      const stored = flagged.many.toJSON();
      const view = form.issues(form.check(stored, stored));
      assert.deepEqual(view.blocking, []);
      assert.deepEqual(
        view.review.map((i) => i.label),
        ['Name', 'Description', 'Thermostat modes', 'Temperature scale']
      );
      for (const i of view.review) {
        const p = rules.problems(stored).find((x) => x.field === i.field);
        assert.equal(i.message, p.message, 'the rule text, unchanged');
        assert.equal(i.hint, rules.hint(p.code));
      }
    }
  );

  await t.test(
    'a change that adds a problem is listed as blocking, apart from what only needs review',
    () => {
      const stored = flagged.many.toJSON();
      const changed = Object.assign({}, stored, { friendlyName: 'Garage #3' });
      const result = form.check(changed, stored);
      const view = form.issues(result);
      assert.deepEqual(
        view.blocking.map((i) => [i.field, i.label]),
        [['friendlyName', 'Name']]
      );
      assert.ok(
        !view.review.some((i) => i.field === 'friendlyName'),
        'not also listed for review'
      );
      // Until the person changes the field or tries to save, nothing blocks
      const untouched = form.issues(result, () => false);
      assert.deepEqual(untouched.blocking, []);
      // A new device: everything blocks, nothing is for review
      const fresh = form.issues(form.check({}));
      assert.deepEqual(fresh.review, []);
      assert.deepEqual(
        fresh.blocking.map((i) => i.label),
        ['Name', 'Description', 'Device type', 'Interfaces']
      );
    }
  );

  await t.test(
    'every field the rules name has a label, and the browser lists the same issues',
    async () => {
      const corpus = Object.values(flagged)
        .map((d) => d.toJSON())
        .concat(
          clean.map((d) => d.toJSON()),
          [{}]
        );
      for (const d of corpus) {
        for (const p of rules.problems(d))
          assert.ok(rules.FIELD_LABELS[p.field], p.field + ' has a label');
      }
      for (const f of form.FIELDS)
        assert.ok(rules.FIELD_LABELS[f.field], f.field + ' has a label');
      const res = await request(app).get('/static/js/device-rules.js');
      const context = vm.createContext({});
      context.window = context;
      vm.runInContext(res.text, context);
      vm.runInContext(
        fs.readFileSync(
          path.join(SRC, 'interfaces', 'static', 'js', 'device-form.js'),
          'utf8'
        ),
        context
      );
      for (const d of corpus) {
        assert.deepEqual(
          JSON.parse(
            JSON.stringify(
              context.DeviceForm.issues(context.DeviceForm.check(d, d))
            )
          ),
          JSON.parse(JSON.stringify(form.issues(form.check(d, d))))
        );
      }
    }
  );
};
