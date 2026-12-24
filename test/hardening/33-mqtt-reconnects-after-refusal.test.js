'use strict';
// The app's MQTT client keeps retrying when the broker refuses it. The broker
// checks the service account against MongoDB, so a refusal is expected while
// MongoDB restarts. mqtt 4 retried after a refused CONNACK on its own; mqtt
// 5.16 and later stop for good unless asked, which would leave the app
// without commands or state until it is restarted.
const assert = require('assert/strict');

module.exports = async (t, { broker }) => {
  await t.test('a refused connection is retried every second', async () => {
    assert.equal(broker.connectOptions.reconnectOnConnackError, true);
    assert.equal(broker.connectOptions.reconnectPeriod, 1000);
  });
};
