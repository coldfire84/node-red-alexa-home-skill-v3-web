///////////////////////////////////////////////////////////////////////////
// Depends
///////////////////////////////////////////////////////////////////////////
const config = require('../config/settings');
const mqtt = require('mqtt');
const noteBrokerMessage = require('../services/last-seen').noteBrokerMessage;
const usage = require('../services/usage');
const logger = require('./logger'); // Moved to own module
const updateDeviceState = require('../services/state').updateDeviceState;
const { canonicalEndpointId } = require('../services/endpoint-id');
// PREVIEW_MODE=1: no broker connection (services/preview.js)
const preview = require('../services/preview');
const mqttTopics = require('../services/mqtt-topics');
// Early answers for commands that will obviously fail
const fastAnswers = require('../services/fast-answers');
///////////////////////////////////////////////////////////////////////////
// Variables
///////////////////////////////////////////////////////////////////////////
// MQTT ENV variables========================
const mqtt_user = config.get().MQTT_USER;
const mqtt_password = config.get().MQTT_PASSWORD;
const mqtt_port = config.get().MQTT_PORT || '1883';
const mqtt_url = config.get().MQTT_URL || 'mqtt://mosquitto:' + mqtt_port;
// Google EXECUTE requests waiting for Node-RED's answers
const googleExecute = require('../services/google-execute');
// Alexa and Google commands waiting for Node-RED's acknowledgement
// (services/command-tracker.js)
const ongoingCommands =
  require('../services/command-tracker').createCommandTracker();
