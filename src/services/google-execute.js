'use strict';
///////////////////////////////////////////////////////////////////////////
// Google EXECUTE: one request, one answer
///////////////////////////////////////////////////////////////////////////
// "A single EXECUTE intent can target multiple devices with multiple
// commands" (developers.home.google.com/cloud-to-cloud/intents/execute).
// A request is handled in three steps:
//   1. plan: every device and every execution is checked (the device exists,
//      validateCommandAsync's limits and PIN challenge) before anything is
//      sent. A device that fails a check is not sent anything and gets its
//      own ERROR result.
//   2. dispatch: one MQTT message per device per execution, in the format
//      Node-RED add-ins have always read: {requestId, id, execution: {
//      devices: [this device], execution: [one execution]}}. Add-ins 0.4.x
//      and the new add-in's legacy adapter read only execution[0], and 0.4.x
//      takes the device from execution.devices[0], so each message carries
//      one device and one execution. Its requestId is an id made for that
//      message (command-tracker.js), not Google's: add-ins echo it unchanged
//      as the messageId of their acknowledgement, so every execution is
//      acknowledged on its own.
//   3. answer: once every device sent something has a result, or the time
//      limit passes, Google gets exactly one HTTP 200 answer with a result
//      per device:
//        SUCCESS, with states: online and the states its executions set,
//          once Node-RED has acknowledged every one of its executions
//        PENDING, with the same states, when every one of them was
//          acknowledged automatically (auto: true, add-in 0.6.0): Node-RED
//          got the command but the flow has not confirmed it. Google's
//          PENDING is "Command is enqueued but expected to succeed"; the
//          flow's state report then reaches Google by Report State
//        ERROR transientError: Node-RED answered that one failed, the
//          message could not be published, or no acknowledgement came in
//          time. Google's error list has no code for a timeout; it gives
//          transientError for "a connection to a device or service being
//          dropped", and keeps deviceOffline for a device that "isn't
//          available right now", which only presence can tell
//          (developers.home.google.com/cloud-to-cloud/intents/errors-exceptions)
//        ERROR deviceOffline: answered at once by an early answer
//          (fast-answers.js), or timed out when that timeout makes rule 7
//          answer for the account
//        ERROR deviceNotFound, valueOutOfRange or challengeNeeded (with
//          challengeNeeded.type): refused by the checks, nothing sent
//      Devices with the same result share one entry of payload.commands
//      ("These may not be grouped the same way as in the request").
//      A duplicate acknowledgement counts once; one after the time limit
//      counts as none.
// A device listed more than once in a command is sent its executions once.
// A request that would send more than MAX_EXECUTIONS messages (devices ×
// executions, over all its commands) is refused as malformed before any
// check or message (routes/ghome.js).
// Waiting executions are entries of mqtt.js's command tracker, platform
// 'google' (source 'Google', as before), so mqtt.js passes Node-RED's
// answers and its timer here.
const logger = require('../loaders/logger');
const { newMessageId } = require('./command-tracker');
const { commandTopic } = require('./mqtt-topics');

// Node-RED's acknowledgement time limit, in milliseconds
const TIME_LIMIT_MS = 2000;
// Messages one EXECUTE may send (one per device per execution)
const MAX_EXECUTIONS = 500;
// The Google types a device can have (func-ghome.js SYNC), as the timeout
// log line gives them; any other is OTHER_TYPE
const LOGGED_TYPES = [
  'action.devices.types.AWNING',
  'action.devices.types.BLINDS',
  'action.devices.types.CURTAIN',
  'action.devices.types.FAN',
  'action.devices.types.LIGHT',
  'action.devices.types.LOCK',
  'action.devices.types.OUTLET',
  'action.devices.types.SCENE',
  'action.devices.types.SENSOR',
  'action.devices.types.SPEAKER',
  'action.devices.types.SWITCH',
  'action.devices.types.THERMOSTAT',
  'action.devices.types.TV',
];
const OTHER_TYPE = 'other';
const loggedType = (type) => (LOGGED_TYPES.includes(type) ? type : OTHER_TYPE);

