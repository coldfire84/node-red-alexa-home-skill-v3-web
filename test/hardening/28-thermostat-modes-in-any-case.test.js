'use strict';
// Alexa discovery reads stored thermostat modes in any case, as Google
// sync does: a thermostat stored with ['cool'] is a cooling thermostat,
// not a heating one.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { SRC }) => {
  const alexa = require(path.join(SRC, 'services', 'func-alexa'));
  const ghome = require(path.join(SRC, 'services', 'func-ghome'));
  let id = 9000;
  const thermostat = (thermostatModes) => ({
    endpointId: String(++id),
    friendlyName: 'Hall Thermostat',
    description: 'Thermostat',
    capabilities: ['ThermostatController'],
    displayCategories: ['THERMOSTAT'],
    reportState: true,
    attributes: { temperatureScale: 'CELSIUS', thermostatModes },
  });
  const alexaModes = async (modes) =>
    (await alexa.buildEndpointsAsync([thermostat(modes)]))[0].capabilities.find(
      (c) => c.interface === 'Alexa.ThermostatController'
    ).configuration.supportedModes;

  await t.test('stored modes in lower or mixed case are Alexa modes', async () => {
    assert.deepEqual(await alexaModes(['cool']), ['COOL']);
    assert.deepEqual(await alexaModes(['cool', 'Off', 'COOL']), ['COOL', 'OFF']);
    assert.deepEqual(await alexaModes(['heat', 'eco']), ['HEAT', 'ECO']);
    // Still HEAT when neither HEAT nor COOL is stored, in any case
    assert.deepEqual(await alexaModes(['auto']), ['HEAT', 'AUTO']);
  });

  await t.test('Alexa and Google advertise the same modes for a cooling thermostat', async () => {
    const google = await ghome.buildSyncDeviceAsync(thermostat(['cool', 'Off']));
    assert.deepEqual(google.attributes.availableThermostatModes, ['cool', 'off']);
    assert.deepEqual(
      (await alexaModes(['cool', 'Off'])).map((m) => m.toLowerCase()),
      google.attributes.availableThermostatModes
    );
  });
};
