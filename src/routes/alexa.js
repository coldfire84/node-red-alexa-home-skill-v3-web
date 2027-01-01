///////////////////////////////////////////////////////////////////////////
// Depends
///////////////////////////////////////////////////////////////////////////
var express = require('express');
var router = express.Router();
var bodyParser = require('body-parser');
router.use(bodyParser.urlencoded({ extended: true }));
router.use(bodyParser.json());
var Devices = require('../models/devices');
var passport = require('passport');
var logger = require('../loaders/logger');
var mqttClient = require('../loaders/mqtt').mqttClient;
var ongoingCommands = require('../loaders/mqtt').ongoingCommands;
const getStateLimiter = require('../loaders/limiter').getStateLimiter;
// The same reading of the id as the limit's (services/endpoint-id.js)
const {
  endpointIdOf,
  canonicalEndpointId,
} = require('../services/endpoint-id');
const { commandTopic } = require('../services/mqtt-topics');
// Early answers for commands that will obviously fail
const fastAnswers = require('../services/fast-answers');
// Per-account history (only with RECORD_TRAFFIC=1)
const activity = require('../services/activity');
// Devices Alexa or Google still lists after they were deleted here
const staleDevices = require('../services/stale-devices');
const { performance } = require('perf_hooks');
// AcceptGrant comes from the skill's Lambda, on Amazon's addresses shared by
// many customers: limited per account once authenticated, and by address
// only for requests that fail authentication
const {
  assistantAddressLimiter,
  alexaGrantAccountLimiter,
} = require('../loaders/limiter');
///////////////////////////////////////////////////////////////////////////
// Functions
///////////////////////////////////////////////////////////////////////////
const updateUserServices =
  require('../services/func-services').updateUserServices;
const markActiveIfLinkedAsync =
  require('../services/alexa-gateway').markActiveIfLinkedAsync;
const queryDeviceStateAsync =
  require('../services/func-alexa').queryDeviceStateAsync;
const buildEndpointsAsync =
  require('../services/func-alexa').buildEndpointsAsync;
const validateCommandAsync =
  require('../services/func-alexa').validateCommandAsync;
const buildCommandResponseAsync =
  require('../services/func-alexa').buildCommandResponseAsync;
const toDeviceScale = require('../services/func-alexa').toDeviceScale;
const inputKey = require('../services/device-rules').inputKey;
const { userRef } = require('../services/platform-http');
const { seenBy, alexaOrNodeRed } = require('../services/last-seen');
// AcceptGrant comes from the Alexa skill only
const alexaWithBearer = (req) =>
  alexaOrNodeRed(req) === 'alexa' ? 'alexa' : undefined;
const usage = require('../services/usage');
const devicesRevision = require('../services/devices-revision');
///////////////////////////////////////////////////////////////////////////
// Discovery API, can be tested via credentials of an account/ browsing to http://<hostname>/api/v1/devices
///////////////////////////////////////////////////////////////////////////
router.get(
  '/devices',
  passport.authenticate(['bearer', 'basic'], { session: false }),
  seenBy(alexaOrNodeRed),
  async (req, res) => {
    try {
      // ssendEventUid(req.path, "Discovery", "Running device discovery", req.ip, req.user.username, req.headers['user-agent']);
      var user = req.user.username;
      // Alexa (bearer) gets only endpoints its schema accepts, at most 300.
      // The Node-RED add-in (basic) lists every device in its editor.
      var basic = /^basic /i.test(req.headers.authorization || '');
      // The add-in's device-list revision (services/devices-revision.js),
      // read before the list: every write raises it after it is done, so
      // the list is at least as new as its label
      var revision = basic
        ? await devicesRevision.readAsync(req.user._id)
        : undefined;
      var devices = await Devices.find({ username: user }).sort({
        endpointId: 1,
      });
      var devs = await buildEndpointsAsync(devices, {
        all: basic,
        user: req.user,
      });
      if (!basic) {
        usage.forUser(req.user).discovery('alexa', {
          devices: devs.length,
          leftOut: devices.length - devs.length,
        });
      } else {
        // The add-in asked for its device list
        const account = usage.forUser(req.user).account;
        if (account) activity.deviceList(account);
      }
      logger.log('debug', '[Alexa Discovery] Discovery response', {
        user: userRef(req.user),
        devices: devices.length,
        endpoints: devs.length,
      });
      // One account's list: never kept in a shared cache, and checked
      // again before a private one reuses it (a 304 carries the revision).
      // The add-in's list carries stored state (bridge-details.js), so it
      // is not stored at all
      res.set(
        'Cache-Control',
        basic ? 'private, no-store' : 'private, no-cache'
      );
      res.vary('Authorization');
      if (revision !== undefined)
        res.set('X-Devices-Revision', String(revision));
      res.send(devs);
    } catch (e) {
      logger.log(
        'error',
        '[Alexa Discovery] Error getting device data for: ' +
          req.user.username +
          ', error: ' +
          e.stack
      );
      res.status(500).send();
    }
  }
);

