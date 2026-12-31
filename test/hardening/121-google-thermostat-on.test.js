'use strict';
// Google thermostat mode "on": ThermostatSetMode with "on" asks to "restore
// the previous mode of the device" (developers.home.google.com/
// cloud-to-cloud/traits/temperaturesetting). The service does not know
// that mode, so the EXECUTE answer gives no thermostatMode for it, rather
// than telling Google the device is now in mode "on". Other modes are
// still given.
const assert = require('assert/strict');
const path = require('path');

module.exports = async (t, { SRC }) => {
  const ghome = require(path.join(SRC, 'services', 'func-ghome'));
  const thermostat = {
    endpointId: 1,
    friendlyName: 'Heating',
    capabilities: ['ThermostatController'],
    displayCategories: ['THERMOSTAT'],
    reportState: true,
    attributes: { temperatureScale: 'CELSIUS', thermostatModes: ['HEAT', 'OFF', 'ON'] },
  };
  const synced = await ghome.buildSyncDeviceAsync(thermostat);
  const answer = (mode) =>
    ghome.statesAfterCommand({ command: 'action.devices.commands.ThermostatSetMode', params: { thermostatMode: mode } }, synced);

  await t.test('mode "on" gives no thermostatMode in the EXECUTE answer', () => {
    assert.ok(synced.attributes.availableThermostatModes.includes('on'));
    assert.deepEqual(answer('on'), {});
  });

  await t.test('other modes are still given', () => {
    assert.deepEqual(answer('heat'), { thermostatMode: 'heat' });
    assert.deepEqual(answer('off'), { thermostatMode: 'off' });
  });
};
