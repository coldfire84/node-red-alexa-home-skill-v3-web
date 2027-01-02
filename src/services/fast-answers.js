'use strict';
const config = require('../config/settings');
///////////////////////////////////////////////////////////////////////////
// Early answers: a command that will obviously fail is answered at once
///////////////////////////////////////////////////////////////////////////
// Today a command to an account whose Node-RED is not there waits out the
// whole time limit (the Lambda stops after 1.5 s, Google EXECUTE after 2 s)
// and fails anyway. This module decides, per command, whether to answer at
// once instead. The command is still published (rule 1 aside), so a wrong
// view never stops a device from acting; the worst case is a wrong answer,
// which is counted ("contradicted").
//
// Rules, in this order; anything else waits, as before:
//   1 not_connected      the web is not connected to the broker: answer
//                        SERVICE (Google transientError), outcome failed,
//                        and do not publish (MQTT.js would queue it and
//                        deliver it late). Checked in the same synchronous
//                        step as the publish.
//   2                    the view is not settled after a broker connect
//                        (see "Settled" below): wait.
//   3                    the account may run an older add-in: a response
//                        or state message no 0.5 bridge can have sent in
//                        the last 90 days (see "Older add-ins"), or an
//                        answer to a command answered early: wait.
//   4 bridge_offline     every known 0.5 bridge of the account is offline,
//                        each for at least 15 s (an empty message, with no
//                        online message since) and with no duplicate-bridge
//                        incident in the last 30 minutes: BRIDGE_UNREACHABLE
//                        (Google deviceOffline), outcome bridgeOffline.
//   5 device_not_listed  at least one bridge is online, every online
//                        bridge sent a trusted device list, no bridge is
//                        unknown or inside its grace period, and none lists
//                        this endpoint: ENDPOINT_UNREACHABLE (Google
//                        deviceOffline), outcome deviceOffline.
//   7 not_answering      only for accounts with no 0.5 bridge: 3 timeouts
//                        in a row over at least 30 s with no message of any
//                        kind from the account's Node-RED in the last 10
//                        minutes open a circuit for 5 minutes (renewed by
//                        each further timeout). When the account's Node-RED
//                        was last seen (lastSeen.nodeRed) before UTC
//                        midnight STALE_BRIDGE_DAYS days ago, or never, the
//                        first such timeout opens it. A timeout for a
//                        command sent before the last message from the
//                        account's Node-RED is not counted. While open,
//                        commands are answered ENDPOINT_UNREACHABLE (Google
//                        deviceOffline), outcome notAnswering, except one a
//                        minute that goes the normal way (the probe), and
//                        Google QUERY says online: false. Any message from
//                        the account's Node-RED closes it.
// The flag fast-answers (config/flags.json) sets both: off, log (decide
// and count, change nothing; rule 1 included), silent (rule 7 answers,
// rules 1 to 5 count) or on.
//
// Bridge records. Rules 3 to 5 read the account's bridge records
// (bridgeRecords: enabled(), loadAsync(), noteLegacy(); services/bridges.js,
// on with the flag notice-recording), so that offline bridges and older add-ins are
// still known after a restart. Without them rules 3 to 5 are off; rules 1
// and 7 work without them. A bridge is a Node-RED install of add-in 0.5 or
// later; its install ID (the topic level and the marker) is the bridge ID.
//
// Settled. After each broker connect the view is not settled until the
// retained availability messages have all arrived. The web subscribes to
// availability/platform only once availability/+/+ has its SUBACK
// (mqtt-topics.js SUBSCRIBE_AFTER), and Mosquitto queues a subscription's
// retained messages while it handles the SUBSCRIBE, so the first message
// on availability/platform comes after the whole replay. Fallback: settled
// once availability/+/+ is granted, 30 s have passed since the connect and
// no retained availability message came for 5 s. On settling, a bridge
// that was online before the connect and was not replayed becomes unknown
// (never offline). Both subscriptions are QoS 0, so the broker's
// per-client queue (120 QoS 1 messages in Mosquitto 1.6) cannot cut the
// replay (mqtt-topics.js; test/broker/availability.js replays 3,000).
//
// Broker start. The broker saves retained messages on an interval, so a
// device list replayed soon after a broker start can be older than what
// the bridge last sent. $SYS/broker/uptime is read on each connect; for 10
// minutes after a broker start (or when the uptime cannot be read) rule 5
// trusts only lists received live, not replayed.
//
// Older add-ins. Add-in 0.5 adds "installId" to its response and state
// payloads (the marker). A response or state message without one marks the
// account as running an older add-in, unless one of its online bridges has
// not yet been seen sending the marker (a 0.5 pre-release without it): that
// traffic is taken to be the bridge's (the fallback). Only while the view
// is settled. The marker is read and dropped, never stored.
//
// Counting (summary()): early answers per rule, mode and result
// (answered, would_answer, contradicted), service-wide, no account. A small
// record per early answer (account, message id, device; 5 s, at most
// 10,000) is made before the publish, so an answer from Node-RED to it is
// seen: contradicted. In on mode that also marks the account (rule 3).
// Records that expire without an answer are counted as noAnswer, so the
// log-mode week can compare would_answer with what then happened.
// The counts are logged once an hour while either switch is not off.
//
// Everything here is in memory: per account its bridges (status, since,
// device list), the older add-in mark, the circuit of rule 7 and when its
// Node-RED was last heard; capped at 20 bridges per account and 100,000
// accounts (past a cap the account waits). forgetAccount() removes an
// account (account deletion, services/personal-data.js).
///////////////////////////////////////////////////////////////////////////
const logger = require('../loaders/logger');
const parseInbound = require('./mqtt-inbound').parse;
const format = require('./presence-format');
const mqttTopics = require('./mqtt-topics');
const { canonicalEndpointId } = require('./endpoint-id');