///////////////////////////////////////////////////////////////////////////
// Get State API res.status(200).json(properties);
///////////////////////////////////////////////////////////////////////////
// Only the limit for each device applies: Alexa sends these from Amazon's
// shared addresses, so a limit by address would refuse every customer at
// once, and a large setup reads all its devices many times an hour
router.get(
  '/getstate/:dev_id',
  passport.authenticate(['bearer', 'basic'], { session: false }),
  getStateLimiter,
  seenBy(alexaOrNodeRed),
  async (req, res) => {
    try {
      // Read as the limit reads it: an id it counts as "invalid" is not
      // looked up, so no spelling reaches a device outside its own count
      var id = endpointIdOf(req.params.dev_id);
      // ssendEventUid(req.path, "Get State", "GetState API Request, endpointId: " + id, req.ip, req.user.username, req.headers['user-agent']);
      // As user has authenticated, assume activeService (only while the
      // account has an Alexa grant, so this cannot undo an unlink)
      if (
        !req.user.activeServices ||
        (req.user.activeServices &&
          req.user.activeServices.indexOf('Amazon')) == -1
      ) {
        // In the background: it never rejects, and can wait behind a token
        // refresh or region discovery for the account, which must not hold
        // up the request
        markActiveIfLinkedAsync(req.user);
      }
      // Find the device by the parsed endpointId
      var device =
        id === null
          ? null
          : await Devices.findOne({
              username: req.user.username,
              endpointId: id,
            });
      // Not a device of this account (or not a device number): 404. The
      // Alexa skill answers BRIDGE_UNREACHABLE for any status but 200, so
      // Alexa users see what a 500 gave them
      if (!device) {
        // An Alexa ReportState for a device deleted here: Alexa is told
        // again (services/stale-devices.js)
        if (id !== null && !/^basic /i.test(req.headers.authorization || ''))
          staleDevices.alexa(req.user, id);
        return res.status(404).send();
      }
      // An Alexa ReportState (the add-in reads with basic authentication)
      if (!/^basic /i.test(req.headers.authorization || '')) {
        const account = usage.forUser(req.user).account;
        if (account) activity.query(account, 'alexa');
      }
      var state = await queryDeviceStateAsync(device);
      // Success, return state as JSON
      if (state) {
        res.status(200).json(state);
      }
      // No state to report: 500, as before
      else {
        res.status(500).send();
      }
    } catch (e) {
      // General failure
      // Whatever was thrown (not always an Error), the response is ended
      logger.log(
        'error',
        '[Alexa State API] Error getting state for endpointId: ' +
          req.params.dev_id +
          ', error: ' +
          (e && e.stack ? e.stack : String(e))
      );
      if (!res.headersSent) res.status(500).send();
      else res.end();
    }
  }
);

///////////////////////////////////////////////////////////////////////////
// Start Alexa Command API v2 (replaces much of the Lambda functionality)
///////////////////////////////////////////////////////////////////////////
// When the account's Node-RED was last seen (null: never)
const nodeRedSeenOf = (user) =>
  (user.lastSeen && user.lastSeen.nodeRed) || null;

