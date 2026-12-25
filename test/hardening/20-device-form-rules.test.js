'use strict';
// The portal's device form applies the rules the server applies: the
// browser loads src/services/device-rules.js itself (wrapped to run as a
// classic script), and device-form.js shows its problems next to each
// field. These tests run both browser scripts the way a page does, without
// Node.js modules or globals, and compare them with the server's rules.
// Form behaviour in a browser is checked by hand (see the pull request).
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const request = require('supertest');
const { portalDevices, storedProblems } = require('../specs/device-matrix');

module.exports = async (t, { app, fixtures, SRC }) => {
  const rules = require(path.join(SRC, 'services', 'device-rules'));
  const formPath = path.join(
    SRC,
    'interfaces',
    'static',
    'js',
    'device-form.js'
  );
  const server = require(formPath);
  const modal = fs.readFileSync(
    path.join(SRC, 'interfaces', 'views', 'fragments', 'device-modal.ejs'),
    'utf8'
  );
  const corpus = [
    ...portalDevices().map(([, d]) => d),
    ...storedProblems().map(([, d]) => d),
    {},
    { friendlyName: 'N'.repeat(129), description: 'D'.repeat(129) },
    { friendlyName: 'Café Lights', description: 'Lights' },
    {
      friendlyName: 'Lamp',
      description: 'Lamp',
      capabilities: ['PowerController'],
      displayCategories: ['LIGHT'],
      cookie: { extraDetail1: 'é'.repeat(2600) },
    },
  ];

  // A page: a global object with no require, module, Buffer or process
  async function browser() {
    const res = await request(app).get('/static/js/device-rules.js');
    assert.equal(res.status, 200);
    assert.match(res.headers['content-type'], /javascript/);
    const context = vm.createContext({});
    context.window = context;
    vm.runInContext(res.text, context, { filename: 'device-rules.js' });
    vm.runInContext(fs.readFileSync(formPath, 'utf8'), context, {
      filename: 'device-form.js',
    });
    return {
      text: res.text,
      DeviceRules: context.DeviceRules,
      DeviceForm: context.DeviceForm,
    };
  }
  // Values from another context: compare as JSON
  const same = (a, b, label) =>
    assert.deepEqual(
      JSON.parse(JSON.stringify(a)),
      JSON.parse(JSON.stringify(b)),
      label
    );

  await t.test(
    'the browser loads the rules file the server uses, unchanged',
    async () => {
      const { text } = await browser();
      assert.ok(
        text.includes(
          fs.readFileSync(path.join(SRC, 'services', 'device-rules.js'), 'utf8')
        )
      );
    }
  );

  await t.test(
    'the browser and the server find the same problems in every device',
    async () => {
      const { DeviceRules } = await browser();
      assert.ok(DeviceRules, 'window.DeviceRules is set');
      for (const device of corpus) {
        same(DeviceRules.problems(device), rules.problems(device));
        for (const previous of corpus.slice(0, 40)) {
          same(
            DeviceRules.newProblems(device, previous),
            rules.newProblems(device, previous)
          );
        }
        same(
          DeviceRules.hasUnsafeFieldNames(device),
          rules.hasUnsafeFieldNames(device)
        );
      }
      // The cookie limit counts UTF-8 bytes without Node's Buffer
      same(
        DeviceRules.problems(corpus[corpus.length - 1]).map((p) => p.code),
        ['cookie.invalid']
      );
    }
  );

  await t.test(
    "the form's checks in the browser match its checks with the server's rules",
    async () => {
      const { DeviceForm } = await browser();
      for (const device of corpus) {
        same(DeviceForm.check(device), server.check(device));
        same(DeviceForm.check(device, device), server.check(device, device));
      }
    }
  );

  await t.test(
    'a new device must have no problems; an edit keeps old problems as notices with a hint',
    () => {
      const valid = {
        friendlyName: 'Heating',
        description: 'Thermostat',
        capabilities: ['ThermostatController'],
        displayCategories: ['THERMOSTAT'],
        reportState: true,
        attributes: {
          temperatureScale: 'CELSIUS',
          thermostatModes: ['HEAT'],
          temperatureRange: { temperatureMin: '10', temperatureMax: '30' },
        },
      };
      same(server.check(valid), { errors: [], notices: [] });

      const fresh = server.check(
        Object.assign({}, valid, {
          friendlyName: 'Room #1',
          attributes: { thermostatModes: ['AUTO'] },
        })
      );
      assert.deepEqual(fresh.errors.map((p) => p.code).sort(), [
        'friendlyName.characters',
        'temperatureScale.required',
        'thermostatModes.heatOrCool',
      ]);
      assert.deepEqual(fresh.notices, []);

      const legacy = Object.assign({}, valid, {
        friendlyName: 'Room #1',
        attributes: { thermostatModes: ['AUTO'] },
      });
      const edited = server.check(
        Object.assign({}, legacy, { description: 'Edited' }),
        legacy
      );
      assert.deepEqual(edited.errors, [], 'old problems do not stop a save');
      assert.deepEqual(edited.notices.map((n) => n.code).sort(), [
        'friendlyName.characters',
        'temperatureScale.required',
        'thermostatModes.heatOrCool',
      ]);
      const name = edited.notices.find(
        (n) => n.code === 'friendlyName.characters'
      );
      assert.match(name.hint, /rename/);
      assert.match(name.hint, /routines/);

      const renamed = server.check(
        Object.assign({}, legacy, { friendlyName: 'Room #2' }),
        legacy
      );
      assert.deepEqual(
        renamed.errors.map((p) => p.code),
        ['friendlyName.characters'],
        'a new name is checked'
      );
      const worse = server.check(
        Object.assign({}, legacy, { description: '' }),
        legacy
      );
      assert.deepEqual(
        worse.errors.map((p) => p.code),
        ['description.required'],
        'a new problem stops the save'
      );
      const fixedUp = server.check(
        Object.assign({}, legacy, {
          friendlyName: "Kid's Room",
          attributes: valid.attributes,
        }),
        legacy
      );
      same(fixedUp, { errors: [], notices: [] });
    }
  );

  await t.test(
    'every field the rules name has a place in the form, with accessible messages',
    () => {
      const fields = new Set();
      for (const device of corpus) {
        for (const p of rules.problems(device)) fields.add(p.field);
      }
      const known = server.FIELDS.map((f) => f.field);
      for (const field of fields) {
        assert.ok(known.includes(field), field + ' has a place in the form');
      }
      const ids = new Set(server.FIELDS.map((f) => f.feedback).filter(Boolean));
      for (const id of ids) {
        assert.match(
          modal,
          new RegExp('id="' + id + '"[^>]*hidden'),
          id + ' exists, hidden until needed'
        );
        assert.match(
          modal,
          new RegExp('aria-describedby="[^"]*' + id),
          id + ' describes its controls'
        );
      }
      assert.match(modal, /id="deviceFormSummary"[^>]*aria-live="polite"/);
      assert.match(modal, /aria-describedby="deviceFormSummary"[^>]*>Save</);
      assert.match(modal, /id="deviceFormNotices"/);
    }
  );

  await t.test(
    'the devices page loads both scripts and notes old problems next to each device',
    async () => {
      const user = await fixtures.createUser();
      const agent = await fixtures.login(app, user);
      await fixtures.createDevice(user, { friendlyName: 'Lamp #1' });
      await fixtures.createDevice(user, { friendlyName: "Kid's Lamp" });
      await fixtures.createDevice(user, { friendlyName: 'Hall Lamp' });
      const page = await agent.get('/devices');
      assert.equal(page.status, 200);
      assert.match(
        page.text,
        /<script src="\/static\/js\/device-rules.js"><\/script>/
      );
      assert.match(
        page.text,
        /<script src="\/static\/js\/device-form.js"><\/script>/
      );
      const chips = page.text.match(/class="[^"]*device-review[^"]*"/g) || [];
      assert.equal(chips.length, 1, 'one device is marked for review');
      assert.match(page.text, /aria-label="Needs review: Lamp #1, 1 issue"/);
      const script = await request(app).get('/static/js/device-form.js');
      assert.equal(script.status, 200);
    }
  );
};