/** Each command's devices, without repeats (first one kept). */
const uniqueDevices = (command) => {
  const seen = new Set();
  return command.devices.filter((target) => {
    const id = String(target.id);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
};

/** The number of messages commands would send (devices × executions). */
const executionCount = (commands) =>
  commands.reduce(
    (total, command) =>
      total + uniqueDevices(command).length * command.execution.length,
    0
  );
const {
  executionForDevice,
  statesAfterCommand,
  statesMadeUnknown,
} = require('./func-ghome');

/**
 * The result for a device whose check failed: Google's error for one
 * device, without its ids. validateCommandAsync answers either a whole
 * response for one device (challengeNeeded, kept as it is) or a
 * request-level errorCode (valueOutOfRange), given here to the device.
 */
function refusal(response) {
  const payload = response && response.payload;
  const own =
    payload && Array.isArray(payload.commands)
      ? payload.commands[0]
      : undefined;
  if (own && typeof own.errorCode == 'string') {
    const result = Object.assign({}, own);
    delete result.ids;
    return result;
  }
  if (payload && typeof payload.errorCode == 'string') {
    return { status: 'ERROR', errorCode: payload.errorCode };
  }
  // The check itself failed (validateCommandAsync logged why)
  return { status: 'ERROR', errorCode: 'transientError' };
}

/**
 * Step 1. commands: the request's payload.commands; devices: the account's
 * devices; validateAsync(command, commandDevice, dbDevice): as
 * validateCommandAsync; syncDeviceAsync: buildSyncDeviceAsync. Returns one
 * entry per device id, in request order: {id, sends: [{command, target,
 * execution}], states} for a device to send to, {id, result} for one
 * refused.
 */
async function planAsync({
  commands,
  devices,
  validateAsync,
  syncDeviceAsync,
}) {
  const plan = [];
  const byId = new Map();
  for (const command of commands) {
    for (const target of uniqueDevices(command)) {
      const id = String(target.id);
      let entry = byId.get(id);
      if (!entry) {
        entry = {
          id,
          dbDevice: devices.find((d) => String(d.endpointId) == id),
          sends: [],
        };
        byId.set(id, entry);
        plan.push(entry);
      }
      if (entry.result) continue;
      if (!entry.dbDevice) {
        entry.result = { status: 'ERROR', errorCode: 'deviceNotFound' };
        continue;
      }
      for (const execution of command.execution) {
        // Checked one execution at a time: validateCommandAsync reads
        // execution[0], and the challenge is part of each execution
        const one = Object.assign({}, command, { execution: [execution] });
        const validation = await validateAsync(one, target, entry.dbDevice);
        if (!validation || validation.status == false) {
          entry.result = refusal(validation && validation.response);
          break;
        }
        entry.sends.push({
          command,
          target,
          execution: executionForDevice(execution, entry.dbDevice),
        });
      }
    }
  }
  for (const entry of plan) {
    if (entry.result) continue;
    const syncDevice = await syncDeviceAsync(entry.dbDevice);
    entry.type = syncDevice ? syncDevice.type : undefined;
    // The states after every execution, in order: a relative one makes
    // what it changes unknown again, so an earlier value for it is dropped
    const states = { online: true };
    for (const send of entry.sends) {
      for (const key of statesMadeUnknown(send.execution)) delete states[key];
      Object.assign(
        states,
        statesAfterCommand(send.execution, syncDevice, entry.dbDevice)
      );
    }
    entry.states = states;
  }
  return plan;
}

/** Step 3: the answer, when every device has a result; sent once. */
function finishIfDone(tracker, request) {
  if (request.answered) return;
  if (request.plan.some((entry) => !entry.result)) return;
  request.answered = true;
  for (const waiting of request.waiting) tracker.remove(waiting);
  clearTimeout(request.timer);
  const groups = new Map();
  for (const entry of request.plan) {
    const same = JSON.stringify(entry.result);
    if (!groups.has(same)) {
      groups.set(same, Object.assign({ ids: [] }, entry.result));
    }
    groups.get(same).ids.push(entry.id);
  }
  const statuses = {};
  for (const group of groups.values()) {
    const name = group.errorCode || group.status;
    statuses[name] = (statuses[name] || 0) + group.ids.length;
  }
  logger.log('verbose', '[GHome Exec API] EXECUTE answered', {
    requestId: request.requestId,
    devices: request.plan.length,
    results: statuses,
    timedOut: request.timedOut || 0,
  });
  try {
    request.res.status(200).json({
      requestId: request.requestId,
      payload: { commands: Array.from(groups.values()) },
    });
  } catch (e) {
    logger.log('warn', '[GHome Exec API] Could not send the answer', {
      requestId: request.requestId,
      error: e.message,
    });
  }
}

/**
 * The device's result is known: count it once (settle, from dispatch's
 * options: usage.settle with the device's first tracker entry, whose
 * timestamp gives the time to the result).
 */
function settleDevice(request, entry, outcome, answer) {
  if (request.settle && entry.pending && entry.first) {
    request.settle(entry.first, outcome, answer);
  }
}

/**
 * A device failed: outcome 'nodeRedError' (Node-RED refused one of its
 * executions), 'failed' (a message not published) or 'timeout'.
 */
function failDevice(tracker, request, entry, outcome) {
  if (!entry.result) {
    entry.result = { status: 'ERROR', errorCode: 'transientError' };
    settleDevice(request, entry, outcome);
  }
  for (const waiting of entry.pending) tracker.remove(waiting);
  entry.pending.clear();
}

/**
 * Step 2. Tracks every execution to wait for, then publishes, and answers
 * when every device has a result or after timeoutMs. early(entry,
 * messageIds): services/fast-answers.js decide() for a device (optional):
 * when it acts, the device gets its ERROR result at once and is counted
 * with its outcome, and its messages are still published but not waited
 * for (rule not_connected: not published either). onTimeout(sentAt):
 * called once when devices of the request time out, with the time the
 * request was sent (optional); when it returns a Google errorCode, the
 * devices that timed out get it instead of transientError. publish(topic,
 * message, callback) may throw or call back with an error: that device
 * fails, the others go on, and there is still exactly one answer. Answers
 * at once when nothing is sent (every device refused). entryFields(entry):
 * more fields for a device's tracker entries (optional); its timeoutLog
 * ({user, command, stale}) is logged, with the device's type, when the
 * device times out. settle(waiting,
 * outcome): counts a device once when its result is known (optional).
 */
function dispatch(
  plan,
  {
    requestId,
    user,
    res,
    ongoingCommands: tracker,
    publish,
    entryFields,
    settle,
    early,
    onTimeout,
    timeoutMs = TIME_LIMIT_MS,
    now = Date.now,
  }
) {
  const timestamp = now();
  const request = {
    requestId,
    res,
    plan,
    waiting: [],
    answered: false,
    sentAt: timestamp,
    deadline: timestamp + timeoutMs,
    now,
    settle,
    onTimeout,
  };
  const sending = plan.filter((entry) => !entry.result);
  const messages = [];
  let answeredAtOnce = 0;
  for (const entry of sending) {
    entry.pending = new Set();
    const messageIds = entry.sends.map(() => newMessageId());
    const decision = early ? early(entry, messageIds) : null;
    if (decision && decision.act) {
      answeredAtOnce += 1;
      entry.result = { status: 'ERROR', errorCode: decision.google };
      if (settle) {
        const fields = entryFields ? entryFields(entry) : {};
        settle({ usage: fields.usage }, decision.outcome);
      }
      // Still published (a wrong view never stops a device acting), not
      // waited for; nothing at all when the broker is not connected
      if (decision.rule !== 'not_connected')
        entry.sends.forEach((send, index) =>
          messages.push({ entry, send, messageId: messageIds[index] })
        );
      continue;
    }
    entry.sends.forEach((send, index) => {
      const waiting = tracker.add(
        Object.assign(
          {
            platform: 'google',
            source: 'Google',
            user: user.username,
            userId: user._id,
            messageId: messageIds[index],
            endpointId: entry.id,
            requestId: requestId,
            deviceId: entry.id,
            execution: index,
            timestamp: timestamp,
            google: request,
            device: entry,
          },
          entryFields ? entryFields(entry) : {}
        )
      );
      entry.pending.add(waiting);
      if (!entry.first) entry.first = waiting;
      request.waiting.push(waiting);
      messages.push({ entry, send, waiting, messageId: waiting.messageId });
    });
  }
  // The time limit runs on its own; mqtt.js's timer is a fallback
  if (request.waiting.length > 0) {
    request.timer = setTimeout(
      () => expire(tracker, request, request.deadline),
      timeoutMs
    );
    if (request.timer.unref) request.timer.unref();
  }
  let unpublished = 0;
  for (const { entry, send, waiting, messageId } of messages) {
    const message = () =>
      JSON.stringify({
        requestId: messageId,
        id: entry.id,
        execution: Object.assign({}, send.command, {
          devices: [send.target],
          execution: [send.execution],
        }),
      });
    if (!waiting) {
      // Answered at once: sent, not waited for
      try {
        publish(commandTopic(user.username, entry.id), message(), () => {});
      } catch (e) {
        unpublished += 1;
      }
      continue;
    }
    if (entry.result) continue; // an earlier message for it failed
    const failed = () => {
      unpublished += 1;
      failDevice(tracker, request, entry, 'failed');
      finishIfDone(tracker, request);
    };
    try {
      publish(commandTopic(user.username, entry.id), message(), (err) => {
        if (err && tracker.has(waiting)) failed();
      });
    } catch (e) {
      failed();
    }
  }
  if (unpublished > 0) {
    logger.log('error', '[GHome Exec API] EXECUTE could not be published', {
      requestId: requestId,
      messages: unpublished,
    });
  }
  logger.log('verbose', '[GHome Exec API] EXECUTE sent to Node-RED', {
    requestId: requestId,
    devices: sending.length,
    messages: messages.length,
    refused: plan.length - sending.length,
    ...(answeredAtOnce > 0 ? { answeredAtOnce } : {}),
    commands: Array.from(
      new Set(
        [].concat(
          ...sending.map((entry) => entry.sends.map((s) => s.execution.command))
        )
      )
    ),
  });
  finishIfDone(tracker, request);
  return request;
}

/**
 * Node-RED's acknowledgement of one execution (waiting: a tracker entry
 * the MQTT handler matched). A duplicate finds its entry gone and counts
 * once; one after the time limit counts as none. answer: the add-in's
 * message (its handledMs is read for the timing).
 */
function acknowledge(tracker, waiting, success, answer) {
  const request = waiting && waiting.google;
  if (!request || request.answered) return;
  if (!tracker.remove(waiting)) return;
  const entry = waiting.device;
  if (request.now() > request.deadline) {
    expire(tracker, request, request.now());
    return;
  }
  if (!entry || entry.result || !entry.pending.delete(waiting)) return;
  // One acknowledgement from the flow (or from an add-in that does not
  // say) is enough for SUCCESS
  if (!isAutoAcknowledgement(answer)) entry.confirmed = true;
  if (!success) {
    failDevice(tracker, request, entry, 'nodeRedError');
  } else if (entry.pending.size === 0) {
    entry.result = {
      status: entry.confirmed ? 'SUCCESS' : 'PENDING',
      states: entry.states,
    };
    settleDevice(request, entry, 'success', answer);
  }
  finishIfDone(tracker, request);
}

/**
 * At or after the time limit (the request's own timer, or mqtt.js's timer
 * with a tracker entry's request): devices still waiting get
 * transientError, or the errorCode onTimeout returns. One log line per
 * device, with no account name, device id or parameters.
 */
function expire(tracker, request, at) {
  if (!request || request.answered) return;
  if ((at === undefined ? request.now() : at) < request.deadline) return;
  const late = request.plan.filter((entry) => !entry.result);
  for (const entry of late) {
    request.timedOut = (request.timedOut || 0) + 1;
    const fields = entry.first && entry.first.timeoutLog;
    if (fields) {
      logger.log(
        'warn',
        '[GHome Exec API] Device timed out',
        Object.assign({}, fields, { deviceType: loggedType(entry.type) })
      );
    }
    failDevice(tracker, request, entry, 'timeout');
  }
  if (late.length > 0 && request.onTimeout) {
    try {
      const errorCode = request.onTimeout(request.sentAt);
      if (errorCode)
        for (const entry of late) entry.result = { status: 'ERROR', errorCode };
    } catch (e) {
      // Never in the way of the answer
    }
  }
  finishIfDone(tracker, request);
}

/**
 * Whether an acknowledgement says the add-in sent it by itself (its own
 * field auto is true), not the flow.
 */
function isAutoAcknowledgement(answer) {
  return (
    answer !== null &&
    typeof answer === 'object' &&
    Object.hasOwn(answer, 'auto') &&
    answer.auto === true
  );
}

module.exports = {
  isAutoAcknowledgement,
  planAsync,
  dispatch,
  acknowledge,
  expire,
  refusal,
  executionCount,
  loggedType,
  LOGGED_TYPES,
  TIME_LIMIT_MS,
  MAX_EXECUTIONS,
};