router.post(
  '/command2',
  passport.authenticate('bearer', { session: false }),
  seenBy('alexa'),
  async (req, res) => {
    try {
      // ssendEventUid(req.path, "Command", "Execute Command, endpointId: " + req.body.directive.endpoint.endpointId, req.ip, req.user.username, req.headers['user-agent']);
      // User has generated a command, thus must have Alexa linked with their
      // account: add 'Amazon' to active services (only while the account has
      // an Alexa grant, so this cannot undo an unlink)
      if (
        !req.user.activeServices ||
        (req.user.activeServices &&
          req.user.activeServices.indexOf('Amazon')) == -1
      ) {
        // In the background: it never rejects, and can wait behind a token
        // refresh or region discovery for the account, which must not hold
        // up the request
        markActiveIfLinkedAsync(req.user);
      }
      // Anonymous daily totals; a retry of the same messageId counts once
      var counts = usage.forUser(req.user);
      var commandName = usage.alexaName(req.body.directive.header);
      var commandKey = req.body.directive.header.messageId;
      // Where the time goes: from the request reaching the web app, and
      // the skill relay's start when the Lambda sends it
      var timing = usage.timing(req, {
        relayHeader: req.headers['x-relay-start'],
      });
      // An endpointId is a device id: decimal text or a whole number
      // (services/endpoint-id.js); anything else is refused before a
      // device is looked up or a command sent
      var endpointId = canonicalEndpointId(
        req.body.directive.endpoint.endpointId
      );
      // Find matching device
      var device =
        endpointId === null
          ? null
          : await Devices.findOne({
              username: req.user.username,
              endpointId: endpointId,
            });
      if (!device) {
        // Not a device of this account: 404, which the skill answers as
        // NO_SUCH_ENDPOINT. A device id Alexa still lists after it was
        // deleted here counts on the user's side, and Alexa is told again
        // (services/stale-devices.js)
        counts.command(
          'alexa',
          commandName,
          endpointId === null ? 'failed' : 'unknownDevice',
          commandKey,
          { endpointId: endpointId }
        );
        if (endpointId !== null) staleDevices.alexa(req.user, endpointId);
        return res.status(404).send();
      }
      var where = { endpointId: device.endpointId };
      // Validate command against any limits set on devices
      var validation = await validateCommandAsync(device, req);
      // Validation returned false, check response code and send relevant failure back
      if (validation.status == false) {
        counts.command(
          'alexa',
          commandName,
          validation.response == 416 || validation.response == 417
            ? 'invalidValue'
            : 'failed',
          commandKey,
          where
        );
        if (validation.response == 416) return res.status(416).send();
        else if (validation.response == 417) return res.status(417).send();
        // Lambda answers 418 with INVALID_DIRECTIVE
        else if (validation.response == 418) return res.status(418).send();
        else {
          return res.status(500).send();
        }
      }
      // A thermostat temperature in the device's own scale, for the answer
      // and for Node-RED (services/temperature-scale.js)
      toDeviceScale(device, req.body.directive);
      // Build capability/ device-specific JSON response
      var response = await buildCommandResponseAsync(device, req);
      // If response undefined, return error 500 status
      if (response == undefined) {
        counts.command('alexa', commandName, 'failed', commandKey, where);
        return res.status(500).send();
      }
      //logger.log('debug', "[Alexa API] Command response: " + response);
      // Generate MQTT topic, with the device's own id (not the spelling
      // of it the request used)
      var topic = commandTopic(req.user.username, device.endpointId);
      // Cleanup req.body prior to using as source for MQTT command message
      delete req.body.directive.header.correlationToken;
      delete req.body.directive.endpoint.scope.token;
      // Inputs are declared with Amazon's names (HDMI 1); Node-RED flows
      // know them by their key (HDMI1)
      if (
        req.body.directive.header.namespace == 'Alexa.InputController' &&
        req.body.directive.payload &&
        req.body.directive.payload.input
      ) {
        req.body.directive.payload.input = inputKey(
          req.body.directive.payload.input
        );
      }
      // Generate MQTT command message
      var message = JSON.stringify(req.body);
      logger.log(
        'debug',
        '[Alexa Command] Received command API request for user: ' +
          req.user.username +
          ' command: ' +
          message
      );
      // Answer at once when it will obviously fail
      // (services/fast-answers.js): decided in the same synchronous step
      // as the publish. Only in on mode; log mode only counts
      var early = fastAnswers.decide({
        platform: 'alexa',
        username: req.user.username,
        endpointId: device.endpointId,
        messageIds: [req.body.directive.header.messageId],
        connected: mqttClient.connected,
      });
      if (early && early.act && early.rule === 'not_connected') {
        // Not published: the MQTT client would queue it and send it late
        counts.command('alexa', commandName, early.outcome, commandKey, where);
        logger.log(
          'warn',
          '[Alexa Command] Not connected to the broker, answered at once'
        );
        return res.status(503).json({ error: early.alexa });
      }
      // Send Command to MQTT broker
      timing.c = performance.now();
      mqttClient.publish(topic, message);
      logger.log(
        'info',
        '[Alexa Command] Published MQTT command for user: ' +
          req.user.username +
          ' topic: ' +
          topic
      );
      // Still published, so a wrong view never stops the device acting
      if (early && early.act) {
        counts.command('alexa', commandName, early.outcome, commandKey, where);
        logger.log('info', '[Alexa Command] Answered at once', {
          rule: early.rule,
        });
        return res.status(503).json({ error: early.alexa });
      }
      // Track the command until Node-RED acknowledges it on
      // response/<username>/<endpointId> with this messageId
      // (services/command-tracker.js)
      ongoingCommands.add({
        platform: 'alexa',
        user: req.user.username,
        userId: req.user._id,
        messageId: req.body.directive.header.messageId,
        endpointId: device.endpointId,
        res: res,
        response: response,
        source: 'Alexa',
        timestamp: Date.now(),
        // When the account's Node-RED was last seen (null: never), for
        // rule 7 (services/fast-answers.js)
        nodeRedSeen: nodeRedSeenOf(req.user),
        // Counted when it ends (anonymous daily totals)
        usage: counts.tracker('alexa', commandName, commandKey, {
          endpointId: device.endpointId,
          timing: timing,
          res: res,
        }),
      });
      //client.hset(req.body.directive.header.messageId, 'command', command); // Command drops into redis database, used to generate failure messages if not ack
    } catch (e) {
      logger.log(
        'error',
        '[Alexa Command] Failed to execute command for user: ' +
          req.user.username +
          ', error: ' +
          e.stack
      );
      if (counts)
        counts.command('alexa', commandName || 'other', 'failed', commandKey, {
          endpointId: endpointId,
        });
      res.status(404).send();
    }
  }
);
///////////////////////////////////////////////////////////////////////////
// Temporary Auth Test
///////////////////////////////////////////////////////////////////////////
/* router.get('/authtest', getStateLimiter,
	passport.authenticate(['bearer', 'basic'], { session: false }),
	function(req,res,next){
		requestAccessToken(req.user, function(accesstoken) {
			if (accesstoken != undefined) {
				logger.log('info', "[TEST] Success, sending: " + JSON.stringify(accesstoken));
				res.status(200).json(accesstoken);
			}
			else {
				logger.log('error', "[TEST] Failed");
				res.status(200).send("failed");
			}
		});
}); */

