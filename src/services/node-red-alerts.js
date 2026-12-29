'use strict';
///////////////////////////////////////////////////////////////////////////
// Alerts to an account's Node-RED
///////////////////////////////////////////////////////////////////////////
// One publisher for every alert the web app sends to Node-RED, which the
// add-in shows as a warning on that device's node. Used for state that
// failed its checks, state for devices the account does not have, and
// the state lookup limit (loaders/mqtt.js, loaders/limiter.js).
//
// Each alert goes out twice, because the service cannot tell which add-in
// an account runs (docs/decisions/0003-notification-topic.md):
//   message/<username>/<endpointId>      {severity, message}, as always, for
//                                        add-in 0.4 and earlier
//   notification/<username>/user/<endpointId or account>
//                                        {schema: 1, severity, message,
//                                        code?}, QoS 1, not retained, for
//                                        0.5 and later
// Each install reads only one of them. The text is cut to 1,000
// characters and control characters are replaced, on both. Nothing goes
// to notification/ while it is switched off or its ACL is unsafe
// (services/bridge-notifications.js allowed()), or for a username that is
// not one safe topic level.
//
// While the broker connection is down, alerts are dropped (counted in
// stats.dropped), not queued: one delivered after the reconnect would be
// out of date. A publish never throws: a failure (preview mode, a refused
// publish) is logged and the result is false.
///////////////////////////////////////////////////////////////////////////
const logger = require('../loaders/logger');
const { messageTopic, notificationUserTopic } = require('./mqtt-topics');
const bridgeNotifications = require('./bridge-notifications');

const MAX_TEXT = 1000;

const stats = { dropped: 0 };
const SEVERITIES = ['info', 'warn', 'error'];

// One line of at most MAX_TEXT characters: control characters (terminal
// escapes and line breaks included) become a space
function cleanText(text) {
  const line = String(text === undefined || text === null ? '' : text).replace(
    /[\x00-\x1f\x7f-\x9f\u{2028}\u{2029}]+/gu,
    ' '
  );
  return Array.from(line).slice(0, MAX_TEXT).join('');
}

function createAlertPublisher(client) {
  const publish = (topic, payload, options) => {
    try {
      client.publish(topic, payload, options, (err) => {
        if (err)
          logger.log('warn', '[MQTT] Alert to Node-RED not published', {
            error: err.name,
          });
      });
      return true;
    } catch (e) {
      logger.log('warn', '[MQTT] Alert to Node-RED not published', {
        error: e.name,
      });
      return false;
    }
  };
  // endpointId: the device's, or none for the whole account; code: an
  // optional fixed code for the add-in (notification/ only)
  return function publishAlert(username, endpointId, message, severity, code) {
    if (client.connected === false) {
      stats.dropped += 1;
      return false;
    }
    const text = cleanText(message);
    const level = SEVERITIES.includes(severity) ? severity : 'warn';
    const forAccount = endpointId === undefined || endpointId === null;
    const sent = publish(
      messageTopic(username, forAccount ? 'account' : endpointId),
      JSON.stringify({ severity: level, message: text }),
      {}
    );
    const topic = bridgeNotifications.allowed()
      ? notificationUserTopic(username, endpointId)
      : null;
    if (topic) {
      const alert = { schema: 1, severity: level, message: text };
      if (typeof code === 'string' && code !== '') alert.code = code;
      publish(topic, JSON.stringify(alert), { qos: 1 });
    }
    if (sent)
      logger.log('verbose', '[MQTT] Published alert to Node-RED', {
        endpointId: forAccount ? 'account' : String(endpointId),
      });
    return sent;
  };
}

module.exports = { createAlertPublisher, cleanText, stats };
