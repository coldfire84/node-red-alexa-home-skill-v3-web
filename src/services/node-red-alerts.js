'use strict';
///////////////////////////////////////////////////////////////////////////
// Alerts to an account's Node-RED
///////////////////////////////////////////////////////////////////////////
// One publisher for every alert the web app sends to Node-RED: a JSON
// {severity, message} on message/<username>/<endpointId>, which the
// add-in shows as a warning on that device's node. Used for state that
// failed its checks, state for devices the account does not have, and
// the state lookup limit (loaders/mqtt.js, loaders/limiter.js).
//
// A publish never throws: a failure (no broker connection, preview mode)
// is logged and the result is false.
///////////////////////////////////////////////////////////////////////////
const logger = require('../loaders/logger');
const { messageTopic } = require('./mqtt-topics');

function createAlertPublisher(client) {
  return function publishAlert(username, endpointId, message, severity) {
    const topic = messageTopic(username, endpointId);
    const alert = JSON.stringify({ severity: severity || 'warn', message });
    try {
      client.publish(topic, alert, {}, (err) => {
        if (err)
          logger.log('warn', '[MQTT] Alert to Node-RED not published', {
            error: err.name,
          });
      });
      logger.log('verbose', '[MQTT] Published alert to Node-RED', {
        endpointId: String(endpointId),
      });
      return true;
    } catch (e) {
      logger.log('warn', '[MQTT] Alert to Node-RED not published', {
        error: e.name,
      });
      return false;
    }
  };
}

module.exports = { createAlertPublisher };