///////////////////////////////////////////////////////////////////////////
// Alexa Authorization: AcceptGrant, forwarded by the Lambda
///////////////////////////////////////////////////////////////////////////
// Request: the AcceptGrant directive as Alexa sent it, { directive: {...} },
// authenticated with the linking access token (grantee.token). Optional:
// a top-level "awsRegion" with the AWS region the Lambda runs in
// (us-east-1, eu-west-1 or us-west-2), which records the customer's Alexa
// region; other values are ignored.
// Response: 200 with AcceptGrant.Response once the code has been exchanged
// with Login with Amazon and the tokens are stored (or at once when the
// service has no Login with Amazon credentials, as before 0.55); otherwise
// 200 with an Alexa.Authorization ErrorResponse, type ACCEPT_GRANT_FAILED.
// After a new link (a code exchanged, first link or relink) the account's
// device list is sent to Alexa a few seconds after the answer (notify.js
// linked); the answer never waits for it or depends on it.
const {
  acceptGrantAsync,
  errorCategory,
} = require('../services/alexa-gateway');
// After a link, the account's device list is sent to Alexa (notify.js)
const notify = require('../services/notify');
const regionFromLambdaRegion =
  require('../services/alexa-region').regionFromLambdaRegion;
// The Lambda waits 1.5 s for this route. The network hop from the Lambda,
// the exchange and the writes after it must all fit, so the exchange gets
// 800 ms by default; Login with Amazon usually answers in about 0.3 s.
const ACCEPT_GRANT_EXCHANGE_TIMEOUT_MS = 800;

