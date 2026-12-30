'use strict';
// A device's card in My Devices and its Edit form agree on what needs
// review. Both start from the problems of the stored device
// (device-rules.js problems()); the form reads the device back from its
// inputs, where a missing value is an empty text box, so a field the form
// shows unchanged must count as unchanged even when the stored device has
// no value, or only part of one, for it.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { app, fixtures, SRC }) => {
  const rules = require(path.join(SRC, 'services', 'device-rules'));
  const form = require(path.join(SRC, 'interfaces', 'static', 'js', 'device-form.js'));

  // What devices.ejs formDevice() reads back for a colour temperature light
  // opened and not changed: each range input as text, '' when not stored
  const asText = (value) => (value === undefined || value === null ? '' : String(value));
  const readBack = (stored) => {
    const range = (stored.attributes || {}).colorTemperatureRange || {};
    return {
      friendlyName: stored.friendlyName,
      description: stored.description,
      displayCategories: stored.displayCategories,
      capabilities: stored.capabilities,
      reportState: stored.reportState,
      attributes: {
        colorTemperatureRange: {
          temperatureMinK: asText(range.temperatureMinK),
          temperatureMaxK: asText(range.temperatureMaxK),
        },
        commandOnlyColorSetting: false,
      },
    };
  };

  const user = await fixtures.createUser();
  const agent = await fixtures.login(app, user);
  const light = (name, attributes) =>
    fixtures.createDevice(user, {
      friendlyName: name,
      description: 'Desk lamp',
      displayCategories: ['LIGHT'],
      capabilities: ['PowerController', 'ColorTemperatureController'],
      attributes,
    });
  const devices = {
    'no range stored': await light('Desk Bulb', {}),
    'half a range stored': await light('Hall Bulb', { colorTemperatureRange: { temperatureMinK: 2200 } }),
    'a range out of bounds': await light('Porch Bulb', { colorTemperatureRange: { temperatureMinK: 500, temperatureMaxK: 12000 } }),
  };
  const page = await agent.get('/devices');
  assert.equal(page.status, 200);

  await t.test('the Edit form lists for review the fields the card flags', () => {
    for (const [kind, device] of Object.entries(devices)) {
      const stored = device.toJSON();
      assert.ok(page.text.includes('id="rev-' + device._id + '"'), kind + ': the card is flagged');
      const card = [...new Set(rules.problems(stored).map((p) => p.field))];
      assert.deepEqual(card, ['colorTemperatureRange'], kind);
      // Opened, nothing changed yet: nothing blocks, the same fields to review
      const result = form.check(readBack(stored), stored);
      assert.deepEqual(result.errors, [], kind + ': nothing blocks an unchanged field');
      const view = form.issues(result, () => false);
      assert.deepEqual(view.review.map((i) => i.field), card, kind);
    }
  });

  await t.test('a range that is changed is checked, and one that is fixed leaves the list', () => {
    const stored = devices['no range stored'].toJSON();
    const changed = readBack(stored);
    changed.attributes.colorTemperatureRange = { temperatureMinK: '2200', temperatureMaxK: '1000' };
    const bad = form.check(changed, stored);
    assert.deepEqual(bad.errors.map((p) => p.field), ['colorTemperatureRange']);
    assert.deepEqual(bad.notices, []);
    changed.attributes.colorTemperatureRange = { temperatureMinK: '2200', temperatureMaxK: '6500' };
    const fixed = form.check(changed, stored);
    assert.deepEqual(fixed.errors, []);
    assert.deepEqual(fixed.notices, []);
  });
};