const MODES = ['off', 'log', 'on'];
const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
// The first retry of a failed bridge record load
const LOAD_RETRY_MS = 5 * SECOND_MS;
const DAY_MS = 24 * 60 * MINUTE_MS;
// Rules 4 and 5
const GRACE_MS = 15 * SECOND_MS;
const LEGACY_WINDOW_MS = 90 * DAY_MS;
const LEGACY_WRITE_MS = 60 * MINUTE_MS;
const BROKER_START_MS = 10 * MINUTE_MS;
// Settled without the marker
const SETTLE_MIN_MS = 30 * SECOND_MS;
const SETTLE_QUIET_MS = 5 * SECOND_MS;
// How long the broker's uptime is waited for after a connect
const UPTIME_WAIT_MS = 10 * SECOND_MS;
// Rule 7
const SILENT = {
  timeouts: 3,
  spanMs: 30 * SECOND_MS,
  quietMs: 10 * MINUTE_MS,
  openMs: 5 * MINUTE_MS,
  probeMs: MINUTE_MS,
};
// lastSeen.nodeRed is a UTC day written at most once a day: one before
// UTC midnight this many days ago means at least a day with no message
// even if a write failed
const STALE_BRIDGE_DAYS = 2;
// Early-answer records
const RECORD_MS = 5 * SECOND_MS;
const MAX_RECORDS = 10000;
// Caps, as node-red-clients.js
const MAX_BRIDGES = 20;
const MAX_ACCOUNTS = 100000;
// Device ids held in all device lists together (memory)
const MAX_DEVICE_IDS = 2000000;
const SUMMARY_MS = 60 * MINUTE_MS;

/** What each rule answers, and which switch it follows. */
const RULES = {
  not_connected: {
    flag: 'fast',
    outcome: 'failed',
    alexa: 'SERVICE',
    google: 'transientError',
  },
  bridge_offline: {
    flag: 'fast',
    outcome: 'bridgeOffline',
    alexa: 'BRIDGE_UNREACHABLE',
    google: 'deviceOffline',
  },
  device_not_listed: {
    flag: 'fast',
    outcome: 'deviceOffline',
    alexa: 'ENDPOINT_UNREACHABLE',
    google: 'deviceOffline',
  },
  not_answering: {
    flag: 'silent',
    outcome: 'notAnswering',
    alexa: 'ENDPOINT_UNREACHABLE',
    google: 'deviceOffline',
  },
};
const RESULTS = ['answered', 'would_answer', 'contradicted'];

// Without bridge records rules 3 to 5 stay off
const NO_RECORDS = {
  enabled: () => false,
  loadAsync: async () => [],
  noteLegacy: () => {},
};

/**
 * The modes of the two rule sets from the flag fast-answers
 * (config/features.js): offline (rules 1 to 5) and silent (rule 6), each
 * off, log or on. modesFromFlag(username): that account's (an early-access account
 * gets on; no username, the flag's);
 * modesFromFlag(): the widest, for the work the accounts share (reading
 * the broker and the bridges' device lists).
 */
function modesFromFlag(...who) {
  return require('../config/features').fastAnswersModes(...who);
}