router.post(
  '/authorization',
  assistantAddressLimiter,
  passport.authenticate(['bearer', 'basic'], { session: false }),
  alexaGrantAccountLimiter,
  seenBy(alexaWithBearer),
  async (req, res) => {
    var directive = getSafe(() => req.body.directive);
    var messageId = getSafe(() => directive.header.messageId);
    var failed = (because) =>
      res.status(200).json({
        event: {
          header: {
            messageId: messageId,
            namespace: 'Alexa.Authorization',
            name: 'ErrorResponse',
            payloadVersion: '3',
          },
          payload: {
            type: 'ACCEPT_GRANT_FAILED',
            message:
              'Failed to handle the AcceptGrant directive because ' + because,
          },
        },
      });
    try {
      var grant = getSafe(() => directive.payload.grant);
      if (
        !grant ||
        grant.type !== 'OAuth2.AuthorizationCode' ||
        typeof grant.code !== 'string' ||
        grant.code === ''
      ) {
        logger.log(
          'warn',
          '[AlexaAuth] Unsupported AcceptGrant, messageId: ' + messageId
        );
        return failed('the grant type is not supported');
      }
      logger.log(
        'info',
        '[AlexaAuth] Received authorisation request, messageId: ' + messageId
      );
      var result = await acceptGrantAsync(req.user, grant.code, {
        region: regionFromLambdaRegion(req.body.awsRegion),
        timeoutMs: ACCEPT_GRANT_EXCHANGE_TIMEOUT_MS,
      });
      if (!result.ok) return failed(result.because);
      // The customer has linked the skill: events may be sent from now on.
      // After an exchange, acceptGrantAsync has already marked Amazon active.
      if (!result.exchanged) {
        await updateUserServices(req.user.username, 'Amazon');
      }
      res.status(200).json({
        event: {
          header: {
            namespace: 'Alexa.Authorization',
            name: 'AcceptGrant.Response',
            messageId: messageId,
            payloadVersion: '3',
          },
          payload: {},
        },
      });
      // A new link (first or relink, not the same code again): send the
      // device list after the answer. Without Login with Amazon credentials
      // nothing is exchanged and no event can be sent.
      if (result.exchanged && !result.replay) {
        try {
          notify.linked(req.user);
        } catch (e) {
          logger.log('error', '[AlexaAuth] Device list not queued after link', {
            user: userRef(req.user),
            error: errorCategory(e),
          });
        }
      }
    } catch (e) {
      logger.log(
        'error',
        '[AlexaAuth] AcceptGrant failed, error: ' + errorCategory(e)
      );
      failed('of an internal error');
    }
  }
);

///////////////////////////////////////////////////////////////////////////
// Functions
///////////////////////////////////////////////////////////////////////////
// Nested attribute/ element tester
function getSafe(fn) {
  try {
    return fn();
  } catch (e) {
    return undefined;
  }
}

module.exports = router;
