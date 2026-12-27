///////////////////////////////////////////////////////////////////////////
// Depends
///////////////////////////////////////////////////////////////////////////
const mqtt = require('mqtt');
const noteBrokerMessage = require('../services/last-seen').noteBrokerMessage;
const usage = require('../services/usage');
const logger = require('./logger'); // Moved to own module
const updateDeviceState = require('../services/state').updateDeviceState;
// PREVIEW_MODE=1: no broker connection (services/preview.js)
const preview = require('../services/preview');
const mqttTopics = require('../services/mqtt-topics');
///////////////////////////////////////////////////////////////////////////
// Variables
///////////////////////////////////////////////////////////////////////////
// MQTT ENV variables========================
const mqtt_user = process.env.MQTT_USER;
const mqtt_password = process.env.MQTT_PASSWORD;
const mqtt_port = process.env.MQTT_PORT || '1883';
const mqtt_url = process.env.MQTT_URL || 'mqtt://mosquitto:' + mqtt_port;
// Google EXECUTE requests waiting for Node-RED's answers
const googleExecute = require('../services/google-execute');
// Alexa and Google commands waiting for Node-RED's acknowledgement
// (services/command-tracker.js)
const ongoingCommands =
  require('../services/command-tracker').createCommandTracker();
///////////////////////////////////////////////////////////////////////////
// MQTT Client Configuration
///////////////////////////////////////////////////////////////////////////
const mqttOptions = {
  connectTimeout: 30 * 1000,
  reconnectPeriod: 1000,
  keepAlive: 10,
  clean: true,
  resubscribe: true,
  // Keep retrying when the broker refuses the connection (for example while
  // the broker's auth backend, MongoDB, is restarting). mqtt 5.16+ no longer
  // retries after a refused CONNACK by default; mqtt 4 always did.
  reconnectOnConnackError: true,
  clientId: 'NRSmartHome_' + Math.random().toString(16).substr(2, 8),
  username: mqtt_user,
  password: mqtt_password,
};
///////////////////////////////////////////////////////////////////////////
// MQTT Connection
///////////////////////////////////////////////////////////////////////////
// Preview mode: a client that never connects; a publish fails at once
let mqttClient;
if (preview.enabled()) {
  logger.log('info', '[MQTT] Preview mode: not connecting to MQTT');
  mqttClient = preview.offlineMqttClient();
} else {
  logger.log('info', '[MQTT] Connecting to MQTT server: ' + mqtt_url);
  mqttClient = mqtt.connect(mqtt_url, mqttOptions);
}