/** A device id as the lists and commands are compared: canonical text. */
function deviceKey(id) {
  const canonical = canonicalEndpointId(id);
  return String(canonical === null ? id : canonical);
}

function createFastAnswers(options = {}) {
  const settings = Object.assign(
    {
      now: Date.now,
      fastMode: (...who) => modesFromFlag(...who).offline,
      silentMode: (...who) => modesFromFlag(...who).silent,
      bridgeRecords: NO_RECORDS,
      // Whether a bridge had a duplicate-bridge incident in the last
      // 30 minutes (duplicate-installs.js)
      recentIncident: (username, bridgeId) =>
        require('./duplicate-installs').recentIncident(username, bridgeId),
      // The availability/+/+ grant on the current connection
      subscriptionState: () => null,
      serviceUser: () => config.get().MQTT_USER,
      maxAccounts: MAX_ACCOUNTS,
      maxRecords: MAX_RECORDS,
      // The first retry of a failed bridge record load (then doubling to
      // a minute)
      loadRetryMs: LOAD_RETRY_MS,
    },
    options
  );
  const now = () => settings.now();

  // username -> { bridges: Map(key -> bridge), legacyAt, legacyWrittenAt,
  // overflow }; bridge: { status: online | offline | unknown, since,
  // devices: Set or null (no list), listLive, confirmed, marks }
  let accounts = new Map();
  // An account was refused for the cap since the last connect: rule 7 off
  let full = false;
  const view = {
    connected: false,
    connectAt: 0,
    disconnectAt: now(),
    settled: false,
    lastRetainedAt: 0,
    // When the broker started (ms), null while not known
    brokerStartedAt: null,
    uptimeTimer: null,
  };
  let recordsLoaded = false;
  let loadTimer = null;
  let loadRetryMs = 0;
  // username -> when its Node-RED was last heard (ms), oldest first; only
  // the last SILENT.quietMs are kept (absence means silent that long)
  const heard = new Map();
  let heardFullUntil = 0;
  // username -> { timeouts, firstAt, openUntil, probeAt }
  const circuits = new Map();
  // Accounts with unmarked traffic while the view was not settled
  const unmarked = new Set();
  // Device ids held in all lists, at most MAX_DEVICE_IDS
  let deviceIds = 0;
  // key -> { rule, mode, at }, oldest first
  const records = new Map();
  // rule|mode|result -> n; rule|mode -> n records that saw no answer
  const counts = new Map();
  const noAnswer = new Map();
  let mqttClient = null;
  let summaryTimer = null;

  const off = () =>
    settings.fastMode() === 'off' && settings.silentMode() === 'off';
  const bump = (map, key) => map.set(key, (map.get(key) || 0) + 1);
  const recordKey = (username, messageId, endpointId) =>
    JSON.stringify([String(username), String(messageId), String(endpointId)]);

  function setDevices(bridge, devices) {
    if (bridge.devices) deviceIds -= bridge.devices.size;
    bridge.devices = devices;
    if (devices) deviceIds += devices.size;
  }

  function accountOf(username, create) {
    let account = accounts.get(username);
    if (!account && create) {
      if (accounts.size >= settings.maxAccounts) {
        full = true;
        return null;
      }
      account = {
        bridges: new Map(),
        legacyAt: 0,
        legacyWrittenAt: 0,
        overflow: false,
      };
      accounts.set(username, account);
    }
    return account || null;
  }

  function bridgeOf(account, key, create) {
    let bridge = account.bridges.get(key);
    if (!bridge && create) {
      if (account.bridges.size >= MAX_BRIDGES) {
        account.overflow = true;
        return null;
      }
      bridge = {
        status: 'unknown',
        since: now(),
        devices: null,
        listLive: false,
        confirmed: true,
        marks: false,
      };
      account.bridges.set(key, bridge);
    }
    return bridge || null;
  }

  // ------------------------------------------------------------ inbound

  function markHeard(username, time) {
    heard.delete(username);
    for (const [name, at] of heard) {
      if (time - at < SILENT.quietMs) break;
      heard.delete(name);
    }
    if (heard.size >= settings.maxAccounts) {
      // Who was heard is no longer known for everyone: nobody is silent
      heardFullUntil = time + SILENT.quietMs;
      return;
    }
    heard.set(username, time);
  }

  /** message: the parsed payload, or null for an empty one (offline). */
  function onAvailability(username, level, payload, retained, time) {
    const account = accountOf(username, true);
    if (!account) return;
    const key = format.clientKey(level, username);
    const bridge = bridgeOf(account, key, true);
    if (!bridge) return;
    if (payload === null) {
      // One copy's close clears the other copy's message: ignored while an
      // incident is open
      if (safeIncident(username, key)) return;
      bridge.status = 'offline';
      bridge.since = time;
      setDevices(bridge, null);
      bridge.listLive = false;
      bridge.confirmed = true;
      return;
    }
    bridge.confirmed = true;
    if (payload.status !== 'online') {
      bridge.status = 'unknown';
      bridge.since = time;
      setDevices(bridge, null);
      return;
    }
    if (bridge.status !== 'online') bridge.since = time;
    bridge.status = 'online';
    const read = format.readOnline(payload);
    setDevices(bridge, null);
    // Only rule 5 reads lists; past the budget a bridge has no list
    // (its account waits)
    if (
      settings.fastMode() !== 'off' &&
      read &&
      read.inventory === 'valid' &&
      deviceIds + read.devices.length <= MAX_DEVICE_IDS
    )
      setDevices(bridge, new Set(read.devices.map(deviceKey)));
    bridge.listLive = !retained;
  }

  function onTraffic(username, inbound, time) {
    const payload = inbound.payload;
    if (inbound.kind === 'response') answered(username, inbound, time);
    const account = accounts.get(username);
    if (format.isInstallId(payload.installId)) {
      const bridge = account && account.bridges.get(payload.installId);
      if (bridge) bridge.marks = true;
      return;
    }
    // Before the replay is complete an online bridge may not be known
    // yet: judged when the view settles
    if (!isSettled(time)) {
      if (unmarked.size < settings.maxAccounts) unmarked.add(username);
      return;
    }
    judgeUnmarked(username, time);
  }

  function judgeUnmarked(username, time) {
    const account = accounts.get(username);
    const online = account
      ? [...account.bridges.values()].filter((i) => i.status === 'online')
      : [];
    // The fallback: taken to be an online bridge's that has not shown it
    // sends the marker
    if (online.some((i) => !i.marks)) return;
    markLegacy(username, time);
  }

  function markLegacy(username, time) {
    const account = accountOf(username, true);
    if (!account) return;
    account.legacyAt = time;
    if (!settings.bridgeRecords.enabled()) return;
    if (time - account.legacyWrittenAt < LEGACY_WRITE_MS) return;
    account.legacyWrittenAt = time;
    try {
      Promise.resolve(
        settings.bridgeRecords.noteLegacy(username, new Date(time))
      ).catch(() => {});
    } catch (e) {
      // Kept in memory; written again within the hour
    }
  }

  // An answer from Node-RED: does it answer a command answered early?
  function answered(username, inbound, time) {
    const messageId = inbound.payload.messageId;
    if (typeof messageId !== 'string') return;
    const key = recordKey(username, messageId, inbound.endpointId);
    const record = records.get(key);
    if (!record) return;
    records.delete(key);
    if (time - record.at > RECORD_MS) {
      bump(noAnswer, record.rule + '|' + record.mode);
      return;
    }
    bump(counts, record.rule + '|' + record.mode + '|contradicted');
    logger.log(
      'warn',
      '[Fast answers] Node-RED answered a command answered early',
      {
        rule: record.rule,
        mode: record.mode,
      }
    );
    if (record.mode === 'on' && record.rule !== 'not_connected') {
      markLegacy(username, time);
    }
  }

  function onPlatform() {
    if (!view.connected || view.settled || !availabilityGranted()) return;
    settle(now(), 'marker');
  }

  function onUptime(message) {
    const match = /^(\d+) seconds?$/.exec(String(message || '').trim());
    if (!match || view.brokerStartedAt !== null) return;
    view.brokerStartedAt = now() - Number(match[1]) * SECOND_MS;
    view.uptimeRead = true;
    stopUptime();
  }

  /** Reads one MQTT message (the 'message' event arguments); never throws. */
  function handle(topic, message, packet) {
    try {
      if (off()) return;
      if (topic === mqttTopics.PLATFORM_AVAILABILITY) return onPlatform();
      if (topic === mqttTopics.BROKER_UPTIME) return onUptime(message);
      // Every retained availability packet is part of the replay (the quiet
      // period of the fallback), whatever it holds
      if (
        packet &&
        packet.retain &&
        view.connected &&
        typeof topic === 'string' &&
        topic.startsWith('availability/')
      ) {
        view.replayed += 1;
        view.lastRetainedAt = now();
        if (!view.grantSeenAt && availabilityGranted())
          view.grantSeenAt = view.lastRetainedAt;
      }
      const inbound = parseInbound(topic, message, packet);
      if (!inbound || inbound.user === settings.serviceUser()) return;
      const time = now();
      const username = inbound.user;
      markHeard(username, time);
      // Any message from the account's Node-RED closes the circuit
      circuits.delete(username);
      if (inbound.kind === 'availability') {
        onAvailability(
          username,
          inbound.clientId,
          inbound.payload,
          Boolean(packet && packet.retain),
          time
        );
      } else {
        onTraffic(username, inbound, time);
      }
    } catch (e) {
      // Never in the way of messages
    }
  }

  // ------------------------------------------------------------ the view

  function availabilityGranted() {
    const states = settings.subscriptionState();
    const s = states && states[mqttTopics.AVAILABILITY_SUBSCRIPTION];
    return Boolean(s && s.state === 'granted');
  }

  function settle(time, how) {
    view.settled = true;
    const pending = [...unmarked];
    unmarked.clear();
    let unknown = 0;
    for (const account of accounts.values()) {
      for (const bridge of account.bridges.values()) {
        if (bridge.status === 'online' && !bridge.confirmed) {
          bridge.status = 'unknown';
          bridge.since = view.disconnectAt;
          setDevices(bridge, null);
          unknown += 1;
        }
      }
    }
    for (const username of pending) judgeUnmarked(username, time);
    logger.log('verbose', '[Fast answers] Availability view settled', {
      by: how,
      ms: time - view.connectAt,
      notReconfirmed: unknown,
    });
  }

  function isSettled(time) {
    if (!view.connected) return false;
    if (view.settled) return true;
    if (!availabilityGranted()) {
      view.grantSeenAt = 0;
      return false;
    }
    // The quiet period counts from when the grant was first seen, so a
    // grant that came late is not settled before its replay
    if (!view.grantSeenAt) view.grantSeenAt = time;
    if (
      time - view.connectAt >= SETTLE_MIN_MS &&
      time - view.grantSeenAt >= SETTLE_QUIET_MS &&
      time - view.lastRetainedAt >= SETTLE_QUIET_MS
    ) {
      settle(time, 'quiet period');
      return true;
    }
    return false;
  }

  function stopUptime() {
    if (view.uptimeTimer) clearTimeout(view.uptimeTimer);
    view.uptimeTimer = null;
    try {
      if (mqttClient && typeof mqttClient.unsubscribe === 'function')
        mqttClient.unsubscribe(mqttTopics.BROKER_UPTIME);
    } catch (e) {
      // Nothing to undo
    }
  }

  /** The web connected to the broker (each connect). */
  function connected() {
    const time = now();
    view.connected = true;
    view.connectAt = time;
    view.settled = false;
    view.lastRetainedAt = 0;
    view.brokerStartedAt = null;
    view.uptimeRead = false;
    view.replayed = 0;
    view.grantSeenAt = 0;
    full = false;
    // Timeouts before this connection are not evidence (rule 7)
    circuits.clear();
    // Each online bridge must be replayed again to stay online
    for (const account of accounts.values())
      for (const bridge of account.bridges.values())
        if (bridge.status === 'online') bridge.confirmed = false;
    if (off() || !mqttClient || typeof mqttClient.subscribe !== 'function')
      return;
    try {
      mqttClient.subscribe(mqttTopics.BROKER_UPTIME, { qos: 0 }, () => {});
    } catch (e) {
      // Not known: replayed lists are not trusted for 10 minutes
    }
    if (view.uptimeTimer) clearTimeout(view.uptimeTimer);
    view.uptimeTimer = setTimeout(() => {
      view.uptimeTimer = null;
      if (view.brokerStartedAt === null) view.brokerStartedAt = view.connectAt;
      stopUptime();
    }, UPTIME_WAIT_MS);
    if (view.uptimeTimer.unref) view.uptimeTimer.unref();
  }

  /** The connection to the broker closed. */
  function disconnected() {
    if (view.connected) view.disconnectAt = now();
    view.connected = false;
    view.settled = false;
  }

  function trusted(bridge, time) {
    return (
      bridge.listLive ||
      (view.brokerStartedAt !== null &&
        time >= view.brokerStartedAt + BROKER_START_MS)
    );
  }

  function safeIncident(username, key) {
    try {
      return Boolean(settings.recentIncident(username, key));
    } catch (e) {
      return true;
    }
  }

  const hasBridges = (account) =>
    Boolean(account) && (account.bridges.size > 0 || account.overflow);
  // Bridge records not loaded yet: which bridges an account has is not
  // known
  const membershipKnown = () =>
    recordsLoaded || !settings.bridgeRecords.enabled();

  // Rules 2 to 7 for one command (rule 1 is decide()'s)
  function ruleFor(username, endpointId, time, fast, silent) {
    if (!isSettled(time)) return null;
    const account = accounts.get(username);
    if (!hasBridges(account)) {
      if (silent === 'off' || full || !membershipKnown()) return null;
      return circuitAnswers(username, time) ? 'not_answering' : null;
    }
    if (
      fast === 'off' ||
      !membershipKnown() ||
      !settings.bridgeRecords.enabled(username)
    )
      return null;
    if (account.overflow) return null;
    // Rule 3
    if (account.legacyAt && time - account.legacyAt < LEGACY_WINDOW_MS)
      return null;
    const device = deviceKey(endpointId);
    let anyOnline = false;
    let listsTrusted = true;
    let listed = false;
    for (const [key, bridge] of account.bridges) {
      // Two copies of one bridge: its status and list are ambiguous
      if (safeIncident(username, key)) return null;
      if (bridge.status === 'offline') {
        // Inside the grace period: wait
        if (time - bridge.since < GRACE_MS) return null;
      } else if (bridge.status === 'online') {
        anyOnline = true;
        if (!bridge.devices || !trusted(bridge, time)) listsTrusted = false;
        else if (bridge.devices.has(device)) listed = true;
      } else {
        return null;
      }
    }
    // Rule 4
    if (!anyOnline) return 'bridge_offline';
    // Rule 5
    if (listsTrusted && !listed) return 'device_not_listed';
    return null;
  }

  // Rule 7: whether the circuit answers this command (one a minute probes)
  function circuitAnswers(username, time) {
    const circuit = circuits.get(username);
    if (!circuit || !(circuit.openUntil > time)) return false;
    if (time - circuit.probeAt >= SILENT.probeMs) {
      circuit.probeAt = time;
      return false;
    }
    return true;
  }

  function quietFor(username, time) {
    if (!view.connected || time < heardFullUntil) return 0;
    const since = Math.max(heard.get(username) || 0, view.connectAt);
    return time - since;
  }

  /**
   * Whether lastSeen.nodeRed (a Date, or null when never seen) is before
   * UTC midnight STALE_BRIDGE_DAYS days ago.
   */
  function staleBridge(nodeRedSeen) {
    const today = new Date(now());
    const since =
      Date.UTC(
        today.getUTCFullYear(),
        today.getUTCMonth(),
        today.getUTCDate()
      ) -
      STALE_BRIDGE_DAYS * DAY_MS;
    const seen =
      nodeRedSeen instanceof Date ? nodeRedSeen.getTime() : Number(nodeRedSeen);
    return !(seen >= since);
  }

  /**
   * Whether rule 7 answers the account's commands now (on mode), so Google
   * QUERY says it is offline. Never throws.
   */
  function notAnswering(username) {
    try {
      if (settings.silentMode(username) !== 'on') return false;
      const time = now();
      if (!isSettled(time) || full || !membershipKnown()) return false;
      if (hasBridges(accounts.get(username))) return false;
      const circuit = circuits.get(username);
      return Boolean(circuit && circuit.openUntil > time);
    } catch (e) {
      return false;
    }
  }

  /**
   * A command to the account got no answer at all in time (rule 7).
   * nodeRedSeen: the account's lastSeen.nodeRed (null: never seen; not
   * given: not known, so 3 timeouts are needed); sentAt: when the command
   * was sent (ms). Returns notAnswering(username) afterwards.
   */
  // Whether a timeout counts as evidence: rule 7 on, and the command sent
  // after the account's Node-RED was last heard
  const countsAsEvidence = (username, sentAt) =>
    settings.silentMode(username) !== 'off' &&
    !(sentAt !== undefined && heard.get(username) >= sentAt);

  // The account's circuit, made when it has none; undefined when the table
  // is full of circuits that still matter
  function circuitFor(username, time) {
    const circuit = circuits.get(username);
    if (circuit) return circuit;
    if (circuits.size >= settings.maxAccounts) {
      for (const [name, c] of circuits)
        if (!(c.openUntil > time) && time - c.firstAt >= SILENT.quietMs)
          circuits.delete(name);
      if (circuits.size >= settings.maxAccounts) return undefined;
    }
    const made = { timeouts: 0, firstAt: time, openUntil: 0, probeAt: 0 };
    circuits.set(username, made);
    return made;
  }

  // Whether this timeout opens the circuit: a stale bridge's first, or
  // enough of them over the span
  const opensCircuit = (circuit, nodeRedSeen, time) =>
    (nodeRedSeen !== undefined && staleBridge(nodeRedSeen)) ||
    (circuit.timeouts >= SILENT.timeouts &&
      time - circuit.firstAt >= SILENT.spanMs);

  function timedOut(username, { nodeRedSeen, sentAt } = {}) {
    try {
      if (!countsAsEvidence(username, sentAt)) return false;
      const time = now();
      const circuit = circuitFor(username, time);
      if (!circuit) return;
      circuit.timeouts += 1;
      if (circuit.openUntil > time) {
        circuit.openUntil = time + SILENT.openMs;
        return notAnswering(username);
      }
      if (
        opensCircuit(circuit, nodeRedSeen, time) &&
        quietFor(username, time) >= SILENT.quietMs
      ) {
        circuit.openUntil = time + SILENT.openMs;
        circuit.probeAt = time;
      }
      return notAnswering(username);
    } catch (e) {
      // Never in the way of the time limit
      return false;
    }
  }

  // ------------------------------------------------------------ deciding

  function sweepRecords(time) {
    for (const [key, record] of records) {
      if (time - record.at <= RECORD_MS) break;
      records.delete(key);
      bump(noAnswer, record.rule + '|' + record.mode);
    }
  }

  function addRecord(username, messageId, endpointId, rule, mode, time) {
    const key = recordKey(username, messageId, endpointId);
    if (records.has(key)) return;
    while (records.size >= settings.maxRecords)
      records.delete(records.keys().next().value);
    records.set(key, { rule, mode, at: time });
  }

  /**
   * One command, just before it is published: { platform, username,
   * endpointId, messageIds (one per message published), connected (the
   * MQTT client's) }. Returns null (wait, as before) or { rule, mode, act,
   * outcome, alexa, google }: act true in on mode only, when the caller
   * answers at once (alexa: the error field of the 503, google: the
   * device's errorCode, outcome: what usage.js counts) and, for rule
   * not_connected, does not publish. Run in the same synchronous step as
   * the publish. Never throws.
   */
  function decide({ username, endpointId, messageIds = [], connected: up }) {
    try {
      const fast = settings.fastMode(username);
      const silent = settings.silentMode(username);
      if (fast === 'off' && silent === 'off') return null;
      const time = now();
      sweepRecords(time);
      const rule =
        fast !== 'off' && up === false
          ? 'not_connected'
          : ruleFor(username, endpointId, time, fast, silent);
      if (!rule) return null;
      const answer = RULES[rule];
      const mode = answer.flag === 'fast' ? fast : silent;
      const act = mode === 'on';
      bump(
        counts,
        rule + '|' + mode + '|' + (act ? 'answered' : 'would_answer')
      );
      // Made before the publish; nothing is published for rule 1 in on mode
      if (!(act && rule === 'not_connected'))
        for (const id of messageIds)
          addRecord(username, id, endpointId, rule, mode, time);
      return {
        rule,
        mode,
        act,
        outcome: answer.outcome,
        alexa: answer.alexa,
        google: answer.google,
      };
    } catch (e) {
      return null;
    }
  }

  // ------------------------------------------------------------ records

  async function loadRecordsAsync() {
    if (!settings.bridgeRecords.enabled()) return;
    try {
      const list = await settings.bridgeRecords.loadAsync();
      // More records than are loaded (bridges.js): a bridge left out could
      // be online, so the rules that need every record stay off
      if (list && list.incomplete) return;
      for (const r of list || []) {
        if (!r || typeof r.username !== 'string') continue;
        const account = accountOf(r.username, true);
        if (!account) continue;
        const at =
          r.since instanceof Date ? r.since.getTime() : Number(r.since);
        if (r.bridgeId === 'legacy') {
          const last =
            r.lastTrafficAt instanceof Date
              ? r.lastTrafficAt.getTime()
              : Number(r.lastTrafficAt);
          if (last > account.legacyAt) account.legacyAt = last;
          account.legacyWrittenAt = Math.max(
            account.legacyWrittenAt,
            last || 0
          );
          continue;
        }
        if (typeof r.bridgeId !== 'string') continue;
        // What this process saw since it started wins
        if (account.bridges.has(r.bridgeId)) continue;
        const bridge = bridgeOf(account, r.bridgeId, true);
        if (!bridge) continue;
        // An online or unknown record is known as unknown until the
        // replay confirms it, so it keeps its account waiting
        bridge.status = r.status === 'offline' ? 'offline' : 'unknown';
        bridge.since = Number.isFinite(at) ? at : now();
      }
      recordsLoaded = true;
      loadRetryMs = 0;
    } catch (e) {
      logger.log('warn', '[Fast answers] Could not load bridge records', {
        error: e.message,
      });
      // Tried again soon, then less often: 5 seconds, doubling to a minute
      loadRetryMs = Math.min(MINUTE_MS, loadRetryMs ? loadRetryMs * 2 : settings.loadRetryMs);
      loadTimer = setTimeout(loadRecordsAsync, loadRetryMs);
      if (loadTimer.unref) loadTimer.unref();
    }
  }

  // ------------------------------------------------------------ the rest

  /** The account is being deleted: nothing about it stays in memory. */
  function forgetAccount(username) {
    const account = accounts.get(username);
    if (account)
      for (const bridge of account.bridges.values())
        setDevices(bridge, null);
    accounts.delete(username);
    unmarked.delete(username);
    heard.delete(username);
    circuits.delete(username);
    for (const key of [...records.keys()])
      if (JSON.parse(key)[0] === String(username)) records.delete(key);
  }

  /** Counts only, since the app started. */
  function summary() {
    const time = now();
    sweepRecords(time);
    let bridges = 0;
    let legacy = 0;
    for (const account of accounts.values()) {
      bridges += account.bridges.size;
      if (account.legacyAt && time - account.legacyAt < LEGACY_WINDOW_MS)
        legacy += 1;
    }
    let open = 0;
    for (const c of circuits.values()) if (c.openUntil > time) open += 1;
    const rows = [];
    for (const [key, n] of counts) {
      const [rule, mode, result] = key.split('|');
      rows.push({ rule, mode, result, n });
    }
    const unanswered = [];
    for (const [key, n] of noAnswer) {
      const [rule, mode] = key.split('|');
      unanswered.push({ rule, mode, n });
    }
    return {
      fast: settings.fastMode(),
      silent: settings.silentMode(),
      bridgeRecords: settings.bridgeRecords.enabled() && recordsLoaded,
      settled: view.connected && view.settled,
      // Whether $SYS/broker/uptime was read on this connection
      brokerUptimeRead: Boolean(view.uptimeRead),
      replayed: view.replayed || 0,
      accounts: accounts.size,
      bridges,
      legacyAccounts: legacy,
      circuitsOpen: open,
      records: records.size,
      earlyAnswers: rows,
      noAnswer: unanswered,
    };
  }

  function logSummary() {
    if (off()) return;
    const s = summary();
    logger.log('info', '[Fast answers] Counts since start', {
      fast: s.fast,
      silent: s.silent,
      settled: s.settled,
      earlyAnswers: s.earlyAnswers
        .map((r) => r.rule + ' ' + r.mode + ' ' + r.result + ' ' + r.n)
        .join(', '),
      noAnswer: s.noAnswer
        .map((r) => r.rule + ' ' + r.mode + ' ' + r.n)
        .join(', '),
      circuitsOpen: s.circuitsOpen,
    });
  }

  /**
   * Listen to the web app's MQTT client. subscriptions: its
   * broker-subscriptions.js, whose availability grant settles the view.
   */
  function attach(client, { subscriptions } = {}) {
    mqttClient = client;
    client.on('message', handle);
    client.on('connect', connected);
    client.on('close', disconnected);
    if (subscriptions) settings.subscriptionState = () => subscriptions.state();
    // Already connected (the subscriptions are gated until the ACLs are
    // set up, so the replay is still to come)
    if (client.connected) connected();
    loadRecordsAsync();
    if (!summaryTimer) {
      summaryTimer = setInterval(logSummary, SUMMARY_MS);
      if (summaryTimer.unref) summaryTimer.unref();
    }
  }

  return {
    settings,
    attach,
    handle,
    connected,
    disconnected,
    decide,
    timedOut,
    notAnswering,
    staleBridge,
    forgetAccount,
    summary,
    loadRecordsAsync,
  };
}

module.exports = Object.assign(createFastAnswers(), {
  createFastAnswers,
  modesFromFlag,
  RULES,
  RESULTS,
  MODES,
  GRACE_MS,
  LEGACY_WINDOW_MS,
  BROKER_START_MS,
  SETTLE_MIN_MS,
  SETTLE_QUIET_MS,
  SILENT,
  STALE_BRIDGE_DAYS,
  RECORD_MS,
  MAX_BRIDGES,
});
