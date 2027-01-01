///////////////////////////////////////////////////////////////////////////
// Depends
///////////////////////////////////////////////////////////////////////////
var express = require('express');
var router = express.Router();
var bodyParser = require('body-parser');
router.use(bodyParser.urlencoded({ extended: true }));
router.use(bodyParser.json());
var Account = require('../models/account');
var oauthModels = require('../models/oauth');
var Devices = require('../models/devices');
var passport = require('passport');
var mqttClient = require('../loaders/mqtt').mqttClient;
var ongoingCommands = require('../loaders/mqtt').ongoingCommands;
var logger = require('../loaders/logger');
const gHomeFunc = require('../services/func-ghome');
const buildSyncDeviceAsync =
  require('../services/func-ghome').buildSyncDeviceAsync;
const googleExecute = require('../services/google-execute');
// Early answers for commands that will obviously fail
const fastAnswers = require('../services/fast-answers');
const asyncRoute = require('../services/async-route');
const validateCommandAsync =
  require('../services/func-ghome').validateCommandAsync;
const servicesFunc = require('../services/func-services');
const { userRef } = require('../services/platform-http');
const { seenBy } = require('../services/last-seen');
const usage = require('../services/usage');
// Per-account history (only with RECORD_TRAFFIC=1)
const activity = require('../services/activity');
// Devices Alexa or Google still lists after they were deleted here
const staleDevices = require('../services/stale-devices');
const { performance } = require('perf_hooks');
//var client = require('../loaders/redis-mqtt'); // Redis MQTT Command Holding Area
// Google's servers send for many customers: limited per account once
// authenticated, and by address only for requests that fail authentication
const {
  assistantAddressLimiter,
  googleAccountLimiter,
} = require('../loaders/limiter');
///////////////////////////////////////////////////////////////////////////
// Functions
///////////////////////////////////////////////////////////////////////////
const queryDeviceStateAsync = gHomeFunc.queryDeviceStateAsync;
const notReadyAsync = gHomeFunc.notReadyAsync;
const removeUserServices = servicesFunc.removeUserServices;
///////////////////////////////////////////////////////////////////////////
// Variables
///////////////////////////////////////////////////////////////////////////
///////////////////////////////////////////////////////////////////////////
// Main GHome Action API
///////////////////////////////////////////////////////////////////////////
// Removed basic auth, original line: passport.authenticate(['bearer', 'basic'], { session: false }),
router.post(
  '/action',
  assistantAddressLimiter,
  passport.authenticate('bearer', { session: false }),
  googleAccountLimiter,
  seenBy('google'),
  asyncRoute(async (req, res) => {
    // Checked before any field is used: a malformed request gets a 400
    var problem = requestProblem(req.body);
    if (problem) {
      logger.log('warn', '[GHome API] Malformed request refused', {
        user: userRef(req.user),
        problem: problem,
      });
      return res.status(400).json({ message: problem });
    }
    var intent = req.body.inputs[0].intent;
    var requestId = req.body.requestId;
    // Metadata only: a request can carry a lock PIN (EXECUTE challenge)
    logger.log('verbose', '[GHome API] Request', {
      intent: intent,
      requestId: requestId,
      user: userRef(req.user),
    });
    var serviceName = 'Google'; // As user has authenticated, assume activeService
    if (
      !req.user.activeServices ||
      (req.user.activeServices &&
        req.user.activeServices.indexOf(serviceName)) == -1
    ) {
      // A new link generation in the same write (func-services.js)
      servicesFunc
        .activateGoogleAsync({ username: req.user.username })
        .catch((e) =>
          logger.log('error', '[GHome API] Activating Google failed', {
            user: userRef(req.user),
            error: e.message,
          })
        );
    }
    // All Google Home actions come in on a single route, we switch them based upon req.body.inputs[0].intent
    switch (intent) {
      ///////////////////////////////////////////////////////////////////////////
      // SYNC
      ///////////////////////////////////////////////////////////////////////////
      case 'action.devices.SYNC':
        try {
          logger.log(
            'verbose',
            '[GHome Sync API] Running device discovery for user: ' +
              req.user.username
          );
          // ssendEventUid(req.path, "SYNC", "GHome SYNC Event", req.ip, req.user.username, req.headers['user-agent']);
          var devices = await Devices.find({ username: req.user.username });
          var offers = await gHomeFunc.offersAsync(req.user, devices);
          // One device that cannot be built is left out (and counted),
          // never the whole SYNC
          var devs = [];
          var skipped = 0;
          for (let device of devices) {
            try {
              var dev = await buildSyncDeviceAsync(device, offers);
              if (dev) devs.push(dev);
            } catch (e) {
              skipped += 1;
              logger.log('error', '[GHome Sync API] Device left out', {
                endpointId: device.endpointId,
                error: e.message,
              });
            }
          }
          // agentUserId: the account id, as Request Sync and Report State
          // send it ("unique (and immutable)")
          var response = {
            requestId: requestId,
            payload: {
              agentUserId: String(req.user._id),
              devices: devs,
            },
          };
          usage
            .forUser(req.user)
            .discovery(
              'google',
              { devices: devs.length, leftOut: devices.length - devs.length },
              requestId
            );
          logger.log('verbose', '[GHome Sync API] SYNC response', {
            user: userRef(req.user),
            devices: devs.length,
            skipped: skipped,
          });
          // Send Response
          res.status(200).json(response);
        } catch (e) {
          logger.log('error', '[GHome Sync API] error:' + e.stack);
          res.status(500).json({ message: 'An error occurred.' });
        }
        break;
      ///////////////////////////////////////////////////////////////////////////
      // EXECUTE
      ///////////////////////////////////////////////////////////////////////////
      case 'action.devices.EXECUTE':
        try {
          // ssendEventUid(req.path, "EXECUTE", "GHome EXECUTE Event", req.ip, req.user.username, req.headers['user-agent']);
          // Find users devices defined on this service
          var devices = await Devices.find({ username: req.user.username });
          logger.log(
            'verbose',
            '[GHome Exec API] Execute command(s) for user: ' + userRef(req.user)
          );
          // What the account is offered, as SYNC gave it, checked again now
          var offers = await gHomeFunc.offersAsync(req.user, devices);
          // Create array of commands
          var arrCommands = req.body.inputs[0].payload.commands;
          logger.log(
            'debug',
            '[GHome Exec API] # of commands in request: ' + arrCommands.length
          );
          // Every device and execution is checked before anything is sent;
          // one answer per request, with a result per device
          // (services/google-execute.js)
          var plan = await googleExecute.planAsync({
            commands: arrCommands,
            devices: devices,
            validateAsync: (command, commandDevice, dbDevice) =>
              validateCommandAsync(
                command,
                commandDevice,
                dbDevice,
                req,
                offers
              ),
            syncDeviceAsync: (dbDevice) =>
              buildSyncDeviceAsync(dbDevice, offers),
          });
          // Counted once per device (anonymous daily totals): the name of
          // the first command for it; refused devices now, the others when
          // Node-RED answers or the time limit passes
          var counts = usage.forUser(req.user);
          var nameFor = (id) =>
            usage.googleName(
              getSafe(
                () =>
                  arrCommands.find((command) =>
                    command.devices.some((device) => String(device.id) == id)
                  ).execution[0].command
              )
            );
          var refusals = {
            challengeNeeded: 'challenge',
            // A lock paused after wrong PINs, or with a PIN that cannot be
            // checked (services/lock-pin.js)
            tooManyFailedAttempts: 'challenge',
            securityRestriction: 'challenge',
            valueOutOfRange: 'invalidValue',
            // Google still lists a device deleted here: one Request Sync
            // (services/stale-devices.js), counted on the user's side
            deviceNotFound: 'unknownDevice',
          };
          if (
            plan.some(
              (entry) =>
                entry.result && entry.result.errorCode === 'deviceNotFound'
            )
          )
            staleDevices.google(req.user);
          for (let entry of plan) {
            if (!entry.result) continue;
            counts.command(
              'google',
              nameFor(entry.id),
              refusals[entry.result.errorCode] || 'failed',
              requestId + ':' + entry.id,
              { endpointId: entry.id }
            );
          }
          // Where the time goes: one timing for the request, to the last
          // device's answer
          var timing = usage.timing(req);
          // When the account's Node-RED was last seen (null: never), for
          // rule 7 (services/fast-answers.js) and the timeout log line
          var nodeRedSeen =
            (req.user.lastSeen && req.user.lastSeen.nodeRed) || null;
          var stale = fastAnswers.staleBridge(nodeRedSeen);
          googleExecute.dispatch(plan, {
            requestId: requestId,
            user: req.user,
            res: res,
            ongoingCommands: ongoingCommands,
            publish: (topic, message, callback) => {
              if (timing.c === undefined) timing.c = performance.now();
              return mqttClient.publish(topic, message, callback);
            },
            // Answer a device at once when its command will obviously fail
            // (services/fast-answers.js), in the same synchronous step as
            // the publish
            early: (entry, messageIds) =>
              fastAnswers.decide({
                platform: 'google',
                username: req.user.username,
                endpointId: entry.id,
                messageIds: messageIds,
                connected: mqttClient.connected,
              }),
            // The devices that timed out get deviceOffline when this
            // timeout makes rule 7 answer for the account
            onTimeout: (sentAt) =>
              fastAnswers.timedOut(req.user.username, {
                nodeRedSeen: nodeRedSeen,
                sentAt: sentAt,
              }) && fastAnswers.RULES.not_answering.google,
            entryFields: (entry) => ({
              usage: counts.tracker(
                'google',
                nameFor(entry.id),
                requestId + ':' + entry.id,
                { endpointId: entry.id, timing: timing, res: res }
              ),
              timeoutLog: {
                user: userRef(req.user),
                command: nameFor(entry.id),
                stale: stale,
              },
            }),
            // Counted once per device, when its result is known
            settle: usage.settle,
          });
        } catch (e) {
          logger.log('error', '[GHome Exec API] error:' + e.stack);
          res.status(500).json({ message: 'An error occurred.' });
        }
        break;
      ///////////////////////////////////////////////////////////////////////////
      // QUERY
      ///////////////////////////////////////////////////////////////////////////
      case 'action.devices.QUERY':
        try {
          logger.log(
            'verbose',
            '[GHome QUERY API] Running device state query for user: ' +
              req.user.username
          );
          // ssendEventUid(req.path, "QUERY", "GHome QUERY Event", req.ip, req.user.username, req.headers['user-agent']);
          // A state query, for the account's history
          var queried = usage.forUser(req.user).account;
          if (queried) activity.query(queried, 'google');
          // Find associated user for command
          var user = await Account.find({ username: req.user.username });
          // Find users devices
          var devices = await Devices.find({ username: req.user.username });
          var offers = await gHomeFunc.offersAsync(req.user, devices);
          // Build array of devices in-scope of command
          var arrQueryDevices = req.body.inputs[0].payload.devices;
          // Create basic/ template response payload
          var response = {
            requestId: requestId,
            payload: {
              devices: {},
            },
          };
          // For every device in scope of command find device state and add to response
          await Promise.all(
            arrQueryDevices.map(async (dev) => {
              // From existing devices object, confirm matching device exists
              var data = devices.find((obj) => obj.endpointId == dev.id);
              // If exists, get state, ion GHome format and add to response payload
              // A thermostat with no valid mode or setpoint stored is not
              // ready: there is no complete state to give
              if (data && (await notReadyAsync(data, offers))) {
                response.payload.devices[data.endpointId] = {
                  status: 'ERROR',
                  errorCode: 'deviceNotReady',
                };
              } else if (data) {
                var state = await queryDeviceStateAsync(data, offers);
                // The account's Node-RED is not answering (rule 7 of
                // services/fast-answers.js): offline, with no trait states
                if (state != undefined && state.online === false) {
                  response.payload.devices[data.endpointId] = {
                    status: 'OFFLINE',
                    online: false,
                  };
                } else if (state != undefined) {
                  response.payload.devices[data.endpointId] = Object.assign(
                    { status: 'SUCCESS' },
                    state
                  );
                }
              } else {
                response.payload.devices[dev.id] = {
                  status: 'ERROR',
                  errorCode: 'deviceNotFound',
                };
                // Google still lists a device deleted here
                // (services/stale-devices.js)
                staleDevices.google(req.user);
              }
            })
          );
          // Output response payload to console
          logger.log(
            'verbose',
            '[GHome QUERY API] QUERY state: ' + JSON.stringify(response)
          );
          // Send response payload to GHome
          res.status(200).json(response);
        } catch (e) {
          logger.log('error', '[GHome QUERY API] error:' + e.stack);
          res.status(500).json({ message: 'An error occurred.' });
        }
        break;
      ///////////////////////////////////////////////////////////////////////////
      // DISCONNECT
      ///////////////////////////////////////////////////////////////////////////
      case 'action.devices.DISCONNECT':
        try {
          var userId = req.user._id;
          // ssendEventUid(req.path, "DISCONNECT", "GHome DISCONNECT Event", req.ip, req.user.username, req.headers['user-agent']);
          // Find Google Home speciifc Application Id (could vary on other instances)
          var appGHome = await oauthModels.Application.findOne({
            domains: 'oauth-redirect.googleusercontent.com',
          });
          // Delete user OAuth data for Google Home
          await oauthModels.GrantCode.deleteMany({
            user: userId,
            application: appGHome._id,
          });
          await oauthModels.AccessToken.deleteMany({
            user: userId,
            application: appGHome._id,
          });
          await oauthModels.RefreshToken.deleteMany({
            user: userId,
            application: appGHome._id,
          });
          // Send success
          res.status(200).send();
          // Remove 'Google' from users' active services
          removeUserServices(req.user.username, 'Google');
        } catch (e) {
          logger.log(
            'error',
            '[GHome Disconnect API] Failed to delete GrantCodes, RefreshToken and AccessTokens for user account: ' +
              userId +
              ', error: ' +
              e.stack
          );
          res.status(500).json({ message: 'An error occurred.' });
        }
        break;
    }
  })
);

