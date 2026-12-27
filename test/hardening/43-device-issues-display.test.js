'use strict';
// How stored device problems are shown. My Devices marks a device saved
// before the checks with one compact "Needs review" chip next to its name
// (a button that opens the Edit form at its issues), never the problems'
// text, so rows keep their height and the Manage buttons their place. The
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
      /<button[^>]*class="[^"]*device-review[^"]*"[^>]*>[^<]*<\/button>/
    ) || [])[0];

  await t.test(
    'only devices with stored problems get a chip, one each',
    async () => {
      for (const device of clean)
        assert.equal(chipOf(device), undefined, device.friendlyName);
      for (const [kind, device] of Object.entries(flagged)) {
        const chips = row(device).match(/device-review/g) || [];
        assert.equal(chips.length, 1, kind);
      }
    }
  );

  await t.test(
    'the chip is a button with text, an accessible name and a summary of the issues',
    async () => {
      const chip = chipOf(flagged.name);
      assert.match(chip, /^<button type="button"/);
      assert.match(chip, />Needs review<\/button>$/);
      assert.match(chip, /data-review="[0-9a-f]{24}"/);
      assert.ok(
        chip.includes('data-review="' + flagged.name._id + '"'),
        'it names the device it opens'
      );
      assert.match(chip, /aria-label="Needs review: Hall #2, 1 issue"/);
      assert.match(chip, /title="1 issue: Name"/);
      const many = chipOf(flagged.many);
      assert.match(
        many,
        /aria-label="Needs review: Garage &lt;b&gt;&#34;Heater&#34;&lt;\/b&gt;!, 4 issues"/
      );
      assert.match(
        many,
        /title="4 issues: Name, Description, Temperature scale, Thermostat modes"/
      );
      assert.match(
        chipOf(flagged.kelvin),
        /title="1 issue: Colour temperature range"/
      );
    }
  );

  await t.test(
    'the tile shows no problem text, and Edit and Delete sit in one menu',
    async () => {
      for (const device of Object.values(flagged)) {
        const r = row(device);
        for (const p of rules.problems(device.toJSON())) {
          assert.ok(
            !r.includes(p.message),
            'no message in the row: ' + p.message
          );
        }
        assert.match(
          r,
          /<span class="dev-actions device-manage dropdown"><button type="button" class="row-menu" data-device-menu data-bs-toggle="dropdown"[^>]*aria-expanded="false" aria-label="Actions for [^"]+"[^>]*>.*?<\/button><ul class="dropdown-menu dropdown-menu-end row-menu-list"><li><button type="button" class="dropdown-item" data-device-edit="[^"]+">.*?<span>Edit<\/span><\/button><\/li><li><button type="button" class="dropdown-item item-danger" data-device-delete="[^"]+">.*?<span>Delete<\/span><\/button><\/li><\/ul><\/span>/
        );
      }
      // The whole tile opens the Edit form; its menu is named for the device
      assert.match(row(clean[0]), /class="dev-open" data-device-edit="[^"]+" aria-label="Edit Kitchen Light"/);
      assert.match(row(clean[0]), /aria-label="Actions for Kitchen Light"/);
    }
  );

  await t.test(
    'the chip opens the Edit form at its list of issues',
    async () => {
      assert.match(
        page.text,
        /\$\(document\)\.on\('click', '\.device-review', function \(\) \{\s*deviceModalOpener = this;\s*edit\(\$\(this\)\.attr\('data-review'\), \{ review: true \}\);/
      );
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