mqttClient.on('error', function (err) {
  logger.log('error', '[MQTT] MQTT connect error');
  console.log(err);
});
// The account's Node-RED is in use (at most one write a day). Its own
// listener, so it sees every message, presence included, before or after
// the handler below and whatever that handler does with it.
mqttClient.on('message', function (topic, message, packet) {
  noteBrokerMessage(topic, message, packet);
});
mqttClient.on('reconnect', function () {
  logger.log('warn', '[MQTT] MQTT reconnect event');
});
mqttClient.on('connect', function () {
  logger.log(
    'info',
    '[MQTT] MQTT connected, subscribing to ' +
      mqttTopics.SUBSCRIPTIONS.join(', ')
  );
  for (const topic of mqttTopics.SUBSCRIPTIONS) mqttClient.subscribe(topic);
});
///////////////////////////////////////////////////////////////////////////
// MQTT Message Handlers
///////////////////////////////////////////////////////////////////////////
// Event handler for received MQTT messages - note subscribe near top of script.
// Topic shape, size and JSON are checked once for every listener
// (services/mqtt-inbound.js); anything else is ignored here.
const parseInbound = require('../services/mqtt-inbound').parse;
mqttClient.on('message', function (topic, message, packet) {
  const inbound = parseInbound(topic, message, packet);
  if (!inbound || inbound.kind === 'presence') return;
  const username = inbound.user;
  const endpointId = inbound.endpointId;
  var payload = inbound.payload;
  var commandSource = undefined;

  // The commands this acknowledgement answers: only those sent to this
  // account and endpoint with this message id (services/command-tracker.js)
  var googleWaiting = topic.startsWith('response/')
    ? ongoingCommands.find('google', username, payload.messageId, endpointId)
    : [];
  var alexaWaiting = topic.startsWith('response/')
    ? ongoingCommands.find('alexa', username, payload.messageId, endpointId)
    : [];
  var commandWaiting = googleWaiting[0] || alexaWaiting[0];
  if (commandWaiting) commandSource = commandWaiting.source;
  // Only a JSON true is success
  var acknowledged = payload.success === true;

  // Anonymous daily totals: an Alexa command's outcome and acknowledgement
  // time (a Google device is counted when its result is known, in
  // services/google-execute.js)
  for (const waiting of alexaWaiting) {
    usage.settle(waiting, acknowledged ? 'success' : 'nodeRedError');
  }

  if (googleWaiting.length > 0) {
    // One answer per Google request, once every execution of every device
    // has an answer or the time limit passes (services/google-execute.js)
    for (const waiting of googleWaiting) {
      googleExecute.acknowledge(ongoingCommands, waiting, acknowledged);
    }
  }
  /// End GHome Response
  /// Start Alexa Response. Not an else: an Alexa directive's messageId is
  /// chosen outside this service and can equal an outstanding Google id, so
  /// an acknowledgement answers every command waiting on it
  if (alexaWaiting.length > 0) {
    logger.log(
      'info',
      '[MQTT] Acknowledged Alexa MQTT response message for topic: ' + topic
    );
    for (const waiting of alexaWaiting) {
      ongoingCommands.remove(waiting);
      // Alexa success response send to Lambda for full response construction
      if (acknowledged) {
        logger.log(
          'debug',
          '[MQTT] Successful Alexa MQTT command for user: ' + username
        );
        if (waiting.hasOwnProperty('response')) {
          waiting.res.status(200).json(waiting.response);
        } else {
          waiting.res.status(200).send();
        }
      } else {
        // Alexa failure response send to Lambda for full response construction
        logger.log(
          'warn',
          '[MQTT] Failed Alexa MQTT Command for user: ' + username
        );
        if (waiting.hasOwnProperty('response')) {
          waiting.res.status(503).json(waiting.response);
        } else {
          waiting.res.status(503).send();
        }
      }
    }
  }
  /// End Alexa Response
  /// Start State Handler
  else if (topic.startsWith('state/')) {
    usage.stateReport(username);
    //logger.log('info', "[State API] Acknowledged MQTT state message topic: " + topic);
    logger.log(
      'info',
      '[MQTT] Acknowledged MQTT State message for user: ' +
        username +
        ', message: ' +
        message
    );
    // Split topic/ get username and endpointId
    var messageJSON = JSON.parse(message);
    var payload = messageJSON.payload;
    // Call updateDeviceState to update state element in mongodb
    updateDeviceState(username, endpointId, payload) //arrTopic[1] is username, arrTopic[2] is endpointId
      .then((result) => {
        if (result == true) {
          logger.log(
            'verbose',
            '[MQTT] Successfully updated state for user: ' +
              username +
              ', endpointId: ' +
              endpointId
          );
        } else if (Array.isArray(result)) {
          result.forEach((message) => {
            notifyUser('warn', username, endpointId, message);
          });
        } else if (result == false) {
          logger.log(
            'warn',
            '[MQTT] Failed to updated state for user: ' +
              username +
              ', endpointId: ' +
              endpointId
          );
        }
      })
      .catch((e) => {
        logger.log(
          'error',
          '[MQTT] Error trying to update state for user: ' +
            username +
            ', endpointId: ' +
            endpointId +
            ', error' +
            e.stack
        );
      });
  } else {
    logger.log(
      'debug',
      '[MQTT] Unhandled MQTT message event: ' + topic + message
    );
  }
});

///////////////////////////////////////////////////////////////////////////
// Timer
///////////////////////////////////////////////////////////////////////////
// Expire commands Node-RED has not acknowledged in time. Not in preview
// mode: no commands are sent there, so none can time out
function expireCommands() {
  var now = Date.now();
  var maxTime = googleExecute.TIME_LIMIT_MS;

  for (const waiting of ongoingCommands.values()) {
    if (waiting.platform == 'alexa') {
      if (now - waiting.timestamp > maxTime) {
        ongoingCommands.remove(waiting);
        // Counted once as timed out (anonymous daily totals)
        usage.settle(waiting, 'timeout');
        try {
          waiting.res.status(504).send('{"error": "timeout"}');
          logger.log(
            'warn',
            '[MQTT] Sent Alexa time-out response for user: ' + waiting.user
          );
        } catch (e) {
          logger.log(
            'error',
            '[MQTT] Error sending Alexa timeout response, error: ' + e
          );
        }
      }
    } else if (waiting.platform == 'google') {
      // Each request also has its own timer; this is a fallback
      googleExecute.expire(ongoingCommands, waiting.google, now);
    }
  }
}
var timeout = preview.enabled() ? null : setInterval(expireCommands, 500);

// Post MQTT message that users' Node-RED instance will display in GUI as warning
function notifyUser(severity, username, endpointId, message) {
  var topic = mqttTopics.messageTopic(username, endpointId); // Prepare MQTT topic for client-side notifications
  var alert = {
    severity: severity,
    message: message,
  };
  var alertString = JSON.stringify(alert);
  try {
    logger.log(
      'debug',
      '[MQTT] Publishing MQTT alert, topic: ' +
        topic +
        ', alert: ' +
        alertString
    );
    mqttClient.publish(topic, alertString);
    logger.log(
      'warn',
      '[MQTT] Published MQTT alert for user: ' +
        username +
        ' endpointId: ' +
        endpointId +
        ' message: ' +
        alertString
    );
  } catch (err) {
    logger.log(
      'error',
      '[MQTT] Failed to publish MQTT alert, error: ' + err.stack
    );
  }
}

module.exports = {
  mqttClient,
  ongoingCommands,
};