///////////////////////////////////////////////////////////////////////////
// Functions
///////////////////////////////////////////////////////////////////////////
const INTENTS = [
  'action.devices.SYNC',
  'action.devices.QUERY',
  'action.devices.EXECUTE',
  'action.devices.DISCONNECT',
];
const isObject = (value) =>
  value !== null && typeof value == 'object' && !Array.isArray(value);
const isId = (value) => typeof value == 'string' && value.length > 0;
const isDevice = (device) => isObject(device) && isId(device.id);
const isExecution = (execution) =>
  isObject(execution) &&
  isId(execution.command) &&
  (execution.params === undefined || isObject(execution.params));
const isCommand = (command) =>
  isObject(command) &&
  Array.isArray(command.devices) &&
  command.devices.length > 0 &&
  command.devices.every(isDevice) &&
  Array.isArray(command.execution) &&
  command.execution.length > 0 &&
  command.execution.every(isExecution);
// What is wrong with a request's envelope, or undefined. The fields Google
// sends (developers.home.google.com/cloud-to-cloud/intents/sync, query,
// execute and disconnect): requestId, inputs[0].intent and, for QUERY and
// EXECUTE, inputs[0].payload
function requestProblem(body) {
  if (!isObject(body)) return 'The request body must be a JSON object.';
  if (!isId(body.requestId)) return 'requestId must be a string.';
  if (
    !Array.isArray(body.inputs) ||
    body.inputs.length == 0 ||
    !isObject(body.inputs[0])
  ) {
    return 'inputs must be a list of objects.';
  }
  var input = body.inputs[0];
  if (INTENTS.indexOf(input.intent) == -1) return 'Unknown intent.';
  var payload = input.payload;
  if (
    input.intent == 'action.devices.QUERY' &&
    !(
      isObject(payload) &&
      Array.isArray(payload.devices) &&
      payload.devices.every(isDevice)
    )
  ) {
    return 'QUERY needs payload.devices, each with an id.';
  }
  if (
    input.intent == 'action.devices.EXECUTE' &&
    !(
      isObject(payload) &&
      Array.isArray(payload.commands) &&
      payload.commands.length > 0 &&
      payload.commands.every(isCommand)
    )
  ) {
    return 'EXECUTE needs payload.commands, each with devices and executions.';
  }
  if (
    input.intent == 'action.devices.EXECUTE' &&
    googleExecute.executionCount(payload.commands) >
      googleExecute.MAX_EXECUTIONS
  ) {
    return (
      'EXECUTE may send at most ' +
      googleExecute.MAX_EXECUTIONS +
      ' device commands (devices × executions).'
    );
  }
  return undefined;
}

// Nested attribute/ element tester
function getSafe(fn) {
  try {
    return fn();
  } catch (e) {
    return undefined;
  }
}

module.exports = router;
