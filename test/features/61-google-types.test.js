'use strict';
// Google device types as a table (src/services/google-types.js), with the
// rule the if-chain had: one category gives its type, THERMOSTAT wins among
// several, and any other mix gives none.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { SRC }) => {
  const types = require(path.join(SRC, 'services', 'google-types'));
  const ghome = require(path.join(SRC, 'services', 'func-ghome'));

  await t.test('each category gives its Google type', () => {
    for (const [category, type] of Object.entries(types.GOOGLE_TYPES))
      assert.equal(types.googleTypeOf([category]), type, category);
  });

  await t.test('a thermostat with Temperature sensor stays a thermostat', () => {
    assert.equal(types.googleTypeOf(['THERMOSTAT', 'TEMPERATURE_SENSOR']), 'action.devices.types.THERMOSTAT');
    assert.equal(types.googleTypeOf(['TEMPERATURE_SENSOR', 'THERMOSTAT']), 'action.devices.types.THERMOSTAT');
  });

  await t.test('other mixes, unknown and missing categories give none', () => {
    assert.equal(types.googleTypeOf(['LIGHT', 'SWITCH']), undefined);
    assert.equal(types.googleTypeOf(['OTHER']), undefined);
    assert.equal(types.googleTypeOf(['toString']), undefined);
    assert.equal(types.googleTypeOf([]), undefined);
    assert.equal(types.googleTypeOf(undefined), undefined);
  });

  await t.test('gHomeReplaceType keeps its NA for none', async () => {
    assert.equal(await ghome.gHomeReplaceType(['LIGHT', 'SWITCH']), 'NA');
    assert.equal(await ghome.gHomeReplaceType(['LIGHT']), 'action.devices.types.LIGHT');
  });

  await t.test('isSensor follows the type', () => {
    assert.equal(types.isSensor({ displayCategories: ['CONTACT_SENSOR'] }), true);
    assert.equal(types.isSensor({ displayCategories: ['LIGHT'] }), false);
    assert.equal(types.isSensor(undefined), false);
  });
};