///////////////////////////////////////////////////////////////////////////
// MQTT Client Configuration
///////////////////////////////////////////////////////////////////////////
// The service's own availability message (services/platform-availability.js)
const platformAvailability = require('../services/platform-availability');
const mqttOptions = {
  connectTimeout: 30 * 1000,
  reconnectPeriod: 1000,
  // MQTT.js reads keepalive (lower case), in seconds; keepAlive was ignored
  // and the default (60 s) applied
  keepalive: 10,
  clean: true,
  // Not resubscribed by MQTT.js: the tracker below subscribes on every
  // connect and follows each grant, which the availability message waits
  // for
  resubscribe: false,
  // "offline", retained, when the connection drops
  will: platformAvailability.WILL,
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
// listener, so it sees every message, availability included, before or after
// the handler below and whatever that handler does with it.
mqttClient.on('message', function (topic, message, packet) {
  noteBrokerMessage(topic, message, packet);
});
mqttClient.on('reconnect', function () {
  logger.log('warn', '[MQTT] MQTT reconnect event');
});
// Each subscription's grant, per connection (services/broker-subscriptions.js)
const subscriptions =
  require('../services/broker-subscriptions').createSubscriptions(
    mqttTopics.SUBSCRIPTIONS,
    mqttTopics.qosOf,
    // Not before the pattern ACLs are set up (app.js calls allow())
    {
      gated: true,
      onChange: () => availability.update(),
      // Only with early answers: their view reads the end of the replay
      after:
        fastAnswers.modesFromFlag().offline === 'off' &&
        fastAnswers.modesFromFlag().silent === 'off'
          ? {}
          : mqttTopics.SUBSCRIBE_AFTER,
    }
  );
// Online once the required subscriptions are granted and the database is
// connected; offline on SIGTERM (app.js) and as the Last Will
const availability = platformAvailability.createPlatformAvailability({
  subscriptions: () => subscriptions,
  database: require('../models/mongoose').connection,
});
if (!preview.enabled()) availability.attach(mqttClient);
mqttClient.on('connect', function () {
  // Commands and acknowledgements are small packets sent one at a time:
  // turn off Nagle's algorithm, which with delayed acknowledgements can
  // hold one back by up to about 40 ms. On every connect: each reconnect
  // opens a new socket
  noDelay(mqttClient.stream);
  logger.log(
    'info',
    '[MQTT] MQTT connected, subscribing to ' +
      mqttTopics.SUBSCRIPTIONS.join(', ')
  );
  subscriptions.subscribe(mqttClient);
});
mqttClient.on('close', function () {
  subscriptions.disconnected();
});

// setNoDelay(true) on a TCP or TLS socket; anything else is left alone
function noDelay(stream) {
  try {
    if (stream && typeof stream.setNoDelay === 'function') {
      stream.setNoDelay(true);
    }
  } catch (e) {
    logger.log('warn', '[MQTT] Could not turn off Nagle on the MQTT socket');
  }
}
///////////////////////////////////////////////////////////////////////////
// MQTT Message Handlers
///////////////////////////////////////////////////////////////////////////
// Event handler for received MQTT messages - note subscribe near top of script.
// Topic shape, size and JSON are checked once for every listener
// (services/mqtt-inbound.js); anything else is ignored here.
const parseInbound = require('../services/mqtt-inbound').parse;
mqttClient.on('message', function (topic, message, packet) {
  const inbound = parseInbound(topic, message, packet);
  if (!inbound) {
    // A state message that is not a JSON object (not JSON, or JSON null):
    // dropped by parseInbound with a debug line, counted here as invalid.
    // Empty ones (clearing a retained message) are not counted.
    if (
      typeof topic === 'string' &&
      topic.startsWith('state/') &&
      message &&
      message.length > 0
    )
      stateMessages.record('invalid');
    return;
  }
  if (inbound.kind === 'availability') return;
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
    usage.settle(waiting, acknowledged ? 'success' : 'nodeRedError', payload);
  }

  if (googleWaiting.length > 0) {
    // One answer per Google request, once every execution of every device
    // has an answer or the time limit passes (services/google-execute.js)
    for (const waiting of googleWaiting) {
      googleExecute.acknowledge(ongoingCommands, waiting, acknowledged, payload);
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
    logger.log(
      'debug',
      '[MQTT] Acknowledged MQTT State message for user: ' +
        username +
        ', message: ' +
        message
    );
    // The message as parseInbound read it (a JSON object); its payload is
    // checked by updateDeviceState (invalid unless payload.state is an
    // object)
    payload = inbound.payload.payload;
    // The device id as the lookup reads it ("007" is device 7), before the
    // cache and the queues (services/endpoint-id.js); a topic level that is
    // not one is invalid, and nothing is looked up for it
    const deviceId = canonicalEndpointId(endpointId);
    if (deviceId === null) {
      stateMessages.record('invalid');
      return;
    }
    // A device the account does not have, seen in the last few minutes:
    // counted without looking it up again
    if (stateMessages.knownMissing(username, deviceId)) {
      stateMessages.record('unknownDevice', username, deviceId, true);
      return;
    }
    // Call updateDeviceState to update state element in mongodb
    updateDeviceState(username, deviceId, payload) //arrTopic[1] is username, arrTopic[2] is endpointId
      .then((result) => {
        // services/state.js: updated, unchanged, invalid (with alerts),
        // unknownDevice, error (logged there), busy (too many waiting) or
        // merged (not counted)
        stateMessages.record(result.outcome, username, deviceId);
        if (result.outcome === 'updated') {
          logger.log(
            'verbose',
            '[MQTT] Successfully updated state for user: ' +
              username +
              ', endpointId: ' +
              deviceId
          );
        } else if (result.outcome === 'invalid') {
          (result.alerts || []).forEach((message) => {
            alerts(username, deviceId, message);
          });
        }
      })
      .catch((e) => {
        logger.log(
          'error',
          '[MQTT] Error trying to update state for user: ' +
            username +
            ', endpointId: ' +
            deviceId +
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
        // No answer at all: the account's Node-RED may not be there
        // (services/fast-answers.js rule 7)
        fastAnswers.timedOut(waiting.user, {
          nodeRedSeen: waiting.nodeRedSeen,
          sentAt: waiting.timestamp,
        });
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

// Alerts to the account's Node-RED (services/node-red-alerts.js)
const alerts = require('../services/node-red-alerts').createAlertPublisher(
  mqttClient
);
// Counts of state messages, and devices the account does not have
// (services/state-messages.js)
const stateMessages = require('../services/state-messages').createStateMessages(
  { alert: alerts }
);

module.exports = {
  mqttClient,
  ongoingCommands,
  alerts,
  stateMessages,
  subscriptions,
  availability,
};
